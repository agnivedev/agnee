'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const stages = require('../src/follow-up-stage.js');
const plan = require('../src/follow-up-plan.js');
const { FollowUpScheduler, decide, withSchedule } = require('../src/follow-up.js');

/*
 * P3 follow-up general (7 Des 2026): kartu tahap dipilih dari fitur company,
 * brief tahap umum tidak khas toko bangunan, jadwal per tahap dengan urutan
 * (tahap, produk) -> (tahap, umum) -> baris lama -> bawaan tahap, dan company
 * tanpa jadwal tersimpan (Tradersmastermind) tidak berubah perilaku kirimnya.
 */

const HOUR = 3600_000;

// ── availableStages ─────────────────────────────────────────────────────────

test('availableStages: tanpa fitur apa pun hanya tahap umum', () => {
  assert.deepEqual(stages.availableStages({}), ['inquiry']);
  assert.deepEqual(stages.availableStages(), ['inquiry']);
  assert.deepEqual(stages.availableStages({ bankAccount: '   ', paymentLink: '' }), ['inquiry'], 'isian kosong bukan rekening');
});

test('availableStages: tiap sinyal menyalakan tahapnya, urutan tetap', () => {
  assert.deepEqual(stages.availableStages({ pricedCatalog: true }), ['inquiry', 'summary']);
  assert.deepEqual(stages.availableStages({ dealposConnected: true }), ['inquiry', 'summary']);
  assert.deepEqual(stages.availableStages({ recentSummary: true }), ['inquiry', 'summary']);
  assert.deepEqual(stages.availableStages({ aiOrders: true }), ['inquiry', 'proforma']);
  assert.deepEqual(stages.availableStages({ recentProforma: true }), ['inquiry', 'proforma']);
  assert.deepEqual(stages.availableStages({ paymentAccount: true }), ['inquiry', 'payment']);
  assert.deepEqual(stages.availableStages({ bankAccount: 'BCA 1234567890' }), ['inquiry', 'payment']);
  assert.deepEqual(stages.availableStages({ paymentLink: 'https://pay.example/x' }), ['inquiry', 'payment']);
  assert.deepEqual(
    stages.availableStages({ paymentAccount: true, aiOrders: true, pricedCatalog: true }),
    ['inquiry', 'summary', 'proforma', 'payment'],
  );
});

// ── Brief tahap umum ────────────────────────────────────────────────────────

test('brief tahap umum: tanpa frasa toko bangunan, menyebut hal terakhir + satu pertanyaan', () => {
  const resolved = stages.resolveStage({
    inbound: [{ body: 'Kak mau tanya soal membership Bull Babe', messageType: 'chat', at: new Date(Date.now() - 5 * HOUR) }],
    outbound: [{ body: 'Halo Kak, membership kami ada 2 pilihan...', at: new Date(Date.now() - 4 * HOUR) }],
  }, { anchor: new Date(Date.now() - 4 * HOUR) });
  assert.equal(resolved.stage, 'inquiry');
  for (const step of [1, 2]) {
    const brief = stages.stageBrief(resolved, { step, totalSteps: 2 });
    assert.match(brief, /customer berhenti membalas/);
    assert.match(brief, /terakhir dibahas/);
    assert.match(brief, /playbook/);
    for (const banned of [/jumlah/i, /lokasi kirim/i, /stok/i, /ukuran/i, /waktu kirim/i, /barang/i, /rincian pesanan/i]) {
      assert.doesNotMatch(brief, banned, `langkah ${step} memuat ${banned}`);
    }
  }
  assert.match(stages.stageBrief(resolved, { step: 1 }), /SATU pertanyaan lanjutan/);
});

test('brief tahap lain tetap sama (rincian masih menyebut grand total)', () => {
  const brief = stages.stageBrief({ stage: 'summary', offsetsHours: [3, 24, 48], data: { grandTotal: 'Rp 950.000' } }, { step: 1 });
  assert.match(brief, /grand totalnya persis/);
});

