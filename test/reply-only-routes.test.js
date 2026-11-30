'use strict';

/**
 * Reply-only di jalur kirim sungguhan (provider Cloud API, Graph di-stub):
 * sambutan lead, sambutan per langkah funnel, dan /v1/messages/send (juga jalan
 * MCP send_whatsapp_message) tidak boleh mengirim ke kontak yang belum pernah chat,
 * dan tetap mengirim ke yang sudah / saat setelan mati.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { buildApp } = require('../src/server.js');

const COMPANY = 'company-bb';
const SECRET = 'ro-secret';
const NEW_CHAT = '628123456789@c.us';
const SUP = { id: 'sup-1', userId: 'sup-1', companyId: COMPANY, email: 'sup@bb.test', displayName: 'Sup', role: 'supervisor', status: 'active', isPlatformAdmin: false };

function sign(body) {
  const raw = JSON.stringify(body); const ts = Date.now();
  const signature = 'sha256=' + crypto.createHmac('sha256', SECRET).update(`${ts}.${raw}`).digest('hex');
  return { payload: raw, headers: { 'content-type': 'application/json', 'x-agnive-timestamp': String(ts), 'x-agnive-signature': signature } };
}

async function setup(t, { replyOnly = true, chatted = new Set() } = {}) {
  const blocks = [];
  const graph = [];
  const state = { replyOnly, chatted };
  const known = {
    enabled: true, connected: true,
    async connect() {}, async close() {},
    status() { return { driver: 'postgresql', connected: true }; },
    async resolveCompanyId(ref) { return ref === 'bb' ? COMPANY : null; },
    async authenticateUser(email, password) { return email === SUP.email && password === 'password-123' ? SUP : null; },
    async getActiveSessionUser() { return SUP; },
    async getCompanyConfig() { return { planStatus: 'active', status: 'active', whatsappProvider: 'cloud_api' }; },
    async getCloudChatNumber() { return { id: 'n1', phoneNumberId: 'pn-1', accessToken: 'tok', isActive: true, status: 'connected' }; },
    async recordCloudMessage() {},
    async getReplyOnly() { return state.replyOnly; },
    async hasContactChatted(_c, chatId) { return state.chatted.has(chatId); },
    async recordOutboundBlock(_c, b) { blocks.push(b); return { first: blocks.length === 1 }; },
    async listBroadcastOptOuts() { return []; },
    async getConversationRouting() { return { mode: 'human', assigneeUserId: SUP.id, status: 'open' }; },
    async claimMemberWelcome() { return { claimed: true, first: true }; },
  };
  const database = new Proxy(known, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === 'then') return undefined;
      return async () => (String(prop).startsWith('list') ? [] : null);
    },
  });
  const realFetch = global.fetch;
  global.fetch = async (url, init) => {
    if (String(url).startsWith('https://graph.facebook.com/')) {
      graph.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ messages: [{ id: 'wamid.1' }] }), { status: 200 });
    }
    return realFetch(url, init);
  };
  t.after(() => { global.fetch = realFetch; });
  process.env.LEAD_WEBHOOK_SECRET = SECRET; process.env.LEAD_WEBHOOK_COMPANY = 'bb';
  const app = await buildApp({ logger: false, startupEnabled: false, demoMode: false, database, sessionSecret: 'ro-sess' });
  delete process.env.LEAD_WEBHOOK_SECRET; delete process.env.LEAD_WEBHOOK_COMPANY;
  t.after(() => app.close());
  const cookie = (await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: SUP.email, password: 'password-123' } })).headers['set-cookie'].split(';')[0];
  return { app, cookie, graph, blocks, state };
}

const lead = (extra = {}) => ({ version: 1, source: 'bullbabe-landing', lead: { submissionId: '17', name: 'Rina', whatsapp: '08123456789', email: 'r@example.com', broker: 'Exness', accountStatus: 'new', language: 'id', welcomeText: 'Halo Rina, selamat datang', ...extra } });
const stepEvent = (step) => ({ version: 1, source: 'bullbabe-member', event: { id: `st-${step}`, type: 'stage', step, whatsapp: '08123456789', name: 'Rina', language: 'id', text: 'x' } });

test('/v1/messages/send ke kontak yang belum pernah chat: 409 reply_only_blocked, Graph tidak dipanggil', async (t) => {
  const { app, cookie, graph, blocks } = await setup(t);
  const res = await app.inject({ method: 'POST', url: '/v1/messages/send', headers: { cookie }, payload: { to: '08123456789', text: 'Halo' } });
  assert.equal(res.statusCode, 409, res.body);
  assert.equal(graph.length, 0);
  assert.equal(blocks.length, 1);
});

test('/v1/messages/send ke kontak yang sudah pernah chat: terkirim', async (t) => {
  const { app, cookie, graph } = await setup(t, { chatted: new Set([NEW_CHAT]) });
  const res = await app.inject({ method: 'POST', url: '/v1/messages/send', headers: { cookie }, payload: { to: '08123456789', text: 'Halo' } });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(graph.length, 1);
});

test('setelan mati: kirim ke kontak baru tetap jalan seperti biasa', async (t) => {
  const { app, cookie, graph } = await setup(t, { replyOnly: false });
  const res = await app.inject({ method: 'POST', url: '/v1/messages/send', headers: { cookie }, payload: { to: '08123456789', text: 'Halo' } });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(graph.length, 1);
});

test('sambutan lead (/webhook/lead welcomeText) ke kontak baru: tidak terkirim, tercatat', async (t) => {
  const { app, graph, blocks } = await setup(t);
  const res = await app.inject({ method: 'POST', url: '/webhook/lead', ...sign(lead()) });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(res.json().welcomed, false);
  assert.equal(graph.length, 0);
  assert.equal(blocks.length, 1);
});

test('sambutan lead: kontak yang sudah pernah chat tetap disambut', async (t) => {
  const { app, graph } = await setup(t, { chatted: new Set([NEW_CHAT]) });
  const res = await app.inject({ method: 'POST', url: '/webhook/lead', ...sign(lead()) });
  assert.equal(res.json().welcomed, true, res.body);
  assert.equal(graph.length, 1);
});

test('sambutan per langkah funnel (otp..connected) ke kontak baru: nol pesan terkirim', async (t) => {
  const { app, graph } = await setup(t);
  for (const step of ['otp', 'password', 'broker', 'connect', 'processing', 'connected']) {
    const res = await app.inject({ method: 'POST', url: '/webhook/event', ...sign(stepEvent(step)) });
    assert.equal(res.statusCode, 200, `${step} ${res.body}`);
    assert.notEqual(res.json().sent, true, step);
  }
  assert.equal(graph.length, 0);
});

test('sambutan per langkah ke kontak yang sudah chat: terkirim', async (t) => {
  const { app, graph } = await setup(t, { chatted: new Set([NEW_CHAT]) });
  const res = await app.inject({ method: 'POST', url: '/webhook/event', ...sign(stepEvent('otp')) });
  assert.equal(res.json().sent, true, res.body);
  assert.equal(graph.length, 1);
});
