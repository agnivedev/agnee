import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyDisconnect, viewFromStatus, viewFromQrNotReady, needsQrPolling, describeView, QR_WINDOW_MS,
  localQrExpiry, withLocalQrExpiry, numberStatusKey,
} from '../web/src/features/inbox/connection-status.ts';
import { messages } from '../web/src/lib/messages.ts';

const sup = { canPair: true };

test('alasan putus WhatsApp dikelompokkan menurut langkah berikutnya', () => {
  assert.equal(classifyDisconnect('LOGOUT'), 'loggedOut');
  assert.equal(classifyDisconnect('UNPAIRED_IDLE'), 'loggedOut');
  assert.equal(classifyDisconnect('CONFLICT'), 'conflict');
  assert.equal(classifyDisconnect('TOS_BLOCK'), 'blocked');
  assert.equal(classifyDisconnect('NAVIGATION'), 'other');
  assert.equal(classifyDisconnect(''), null);
  assert.equal(classifyDisconnect(null), null);
});

test('alur Bull Babe XL 4 Des: LOGOUT bukan "QR kedaluwarsa", polling jalan terus sampai QR tampil', () => {
  // 1. Dialog dibuka, client menyala.
  let view = viewFromStatus({ phase: 'starting', account: '6287780728233@c.us' }, sup);
  assert.equal(view.kind, 'starting');
  // 2. WhatsApp mengeluarkan perangkat: 'disconnected' + LOGOUT.
  view = viewFromStatus({ phase: 'disconnected', disconnectReason: 'LOGOUT' }, { ...sup, current: view });
  assert.deepEqual(view, { kind: 'starting', restoring: false, notice: 'loggedOut' });
  assert.equal(needsQrPolling(view), true, 'dulu dialog berhenti bertanya di sini');
  assert.equal(describeView(view, 0).notice, 'wa.noticeLoggedOut');
  // 3. Klik ⟳ sebelum QR ada: 404 qr_not_ready tampil sebagai fase, bukan teks mentah.
  view = viewFromQrNotReady({ code: 'qr_not_ready', phase: 'starting', disconnectReason: 'LOGOUT' }, { ...sup, current: view });
  assert.equal(view.kind, 'starting');
  assert.equal(view.notice, 'loggedOut');
  // 4. QR terbit (SSE).
  view = viewFromStatus(
    { phase: 'waiting_for_qr', disconnectReason: 'LOGOUT', qrExpiresAt: '2026-12-04T02:01:23.000Z' },
    { ...sup, current: view, qrDataUrl: 'data:image/png;base64,QR1' },
  );
  assert.equal(view.kind, 'qr');
  assert.equal(view.dataUrl, 'data:image/png;base64,QR1');
  assert.equal(needsQrPolling(view), false);
  // 5. Status berikutnya tanpa gambar (mis. /status) tidak menghapus QR yang tampil.
  view = viewFromStatus({ phase: 'waiting_for_qr', qrExpiresAt: '2026-12-04T02:01:23.000Z' }, { ...sup, current: view });
  assert.equal(view.dataUrl, 'data:image/png;base64,QR1');
  // 6. Tidak dipindai 4 menit.
  view = viewFromStatus({ phase: 'disconnected', qrExpired: true }, { ...sup, current: view });
  assert.deepEqual(view, { kind: 'stopped', reason: 'expired' });
  assert.equal(needsQrPolling(view), false, 'dialog yang ditinggal tidak menyalakan Chromium lagi');
});

test('tiap fase server punya satu tampilan', () => {
  const cases = [
    [{ phase: 'ready', account: 'x' }, 'connected'],
    [{ phase: 'demo' }, 'connected'],
    [{ phase: 'authenticated' }, 'linking'],
    [{ phase: 'syncing', syncPercent: 40 }, 'syncing'],
    [{ phase: 'error', lastError: 'Browser WhatsApp berhenti' }, 'failed'],
    [{ phase: 'auth_failure' }, 'failed'],
    [{ phase: 'starting' }, 'starting'],
    [{ phase: 'waiting_for_qr' }, 'qr'],
    [{ phase: 'disconnected' }, 'stopped'],
    [{ phase: 'disconnected', disconnectReason: 'TOS_BLOCK' }, 'failed'],
    [{ phase: 'disabled' }, 'checking'],
    [null, 'checking'],
  ];
  for (const [status, kind] of cases) {
    assert.equal(viewFromStatus(status, sup).kind, kind, JSON.stringify(status));
  }
});

