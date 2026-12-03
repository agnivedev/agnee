'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const plan = require('../src/follow-up-plan.js');
const { decide, withSchedule, withManualGap, FollowUpScheduler } = require('../src/follow-up.js');

const TZ = 'Asia/Jakarta';
/** Jam lokal Jakarta (UTC+7) ke Date. */
const wib = (day, hour, minute = 0) => new Date(Date.UTC(2026, 10, day, hour - 7, minute));

const DAYS = [
  { slots: [{ hour: 10, mode: 'ai', goal: 'ingatkan' }, { hour: 19, mode: 'manual', text: 'Kak {nama}, {produk} masih ada ya' }] },
  { slots: [{ hour: 13, mode: 'ai', goal: 'testimoni' }] },
];

function row(extra = {}) {
  return withSchedule({
    chatId: 'c1@c.us', companyId: 'co', sequenceStartedAt: wib(10, 20), sentPerDay: [], sentTotal: 0,
    dayCaps: [1, 1, 1], minGapMinutes: 120, sendFromHour: 8, sendToHour: 21, timezone: TZ,
    schedule: DAYS, productName: 'Shinta Express', ...extra,
  });
}

test('normalizeDays: batas hari/slot, slot manual tanpa teks dibuang, urut jam', () => {
  const days = plan.normalizeDays([
    { slots: [{ hour: 19, mode: 'ai' }, { hour: 9, mode: 'ai', goal: 'bukan-tujuan' }, { mode: 'manual', text: '' }, { hour: 1 }] },
    ...Array.from({ length: 20 }, () => ({ slots: [] })),
  ]);
  assert.equal(days.length, plan.MAX_DAYS);
  assert.deepEqual(days[0].slots.map((s) => s.hour), [9, 19]);
  assert.equal(days[0].slots[0].goal, 'ingatkan');
  assert.deepEqual(plan.trimDays(days).length, 1);
});

test('tanpa jadwal: perilaku lama tetap (dayCaps)', () => {
  const r = withSchedule({ schedule: [], dayCaps: [1, 1] });
  assert.equal(r.schedule, null);
  assert.deepEqual(r.dayCaps, [1, 1]);
});

test('jadwal: hari dihitung dari tanggal kalender, H+1 jam 10', () => {
  const r = row();
  assert.deepEqual(r.dayCaps, [2, 1]);
  // Hari yang sama dengan pesan terakhir: belum.
  assert.equal(decide(r, wib(10, 21)).skip, 'not_yet');
  // Besok jam 09.59: belum jam slot.
  assert.equal(decide(r, wib(11, 9, 59)).skip, 'not_yet');
  const v = decide(r, wib(11, 10, 5));
  assert.equal(v.send, true);
  assert.equal(v.dayIndex, 0);
  assert.equal(v.slot.goal, 'ingatkan');
});

test('jadwal: slot kedua menunggu jamnya, lalu hari penuh, lalu habis', () => {
  const after1 = row({ sentPerDay: [1], lastSentAt: wib(11, 10) });
  assert.equal(decide(after1, wib(11, 15)).skip, 'not_yet');
  const v = decide(after1, wib(11, 19, 1));
  assert.equal(v.send, true);
  assert.equal(v.slot.mode, 'manual');
  assert.equal(v.attemptInDay, 2);
  const full = row({ sentPerDay: [2], lastSentAt: wib(11, 19) });
  assert.equal(decide(full, wib(11, 22)).skip, 'day_cap_reached');
  assert.equal(decide(full, wib(12, 13)).send, true);
  assert.equal(decide(full, wib(13, 13)).stop, 'exhausted');
});

test('jadwal: hari yang terlewat (customer diam lama) tidak menumpuk pesan', () => {
  // Rangkaian mulai tgl 10, tidak ada kiriman; tgl 12 = H+2, slot H+1 tidak dikejar.
  const v = decide(row(), wib(12, 14));
  assert.equal(v.dayIndex, 1);
  assert.equal(v.slot.goal, 'testimoni');
});

test('jadwal: jendela kirim dan jarak minimum tetap berlaku', () => {
  const late = row({ schedule: [{ slots: [{ hour: 22, mode: 'ai' }] }] });
  assert.equal(decide(late, wib(11, 22, 30)).skip, 'outside_send_window');
  const gap = row({ sentPerDay: [1], lastSentAt: wib(11, 18, 30) });
  assert.equal(decide(gap, wib(11, 19, 5)).skip, 'gap_not_elapsed');
});

test('jadwal: tahap funnel tetap bisa menghentikan dan menahan', () => {
  assert.equal(decide({ ...row(), plan: { stop: 'paid' } }, wib(11, 10)).stop, 'paid');
  assert.equal(decide({ ...row(), plan: { hold: true } }, wib(11, 10)).skip, 'waiting_department');
});

test('tombol manual mengabaikan jam slot, tidak mengabaikan plafon hari', () => {
  const r = withManualGap(row());
  const v = decide(r, wib(10, 21, 30));
  assert.equal(v.send, true);
  assert.equal(v.dayIndex, 0);
  assert.equal(decide(withManualGap(row({ sentPerDay: [2] })), wib(11, 11)).skip, 'day_cap_reached');
});

