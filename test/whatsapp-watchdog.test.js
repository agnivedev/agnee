'use strict';

const { test, mock } = require('node:test');
const assert = require('node:assert');
const { WhatsappManager } = require('../src/whatsapp-manager.js');

const silentLog = { info() {}, warn() {}, error() {}, debug() {} };

/** Biarkan rantai promise di dalam satu tick watchdog selesai. */
async function flush(times = 30) {
  for (let i = 0; i < times; i += 1) await Promise.resolve();
}

/**
 * Memasang manager dengan client palsu, tanpa Chromium.
 * `overrides` boleh mengganti getState / evaluate untuk mensimulasikan
 * socket yang belum tersambung atau helper halaman yang gagal ter-inject.
 */
async function startWithFakeClient(overrides = {}) {
  const manager = new WhatsappManager();
  const created = [];

  manager._createClient = (connectionId) => {
    const entry = manager._getEntry(connectionId);
    const client = {
      initialize: async () => {},
      destroy: async () => {},
      getState: overrides.getState || (async () => 'CONNECTED'),
      info: { wid: { _serialized: '628111345938@c.us' } },
      pupPage: {
        // Probe pendengar dijawab sehat; evaluate lain (cek helper) true.
        evaluate: overrides.evaluate || (async (fn) => (fn?.name === 'deafProbeInPage'
          ? { helper: true, binding: true, addListeners: 1, changeListeners: 1 }
          : true)),
        on() {},
        once() {},
      },
      pupBrowser: { once() {} },
    };
    entry.client = client;
    created.push(client);
    return client;
  };

  // Kunci manager sekarang connectionId, dan companyId ikut di konfigurasi.
  await manager.startFor('conn-1', {
    companyId: 'c1', clientId: 'agnee-c1', sessionPath: '/tmp/wa',
  }, { log: silentLog });
  return { manager, entry: manager._getEntry('conn-1'), created };
}

test('watchdog tetap berjalan setelah fase berubah jadi syncing', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { entry } = await startWithFakeClient();

    // Ini yang dulu mematikan pemulihan: begitu WhatsApp menembakkan
    // loading_screen, fase jadi 'syncing' dan watchdog lama langsung keluar.
    entry.state.phase = 'syncing';
    entry.state.syncPercent = 100;
    entry.state.lastProgressAt = Date.now(); // masih ada kemajuan

    mock.timers.tick(5_000);
    await flush();

    assert.equal(entry.state.phase, 'syncing', 'sync yang sehat tidak boleh dipaksa ready');
    assert.ok(entry.restoredSessionTimer, 'watchdog harus tetap terjadwal, bukan menyerah diam-diam');
  } finally {
    mock.timers.reset();
  }
});

test('watchdog memulihkan client yang macet di syncing 100%', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { entry } = await startWithFakeClient();

    entry.state.phase = 'syncing';
    entry.state.syncPercent = 100;
    entry.state.qrDataUrl = 'data:image/png;base64,stale';
    // Persen berhenti bergerak lebih lama dari SYNC_STALL_MS: halamannya macet.
    entry.state.lastProgressAt = Date.now() - 120_000;

    mock.timers.tick(5_000);
    await flush();

    assert.equal(entry.state.phase, 'ready');
    assert.equal(entry.state.account, '628111345938@c.us');
    assert.equal(entry.state.qrDataUrl, null, 'QR basi harus dibersihkan saat ready');
    assert.equal(entry.state.syncPercent, 100);
  } finally {
    mock.timers.reset();
  }
});

test('watchdog memulai ulang sekali saat helper halaman tidak pernah dimuat', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const { entry, created } = await startWithFakeClient({ evaluate: async () => false });

    entry.state.phase = 'syncing';
    entry.state.lastProgressAt = Date.now() - 120_000;

    // Halaman yang baru tersambung memang belum memuat helper-nya: belum
    // ada restart selama masa tenggang 60 detik.
    for (let elapsed = 0; elapsed < 55_000; elapsed += 5_000) {
      mock.timers.tick(5_000);
      await flush();
    }
    assert.equal(created.length, 1, 'tidak boleh restart selama masa tenggang');

    mock.timers.tick(10_000);
    await flush();
    assert.equal(created.length, 2, 'client harus dibuat ulang tepat sekali');
    assert.equal(entry.state.phase, 'starting');
  } finally {
    mock.timers.reset();
  }
});

test('entry di-key connectionId, SSE tetap per company', async () => {
  const manager = new WhatsappManager();
  manager.addSseClient('c1', { write() {} });
  manager.addSseClient('c1', { write() {} });
  manager.addSseClient('c2', { write() {} });

  // Dua nomor milik company yang sama.
  manager._getEntry('conn-a', 'c1');
  manager._getEntry('conn-b', 'c1');
  manager._getEntry('conn-c', 'c2');

  assert.deepEqual(manager.listConnectionIds('c1').sort(), ['conn-a', 'conn-b']);
  assert.equal(manager.totalSseClients(), 3, 'pendengar SSE dihitung per company, bukan per nomor');

  manager._entries.get('conn-a').client = {};
  manager._entries.get('conn-b').client = {};
  assert.equal(manager.activeCompanyCount(), 1, 'satu company dengan dua nomor tetap satu company');
  assert.deepEqual(manager.liveConnectionIds('c1').sort(), ['conn-a', 'conn-b']);
});

