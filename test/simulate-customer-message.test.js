'use strict';

/*
 * POST /v1/coach/simulate-customer (alat MCP simulate_customer_message): menjalankan generateAutoReply yang SAMA
 * dengan balasan WhatsApp sungguhan dalam mode dryRun. Dua hal yang dibuktikan di sini:
 *   1. Balasannya sama dengan jalur produksi untuk input yang sama (model tiruan deterministik).
 *   2. Nol efek samping: tidak ada tulisan ke database (routing, outbound, task, kuota, funnel, simulation_runs),
 *      tidak ada kiriman WhatsApp, padahal jalur produksi untuk input yang sama memang menulis.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildApp } = require('../src/server');

const KEY = 'sim-customer-key';
const SUP = {
  id: 'sup-1', userId: 'sup-1', companyId: 'company-1', email: 'sup@toko.test',
  displayName: 'Supervisor', role: 'supervisor', status: 'active', isPlatformAdmin: false,
};
const AGENT = { ...SUP, id: 'agent-1', userId: 'agent-1', email: 'agent@toko.test', displayName: 'Agent', role: 'agent' };
const CHAT = '6281234567890@c.us';
const READ_ONLY = /^(get|list|count|has|find|resolve|authenticate|status|ping|phoneFor|fullConversation|lastInbound|connect|close|setPresence|is)/;

function fakeDatabase({ routingMode = 'ai' } = {}) {
  const calls = [];
  const known = {
    enabled: true, connected: true,
    async connect() {}, async close() {},
    status() { return { driver: 'postgresql', connected: true }; },
    async ping() { return { driver: 'postgresql', connected: true, enabled: true }; },
    async resolveCompanyId(ref) { return ref === 'company-1' ? 'company-1' : null; },
    async authenticateUser(email, password) {
      if (password !== 'password-123') return null;
      return [SUP, AGENT].find((u) => u.email === email) || null;
    },
    async getActiveSessionUser(userId) { return [SUP, AGENT].find((u) => u.id === userId) || null; },
    async setPresence() {},
    async getAiSettings() { return { enabled: true, modelChain: [], identity: 'team_member' }; },
    async getCompanyConfig() { return { planStatus: 'active', status: 'active', knowledgeClient: 'agnee', aiIdentity: 'team_member', aiEscalation: false }; },
    async listTeamMembers() { return [SUP]; },
    async getHandoffNotifyNumbers() { return []; },
    // Company di produksi selalu punya identitas WhatsApp; tanpa ini getConnConfig mengisinya (backfill sekali).
    async getWhatsappConnection(companyId) { return { id: `${companyId}:whatsapp-main`, connectionKey: 'whatsapp-main', label: 'WhatsApp utama' }; },
    async getConversationRouting(chatId) { return { chatId, mode: routingMode, status: 'open', priority: 'normal' }; },
    async fullConversation(_companyId, chatId) {
      if (chatId !== CHAT) return [];
      return [
        { from: 'customer', body: 'Halo kak, saya mau tanya rebate' },
        { from: 'ai', body: 'Halo kak, boleh, rebate dibayar tiap minggu.' },
      ];
    },
    async saveConversationRouting(change) { return { ...change, status: 'open' }; },
    async incrementAiMessageCount() { calls.push('incrementAiMessageCount'); return { exceeded: false }; },
  };
  const db = new Proxy(known, {
    get(target, prop) {
      if (prop === 'then') return undefined;
      const value = prop in target ? target[prop] : (async () => (String(prop).startsWith('list') ? [] : null));
      if (typeof value !== 'function' || typeof prop !== 'string') return value;
      return (...args) => {
        if (prop !== 'incrementAiMessageCount') calls.push(prop);
        return value.apply(target, args);
      };
    },
  });
  const writes = () => calls.filter((name) => !READ_ONLY.test(name));
  return { db, calls, writes };
}

function fakeLlm(script) {
  const seen = [];
  return {
    seen,
    llm: {
      enabled: true, model: 'tiruan',
      async generateReply(message, options = {}) {
        seen.push({ purpose: options.purpose, message, historyLength: (options.history || []).length });
        if (options.purpose !== 'auto_reply') return { text: '{}', model: 'tiruan', usage: {} };
        return script(message, options);
      },
    },
  };
}

async function setup(t, { routingMode, script, llmExtra = {} } = {}) {
  const store = fakeDatabase({ routingMode });
  const model = fakeLlm(script || ((message, options) => ({
    text: `Rebate dibayar tiap Senin, kak. (riwayat ${(options.history || []).length})`,
    model: 'openai/gpt-5.4-mini', usage: {}, toolCalls: [{ name: 'cek_member', args: {} }],
  })));
  Object.assign(model.llm, llmExtra);
  const sends = [];
  const app = await buildApp({
    logger: false, startupEnabled: false, demoMode: true, sessionSecret: 'sim-customer', apiKey: KEY, llmEnabled: true, openrouterApiKey: 'kunci-uji',
    database: store.db, llmService: model.llm,
  });
  t.after(() => app.close());
  // Kiriman WhatsApp apa pun akan tercatat di sini (tidak boleh ada).
  if (app.whatsappManager) {
    for (const name of ['sendMessage', 'send', 'sendText']) {
      if (typeof app.whatsappManager[name] === 'function') app.whatsappManager[name] = async (...args) => { sends.push(args); return null; };
    }
  }
  const cookieOf = async (user) => {
    const login = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: user.email, password: 'password-123' } });
    return login.headers['set-cookie'].split(';')[0];
  };
  const cookie = await cookieOf(SUP);
  const simulate = async (payload, headers = { cookie }) => app.inject({ method: 'POST', url: '/v1/coach/simulate-customer', headers, payload });
  return { app, store, model, sends, simulate, cookieOf };
}

const inbound = (body, from = CHAT) => ({ from, body, type: 'chat', fromMe: false, timestamp: Math.floor(Date.now() / 1000), id: { _serialized: `wamid-${Math.random()}` } });

test('simulate-customer: balasan sama dengan jalur produksi untuk chat dan model yang sama', async (t) => {
  const { app, simulate, model } = await setup(t);
  const live = await app.generateAutoReplyForTest(inbound('kapan rebate masuk?'), 'company-1');
  const res = await simulate({ text: 'kapan rebate masuk?', chatId: CHAT });
  assert.equal(res.statusCode, 200);
  const out = res.json();
  assert.ok(live, 'jalur produksi menghasilkan balasan');
  assert.equal(out.reply, live);
  // Riwayat chat asli (dari DB) ikut jadi konteks, persis seperti balasan sungguhan.
  assert.match(out.reply, /riwayat 2/);
  assert.equal(out.historySource, 'chat');
  assert.equal(out.simulated, true);
  assert.equal(out.sent, false);
  assert.equal(out.silent, false);
  assert.deepEqual(out.toolCalls.map((c) => c.name), ['cek_member']);
  // Id model asli tidak keluar: disaring jadi label tingkatan.
  assert.notEqual(out.model, 'openai/gpt-5.4-mini');
  assert.equal(out.fallback, false);
  assert.equal(model.seen.filter((s) => s.purpose === 'auto_reply').length, 2);
});

test('simulate-customer: nol efek samping, padahal produksi untuk input yang sama menulis', async (t) => {
  const { app, store, sends, simulate } = await setup(t);
  store.calls.length = 0;
  const res = await simulate({ text: 'kapan rebate masuk?', chatId: CHAT });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(store.writes(), [], `simulasi menulis: ${store.writes().join(', ')}`);
  assert.equal(store.calls.includes('incrementAiMessageCount'), false, 'kuota AI tidak dipakai');
  assert.equal(store.calls.includes('recordSimulationRun'), false);
  assert.equal(sends.length, 0);

  // Pembanding: jalur produksi memang memakai kuota AI untuk pesan yang sama.
  store.calls.length = 0;
  await app.generateAutoReplyForTest(inbound('kapan rebate masuk?'), 'company-1');
  assert.ok(store.calls.includes('incrementAiMessageCount'));
});

test('simulate-customer: minta bicara dengan manusia — teks serah-terima sama, routing/task/kabar tim hanya dilaporkan', async (t) => {
  const { app, store, simulate } = await setup(t);
  store.calls.length = 0;
  const out = (await simulate({ text: 'saya mau bicara dengan admin manusia', chatId: CHAT })).json();
  assert.ok(out.reply);
  assert.equal(out.handoff.reason, 'customer_requested_human');
  assert.equal(out.handoff.routing, 'human');
  assert.equal(out.handoff.task, true);
  assert.deepEqual(store.writes(), [], `simulasi menulis: ${store.writes().join(', ')}`);

  store.calls.length = 0;
  const live = await app.generateAutoReplyForTest(inbound('saya mau bicara dengan admin manusia'), 'company-1');
  assert.equal(out.reply, live);
  assert.ok(store.calls.includes('saveConversationRouting'), 'produksi menyerahkan chat ke manusia');
});

test('simulate-customer: [DIAM] dilaporkan sebagai diam beserta alasannya', async (t) => {
  const { app, simulate } = await setup(t, { script: () => ({ text: '[DIAM]', model: 'tiruan', usage: {} }) });
  const out = (await simulate({ text: 'oke makasih', chatId: CHAT, history: [{ role: 'customer', text: 'rebate kapan?' }, { role: 'ai', text: 'Tiap Senin kak.' }] })).json();
  assert.equal(out.reply, null);
  assert.equal(out.silent, true);
  assert.ok(out.reasons.some((r) => r.code === 'silent'), JSON.stringify(out.reasons));
  assert.equal(out.historySource, 'given');
  assert.equal(await app.generateAutoReplyForTest(inbound('oke makasih'), 'company-1'), null);
});

test('simulate-customer: chat yang dipegang manusia — produksi diam, simulasi melapor; ignoreRouting tetap membalas', async (t) => {
  const { app, simulate } = await setup(t, { routingMode: 'human' });
  assert.equal(await app.generateAutoReplyForTest(inbound('halo'), 'company-1'), null);
  const quiet = (await simulate({ text: 'halo', chatId: CHAT })).json();
  assert.equal(quiet.reply, null);
  assert.ok(quiet.reasons.some((r) => r.code === 'routing_human'));
  const forced = (await simulate({ text: 'halo', chatId: CHAT, ignoreRouting: true })).json();
  assert.ok(forced.reply);
});

test('simulate-customer: skenario dari nol memakai history buatan, tanpa chat asli', async (t) => {
  const { simulate, model } = await setup(t);
  const out = (await simulate({ text: 'berapa minimal deposit?', history: [
    { role: 'customer', text: 'halo' }, { role: 'ai', text: 'Halo kak!' }, { role: 'staff', text: 'kak, ini Budi dari tim' },
  ] })).json();
  assert.equal(out.chatId, null);
  assert.equal(out.historySource, 'given');
  assert.match(out.reply, /riwayat 3/);
  assert.equal(model.seen.find((s) => s.purpose === 'auto_reply').historyLength, 3);
});

test('simulate-customer: hanya supervisor; kunci layanan MCP boleh atas nama supervisor', async (t) => {
  const { simulate, cookieOf } = await setup(t);
  const agentCookie = await cookieOf(AGENT);
  assert.equal((await simulate({ text: 'halo' }, { cookie: agentCookie })).statusCode, 403);
  const service = (user) => ({ 'x-api-key': KEY, 'x-agnee-company': 'company-1', 'x-agnee-user': user.id });
  assert.equal((await simulate({ text: 'halo' }, service(AGENT))).statusCode, 403);
  assert.equal((await simulate({ text: 'halo' }, service(SUP))).statusCode, 200);
  assert.equal((await simulate({ text: 'halo', chatId: '123-456@g.us' })).statusCode, 400);
});

test('simulate-customer: balasan dari model cadangan ditandai fallback tanpa membuka nama vendor', async (t) => {
  // Cadangan terpasang seperti di produksi (AnthropicFallback dengan provider classai, label "classai/<model>").
  const { simulate } = await setup(t, {
    script: () => ({ text: 'Rebate tiap Senin kak.', model: 'classai/gpt-6-luna', usage: {} }),
    llmExtra: { anthropic: { enabled: true, provider: 'classai' } },
  });
  const res = await simulate({ text: 'rebate kapan?', chatId: CHAT });
  const out = res.json();
  assert.equal(out.reply, 'Rebate tiap Senin kak.');
  assert.equal(out.fallback, true);
  assert.doesNotMatch(res.body, /classai|gpt-6-luna/);
});

test('simulate-customer: balasan "aku teruskan ke tim ya" dilaporkan sebagai serah-terima (produksi: kabar tim + kartu)', async (t) => {
  const { simulate } = await setup(t, { script: (message) => ({ text: /WD/.test(String(message)) ? 'Soal itu aku teruskan ke tim ya, Kak.' : 'Rebate dibayar tiap Senin, Kak.', model: 'tiruan', usage: {} }) });
  const out = (await simulate({ text: 'kalau WD saya nyangkut gimana?', chatId: CHAT })).json();
  assert.match(out.reply, /teruskan ke tim/);
  assert.equal(out.handoff.reason, 'ai_forward_claim');
  assert.equal(out.handoff.card, true);
  assert.equal(typeof out.handoff.notifyTeam, 'boolean');
  const plain = (await simulate({ text: 'kapan rebate masuk?', chatId: CHAT })).json();
  assert.equal(plain.handoff, null, 'balasan biasa tanpa serah-terima');
});
