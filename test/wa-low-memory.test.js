'use strict';

// Nomor kedua yang "off terus" (XL 4 Des): Chromium-nya kena OOM di LXC 2 GB.
const { test, mock } = require('node:test');
const assert = require('node:assert');
const { readHeadroom, hasRoomForChromium, MB } = require('../src/memory-gate.js');
const { WhatsappManager, chromiumArgs } = require('../src/whatsapp-manager.js');
const { createWaErrorRecovery } = require('../src/wa-error-recovery.js');

const silentLog = { info() {}, warn() {}, error() {}, debug() {} };

async function flush(times = 30) {
  for (let i = 0; i < times; i += 1) await Promise.resolve();
}

function fakeFs(files) {
  return (file) => {
    if (!(file in files)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    return files[file];
  };
}

test('sisa memori = yang terkecil dari cgroup LXC, cgroup container, dan /proc/meminfo', () => {
  const readFile = fakeFs({
    // LXC 2 GB, terpakai 1,9 GB, page cache 50 MB.
    '/host-cgroup/memory.max': '2147483648\n',
    '/host-cgroup/memory.current': String(1900 * MB),
    '/host-cgroup/memory.stat': `anon 1\ninactive_file ${50 * MB}\nactive_file 9\n`,
    // Container 2,5 GB: kelihatan lega padahal LXC hampir penuh.
    '/sys/fs/cgroup/memory.max': '2684354560',
    '/sys/fs/cgroup/memory.current': String(1500 * MB),
    '/proc/meminfo': 'MemTotal: 4000000 kB\nMemAvailable:  2000000 kB\n',
  });
  const headroom = readHeadroom({ dirs: ['/host-cgroup', '/sys/fs/cgroup'], readFile });
  assert.equal(headroom.source, '/host-cgroup');
  assert.equal(headroom.availableBytes, 2048 * MB - 1900 * MB + 50 * MB);
  assert.equal(hasRoomForChromium(headroom, 350 * MB), false);
  assert.equal(hasRoomForChromium(headroom, 100 * MB), true);
});

test('memory.max "max" dan file yang tidak ada diabaikan; tak terukur dianggap cukup', () => {
  const unlimited = readHeadroom({
    dirs: ['/a'],
    readFile: fakeFs({ '/a/memory.max': 'max\n', '/a/memory.current': '123' }),
  });
  assert.deepEqual(unlimited, { availableBytes: null, source: null });
  assert.equal(hasRoomForChromium(unlimited), true);
  const meminfoOnly = readHeadroom({ dirs: ['/none'], readFile: fakeFs({ '/proc/meminfo': 'MemAvailable: 1024 kB\n' }) });
  assert.deepEqual(meminfoOnly, { availableBytes: 1024 * 1024, source: '/proc/meminfo' });
});

test('chromiumArgs: flag hemat memori bawaan, bisa dimatikan lewat WA_CHROMIUM_LEAN=0', () => {
  const lean = chromiumArgs({});
  assert.ok(lean.includes('--renderer-process-limit=2'));
  assert.ok(lean.includes('--blink-settings=imagesEnabled=false'));
  assert.ok(lean.includes('--no-sandbox'));
  const base = chromiumArgs({ WA_CHROMIUM_LEAN: '0' });
  assert.ok(!base.includes('--renderer-process-limit=2'));
  assert.ok(base.includes('--no-sandbox'));
});

/** Manager dengan client palsu yang halamannya bisa "crash" dari tes. */
async function startCrashable({ memoryShort = false } = {}) {
  let short = memoryShort;
  const manager = new WhatsappManager({ memoryProbe: () => ({ availableBytes: short ? 10 * MB : 4000 * MB, source: 'test' }) });
  const pages = [];
  const statuses = [];
  const events = [];
  manager.broadcast = (_companyId, type, payload) => events.push({ type, payload });
  manager._createClient = (connectionId) => {
    const entry = manager._getEntry(connectionId);
    const handlers = {};
    const page = {
      evaluate: async (fn) => (fn?.name === 'deafProbeInPage'
        ? { helper: true, binding: true, addListeners: 1, changeListeners: 1 }
        : true),
      on(name, fn) { handlers[name] = fn; },
      once(name, fn) { handlers[name] = fn; },
      crash: () => handlers.error?.(new Error('Page crashed!')),
    };
    const client = {
      initialize: async () => {},
      destroy: async () => {},
      getState: async () => 'CONNECTED',
      info: { wid: { _serialized: '6287700000000@c.us' } },
      pupPage: page,
      pupBrowser: { once() {} },
    };
    entry.client = client;
    pages.push(page);
    return client;
  };
  await manager.startFor('xl', { companyId: 'bb', clientId: 'agnee-bb-2', sessionPath: '/tmp/wa' }, {
    log: silentLog,
    onStatusUpdate: async (_c, status) => { statuses.push(status); },
  });
  const entry = manager._getEntry('xl');
  return { manager, entry, pages, statuses, events, setShort: (v) => { short = v; } };
}

async function runWatchdog(ms) {
  for (let elapsed = 0; elapsed < ms; elapsed += 5_000) {
    mock.timers.tick(5_000);
    await flush();
  }
}

test('crash saat memori tipis: nomor menunggu memori, tidak di-restart', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const { manager, entry, pages, statuses, events, setShort } = await startCrashable();
    entry.state.phase = 'syncing';
    await runWatchdog(20_000); // tick pertama memasang penangkap crash
    setShort(true);
    pages[0].crash();
    await flush();
    assert.equal(pages.length, 1, 'tidak ada Chromium baru');
    assert.equal(entry.state.phase, 'error');
    assert.equal(manager.publicState('xl').lowMemory, true);
    assert.deepEqual(statuses, ['error']);
    const last = events.filter((e) => e.type === 'whatsapp_phase').at(-1);
    assert.equal(last.payload.lowMemory, true);
  } finally {
    mock.timers.reset();
  }
});