test('halaman yang tidak pernah menjawab getState tidak mematikan watchdog: restart sekali setelah 5 menit', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    // Citilux, 11 Okt: tertahan di 'authenticated' tanpa satu baris log karena
    // getState() tidak pernah kembali dan tick tidak menjadwal ulang.
    const { entry, created } = await startWithFakeClient({ getState: () => new Promise(() => {}) });
    entry.state.phase = 'authenticated';

    for (let elapsed = 0; elapsed < 5 * 60_000 + 30_000; elapsed += 5_000) {
      mock.timers.tick(5_000);
      await flush();
    }

    assert.equal(created.length, 2, 'client harus dibuat ulang sekali setelah batas 5 menit');
    assert.notEqual(entry.state.phase, 'error', 'restart dulu, belum menyerah');
  } finally {
    mock.timers.reset();
  }
});

test('setelah restart, client baru tetap diawasi: hang lagi = restart kedua, lalu menyerah', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    // Citilux, 11 Okt malam: restart karena helper belum dimuat, client baru
    // hang di 'authenticated', dan tidak ada tick lagi untuknya.
    const { entry, created } = await startWithFakeClient({ getState: () => new Promise(() => {}) });
    entry.state.phase = 'authenticated';
    const lewati = async (ms) => {
      for (let elapsed = 0; elapsed < ms; elapsed += 5_000) {
        mock.timers.tick(5_000);
        await flush();
      }
    };

    await lewati(5 * 60_000 + 30_000);
    assert.equal(created.length, 2, 'restart pertama setelah 5 menit');
    entry.state.phase = 'authenticated';

    await lewati(5 * 60_000 + 30_000);
    assert.equal(created.length, 3, 'client baru diawasi: restart kedua setelah 5 menit lagi');
    entry.state.phase = 'authenticated';

    await lewati(5 * 60_000 + 30_000);
    assert.equal(created.length, 3, 'tidak ada restart ketiga');
    assert.equal(entry.state.phase, 'error', 'setelah dua restart, nomor ditandai error supaya terlihat di layar');
  } finally {
    mock.timers.reset();
  }
});

test('client pengganti setelah disconnected diawasi watchdog dan gagalnya tercatat di DB', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  try {
    const manager = new WhatsappManager();
    const statuses = [];
    const handlers = [];
    let n = 0;
    manager._createClient = (connectionId) => {
      const entry = manager._getEntry(connectionId);
      n += 1;
      const failing = n > 1;
      const client = {
        n,
        initialize: async () => { if (failing) throw new Error('Protocol error: Target closed'); },
        destroy: async () => {},
        getState: async () => null,
        pupPage: null,
      };
      handlers.push(client);
      entry.client = client;
      return client;
    };
    const callbacks = { log: silentLog, onStatusUpdate: async (c, status) => { statuses.push(status); } };
    await manager.startFor('conn-1', { companyId: 'c1', clientId: 'a', sessionPath: '/tmp/wa' }, callbacks);
    const entry = manager._getEntry('conn-1');
    const first = entry.client;
    // Jalankan isi handler 'disconnected' persis seperti yang dipasang _createClient:
    // pakai stopClient + startFor supaya client baru punya watchdog sendiri.
    await manager.stopClient('conn-1');
    await manager.startFor('conn-1', { companyId: 'c1', clientId: 'a', sessionPath: '/tmp/wa' }, callbacks);
    assert.notStrictEqual(entry.client, first);
    await flush();
    mock.timers.tick(10_000); await flush();
    mock.timers.tick(20_000); await flush();
    assert.strictEqual(entry.state.phase, 'error');
    assert.ok(statuses.includes('error'), 'gagal initialize terakhir harus menulis status error ke DB');
    assert.strictEqual(manager.peekPhase('conn-1'), 'error');
    assert.strictEqual(manager.peekPhase('tidak-ada'), null);
    await manager.stopClient('conn-1');
  } finally {
    mock.timers.reset();
  }
});

test('sinkron lambat di host sibuk tidak di-restart selama halaman masih menjawab (XL 4 Des)', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  try {
    let pageState = 'OPENING'; // hidup, belum CONNECTED
    const { entry, created } = await startWithFakeClient({
      getState: () => (pageState === 'hang' ? new Promise(() => {}) : Promise.resolve(pageState)),
    });
    entry.state.phase = 'syncing';
    entry.state.syncPercent = null;
    entry.state.lastProgressAt = Date.now();

    // 8 menit tanpa persen, halaman tetap menjawab: dulu di-restart di menit ke-5.
    for (let i = 0; i < 96; i += 1) { mock.timers.tick(5_000); await flush(); }
    assert.equal(created.length, 1, 'client yang masih hidup tidak dibuat ulang');
    assert.equal(entry.state.phase, 'syncing');

    // Halaman berhenti menjawab sama sekali: 5 menit kemudian baru dibuat ulang.
    pageState = 'hang';
    for (let i = 0; i < 70 && created.length === 1; i += 1) { mock.timers.tick(5_000); await flush(); }
    assert.equal(created.length, 2, 'halaman yang diam 5 menit dibuat ulang');
  } finally {
    mock.timers.reset();
  }
});