// ── Jadwal per tahap ────────────────────────────────────────────────────────

const slot = (hour, extra = {}) => ({ hour, minute: 0, mode: 'ai', goal: 'ingatkan', text: '', ...extra });

test('pickSchedule: (tahap, produk) -> (tahap, umum) -> baris lama produk -> baris lama umum -> null', () => {
  const A = [{ slots: [slot(9)] }];
  const B = [{ slots: [slot(10)] }];
  const C = [{ slots: [slot(11)] }];
  const D = [{ slots: [slot(12)] }];
  const plans = [
    { stage: null, productId: null, days: D },
    { stage: null, productId: 'p1', days: C },
    { stage: 'inquiry', productId: null, days: B },
    { stage: 'inquiry', productId: 'p1', days: A },
    { stage: 'payment', productId: null, days: [] }, // kosong = tidak ada
  ];
  assert.equal(plan.pickSchedule(plans, { stage: 'inquiry', productId: 'p1' }), A);
  assert.equal(plan.pickSchedule(plans, { stage: 'inquiry', productId: null }), B);
  assert.equal(plan.pickSchedule(plans, { stage: 'inquiry', productId: 'p2' }), B, 'produk lain tidak dipakai');
  assert.equal(plan.pickSchedule(plans, { stage: 'payment', productId: 'p1' }), C);
  assert.equal(plan.pickSchedule(plans, { stage: 'payment', productId: null }), D);
  assert.equal(plan.pickSchedule(plans.slice(2), { stage: 'payment', productId: 'p1' }), null, 'tanpa jadwal = bawaan tahap');
  assert.equal(plan.pickSchedule([], { stage: 'inquiry' }), null);
  assert.equal(plan.pickSchedule(undefined, { stage: 'inquiry' }), null);
});

test('normalizeStageDays: maks 3 pesan, satu per hari, jam 08-20', () => {
  assert.match(plan.normalizeStageDays([{ slots: [slot(9)] }, { slots: [slot(9)] }, { slots: [slot(9)] }, { slots: [slot(9)] }]).error, /3 pesan/);
  assert.match(plan.normalizeStageDays([{ slots: [slot(9), slot(15)] }]).error, /satu pesan per hari/);
  const ok = plan.normalizeStageDays([{ slots: [slot(6)] }, { slots: [] }, { slots: [{ ...slot(23), minute: 30 }] }, { slots: [] }]);
  assert.equal(ok.error, undefined);
  assert.equal(ok.days.length, 3, 'hari kosong di ujung dibuang, di tengah dipertahankan');
  assert.deepEqual(ok.days.map((d) => d.slots.map((s) => `${s.hour}:${s.minute}`)), [['8:0'], [], ['20:0']]);
});

// ── Penjadwal ───────────────────────────────────────────────────────────────

const START = new Date('2026-12-01T03:00:00Z'); // Selasa 10.00 WIB
const at = (hours) => new Date(START.getTime() + hours * HOUR);
const inquiryFacts = () => ({
  inbound: [{ body: 'Kak mau tanya soal membership', messageType: 'chat', at: at(-1) }],
  outbound: [{ body: 'Halo Kak, membership kami ada 2 pilihan.', at: START }],
  proforma: null, invoice: null, proof: null, pendingQuestion: null,
  paymentMarkers: { accountNumbers: ['1234567890'], paymentLink: '' },
});
const paymentFacts = () => ({
  ...inquiryFacts(),
  outbound: [{ body: 'Silakan transfer ke BCA 1234567890 a.n. Toko', at: START }],
});