test('fillTemplate: nama dibersihkan, kosong jadi Kak', () => {
  assert.equal(plan.fillTemplate('Halo {nama}, {produk}', { nama: '~ Budi 🌸', produk: 'Nila' }), 'Halo Budi, Nila');
  assert.equal(plan.fillTemplate('Halo {nama}', { nama: '🌸' }), 'Halo Kak');
});

test('parseAiFill: bentuk persis sesuai permintaan meski model ngawur', () => {
  const days = plan.parseAiFill('bukan json', { dayCount: 3, perDay: 2 });
  assert.equal(days.length, 3);
  assert.ok(days.every((d) => d.slots.length === 2 && d.slots.every((s) => s.mode === 'ai')));
  assert.equal(days[2].slots[1].goal, 'penutup');
  const fromModel = plan.parseAiFill('```json {"days":[{"slots":[{"hour":3,"goal":"promo","text":"diskon dari playbook"}]}]}```', { dayCount: 1, perDay: 1 });
  assert.equal(fromModel[0].slots[0].hour, 8);
  assert.equal(fromModel[0].slots[0].goal, 'promo');
});

test('draft: slot manual dikirim tanpa model, slot AI membawa tujuannya ke prompt', async () => {
  const prompts = [];
  const database = {
    countFollowUpSends: async () => 0,
    listFollowUpSends: async () => [],
    getPlaybookDoc: async () => null,
    getContactNamesFor: async () => ({ 'c1@c.us': 'Sari' }),
    stopFollowUpSequence: async () => {},
  };
  const scheduler = new FollowUpScheduler({
    database, logger: {},
    deps: {
      isHumanHandled: async () => false,
      generate: async (_c, _ch, prompt) => { prompts.push(prompt); return 'Kak, ada cerita pelanggan lain nih.'; },
      sendMessage: async () => {},
    },
  });
  const manual = await scheduler.draft(row({ sentPerDay: [1], lastSentAt: wib(11, 10) }), wib(11, 19, 1));
  assert.equal(manual.ok, true);
  assert.equal(manual.text, 'Kak Sari, Shinta Express masih ada ya');
  assert.equal(prompts.length, 0);

  const ai = await scheduler.draft(row({ sentPerDay: [2], lastSentAt: wib(11, 19) }), wib(12, 13, 1));
  assert.equal(ai.ok, true);
  assert.match(prompts[0], /TUJUAN PESAN INI/);
  assert.match(prompts[0], /pengalaman atau hasil customer lain/);
});

test('nomor terputus: follow-up ditunda 30 menit tanpa menyusun pesan, rangkaian tidak dihentikan (audit 3 Des 2026)', async () => {
  const calls = { snooze: [], stop: 0, generate: 0, send: 0 };
  const scheduler = new FollowUpScheduler({
    database: {
      snoozeFollowUp: async (chatId, companyId, until) => { calls.snooze.push({ chatId, companyId, until }); },
      stopFollowUpSequence: async () => { calls.stop += 1; },
    },
    logger: {},
    deps: {
      notReady: async () => Object.assign(new Error('Nomor WhatsApp "Utama" sedang tidak tersambung.'), { statusCode: 409 }),
      isHumanHandled: async () => false,
      generate: async () => { calls.generate += 1; return 'x'; },
      sendMessage: async () => { calls.send += 1; },
    },
  });
  const now = new Date('2026-12-03T03:00:00Z');
  const result = await scheduler.processOne({ chatId: 'c1@c.us', companyId: 'co-1' }, now);
  assert.deepEqual(result, { skipped: 'wa_not_ready' });
  assert.equal(calls.generate, 0);
  assert.equal(calls.send, 0);
  assert.equal(calls.stop, 0);
  assert.equal(calls.snooze.length, 1);
  assert.equal(calls.snooze[0].until.getTime() - now.getTime(), 30 * 60_000);
});

test('chat yang belum boleh dikirim di-snooze supaya tidak menyumbat batch 25 baris (audit 4 Des 2026)', async () => {
  const snoozed = [];
  const scheduler = new FollowUpScheduler({
    database: {
      snoozeFollowUp: async (chatId, companyId, until) => { snoozed.push(until); },
      stopFollowUpSequence: async () => {},
    },
    logger: {},
    deps: { isHumanHandled: async () => false, generate: async () => 'x', sendMessage: async () => {} },
  });
  const base = {
    chatId: 'c1@c.us', companyId: 'co', sequenceStartedAt: wib(10, 9), sentTotal: 0,
    minGapMinutes: 60, sendFromHour: 8, sendToHour: 21, timezone: TZ, schedule: [],
  };
  // Di luar jam kirim (23.00 WIB).
  const night = wib(10, 23);
  const r1 = await scheduler.draft({ ...base, dayCaps: [2, 2], sentPerDay: [] }, night);
  assert.equal(r1.reason, 'outside_send_window');
  assert.equal(snoozed.at(-1).getTime() - night.getTime(), 30 * 60_000);
  // Plafon hari ini penuh.
  const noon = wib(10, 14);
  const r2 = await scheduler.draft({ ...base, dayCaps: [1, 1], sentPerDay: [1], lastSentAt: wib(10, 10) }, noon);
  assert.equal(r2.reason, 'day_cap_reached');
  assert.equal(snoozed.at(-1).getTime() - noon.getTime(), 60 * 60_000);
  assert.equal(snoozed.length, 2);
});
