'use strict';

// Insiden 3 Des 2026: dialog QR Bull Babe menyalakan dua Chromium pairing
// sekaligus, tidak ada yang scan, keduanya terus di-restart, dan host
// 2 vCPU/4 GB tersumbat sampai Chromium tenant lain crash.

const { test, mock } = require('node:test');
const assert = require('node:assert');
const { WhatsappManager, pairingBusyBody } = require('../src/whatsapp-manager.js');

const silentLog = { info() {}, warn() {}, error() {}, debug() {} };

async function flush(times = 30) {
  for (let i = 0; i < times; i += 1) await Promise.resolve();
}

/** Manager dengan client palsu yang bisa menembakkan event seperti whatsapp-web.js. */
function fakeManager() {
  const manager = new WhatsappManager();
  const clients = new Map();
  manager._createClient = (connectionId, clientId, sessionPath, callbacks) => {
    const entry = manager._getEntry(connectionId);
    const handlers = {};
    const client = {
      destroyed: false,
      on(name, fn) { handlers[name] = fn; },
      emit: (name, ...args) => handlers[name]?.(...args),
      initialize: async () => {},
      destroy: async () => { client.destroyed = true; },
      // Belum tersambung: watchdog resume tidak menandai ready.
      getState: async () => null,
      pupPage: { evaluate: async () => false, on() {}, once() {} },
      pupBrowser: { once() {} },
    };
    entry.client = client;
    clients.set(connectionId, client);
    return client;
  };
  return { manager, clients };
}

test('pairing kedua ditolak selama pairing pertama masih menunggu QR', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  try {
    const { manager } = fakeManager();
    const cfg = (id) => ({ companyId: 'bb', clientId: `agnee-${id}`, sessionPath: '/tmp/wa' });

    assert.equal(manager.otherPairingInProgress('xl'), null);
    manager.markPairingStart('rosa');
    await manager.startFor('rosa', cfg('rosa'), { log: silentLog });

    assert.equal(manager.otherPairingInProgress('xl'), 'rosa', 'XL harus menunggu Rosa');
    assert.equal(manager.otherPairingInProgress('rosa'), null, 'nomor itu sendiri boleh refresh QR');

    manager._getEntry('rosa').state.phase = 'waiting_for_qr';
    assert.equal(manager.otherPairingInProgress('xl'), 'rosa');

    // Selesai pairing (atau dimatikan) membebaskan slot.
    await manager.stopClient('rosa');
    assert.equal(manager.otherPairingInProgress('xl'), null);
  } finally {
    mock.timers.reset();
  }
});

test('pemegang slot pairing: company dan perkiraan waktu tunggu', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 });
  try {
    const { manager } = fakeManager();
    assert.equal(manager.pairingSlotHolder('xl'), null);
    manager.markPairingStart('rosa');
    await manager.startFor('rosa', { companyId: 'bb', clientId: 'agnee-rosa', sessionPath: '/tmp/wa' }, { log: silentLog });

    const fresh = manager.pairingSlotHolder('xl');
    assert.equal(fresh.connectionId, 'rosa');
    assert.equal(fresh.companyId, 'bb');
    assert.equal(fresh.waitMs, 5 * 60_000, 'QR 4 menit + 1 menit start');

    mock.timers.setTime(1_000_000 + 2 * 60_000);
    assert.equal(manager.pairingSlotHolder('xl').waitMs, 3 * 60_000);

    // Sudah lewat perkiraan tapi slot belum lepas: tetap minta tunggu sebentar, bukan 0 atau negatif.
    mock.timers.setTime(1_000_000 + 6 * 60_000);
    assert.equal(manager.pairingSlotHolder('xl').waitMs, 15_000);
  } finally {
    mock.timers.reset();
  }
});

test('sesi yang di-resume saat boot tidak memegang slot pairing', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  try {
    const { manager } = fakeManager();
    await manager.startFor('tm', { companyId: 'tm', clientId: 'agnee-tm', sessionPath: '/tmp/wa' }, { log: silentLog });
    assert.equal(manager._getEntry('tm').state.phase, 'starting');
    assert.equal(manager.otherPairingInProgress('xl'), null);
  } finally {
    mock.timers.reset();
  }
});

test('slot pairing basi (>10 menit) diabaikan', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 });
  try {
    const { manager } = fakeManager();
    manager.markPairingStart('rosa');
    await manager.startFor('rosa', { companyId: 'bb', clientId: 'agnee-rosa', sessionPath: '/tmp/wa' }, { log: silentLog });
    manager._getEntry('rosa').state.phase = 'waiting_for_qr';
    mock.timers.setTime(1_000_000 + 11 * 60_000);
    assert.equal(manager.otherPairingInProgress('xl'), null);
  } finally {
    mock.timers.reset();
  }
});