function fakeDb(facts, extra = {}) {
  const calls = { facts: 0, stopped: [], snoozed: 0 };
  return {
    calls,
    async getFollowUpFunnelFacts() { calls.facts += 1; return facts(); },
    async stopFollowUpSequence(chatId, companyId, reason) { calls.stopped.push(reason); return true; },
    async snoozeFollowUp() { calls.snoozed += 1; },
    async listFollowUpSends() { return []; },
    async countFollowUpSends() { return 0; },
    async getPlaybookDocForChat() { return null; },
    async listOutboundRepliesForChat() { return facts().outbound; },
    async getCompanyConfig() { return {}; },
    async getContactNamesFor() { return { '628111@c.us': 'Budi' }; },
    ...extra,
  };
}

/** Baris seperti yang dikirim listDueFollowUps untuk Tradersmastermind: setelan bawaan, tanpa jadwal tersimpan. */
const tmRow = (over = {}) => ({
  companyId: 'tm', chatId: '628111@c.us', sequenceStartedAt: START.toISOString(), lastSentAt: null,
  sentTotal: 0, sentPerDay: [], dayCaps: [1, 1, 1], minGapMinutes: 120, sendFromHour: 8, sendToHour: 21,
  stages: {}, timezone: 'Asia/Jakarta', productName: null, ...over,
});

/**
 * Jalur lama apa adanya (sebelum P3): cek murah tanpa tahap, lalu tahap.
 * Disalin dari evaluate() di b09f8de sebagai pembanding.
 */
async function legacyEvaluate(scheduler, row, now) {
  row = withSchedule(row);
  const pre = decide(row, now);
  if (!pre.send && pre.stop !== 'exhausted') return { verdict: pre, plan: null };
  const p = await scheduler.loadPlan(row, now);
  if (!p) return { verdict: pre, plan: null };
  return { verdict: decide({ ...row, plan: p }, now), plan: p };
}

test('TM tanpa jadwal tersimpan: keputusan kirim per jam selama 4 hari sama persis dengan jalur lama', async () => {
  const states = [
    {},
    { sentTotal: 1, sentPerDay: [1], lastSentAt: at(6).toISOString() },
    { sentTotal: 2, sentPerDay: [1, 0, 1], lastSentAt: at(48).toISOString() },
  ];
  for (const facts of [inquiryFacts, paymentFacts]) {
    const scheduler = new FollowUpScheduler({ database: fakeDb(facts), deps: {} });
    for (const st of states) {
      for (let h = 0; h <= 96; h += 1) {
        const now = at(h);
        const expected = await legacyEvaluate(scheduler, tmRow(st), now);
        for (const variant of [tmRow(st), tmRow({ ...st, schedulePlans: [] }), tmRow({ ...st, schedule: null, schedulePlans: [] })]) {
          const got = await scheduler.evaluate(variant, now);
          assert.deepEqual(got.verdict, expected.verdict, `jam ${h}, state ${JSON.stringify(st)}`);
          assert.deepEqual(got.plan?.stage, expected.plan?.stage);
        }
      }
    }
  }
});

test('TM tanpa jadwal tersimpan: rangkaian tahap umum tetap 2 pesan di jam ~6 dan ~48', async () => {
  const scheduler = new FollowUpScheduler({ database: fakeDb(inquiryFacts), deps: {} });
  const row = tmRow({ schedulePlans: [] });
  assert.equal((await scheduler.evaluate(row, at(5))).verdict.skip, 'not_yet');
  assert.equal((await scheduler.evaluate(row, at(6.1))).verdict.send, true);
  const after1 = { ...row, sentTotal: 1, sentPerDay: [1], lastSentAt: at(6.1).toISOString() };
  assert.equal((await scheduler.evaluate(after1, at(30))).verdict.skip, 'not_yet');
  const second = (await scheduler.evaluate(after1, at(48.5))).verdict;
  assert.equal(second.send, true);
  assert.equal(second.step, 2);
  const after2 = { ...after1, sentTotal: 2, sentPerDay: [1, 0, 1], lastSentAt: at(48.5).toISOString() };
  assert.equal((await scheduler.evaluate(after2, at(72))).verdict.stop, 'exhausted');
});

