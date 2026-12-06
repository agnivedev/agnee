'use strict';

/**
 * "Cari dulu" (P2 / F1) dari ujung ke ujung: model melempar ke tim atau menebak -> pencarian internal/web ->
 * regenerasi satu kali -> kontrak + penjaga. Simulator memakai jalur yang sama tanpa menulis apa pun.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./support/behavior-harness');

const HOURS = 3600_000;
const SEARCH_MARK = 'HASIL PENCARIAN';
const hasSearch = (opts) => String(opts?.systemPrompt || '').includes(SEARCH_MARK);
const JAM = 'Toko ESBEJE.\n\n## Jam buka\nSenin–Sabtu 08.00–17.00\n';

test('F0: balasan yang melempar ke tim dicatat sebagai deflect, teks tidak berubah', async (t) => {
  const { state, chat } = await harness(t, { script: async () => 'Baik kak, saya tanyakan ke tim dulu ya.' });
  const reply = await chat('jam buka toko?');
  assert.equal(state.behaviorEvents.filter((e) => e.kind === 'deflect').length, 1);
  assert.equal(state.behaviorEvents[0].customerText, 'jam buka toko?');
  assert.equal(state.behaviorEvents[0].replyText, reply, 'yang dicatat = yang benar-benar terkirim');
  assert.match(reply, /tim terkait/);
});

test('searchFirst: jam buka ada di playbook, model melempar ke tim -> dijawab dari pencarian', async (t) => {
  const { state, chat } = await harness(t, {
    behavior: { searchFirst: true }, playbook: JAM,
    script: async (_text, opts) => (hasSearch(opts) ? 'Buka Senin–Sabtu 08.00–17.00 kak.' : 'Baik kak, saya tanyakan ke tim dulu ya.'),
  });
  const reply = await chat('jam buka toko hari sabtu?');
  assert.match(reply, /08\.00–17\.00/);
  assert.equal(state.questions.length, 0, 'departemen tidak ditanya');
  assert.equal(state.prompts.filter(hasSearch).length, 1, 'regenerasi tepat sekali');
  const found = state.behaviorEvents.find((e) => e.kind === 'search_found');
  assert.ok(found);
  assert.deepEqual(found.detail.sources, ['playbook']);
});

test('searchFirst mati: perilaku lama persis, tanpa pencarian', async (t) => {
  const { state, chat } = await harness(t, {
    behavior: { searchFirst: false }, playbook: JAM,
    script: async (_text, opts) => (hasSearch(opts) ? 'Buka Senin–Sabtu 08.00–17.00 kak.' : 'Baik kak, saya tanyakan ke tim dulu ya.'),
  });
  const reply = await chat('jam buka toko hari sabtu?');
  assert.equal(state.prompts.filter(hasSearch).length, 0);
  assert.doesNotMatch(reply, /08\.00/);
  assert.equal(state.behaviorEvents.some((e) => e.kind.startsWith('search')), false);
});

test('jawaban departemen 2 jam lalu dipakai; model mengarang harga lain: angka dari pencarian lolos', async (t) => {
  const answered = [{ question: 'Customer menanyakan harga MU 480', customerText: 'harga MU 480', answer: 'MU 480 Rp 315.000 per sak', answeredAt: new Date(Date.now() - 2 * HOURS).toISOString() }];
  const { chat, state } = await harness(t, {
    behavior: { searchFirst: true }, playbook: 'Toko ESBEJE.', answered,
    script: async (_text, opts) => (hasSearch(opts) ? 'MU 480 Rp 315.000 per sak ya kak.' : 'MU 480 Rp 300.000 per sak ya kak.'),
  });
  const reply = await chat('harga MU 480 berapa?');
  assert.match(reply, /315\.000/);
  assert.doesNotMatch(reply, /300\.000/);
  assert.equal(state.questions.length, 0);
});

test('jawaban departemen harga 5 jam lalu basi: tidak dipakai, penjaga tetap bertanya ke Management', async (t) => {
  const answered = [{ question: 'Customer menanyakan harga MU 480', customerText: 'harga MU 480', answer: 'MU 480 Rp 315.000 per sak', answeredAt: new Date(Date.now() - 5 * HOURS).toISOString() }];
  const { chat, state } = await harness(t, {
    behavior: { searchFirst: true }, playbook: 'Toko ESBEJE.', answered,
    script: async () => 'MU 480 Rp 300.000 per sak ya kak.',
  });
  const reply = await chat('harga MU 480 berapa?');
  assert.doesNotMatch(reply, /315\.000|300\.000/);
  assert.equal(state.questions.length, 1);
  assert.equal(state.behaviorEvents.find((e) => e.kind === 'search_empty')?.kind, 'search_empty');
});

test('web umum: hasil web boleh menjelaskan, angka harga dari web ditahan', async (t) => {
  const serperBody = { organic: [{ title: 'Beda cat interior eksterior', snippet: 'Cat eksterior tahan cuaca, interior untuk dalam ruangan. Harga pasaran Rp 50.000.' }] };
  const mixed = await harness(t, {
    behavior: { searchFirst: true, webGeneral: true }, serperKey: 'k-test', serperBody, playbook: 'Toko ESBEJE.',
    script: async (_text, opts) => (hasSearch(opts)
      ? 'Cat interior untuk dalam ruangan, eksterior tahan cuaca. Harga pasaran sekitar Rp 50.000 kak.'
      : 'Baik kak, saya tanyakan ke tim dulu ya.'),
  });
  const reply = await mixed.chat('beda cat interior dan eksterior apa dan bedanya kenapa?');
  assert.match(reply, /eksterior tahan cuaca/);
  assert.doesNotMatch(reply, /50\.000/, 'harga dari web bukan sumber harga');
  assert.ok(mixed.state.behaviorEvents.some((e) => e.kind === 'search_found' && e.detail.sources.includes('web')));
});

test('web mati bila saklar webGeneral mati atau topik niaga', async (t) => {
  const serperBody = { organic: [{ title: 'x', snippet: 'y' }] };
  const off = await harness(t, {
    behavior: { searchFirst: true, webGeneral: false }, serperKey: 'k-test', serperBody, playbook: 'Toko ESBEJE.',
    script: async (_text, opts) => (hasSearch(opts) ? 'Dijawab dari web.' : 'Baik kak, saya tanyakan ke tim dulu ya.'),
  });
  assert.doesNotMatch(await off.chat('apa bedanya cat interior dan eksterior sih?'), /Dijawab dari web/);
  const commercial = await harness(t, {
    behavior: { searchFirst: true, webGeneral: true }, serperKey: 'k-test', serperBody, playbook: 'Toko ESBEJE.',
    script: async (_text, opts) => (hasSearch(opts) ? 'Dijawab dari web.' : 'Baik kak, saya tanyakan ke tim dulu ya.'),
  });
  assert.doesNotMatch(await commercial.chat('harga cat tembok eksterior berapa?'), /Dijawab dari web/);
});

test('regenerasi juga mengarang: penjaga tetap bertanya ke departemen, regenerasi hanya sekali', async (t) => {
  const { chat, state } = await harness(t, {
    behavior: { searchFirst: true }, playbook: 'Toko ESBEJE.\n\nMU 480 harga lihat daftar.',
    facts: [{ question: 'harga MU 480 berapa', answer: 'MU 480 ada di daftar harga', priority: 2 }],
    script: async (_text, opts) => (hasSearch(opts) ? 'MU 480 Rp 399.000 per sak kak.' : 'Baik kak, saya tanyakan ke tim dulu ya.'),
  });
  const reply = await chat('harga MU 480 berapa?');
  assert.doesNotMatch(reply, /399\.000/);
  assert.equal(state.questions.length, 1, 'ditanyakan ke Management');
  assert.equal(state.prompts.filter((p) => hasSearch(p) && p.text === 'harga MU 480 berapa?').length, 1, 'regenerasi hanya sekali (perbaikan kontrak tidak dihitung)');
});

test('model sudah ask_department: tidak ada pencarian', async (t) => {
  const { chat, state } = await harness(t, {
    behavior: { searchFirst: true }, playbook: JAM,
    script: async (_text, opts) => {
      const tool = (opts.tools || []).find((x) => (x.name || x.spec?.name) === 'ask_department');
      if (tool) await tool.run({ department: 'Management', question: 'Jam buka hari sabtu?' });
      return 'Baik kak, saya tanyakan ke tim dulu ya.';
    },
  });
  await chat('jam buka toko hari sabtu?');
  assert.equal(state.prompts.some((p) => hasSearch(p)), false);
  assert.equal(state.behaviorEvents.some((e) => e.kind.startsWith('search')), false);
});

test('simulator sejalur dengan balasan sungguhan dan tidak menulis jejak', async (t) => {
  const { simulate, state } = await harness(t, {
    behavior: { searchFirst: true }, playbook: JAM,
    script: async (_text, opts) => (hasSearch(opts) ? 'Buka Senin–Sabtu 08.00–17.00 kak.' : 'Baik kak, saya tanyakan ke tim dulu ya.'),
  });
  const res = await simulate('jam buka toko hari sabtu?');
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.match(body.reply, /08\.00–17\.00/);
  assert.deepEqual(body.search, { found: 1, sources: ['playbook'], regenerated: true });
  assert.equal(state.behaviorEvents.length, 0, 'dryRun: tanpa jejak');
  assert.equal(state.questions.length, 0);
});

test('penutup "ok makasih": tanpa pencarian dan tanpa jejak', async (t) => {
  const { chat, state } = await harness(t, {
    behavior: { searchFirst: true }, playbook: JAM,
    script: async () => 'Baik kak, saya teruskan ke tim ya.',
  });
  await chat('ok makasih');
  assert.equal(state.behaviorEvents.some((e) => e.kind.startsWith('search')), false);
});