test('QR yang tidak di-scan 4 menit mematikan Chromium dan melaporkan disconnected', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  try {
    const manager = new WhatsappManager();
    const statuses = [];
    const events = [];
    manager.broadcast = (companyId, name, payload) => events.push({ name, ...payload });
    const wa = { destroy: async () => { wa.destroyed = true; } };
    const entry = manager._getEntry('xl', 'bb');
    entry.client = wa;
    entry.state.phase = 'waiting_for_qr';
    manager.markPairingStart('xl');

    const onStatusUpdate = async (companyId, status, account, connectionId) => statuses.push({ status, connectionId });
    manager._armQrIdle('xl', wa, silentLog, onStatusUpdate);
    // QR diperbarui berkali-kali tidak memperpanjang batas.
    mock.timers.tick(60_000);
    manager._armQrIdle('xl', wa, silentLog, onStatusUpdate);
    mock.timers.tick(3 * 60_000 - 1);
    assert.equal(wa.destroyed, undefined, 'belum 4 menit');

    mock.timers.tick(1);
    await flush();
    assert.equal(wa.destroyed, true);
    assert.equal(entry.client, null);
    assert.equal(entry.state.phase, 'disconnected');
    assert.equal(entry.state.qrDataUrl, null);
    assert.deepEqual(statuses, [{ status: 'disconnected', connectionId: 'xl' }]);
    assert.ok(events.some((e) => e.name === 'whatsapp_phase' && e.phase === 'disconnected' && e.qrExpired));
    assert.equal(manager.otherPairingInProgress('rosa'), null, 'slot dibebaskan');
  } finally {
    mock.timers.reset();
  }
});

test('QR yang di-scan (authenticated) tidak dimatikan', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  try {
    const manager = new WhatsappManager();
    manager.broadcast = () => {};
    const wa = { destroy: async () => { wa.destroyed = true; } };
    const entry = manager._getEntry('xl', 'bb');
    entry.client = wa;
    entry.state.phase = 'waiting_for_qr';
    manager._armQrIdle('xl', wa, silentLog, null);
    entry.state.phase = 'authenticated';
    mock.timers.tick(5 * 60_000);
    await flush();
    assert.equal(wa.destroyed, undefined);
    assert.equal(entry.client, wa);
  } finally {
    mock.timers.reset();
  }
});

test('client pengganti (restartOnce) mendapat timer QR sendiri', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  try {
    const manager = new WhatsappManager();
    manager.broadcast = () => {};
    const oldWa = { destroy: async () => {} };
    const newWa = { destroy: async () => { newWa.destroyed = true; } };
    const entry = manager._getEntry('xl', 'bb');
    entry.client = oldWa;
    entry.state.phase = 'waiting_for_qr';
    manager._armQrIdle('xl', oldWa, silentLog, null);
    mock.timers.tick(3 * 60_000);
    // Client lama diganti tanpa stopClient, seperti di restartOnce.
    entry.client = newWa;
    manager._armQrIdle('xl', newWa, silentLog, null);
    mock.timers.tick(60_000);
    await flush();
    assert.equal(newWa.destroyed, undefined, 'timer client lama tidak boleh mematikan client baru');
    mock.timers.tick(3 * 60_000);
    await flush();
    assert.equal(newWa.destroyed, true);
  } finally {
    mock.timers.reset();
  }
});

test('jawaban antre: nomor company sendiri disebut, nomor company lain tidak', () => {
  const own = pairingBusyBody({ connectionId: 'rosa', companyId: 'bb', waitMs: 150_000 }, 'bb');
  assert.equal(own.busy, true);
  assert.equal(own.holderConnectionId, 'rosa');
  assert.equal(own.retryAfterSec, 150);
  assert.match(own.error, /akun Anda/);
  assert.match(own.error, /3 menit/);

  const other = pairingBusyBody({ connectionId: 'tm-utama', companyId: 'tm', waitMs: 40_000 }, 'bb');
  assert.equal(other.holderConnectionId, null, 'id nomor company lain tidak boleh keluar');
  assert.doesNotMatch(JSON.stringify(other), /tm-utama|"tm"/);
  assert.match(other.error, /1 menit/);

  // companyId pemegang tak diketahui: perlakukan sebagai company lain.
  assert.equal(pairingBusyBody({ connectionId: 'x', companyId: null, waitMs: 60_000 }, null).holderConnectionId, null);
});

test('QR kedaluwarsa: status ditulis walau destroy() Chromium menggantung (Bull Babe XL 4 Des)', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 5_000_000 });
  try {
    const manager = new WhatsappManager();
    const statuses = [];
    const events = [];
    manager.broadcast = (companyId, name, payload) => events.push({ name, ...payload });
    const wa = { destroy: () => new Promise(() => {}) }; // tak pernah selesai
    const entry = manager._getEntry('xl', 'bb');
    entry.client = wa;
    entry.state.phase = 'waiting_for_qr';
    entry.state.qrDataUrl = 'data:image/png;base64,lama';
    manager._armQrIdle('xl', wa, silentLog, async (c, status) => { statuses.push(status); });
    assert.equal(manager.publicState('xl').qrExpiresAt, new Date(5_000_000 + 4 * 60_000).toISOString());
    mock.timers.tick(60_000);
    assert.equal(manager.publicState('xl').qrExpiresInMs, 3 * 60_000, 'sisa umur menurut jam server');
    mock.timers.tick(3 * 60_000);
    await flush();
    const pub = manager.publicState('xl');
    assert.equal(pub.phase, 'disconnected');
    assert.equal(pub.hasQr, false, 'QR basi tidak boleh tersisa');
    assert.equal(pub.qrExpired, true);
    assert.equal(pub.qrExpiresAt, null);
    assert.deepEqual(statuses, ['disconnected']);
    assert.equal(entry.client, null);
    assert.ok(events.some((e) => e.phase === 'disconnected' && e.qrExpired));
  } finally {
    mock.timers.reset();
  }
});

