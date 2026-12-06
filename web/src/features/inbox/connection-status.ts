import type { MessageKey } from '@/lib/messages';

/**
 * Status dialog pairing WhatsApp, satu tampilan per fase server. Fungsi murni,
 * diuji di test/connection-status.test.js.
 */

/** Sebab putus dari WhatsApp, dikelompokkan menurut apa yang harus dilakukan supervisor. */
export type DisconnectKind = 'loggedOut' | 'conflict' | 'blocked' | 'other';

export type PairingStatus = {
  phase?: string | null;
  account?: string | null;
  syncPercent?: number | null;
  lastError?: string | null;
  disconnectReason?: string | null;
  qrExpired?: boolean;
  qrExpiresAt?: string | null;
  qrExpiresInMs?: number | null;
  /** Server menahan nomor ini karena memori host tidak cukup untuk Chromium-nya. */
  lowMemory?: boolean;
};

export type PairingView =
  /** Keadaan nomor belum diketahui, atau QR baru saja diminta. */
  | { kind: 'checking' }
  /** Chromium menyala. `notice`: kenapa nomor harus disambungkan ulang. */
  | { kind: 'starting'; restoring: boolean; notice: DisconnectKind | null }
  | { kind: 'qr'; dataUrl: string | null; expiresAt: number | null; notice: DisconnectKind | null }
  /** QR sudah dipindai; WhatsApp menautkan perangkat. `since`: jam browser saat tahap ini mulai terlihat. */
  | { kind: 'linking'; since: number }
  | { kind: 'syncing'; percent: number | null; restoring: boolean; since: number }
  | { kind: 'connected'; account: string | null }
  /** Chromium dimatikan: QR tidak dipindai sampai batasnya, atau nomor diputus. */
  | { kind: 'stopped'; reason: 'expired' | 'idle' }
  | { kind: 'failed'; cause: DisconnectKind | 'authFailure'; detail: string | null }
  /** Server hanya menyiapkan satu QR sekaligus (RAM); ini antrean, bukan galat. */
  | { kind: 'queued'; since: number; retryAt: number; holderId: string | null }
  | { kind: 'locked' }
  /** Memori server tidak cukup; server menyalakan nomor ini lagi sendiri. */
  | { kind: 'waitingMemory' };

export type Progress =
  | { mode: 'determinate'; value: number; max: number }
  | { mode: 'indeterminate' }
  | null;

/**
 * Batas QR dalam jam browser, dari sisa umur yang dikirim server, supaya jam
 * laptop yang meleset tidak merusak hitung mundur.
 */
export function localQrExpiry(
  body: { qrExpiresAt?: string | null; qrExpiresInMs?: number | null } | null | undefined,
  receivedAt: number,
): string | null {
  const ms = body?.qrExpiresInMs;
  if (typeof ms === 'number' && Number.isFinite(ms)) return new Date(receivedAt + Math.max(0, ms)).toISOString();
  return body?.qrExpiresAt ?? null;
}

/** Status dari server dengan qrExpiresAt yang sudah dipindah ke jam browser. */
export function withLocalQrExpiry<T extends { qrExpiresAt?: string | null; qrExpiresInMs?: number | null }>(status: T, receivedAt = Date.now()): T {
  if (!status || status.qrExpiresInMs === undefined) return status;
  return { ...status, qrExpiresAt: localQrExpiry(status, receivedAt) };
}

/** Setelah ini dialog menjelaskan bahwa sinkron memang lambat di server ini. */
export const SLOW_SYNC_MS = 45_000;

/** Sama dengan QR_IDLE_MS bawaan server (src/whatsapp-manager.js). */
export const QR_WINDOW_MS = 4 * 60_000;

export function classifyDisconnect(reason?: string | null): DisconnectKind | null {
  const value = String(reason || '').trim().toUpperCase();
  if (!value) return null;
  if (value === 'LOGOUT' || value === 'UNPAIRED' || value === 'UNPAIRED_IDLE') return 'loggedOut';
  if (value === 'CONFLICT') return 'conflict';
  if (value === 'TOS_BLOCK' || value === 'SMB_TOS_BLOCK') return 'blocked';
  return 'other';
}

function finitePercent(value: unknown): number | null {
  const n = Number(value);
  return value !== null && value !== undefined && Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : null;
}

function timeOf(iso?: string | null): number | null {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : null;
}

/**
 * Tampilan untuk keadaan server terbaru. `current` dipakai untuk hal yang
 * tidak dibawa tiap event: gambar QR terakhir dan apakah sinkron ini lanjutan
 * scan (bukan pemulihan sesi lama).
 */
