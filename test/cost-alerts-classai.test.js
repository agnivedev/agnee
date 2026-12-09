'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { CostAlertMonitor, buildFallbackBalanceMessage, DEFAULT_LOW_FALLBACK_CREDITS } = require('../src/cost-alerts');

/* Saldo cadangan Classai (dipakai saat saldo OpenRouter habis) dipantau terpisah. */

function harness({ credits, fail = false, start = 0 } = {}) {
  let clock = start;
  const sent = [];
  let reads = 0;
  const state = { credits };
  const monitor = new CostAlertMonitor({
    database: { listCostAlertCandidates: async () => [], clearCostAlerts: async () => {} },
    channels: [{ name: 'wa', configured: true, send: async (m) => { sent.push(m); } }],
    logger: { warn() {}, info() {} },
    rate: 16500,
    thresholds: { personal: 1, company: 1 },
    fetchFallbackBalance: async () => { reads += 1; if (fail) throw new Error('HTTP 500'); return { credits: state.credits }; },
    now: () => clock,
  });
  return { monitor, sent, state, reads: () => reads, tick: (ms) => { clock += ms; } };
}

test('saldo Classai di bawah ambang: satu alert berisi sisa kredit, rupiah, dan link isi saldo; tidak diulang sebelum 6 jam', async () => {
  const h = harness({ credits: 8_979_011 });
  const r = await h.monitor.checkFallbackBalance();
  assert.equal(r.low, true);
  assert.equal(r.sent, true);
  assert.equal(h.sent.length, 1);
  assert.match(h.sent[0].subject, /Classai.*menipis/);
  assert.match(h.sent[0].text, /9,0 jt kredit/);
  assert.match(h.sent[0].text, /Rp\s?1\.347/);
  assert.match(h.sent[0].text, /router\.classai\.id\/dashboard\/billing/);
  h.tick(60 * 60 * 1000);
  assert.equal((await h.monitor.checkFallbackBalance()).reason, 'cooldown');
  h.tick(6 * 60 * 60 * 1000);
  await h.monitor.checkFallbackBalance();
  assert.equal(h.sent.length, 2, 'diingatkan lagi setelah 6 jam selama masih rendah');
});

test('saldo cukup: tidak ada alert; isi ulang lalu turun lagi dikabari lagi', async () => {
  const h = harness({ credits: 50_000_000 });
  await h.monitor.checkFallbackBalance();
  assert.equal(h.sent.length, 1);
  h.state.credits = 1_000_000_000;
  assert.equal((await h.monitor.checkFallbackBalance()).low, false);
  h.state.credits = 10_000_000;
  await h.monitor.checkFallbackBalance();
  assert.equal(h.sent.length, 2);
  assert.ok(DEFAULT_LOW_FALLBACK_CREDITS === 100_000_000);
});

test('saat cadangan dipakai: dibaca paling sering tiap 5 menit dan pesannya menyebut sedang dipakai', async () => {
  const h = harness({ credits: 0 });
  await h.monitor.checkFallbackBalance({ inUse: true });
  assert.match(h.sent[0].subject, /HABIS/);
  assert.match(h.sent[0].text, /SEDANG DIPAKAI/);
  assert.equal((await h.monitor.checkFallbackBalance({ inUse: true })).skipped, 'recent');
  assert.equal(h.reads(), 1);
  h.tick(5 * 60 * 1000);
  await h.monitor.checkFallbackBalance({ inUse: true });
  assert.equal(h.reads(), 2);
});

test('tidak terbaca 3 kali beruntun jadi alert; putaran per jam ikut memeriksa Classai', async () => {
  const h = harness({ fail: true });
  await h.monitor.check();
  await h.monitor.check();
  assert.equal(h.sent.length, 0);
  await h.monitor.check();
  assert.equal(h.sent.length, 1);
  assert.match(h.sent[0].subject, /tidak terbaca/);
});

test('tanpa key Classai: pemantau dilewati', async () => {
  const monitor = new CostAlertMonitor({ database: {}, channels: [], logger: {}, rate: 1, thresholds: {} });
  assert.deepEqual(await monitor.checkFallbackBalance(), { skipped: 'no_fetcher' });
});

test('pesan WhatsApp ringkas dan memakai kredit', () => {
  const m = buildFallbackBalanceMessage({ credits: 1_500_000_000, thresholdCredits: 100_000_000 });
  assert.match(m.whatsapp, /^\*Agnee: saldo cadangan ai \(classai\) menipis\*/);
  assert.match(m.whatsapp, /1,50 miliar kredit/);
});