test('TM tanpa jadwal: di luar jam kirim tahap tidak dibaca (cek murah dulu, jalur lama)', async () => {
  const db = fakeDb(inquiryFacts);
  const scheduler = new FollowUpScheduler({ database: db, deps: {} });
  // 23.00 WIB: di luar 08-21.
  const { verdict } = await scheduler.evaluate(tmRow({ schedulePlans: [] }), at(13));
  assert.equal(verdict.skip, 'outside_send_window');
  assert.equal(db.calls.facts, 0);
});

test('jadwal tahap tersimpan: tahap dibaca dulu, jadwal tahap itu yang dipakai', async () => {
  const inquiryPlan = [{ slots: [] }, { slots: [slot(10, { mode: 'manual', text: 'Halo {nama}, ada yang bisa dibantu soal membershipnya?' })] }];
  const schedulePlans = [{ stage: 'inquiry', productId: null, days: inquiryPlan }];
  const db = fakeDb(inquiryFacts);
  const generated = [];
  const scheduler = new FollowUpScheduler({
    database: db,
    deps: { isHumanHandled: async () => false, generate: async (c, ch, prompt) => { generated.push(prompt); return 'x'; } },
  });
  const row = tmRow({ companyId: 'bullbabe', schedulePlans });
  // H+1 11.00: hari kosong di jadwal tahap.
  const h1 = await scheduler.evaluate(row, at(25));
  assert.equal(h1.plan.stage, 'inquiry');
  assert.equal(h1.verdict.send, false);
  assert.deepEqual(h1.row.dayCaps, [0, 1], 'plafon dari jadwal tahap');
  // H+2 09.00: belum jamnya.
  assert.equal((await scheduler.evaluate(row, at(47))).verdict.skip, 'not_yet');
  // H+2 11.00: pesan tulis-sendiri terkirim apa adanya, tanpa model.
  const drafted = await scheduler.draft(row, at(49));
  assert.equal(drafted.ok, true, JSON.stringify(drafted));
  assert.equal(drafted.text, 'Halo Budi, ada yang bisa dibantu soal membershipnya?');
  assert.equal(drafted.dayCap, 1);
  assert.equal(generated.length, 0);
  // Sesudah pesan terakhir jadwal: habis.
  const done = { ...row, sentTotal: 1, sentPerDay: [0, 1], lastSentAt: at(49).toISOString() };
  assert.equal((await scheduler.evaluate(done, at(73))).verdict.stop, 'exhausted');
});

test('jadwal tahap tersimpan: tahap tanpa jadwal sendiri memakai jadwal bawaan tahap', async () => {
  const schedulePlans = [{ stage: 'inquiry', productId: null, days: [{ slots: [slot(10)] }] }];
  const scheduler = new FollowUpScheduler({ database: fakeDb(paymentFacts), deps: {} });
  const row = tmRow({ schedulePlans });
  const early = await scheduler.evaluate(row, at(2));
  assert.equal(early.plan.stage, 'payment');
  assert.equal(early.row.schedule, null);
  assert.equal(early.verdict.skip, 'not_yet');
  const due = await scheduler.evaluate(row, at(3.5));
  assert.equal(due.verdict.send, true);
  assert.equal(due.verdict.totalSteps, 3, 'jadwal bawaan pembayaran: 3 pesan');
});

test('jadwal tahap tersimpan: customer menolak tetap menghentikan rangkaian', async () => {
  const facts = () => ({ ...inquiryFacts(), inbound: [{ body: 'gak jadi kak', messageType: 'chat', at: at(0.5) }] });
  const schedulePlans = [{ stage: 'inquiry', productId: null, days: [{ slots: [slot(10)] }] }];
  const scheduler = new FollowUpScheduler({ database: fakeDb(facts), deps: {} });
  assert.equal((await scheduler.evaluate(tmRow({ schedulePlans }), at(25))).verdict.stop, 'declined');
});