export function viewFromStatus(
  status: PairingStatus | null,
  { canPair, current = null, qrDataUrl = null, now = Date.now() }: { canPair: boolean; current?: PairingView | null; qrDataUrl?: string | null; now?: number },
): PairingView {
  const phase = status?.phase || '';
  const notice = classifyDisconnect(status?.disconnectReason);
  const afterScan = current?.kind === 'qr' || current?.kind === 'linking'
    || (current?.kind === 'syncing' && !current.restoring);

  if (phase === 'ready' || phase === 'demo') return { kind: 'connected', account: status?.account || null };
  // Waktu berjalan dihitung dari scan sampai tersambung, melewati menautkan dan sinkron.
  const since = current?.kind === 'linking' || current?.kind === 'syncing' ? current.since : now;
  if (phase === 'authenticated') return { kind: 'linking', since };
  if (phase === 'syncing') {
    return { kind: 'syncing', percent: finitePercent(status?.syncPercent), restoring: !afterScan, since };
  }
  if (phase === 'error' && status?.lowMemory) return { kind: 'waitingMemory' };
  if (phase === 'error') {
    return { kind: 'failed', cause: classifyDisconnect(status?.lastError) || 'other', detail: status?.lastError?.trim() || null };
  }
  if (phase === 'auth_failure') return { kind: 'failed', cause: 'authFailure', detail: status?.lastError?.trim() || null };

  // Sisanya butuh orang yang boleh memasangkan nomor.
  if (!canPair) return { kind: 'locked' };

  if (phase === 'starting') {
    // "Memulihkan" hanya untuk nomor yang pernah tersambung dan tidak sedang
    // dikeluarkan WhatsApp; nomor baru atau yang di-LOGOUT menunggu QR.
    return { kind: 'starting', restoring: Boolean(status?.account) && !notice, notice };
  }
  if (phase === 'waiting_for_qr') {
    const dataUrl = qrDataUrl || (current?.kind === 'qr' ? current.dataUrl : null);
    return { kind: 'qr', dataUrl, expiresAt: timeOf(status?.qrExpiresAt), notice };
  }
  if (phase === 'disconnected') {
    if (status?.qrExpired) return { kind: 'stopped', reason: 'expired' };
    if (notice === 'blocked') return { kind: 'failed', cause: 'blocked', detail: status?.disconnectReason || null };
    // Server menyalakan client baru 3 detik setelah putus dari WhatsApp; QR baru menyusul.
    if (notice) return { kind: 'starting', restoring: false, notice };
    return { kind: 'stopped', reason: 'idle' };
  }
  return { kind: 'checking' };
}

/**
 * Jawaban 404 qr-refresh berarti "belum ada QR" dan membawa fase server.
 * Hasilnya tampilan fase itu, bukan pesan galat.
 */
export function viewFromQrNotReady(
  body: { phase?: string; disconnectReason?: string | null; qrExpired?: boolean } | null,
  { canPair, current }: { canPair: boolean; current?: PairingView | null },
): PairingView {
  const view = viewFromStatus({ phase: body?.phase || 'starting', disconnectReason: body?.disconnectReason, qrExpired: body?.qrExpired }, { canPair, current });
  // waiting_for_qr tanpa gambar = QR sedang diambil dari halaman WhatsApp.
  return view.kind === 'checking' ? { kind: 'starting', restoring: false, notice: null } : view;
}

/** Apakah dialog perlu menanyakan QR ke server (gambar belum ada). */
export function needsQrPolling(view: PairingView): boolean {
  return view.kind === 'checking' || view.kind === 'starting' || (view.kind === 'qr' && !view.dataUrl);
}

export type ViewCopy = {
  title: MessageKey;
  copy: MessageKey;
  copyVars?: Record<string, string | number>;
  /** Satu baris status di bawah indikator; kosong bila tidak ada indikator. */
  status: MessageKey | null;
  statusVars?: Record<string, string | number>;
  progress: Progress;
  tone: 'pending' | 'ok' | 'error' | 'idle';
  /** Penjelasan tambahan kenapa nomor harus disambungkan ulang. */
  notice: MessageKey | null;
};

const NOTICE: Record<DisconnectKind, MessageKey> = {
  loggedOut: 'wa.noticeLoggedOut',
  conflict: 'wa.noticeConflict',
  blocked: 'wa.failedBlocked',
  other: 'wa.noticeOther',
};

