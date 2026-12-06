'use strict';

/**
 * Pemulih nomor WhatsApp yang jatuh ke 'error'.
 *
 * Saat boot, app hanya melanjutkan koneksi berstatus 'ready'/'authenticated'.
 * Nomor yang watchdog-nya menyerah (Chromium crash berulang, tak siap dalam
 * 5 menit, tuli 3x sejam) tersimpan sebagai 'error' dan tidak pernah dicoba
 * lagi sampai supervisor membuka dialog QR. 3 Des 2026: Bull Babe XL tetap
 * 'error' setelah deploy, Rosa diam di nomor itu.
 *
 * Aturan:
 * - Kandidat: status DB 'error' (sesi lama ada di disk), atau status DB masih
 *   'ready'/'authenticated' tapi fase di memori 'error' (gagal initialize).
 *   'disconnected' (logout dari HP / nomor ganda) dan 'waiting_for_qr' tidak
 *   disentuh: itu butuh orang.
 * - Satu nomor per putaran, dan tidak sama sekali selama ada nomor lain yang
 *   sedang tersambung (server 1 vCPU / 2 GB; dua Chromium start bersamaan
 *   saling mematikan).
 * - Jeda bertambah per nomor: 10, 20, 40, 80 menit, lalu tiap 2 jam.
 *   Hitungannya diulang begitu nomor itu 'ready' lagi.
 */

const BASE_DELAY_MS = 10 * 60_000;
const MAX_DELAY_MS = 2 * 60 * 60_000;
const BUSY_PHASES = new Set(['starting', 'authenticated', 'syncing', 'waiting_for_qr']);
const RESUMABLE_DB_STATUSES = new Set(['ready', 'authenticated']);

function backoffMs(attempts) {
  return Math.min(BASE_DELAY_MS * 2 ** Math.max(0, attempts - 1), MAX_DELAY_MS);
}

function isRecoverable(conn, phase) {
  if (BUSY_PHASES.has(phase) || phase === 'ready') return false;
  if (conn.status === 'error') return true;
  return RESUMABLE_DB_STATUSES.has(conn.status) && phase === 'error';
}

/**
 * @param {{
 *   listConnections: () => Promise<Array<{ id, companyId, clientId, sessionPath, status }>>,
 *   getPhase: (connectionId) => string|null,
 *   restart: (conn) => Promise<void>,
 *   busyElsewhere?: () => unknown,
 *   hasMemory?: () => boolean,
 *   log?: object,
 *   now?: () => number,
 * }} deps
 */
function createWaErrorRecovery(deps) {
  const now = deps.now || Date.now;
  const attempts = new Map(); // connectionId -> { count, nextAt }
  let running = false;

  async function tick() {
    if (running) return { skipped: 'running' };
    running = true;
    try {
      const conns = await deps.listConnections();
      const phases = new Map(conns.map((c) => [c.id, deps.getPhase(c.id) || null]));

      for (const conn of conns) {
        if (phases.get(conn.id) === 'ready') attempts.delete(conn.id);
      }
      // Nomor yang sedang dipasangkan berstatus DB 'starting'/'waiting_for_qr'
      // dan tidak ada di daftar di atas; `busyElsewhere` melihat semua Chromium.
      if ([...phases.values()].some((p) => BUSY_PHASES.has(p)) || deps.busyElsewhere?.()) return { skipped: 'busy' };
      // Memori host tipis: menunggu tidak menghabiskan jatah percobaan.
      if (deps.hasMemory && !deps.hasMemory()) return { skipped: 'low_memory' };

      const t = now();
      const due = conns.find((conn) => isRecoverable(conn, phases.get(conn.id))
        && (attempts.get(conn.id)?.nextAt || 0) <= t);
      if (!due) return { skipped: 'none' };

      const count = (attempts.get(due.id)?.count || 0) + 1;
      attempts.set(due.id, { count, nextAt: t + backoffMs(count) });
      deps.log?.warn?.({ connectionId: due.id, companyId: due.companyId, attempt: count }, 'Memulihkan nomor WhatsApp berstatus error');
      await deps.restart(due);
      return { restarted: due.id, attempt: count };
    } finally {
      running = false;
    }
  }

  return { tick, _attempts: attempts };
}

module.exports = { createWaErrorRecovery, backoffMs, isRecoverable, BASE_DELAY_MS, MAX_DELAY_MS };
