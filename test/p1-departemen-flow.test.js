'use strict';

/**
 * P1 departemen (audit grup ESBEJE 18 Nov) dari ujung ke ujung: jalur WhatsApp
 * (handleInboundMessage -> generateAutoReply) dan simulator (/v1/coach/simulate)
 * harus mengirim teks yang sama. Model di-stub.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildApp } = require('../src/server');

const CHAT = '628111222333@c.us';
const OWNER = {
  id: '11111111-1111-4111-8111-111111111111', userId: '11111111-1111-4111-8111-111111111111', companyId: 'co-1',
  email: 'sup@toko.test', role: 'owner', status: 'active', displayName: 'Sup', isPlatformAdmin: false,
};
const MGMT = { id: 'dept-m', name: 'Management', description: 'stok, harga di luar daftar', members: [{ userId: 'u1' }], whatsappGroupId: '120363@g.us' };

// ESBEJE 12 Nov 17.21: catatan untuk staf di balasan ke customer.
const LEAK = 'Keramik Milan 25x40 juga tidak ketemu di daftar kami.\nSaya sudah menanyakan ke Management soal harga dan isi per dus yang berlaku. Sebelum jawabannya masuk, jangan kirim angka itu ke customer sebagai harga final.';

async function harness(t, { reply, openQuestions = [], templateRecently = false, recent = [], onTools = null, guardMode = 'off' }) {
  const state = { prompts: [], sent: [], handoffs: 0, appended: [], toolOut: [] };
  const known = {
    enabled: true, connected: true,
    async connect() {}, async close() {},
    status() { return { driver: 'postgresql', connected: true }; },
    async ping() { return { driver: 'postgresql', connected: true, enabled: true }; },
    async authenticateUser(email, password) { return email === OWNER.email && password === 'password-123' ? OWNER : null; },
    async getActiveSessionUser(userId) { return userId === OWNER.id ? OWNER : null; },
    async setPresence() {},
    async getAiSettings() { return { enabled: true, modelChain: [], identity: 'team_member' }; },
    async getCompanyConfig() { return { planStatus: 'active', status: 'active', knowledgeClient: 'bzone', aiMessageLimit: 0, aiMessageCount: 0, timezone: 'Asia/Jakarta' }; },
    async getReplyDelaySettings() { return { replyDelayEnabled: false }; },
    async incrementAiMessageCount() { return { exceeded: false }; },
    async getHandoffNotifyNumbers() { return []; },
    async listTeamMembers() { return [OWNER]; },
    async listRecentChatTexts() { return recent; },
    async hasRecentInboundOfType() { return templateRecently; },
    async listDepartments() { return [MGMT]; },
    async listDepartmentQuestions(companyId, { status } = {}) { return status === 'open' ? openQuestions : []; },
    async recordSimulationRun() { return { id: 'run-1' }; },
    async getUncertaintyGuard() { return guardMode; },
    async appendDepartmentQuestionFollowup(id, companyId, addition) { state.appended.push({ id, addition }); return { id, question: addition }; },
  };
  const database = new Proxy(known, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === 'then') return undefined;
      return async () => (String(prop).startsWith('list') ? [] : null);
    },
  });
  const llmService = {
    enabled: true, model: 'tiruan',
    async generateReply(text, options = {}) {
      state.prompts.push(text);
      if (onTools && options.tools?.length) state.toolOut.push(await onTools(options.tools));
      return { text: reply, model: 'tiruan', usage: {} };
    },
    async generateJson() { return null; },
  };
  const server = await buildApp({ logger: false, startupEnabled: false, demoMode: true, database, llmService, llmEnabled: true, openrouterApiKey: 'k', sessionSecret: 'p1-departemen' });
  t.after(() => server.close());
  const send = async (body, type = 'chat') => {
    await server.handleInboundMessage('co-1', {
      from: CHAT, body, type, timestamp: 1, id: { _serialized: `m-${body}-${type}` },
      async reply(text) { state.sent.push(text); },
    }, { connectionId: '33333333-3333-4333-8333-333333333333' });
  };
  const simulate = async (customerMessage, extra = {}) => {
    const login = await server.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: OWNER.email, password: 'password-123' } });
    const cookie = login.headers['set-cookie'].split(';')[0];
    const res = await server.inject({ method: 'POST', url: '/v1/coach/simulate', headers: { cookie }, payload: { mode: 'ai', grade: false, customerMessage, ...extra } });
    return { status: res.statusCode, body: JSON.parse(res.body) };
  };
  return { state, send, simulate };
}

test('temuan 3: catatan untuk staf tidak sampai ke customer (WhatsApp dan simulator sama)', async (t) => {
  const { state, send, simulate } = await harness(t, { reply: LEAK });
  await send('Keramik motif kayu Milan 25x40 ada?');
  assert.equal(state.sent.length, 1);
  assert.equal(state.sent[0], 'Keramik Milan 25x40 juga tidak ketemu di daftar kami.');
  const sim = await simulate('Keramik motif kayu Milan 25x40 ada?');
  assert.equal(sim.status, 200);
  assert.equal(sim.body.reply, state.sent[0]);
});

test('temuan 3: balasan yang seluruhnya catatan staf tidak terkirim', async (t) => {
  const { state, send } = await harness(t, { reply: 'Customer minta diskon. Mohon Management putuskan sebelum dijawab ke customer.' });
  await send('bisa kurang ga kak?');
  assert.deepEqual(state.sent, []);
});

test('temuan 5: tawaran "kebutuhan lain" dibuang selama pertanyaan departemen terbuka', async (t) => {
  const open = [{ id: 'q1', chatId: CHAT, departmentId: MGMT.id, question: 'Stok keramik PLATINUM Kennedy Grey 30x60?', customerText: 'Ada gk' }];
  const { state, send } = await harness(t, { reply: 'Baik kak. Ada kebutuhan lain yang bisa saya bantu?', openQuestions: open });
  await send('Ok');
  assert.equal(state.sent.length, 1);
  assert.doesNotMatch(state.sent[0], /kebutuhan lain/);
});

test('temuan 5: perkenalan tidak diulang ke customer yang sudah dibalas sebelumnya', async (t) => {
  const recent = [{ fromMe: false, body: 'minta katalog keramik 40x40' }, { fromMe: true, body: 'Baik kak, ini pilihannya.' }];
  const { state, send } = await harness(t, { reply: 'Halo kak, saya Agnes dari ESBEJE.\n\nUntuk keramik 40x40 pilihannya ada Accura Artic White dan Accura Dcanton Grey.', recent });
  await send('yg kemarin aku minta katalog keramik 40x40 ada gak ya?');
  assert.equal(state.sent.length, 1);
  assert.doesNotMatch(state.sent[0], /saya Agnes dari ESBEJE/);
});

// ESBEJE 16 Nov 22.33: notification_template dan pesan customer di detik yang sama; customer dibisukan 13 jam.
test('temuan 1 (regresi 462a6c5): customer PMI sesudah template silent tetap dijawab', async (t) => {
  const { state, send } = await harness(t, { templateRecently: true, reply: 'Bisa kak, pasir dijual eceran.' });
  await send('Pesan 20 kg pasir, 7 kg semen dan 10 kg kerikil / batu korel bisa min ?\nJika ada pipa besi galvanis ukuran 1 inch dengan tebal 2 mm dan panjang 1 meter pak.');
  assert.equal(state.sent.length, 1);
});

// ESBEJE 16 Nov (chat 15152644): stok besi 8 mm ditanyakan, lalu "Diameter full?" ditelan sebagai pertanyaan sama.
test('temuan 2a: detail susulan customer ditambahkan ke pertanyaan terbuka, bukan ditelan', async (t) => {
  const open = [{ id: 'q-besi', chatId: CHAT, departmentId: MGMT.id, question: 'Stok Besi Beton Polos 8MMX12MTR varian biru dan merah?', customerText: 'Ada besi 8 full?' }];
  const { state, send } = await harness(t, {
    reply: 'Untuk diameternya saya pastikan dulu ya kak.',
    openQuestions: open,
    onTools: async (tools) => {
      const ask = tools.find((x) => (x.name || x.spec?.name) === 'ask_department');
      return ask ? ask.run({ department: 'Management', question: 'Apakah Besi Beton Polos 8MMX12MTR diameternya full 8 mm?' }) : 'tanpa alat';
    },
  });
  await send('Diameter full?');
  assert.equal(state.toolOut[0]?.status, 'already_asked', JSON.stringify(state.toolOut));
  assert.equal(state.toolOut[0]?.appended, true);
  assert.equal(state.appended.length, 1);
  assert.equal(state.appended[0].id, 'q-besi');
  assert.match(state.appended[0].addition, /diameternya full 8 mm.*Diameter full\?/);
});

test('temuan 2a: pesan customer yang sama persis tidak disusulkan lagi', async (t) => {
  const open = [{ id: 'q-besi', chatId: CHAT, departmentId: MGMT.id, question: 'Stok Besi Beton Polos 8MMX12MTR varian biru dan merah?', customerText: 'Ada besi 8 full?' }];
  const { state, send } = await harness(t, {
    reply: 'Saya pastikan dulu ya kak.',
    openQuestions: open,
    onTools: async (tools) => tools.find((x) => (x.name || x.spec?.name) === 'ask_department')
      ?.run({ department: 'Management', question: 'Stok besi beton polos 8MMX12MTR?' }),
  });
  await send('Ada besi 8 full?');
  assert.equal(state.toolOut[0]?.status, 'already_asked');
  assert.equal(state.appended.length, 0);
});

// ESBEJE 16 Nov 13.41: "Baik" -> "Saya teruskan lagi ya pertanyaan diameter ... ke tim" tanpa pertanyaan baru.
test('temuan 2c: klaim meneruskan ke tim tanpa tindakan ditangkap penjaga (simulator)', async (t) => {
  const { simulate } = await harness(t, { guardMode: 'on', reply: 'Baik kak. Saya teruskan lagi ya pertanyaan diameter besi 8mm full ke tim.' });
  const sim = await simulate('Baik', { chatId: CHAT });
  assert.equal(sim.status, 200);
  assert.ok(sim.body.uncertainty, 'penjaga bertindak');
  assert.ok(sim.body.uncertainty.reasons.some((r) => r.code === 'empty_promise'));
});

test('temuan 2c: pertanyaan departemen masih terbuka: klaim meneruskan dibiarkan', async (t) => {
  const open = [{ id: 'q1', chatId: CHAT, departmentId: MGMT.id, question: 'Diameter besi 8 mm?', customerText: 'Diameter full?' }];
  const { simulate } = await harness(t, { guardMode: 'on', openQuestions: open, reply: 'Baik kak. Saya teruskan lagi ya pertanyaan diameter besi 8mm full ke tim.' });
  const sim = await simulate('Baik', { chatId: CHAT });
  assert.equal(sim.status, 200);
  assert.equal(sim.body.uncertainty, null);
});

test('review P1: balasan ack customer ("Iya") tidak disusulkan ke grup', async (t) => {
  const open = [{ id: 'q-besi', chatId: CHAT, departmentId: MGMT.id, question: 'Stok Besi Beton Polos 8MMX12MTR varian biru dan merah?', customerText: 'Ada besi 8 full?' }];
  const { state, send } = await harness(t, {
    reply: 'Baik kak.',
    openQuestions: open,
    onTools: async (tools) => tools.find((x) => (x.name || x.spec?.name) === 'ask_department')
      ?.run({ department: 'Management', question: 'Apakah besi beton polos 8MMX12MTR diameternya full?' }),
  });
  await send('Iya');
  assert.equal(state.appended.length, 0);
});

test('review P1: customer minta manusia, "saya teruskan ke tim" tidak ditangkap penjaga', async (t) => {
  const { simulate } = await harness(t, { guardMode: 'on', reply: 'Baik, saya teruskan ke tim Agnee. Boleh saya sertakan kebutuhan kakak?' });
  const sim = await simulate('saya mau bicara dengan orang/admin saja', { chatId: CHAT });
  assert.equal(sim.status, 200);
  assert.equal(sim.body.uncertainty, null);
});
