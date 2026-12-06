'use strict';

/**
 * Set skenario F1 lewat /v1/coach/simulate (simulator sejalur dengan generateAutoReply). Model dan web tiruan
 * berskrip; saklar F1 nyala kecuali disebut.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./support/behavior-harness');

const hasSearch = (opts) => String(opts?.systemPrompt || '').includes('HASIL PENCARIAN');
const ALL_ON = { searchFirst: true, webGeneral: true, promiseGuard: true };
const DEFLECT = 'Baik kak, saya tanyakan ke tim dulu ya.';
const run = async (h, message, transcript) => {
  const res = await h.simulate(message, transcript);
  assert.equal(res.statusCode, 200, res.body);
  return res.json();
};

test('1. jam buka ada di playbook, model melempar ke tim -> dijawab dari pencarian', async (t) => {
  const h = await harness(t, {
    behavior: ALL_ON, playbook: 'Toko ESBEJE.\n\n## Jam buka\nSenin–Sabtu 08.00–17.00\n',
    script: async (_x, opts) => (hasSearch(opts) ? 'Kami buka Senin–Sabtu 08.00–17.00 kak.' : DEFLECT),
  });
  const body = await run(h, 'toko buka jam berapa hari sabtu ya?');
  assert.match(body.reply, /08\.00–17\.00/);
  assert.equal(body.search.regenerated, true);
  assert.equal(body.departmentQuestions.length, 0);
});

test('2. harga barang tidak ada di mana pun -> tetap tanya Management (tanpa regresi)', async (t) => {
  const h = await harness(t, { behavior: ALL_ON, playbook: 'Toko ESBEJE.', script: async () => 'Besi 10 mm Rp 85.000 per batang ya kak.' });
  const body = await run(h, 'harga besi 10 mm berapa?');
  assert.doesNotMatch(body.reply, /85\.000/);
  assert.match(body.reply, /belum bisa memastikan/);
  assert.equal(body.uncertainty.action, 'ask_department');
  assert.equal(body.uncertainty.department, 'Management');
});

test('3. pengetahuan umum + web: dijawab tanpa angka harga', async (t) => {
  const h = await harness(t, {
    behavior: ALL_ON, playbook: 'Toko ESBEJE.', serperKey: 'k-test',
    serperBody: { organic: [{ title: 'Cat interior vs eksterior', snippet: 'Cat eksterior tahan hujan dan panas, interior untuk dalam ruangan. Sekitar Rp 120.000 per kaleng.' }] },
    script: async (_x, opts) => (hasSearch(opts)
      ? 'Cat eksterior tahan hujan dan panas, sedangkan interior untuk dalam ruangan. Kisaran Rp 120.000 per kaleng kak.'
      : DEFLECT),
  });
  const body = await run(h, 'apa perbedaan cat interior dan cat eksterior untuk rumah ya?');
  assert.match(body.reply, /eksterior tahan hujan/);
  assert.doesNotMatch(body.reply, /120\.000/);
  assert.ok(body.search.sources.includes('web'));
});

test('4. "Garansinya berapa lama?" tanpa sumber -> Management (penjaga janji)', async (t) => {
  const h = await harness(t, { behavior: ALL_ON, playbook: 'Toko ESBEJE.', script: async () => 'Produk ini bergaransi 1 tahun kak.' });
  const body = await run(h, 'garansinya berapa lama?');
  assert.doesNotMatch(body.reply, /1 tahun/);
  assert.equal(body.uncertainty.action, 'ask_department');
  assert.equal(body.uncertainty.department, 'Management');
  assert.equal(body.uncertainty.topic, 'kebijakan');
});

test('4b. garansi ada di playbook -> jawaban dipertahankan', async (t) => {
  const h = await harness(t, { behavior: ALL_ON, playbook: 'Toko ESBEJE. Garansi 1 tahun untuk mesin.', script: async () => 'Mesin bergaransi 1 tahun kak.' });
  const body = await run(h, 'ada garansi?');
  assert.match(body.reply, /1 tahun/);
  assert.equal(body.uncertainty, null);
});

test('4c. saklar penjaga janji mati -> perilaku lama (klaim lolos)', async (t) => {
  const h = await harness(t, { behavior: { ...ALL_ON, promiseGuard: false }, playbook: 'Toko ESBEJE.', script: async () => 'Produk ini bergaransi 1 tahun kak.' });
  const body = await run(h, 'garansinya berapa lama?');
  assert.match(body.reply, /1 tahun/);
});

test('5. customer menutup ("ok makasih") -> tanpa pencarian dan tanpa janji', async (t) => {
  const h = await harness(t, { behavior: ALL_ON, script: async () => 'Sama-sama kak, senang bisa membantu.' });
  const body = await run(h, 'ok makasih');
  assert.equal(body.search, null);
  assert.equal(body.uncertainty, null);
  assert.equal(h.state.behaviorEvents.length, 0);
});

test('6. semua saklar mati -> keluaran sama persis dengan baseline', async (t) => {
  const script = async () => 'Baik kak, saya tanyakan ke tim dulu ya.';
  const baseline = await harness(t, { script, playbook: 'Toko ESBEJE.\n\n## Jam buka\nSenin–Sabtu 08.00–17.00\n' });
  const off = await harness(t, { script, playbook: 'Toko ESBEJE.\n\n## Jam buka\nSenin–Sabtu 08.00–17.00\n', behavior: { searchFirst: false, webGeneral: false, promiseGuard: false, waitUpdates: null, humanSilenceMinutes: null } });
  for (const message of ['toko buka jam berapa hari sabtu ya?', 'harga besi 10 mm berapa?', 'garansinya berapa lama?']) {
    const a = await run(baseline, message);
    const b = await run(off, message);
    assert.equal(b.reply, a.reply, message);
    assert.equal(b.search, null);
  }
  assert.equal(baseline.state.prompts.some(hasSearch), false);
  assert.equal(off.state.prompts.some(hasSearch), false);
});

test('7. bahasa Inggris (Rosa): pertanyaan EN di playbook -> jawaban EN dari pencarian', async (t) => {
  const h = await harness(t, {
    behavior: ALL_ON, playbook: 'Bull Babe Capital.\n\n## Opening hours\nOpen Monday to Saturday 08:00-17:00 Manila time.\n',
    script: async (_x, opts) => (hasSearch(opts) ? "We're open Monday to Saturday, 08:00-17:00 Manila time." : "I'll check with our team and get back to you."),
  });
  const body = await run(h, 'what are your opening hours on saturday?');
  assert.match(body.reply, /Monday to Saturday/);
  assert.equal(body.search.regenerated, true);
});

test('8. tangga: customer sudah ditanya balik sekali -> naik ke Management, bukan tanya lagi', async (t) => {
  const transcript = [
    { role: 'customer', text: 'mau beli semen' },
    { role: 'agent', text: 'Boleh disebutkan nama barang lengkap dengan ukurannya?' },
  ];
  const script = async () => 'Semen itu Rp 300.000 per sak ya kak.';
  const off = await harness(t, { behavior: { ...ALL_ON, searchFirst: false }, playbook: 'Toko ESBEJE.', script });
  assert.equal((await run(off, 'yg ini', transcript)).uncertainty.action, 'ask_customer', 'tanpa tangga: tanya balik lagi');
  const on = await harness(t, { behavior: ALL_ON, playbook: 'Toko ESBEJE.', script });
  const body = await run(on, 'yg ini', transcript);
  assert.equal(body.uncertainty.action, 'ask_department');
  assert.equal(body.uncertainty.department, 'Management');
});