function clock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** Judul, teks, dan progress untuk satu tampilan pada waktu `now`. */
export function describeView(view: PairingView, now: number): ViewCopy {
  switch (view.kind) {
    case 'checking':
      return { title: 'wa.connect', copy: 'wa.checkingCopy', status: 'wa.checking', progress: { mode: 'indeterminate' }, tone: 'pending', notice: null };
    case 'starting':
      return view.restoring
        ? { title: 'wa.restoreTitle', copy: 'wa.restoring', status: 'wa.startingBrowser', progress: { mode: 'indeterminate' }, tone: 'pending', notice: null }
        : { title: 'wa.connect', copy: 'wa.startingCopy', status: 'wa.startingBrowser', progress: { mode: 'indeterminate' }, tone: 'pending', notice: view.notice ? NOTICE[view.notice] : null };
    case 'qr': {
      const notice = view.notice ? NOTICE[view.notice] : null;
      if (!view.dataUrl) {
        return { title: 'wa.connect', copy: 'wa.scan', status: 'wa.fetchingQr', progress: { mode: 'indeterminate' }, tone: 'pending', notice };
      }
      if (view.expiresAt === null) {
        return { title: 'wa.connect', copy: 'wa.scan', status: 'wa.updated', progress: null, tone: 'pending', notice };
      }
      const left = Math.max(0, view.expiresAt - now);
      return {
        title: 'wa.connect', copy: 'wa.scan', notice, tone: 'pending',
        status: 'wa.qrActiveFor', statusVars: { time: clock(left) },
        progress: { mode: 'determinate', value: Math.min(left, QR_WINDOW_MS), max: QR_WINDOW_MS },
      };
    }
    case 'linking': {
      const elapsed = Math.max(0, now - view.since);
      return {
        title: 'wa.linkingTitle', copy: 'wa.linkingCopy', tone: 'pending',
        status: 'wa.linkingElapsed', statusVars: { time: clock(elapsed) },
        progress: { mode: 'indeterminate' },
        notice: elapsed >= SLOW_SYNC_MS ? 'wa.syncSlow' : null,
      };
    }
    case 'syncing': {
      const elapsed = Math.max(0, now - view.since);
      const time = clock(elapsed);
      return {
        title: view.restoring ? 'wa.restoreTitle' : 'wa.syncTitle',
        copy: view.restoring ? 'wa.restoring' : 'wa.scanned',
        tone: 'pending',
        notice: elapsed >= SLOW_SYNC_MS ? 'wa.syncSlow' : null,
        // Persen hanya ada bila WhatsApp Web mengirim loading_screen; tanpa itu
        // waktu berjalan yang tampil, bukan angka karangan.
        ...(view.percent === null
          ? { status: 'wa.syncingElapsed' as MessageKey, statusVars: { time }, progress: { mode: 'indeterminate' } as Progress }
          : { status: 'wa.syncProgressElapsed' as MessageKey, statusVars: { percent: Math.round(view.percent), time }, progress: { mode: 'determinate', value: view.percent, max: 100 } as Progress }),
      };
    }
    case 'connected':
      return { title: 'wa.connected', copy: 'wa.synced', status: null, progress: null, tone: 'ok', notice: null };
    case 'stopped':
      return view.reason === 'expired'
        ? { title: 'wa.expiredTitle', copy: 'wa.expiredCopy', status: null, progress: null, tone: 'idle', notice: null }
        : { title: 'wa.idleTitle', copy: 'wa.idleCopy', status: null, progress: null, tone: 'idle', notice: null };
    case 'failed': {
      const copy: MessageKey = view.cause === 'loggedOut' ? 'wa.failedLoggedOut'
        : view.cause === 'conflict' ? 'wa.failedConflict'
          : view.cause === 'blocked' ? 'wa.failedBlocked'
            : view.cause === 'authFailure' ? 'wa.failedAuth'
              : 'wa.failedOther';
      return { title: 'wa.failedTitle', copy, status: null, progress: null, tone: 'error', notice: null };
    }
    case 'queued': {
      const total = Math.max(1, view.retryAt - view.since);
      const left = Math.max(0, view.retryAt - now);
      return {
        title: 'wa.queueTitle', copy: 'wa.queueOtherCopy', tone: 'pending', notice: null,
        ...(left > 0
          ? { status: 'wa.queueEta' as MessageKey, statusVars: { time: clock(left) }, progress: { mode: 'determinate', value: total - left, max: total } as Progress }
          : { status: 'wa.queueSoon' as MessageKey, progress: { mode: 'indeterminate' } as Progress }),
      };
    }
    case 'waitingMemory':
      return { title: 'wa.memoryTitle', copy: 'wa.memoryCopy', status: null, progress: null, tone: 'pending', notice: null };
    case 'locked':
      return { title: 'wa.pairingLocked', copy: 'wa.pairingLockedCopy', status: null, progress: null, tone: 'idle', notice: null };
  }
}

/** Label status singkat satu nomor untuk tab dan header inbox. */
export function numberStatusKey(item: { phase?: string | null; lowMemory?: boolean }): MessageKey {
  if (item.phase === 'ready' || item.phase === 'demo') return 'wa.connected';
  if (item.lowMemory) return 'wa.memoryShort';
  if (item.phase === 'starting' || item.phase === 'authenticated' || item.phase === 'syncing' || item.phase === 'waiting_for_qr') return 'wa.connecting';
  return 'wa.connectAction';
}