test('agent melihat status, tapi fase yang butuh pairing jadi "terkunci"', () => {
  assert.equal(viewFromStatus({ phase: 'waiting_for_qr' }, { canPair: false }).kind, 'locked');
  assert.equal(viewFromStatus({ phase: 'starting' }, { canPair: false }).kind, 'locked');
  assert.equal(viewFromStatus({ phase: 'ready' }, { canPair: false }).kind, 'connected');
  assert.equal(viewFromStatus({ phase: 'syncing' }, { canPair: false }).kind, 'syncing');
});

test('memulihkan vs sinkron setelah scan', () => {
  assert.equal(viewFromStatus({ phase: 'starting', account: 'x' }, sup).restoring, true);
  assert.equal(viewFromStatus({ phase: 'starting', account: 'x', disconnectReason: 'LOGOUT' }, sup).restoring, false);
  assert.equal(viewFromStatus({ phase: 'syncing' }, sup).restoring, true, 'dibuka saat sesi lama sinkron');
  assert.equal(viewFromStatus({ phase: 'syncing' }, { ...sup, current: { kind: 'linking', since: 0 } }).restoring, false);
});

test('progress: terukur hanya bila memang terukur, selain itu tak tentu', () => {
  const now = Date.parse('2026-12-04T02:00:00.000Z');
  const qr = describeView({ kind: 'qr', dataUrl: 'd', expiresAt: now + 90_000, notice: null }, now);
  assert.deepEqual(qr.progress, { mode: 'determinate', value: 90_000, max: QR_WINDOW_MS });
  assert.deepEqual(qr.statusVars, { time: '1:30' });
  assert.deepEqual(describeView({ kind: 'qr', dataUrl: null, expiresAt: null, notice: null }, now).progress, { mode: 'indeterminate' });
  assert.equal(describeView({ kind: 'qr', dataUrl: 'd', expiresAt: null, notice: null }, now).progress, null, 'tanpa batas waktu: tanpa angka palsu');
  assert.deepEqual(describeView({ kind: 'syncing', percent: 62, restoring: false, since: now }, now).progress, { mode: 'determinate', value: 62, max: 100 });
  assert.deepEqual(describeView({ kind: 'syncing', percent: null, restoring: true, since: now }, now).progress, { mode: 'indeterminate' });
  for (const kind of ['checking', 'linking']) assert.deepEqual(describeView({ kind }, now).progress, { mode: 'indeterminate' });
  assert.deepEqual(describeView({ kind: 'starting', restoring: false, notice: null }, now).progress, { mode: 'indeterminate' });
  const queued = describeView({ kind: 'queued', since: now - 30_000, retryAt: now + 90_000, holderId: null }, now);
  assert.deepEqual(queued.progress, { mode: 'determinate', value: 30_000, max: 120_000 });
  assert.deepEqual(describeView({ kind: 'queued', since: now - 1, retryAt: now - 1, holderId: null }, now).progress, { mode: 'indeterminate' });
  for (const view of [{ kind: 'connected', account: null }, { kind: 'stopped', reason: 'expired' }, { kind: 'failed', cause: 'other', detail: null }, { kind: 'locked' }]) {
    assert.equal(describeView(view, now).progress, null, view.kind);
  }
});

test('semua kunci teks dialog ada di ID dan EN', () => {
  const now = 0;
  const views = [
    { kind: 'checking' }, { kind: 'starting', restoring: true, notice: null }, { kind: 'starting', restoring: false, notice: 'loggedOut' },
    { kind: 'starting', restoring: false, notice: 'conflict' }, { kind: 'starting', restoring: false, notice: 'other' },
    { kind: 'qr', dataUrl: null, expiresAt: null, notice: null }, { kind: 'qr', dataUrl: 'd', expiresAt: 10, notice: null },
    { kind: 'linking', since: 0 }, { kind: 'syncing', percent: 1, restoring: false, since: 0 }, { kind: 'syncing', percent: null, restoring: true, since: 0 },
    { kind: 'connected', account: null }, { kind: 'stopped', reason: 'expired' }, { kind: 'stopped', reason: 'idle' },
    ...['loggedOut', 'conflict', 'blocked', 'authFailure', 'other'].map((cause) => ({ kind: 'failed', cause, detail: null })),
    { kind: 'queued', since: 0, retryAt: 10, holderId: null }, { kind: 'queued', since: 0, retryAt: 0, holderId: null }, { kind: 'locked' },
  ];
  const keys = new Set(['wa.newQr', 'wa.failedDetail', 'wa.failedTitle']);
  for (const view of views) {
    const d = describeView(view, now);
    for (const key of [d.title, d.copy, d.status, d.notice]) if (key) keys.add(key);
  }
  for (const key of keys) {
    assert.ok(messages.id[key], `ID: ${key}`);
    assert.ok(messages.en[key], `EN: ${key}`);
  }
});