test('crash kedua dalam 10 menit dianggap OOM walau memori terlihat lega (XL: 4 crash dalam 6 menit)', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const { entry, pages } = await startCrashable();
    entry.state.phase = 'syncing';
    await runWatchdog(20_000);
    pages[0].crash();
    await runWatchdog(20_000);
    assert.equal(pages.length, 2, 'crash pertama: restart sekali seperti biasa');
    entry.state.phase = 'syncing';
    await runWatchdog(20_000);
    pages[1].crash();
    await flush();
    assert.equal(pages.length, 2, 'crash kedua: berhenti, bukan crash-loop');
    assert.equal(entry.state.phase, 'error');
    assert.equal(entry.state.lowMemory, true);
  } finally {
    mock.timers.reset();
  }
});

test('pemulih nomor error menunggu memori tanpa menghabiskan jatah percobaan', async () => {
  let hasMemory = false;
  const restarted = [];
  const recovery = createWaErrorRecovery({
    listConnections: async () => [{ id: 'xl', companyId: 'bb', status: 'error' }],
    getPhase: () => 'error',
    restart: async (conn) => { restarted.push(conn.id); },
    hasMemory: () => hasMemory,
    now: () => 1_000_000,
  });
  assert.deepEqual(await recovery.tick(), { skipped: 'low_memory' });
  assert.deepEqual(await recovery.tick(), { skipped: 'low_memory' });
  hasMemory = true;
  const r = await recovery.tick();
  assert.deepEqual(restarted, ['xl']);
  assert.equal(r.attempt, 1, 'percobaan pertama, bukan ketiga');
});

test('WA_CHROMIUM_IMAGES=1: gambar dimuat lagi (kirim foto lewat WhatsApp Web butuh itu), flag hemat lain tetap', () => {
  const { chromiumPhotosEnabled } = require('../src/whatsapp-manager.js');
  assert.ok(chromiumArgs({}).includes('--blink-settings=imagesEnabled=false'));
  assert.equal(chromiumPhotosEnabled({}), false);
  const withImages = chromiumArgs({ WA_CHROMIUM_IMAGES: '1' });
  assert.ok(!withImages.some((a) => /imagesEnabled/.test(a)));
  assert.ok(withImages.includes('--renderer-process-limit=2'));
  assert.equal(chromiumPhotosEnabled({ WA_CHROMIUM_IMAGES: '1' }), true);
  assert.equal(chromiumPhotosEnabled({ WA_CHROMIUM_LEAN: '0' }), true);
});