test('QR baru menghapus tanda kedaluwarsa dan menyiarkan batas waktu + alasan putus', async () => {
  const manager = new WhatsappManager();
  const events = [];
  manager.broadcast = (companyId, name, payload) => events.push({ name, ...payload });
  const entry = manager._getEntry('xl', 'bb');
  entry.state.qrExpired = true;
  entry.state.disconnectReason = 'LOGOUT';
  entry.state.qrExpiresAt = '2026-12-04T02:01:23.000Z';
  await manager._setCurrentQr('xl', 'ref-123', 'event', silentLog);
  const pub = manager.publicState('xl');
  assert.equal(pub.phase, 'waiting_for_qr');
  assert.equal(pub.qrExpired, false);
  assert.equal(pub.disconnectReason, 'LOGOUT');
  const frame = events.find((e) => e.phase === 'waiting_for_qr');
  assert.ok(frame.qrDataUrl.startsWith('data:image/png'));
  assert.equal(frame.qrExpiresAt, '2026-12-04T02:01:23.000Z');
  assert.equal(frame.disconnectReason, 'LOGOUT');
});

test('client yang sudah dilepas tidak menghidupkan lagi QR yang kedaluwarsa', async () => {
  const manager = new WhatsappManager();
  const statuses = [];
  manager.broadcast = () => {};
  const zombie = { destroy: () => new Promise(() => {}) };
  const entry = manager._getEntry('xl', 'bb');
  entry.client = null; // dilepas oleh stopClient saat QR kedaluwarsa
  entry.state.phase = 'disconnected';
  entry.state.qrExpired = true;
  await manager._onQrEvent('xl', zombie, 'ref-baru', silentLog, async (c, status) => { statuses.push(status); });
  const pub = manager.publicState('xl');
  assert.equal(pub.phase, 'disconnected');
  assert.equal(pub.hasQr, false);
  assert.equal(pub.qrExpired, true);
  assert.equal(entry.qrIdleTimer ?? null, null, 'batas QR tidak dipasang ulang');
  assert.deepEqual(statuses, []);
});

test('cermin QR yang selesai setelah QR kedaluwarsa tidak menimpa keadaan', async () => {
  const manager = new WhatsappManager();
  manager.broadcast = () => {};
  let resolveEvaluate;
  const page = { isClosed: () => false, evaluate: () => new Promise((r) => { resolveEvaluate = r; }) };
  const entry = manager._getEntry('xl', 'bb');
  entry.client = { pupPage: page };
  entry.state.phase = 'waiting_for_qr';
  const pending = manager.mirrorCurrentQrFromBrowser('xl', silentLog);
  // QR kedaluwarsa selagi evaluate() menunggu halaman.
  entry.client = null;
  entry.state.phase = 'disconnected';
  resolveEvaluate('https://wa.me/settings/linked_devices#ref-baru');
  assert.equal(await pending, false);
  assert.equal(manager.publicState('xl').phase, 'disconnected');
  assert.equal(manager.publicState('xl').hasQr, false);
});

test('LOGOUT dari tombol Ganti nomor tidak dilaporkan sebagai dikeluarkan WhatsApp', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 9_000_000 });
  try {
    const manager = new WhatsappManager();
    const events = [];
    manager.broadcast = (companyId, name, payload) => events.push(payload);
    manager._getEntry('xl', 'bb');
    manager._createClient('xl', 'agnee-xl', '/tmp/agnee-wa-test', { log: silentLog });
    const wa = manager.getClient('xl');

    manager.markSelfLogout('xl');
    wa.emit('disconnected', 'LOGOUT');
    assert.equal(manager.publicState('xl').disconnectReason, null);
    assert.equal(events.at(-1).reason, null);

    // Logout berikutnya yang tidak diminta tetap dilaporkan.
    wa.emit('disconnected', 'LOGOUT');
    assert.equal(manager.publicState('xl').disconnectReason, 'LOGOUT');
  } finally {
    mock.timers.reset();
  }
});

test('busyConnection melihat pairing nomor mana pun, bukan nomor ready', () => {
  const manager = new WhatsappManager();
  const ready = manager._getEntry('tm', 'tm');
  ready.client = {};
  ready.state.phase = 'ready';
  assert.equal(manager.busyConnection(), null);
  const rosa = manager._getEntry('rosa', 'bb');
  rosa.client = {};
  rosa.state.phase = 'waiting_for_qr';
  assert.equal(manager.busyConnection(), 'rosa');
  rosa.client = null; // sudah dihentikan
  assert.equal(manager.busyConnection(), null);
});