test('hitung mundur QR memakai sisa umur dari server, bukan jam laptop', () => {
  // Jam laptop 3 menit di belakang server: qrExpiresAt mentah akan terbaca 7 menit.
  const laptopNow = Date.parse('2026-12-04T01:58:00Z');
  const fromServer = { qrExpiresAt: '2026-12-04T02:05:00Z', qrExpiresInMs: 4 * 60_000 };
  const local = localQrExpiry(fromServer, laptopNow);
  assert.equal(Date.parse(local) - laptopNow, 4 * 60_000);
  const view = viewFromStatus(withLocalQrExpiry({ phase: 'waiting_for_qr', ...fromServer }, laptopNow), { ...sup, qrDataUrl: 'data:x' });
  const text = describeView(view, laptopNow);
  assert.deepEqual(text.statusVars, { time: '4:00' });
  // Server lama tanpa sisa umur: tetap pakai qrExpiresAt.
  assert.equal(localQrExpiry({ qrExpiresAt: '2026-12-04T02:05:00Z' }, laptopNow), '2026-12-04T02:05:00Z');
  assert.equal(localQrExpiry({ qrExpiresInMs: null, qrExpiresAt: null }, laptopNow), null);
});

test('sinkron lambat (XL 4 Des, load 39): waktu berjalan + penjelasan jujur, bukan gagal', () => {
  const scanAt = Date.parse('2026-12-04T02:15:00Z');
  let view = viewFromStatus({ phase: 'authenticated' }, { ...sup, current: { kind: 'qr', dataUrl: 'data:x', expiresAt: null, notice: null }, now: scanAt });
  assert.equal(view.kind, 'linking');
  let text = describeView(view, scanAt + 10_000);
  assert.deepEqual(text.statusVars, { time: '0:10' });
  assert.equal(text.notice, null);

  // loading_screen tidak pernah datang: tetap sinkron, waktunya dihitung sejak scan.
  view = viewFromStatus({ phase: 'syncing', syncPercent: null }, { ...sup, current: view, now: scanAt + 20_000 });
  text = describeView(view, scanAt + 3 * 60_000 + 5_000);
  assert.equal(text.status, 'wa.syncingElapsed');
  assert.deepEqual(text.statusVars, { time: '3:05' });
  assert.deepEqual(text.progress, { mode: 'indeterminate' });
  assert.equal(text.notice, 'wa.syncSlow');
  assert.equal(text.tone, 'pending');

  // Persen dari loading_screen: bar terukur + waktu berjalan.
  view = viewFromStatus({ phase: 'syncing', syncPercent: 40 }, { ...sup, current: view });
  text = describeView(view, scanAt + 4 * 60_000);
  assert.equal(text.status, 'wa.syncProgressElapsed');
  assert.deepEqual(text.statusVars, { percent: 40, time: '4:00' });
  assert.deepEqual(text.progress, { mode: 'determinate', value: 40, max: 100 });
});

test('nomor yang ditahan karena memori server tampil jujur, bukan "gagal" atau abu-abu', () => {
  const view = viewFromStatus({ phase: 'error', lowMemory: true, lastError: 'Server kekurangan memori' }, sup);
  assert.deepEqual(view, { kind: 'waitingMemory' });
  const described = describeView(view, 0);
  assert.equal(described.title, 'wa.memoryTitle');
  assert.equal(described.progress, null, 'tidak ada progress palsu');
  // Tanpa lowMemory, error tetap "gagal".
  assert.equal(viewFromStatus({ phase: 'error', lastError: 'x' }, sup).kind, 'failed');
  assert.equal(numberStatusKey({ phase: 'error', lowMemory: true }), 'wa.memoryShort');
  assert.equal(numberStatusKey({ phase: 'ready', lowMemory: true }), 'wa.connected');
  assert.equal(numberStatusKey({ phase: 'syncing' }), 'wa.connecting');
  assert.equal(numberStatusKey({ phase: 'error' }), 'wa.connectAction');
  for (const lang of Object.keys(messages)) {
    for (const key of ['wa.memoryTitle', 'wa.memoryCopy', 'wa.memoryShort', 'inbox.storedOnly', 'lead.noChat']) {
      assert.ok(messages[lang][key], `${lang} ${key}`);
    }
  }
});
