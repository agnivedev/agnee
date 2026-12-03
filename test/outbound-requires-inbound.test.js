'use strict';

/*
 * Aturan Hanny 3 Des 2026: pesan otomatis tidak memulai chat ke nomor yang belum chat duluan
 * (nomor WhatsApp mudah diblokir). Saklar per company `outbound_requires_inbound`, bawaan nyala.
 * Rute: sambutan lead dan event member. Runner: tindak lanjut funnel. DB: riwayat pesan masuk.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { buildApp } = require('../src/server');
const Database = require('../src/database.js');
const fu = require('../src/member-follow-up.js');

const SECRET = 'gate-secret';
const owner = { id: 'owner-1', companyId: 'company-bb', email: 'own@bb.test', displayName: 'Owner', role: 'owner' };
const CHAT = '628123456789@c.us';

const signed = (body) => {
  const raw = JSON.stringify(body);
  const ts = Date.now();
  const signature = 'sha256=' + crypto.createHmac('sha256', SECRET).update(`${ts}.${raw}`).digest('hex');
  return { payload: raw, headers: { 'content-type': 'application/json', 'x-agnive-timestamp': String(ts), 'x-agnive-signature': signature } };
};
const eventBody = { version: 1, source: 'bullbabe-member', event: { id: 'acct-1', type: 'account_linked', whatsapp: '08123456789', name: 'Budi', language: 'id', text: 'Halo Budi, akun sudah terhubung.' } };
const leadBody = { version: 1, source: 'bullbabe-landing', lead: { submissionId: '17', name: 'Rina', whatsapp: '08123456789', email: 'r@example.com', broker: 'Exness', accountStatus: 'new', accountNumber: '', language: 'id' } };

async function app(t, { gateOn = true, inbound = [] } = {}) {
  const state = { gateOn, inbound };
  const database = {
    enabled: true, connected: true,
    async connect() {}, async close() {},
    status() { return { driver: 'postgresql', connected: true }; },
    async resolveCompanyId(ref) { return ref === 'bb' ? 'company-bb' : null; },
    async authenticateUser(email, password) { return password === 'pass-12345' && email === owner.email ? owner : null; },
    async getActiveSessionUser(userId) { return userId === owner.id ? owner : null; },
    async setPresence() {},
    async getCompanyConfig() { return null; },
    async recordWebsiteLead(lead) { return lead; },
    async saveWebsiteLeadProfile(lead) { return lead; },
    async listBroadcastOptOuts() { return []; },
    async recordAuditLog() { return { id: 1 }; },
    async getOutboundRequiresInbound() { return state.gateOn; },
    async countInboundMessages(_c, chatId) { return state.inbound.filter((id) => id === chatId).length; },
    async hasInboundFromPhone(_c, phone) { return state.inbound.some((id) => id.startsWith(phone)); },
    async phoneForLid() { return null; },
  };
  process.env.LEAD_WEBHOOK_SECRET = SECRET;
  process.env.LEAD_WEBHOOK_COMPANY = 'bb';
  const server = await buildApp({ logger: false, startupEnabled: false, demoMode: true, database, sessionSecret: 'gate-session' });
  delete process.env.LEAD_WEBHOOK_SECRET;
  delete process.env.LEAD_WEBHOOK_COMPANY;
  t.after(() => server.close());
  const cookie = (await server.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: owner.email, password: 'pass-12345' } })).headers['set-cookie'].split(';')[0];
  const sentTo = async (chatId) => {
    const res = await server.inject({ method: 'GET', url: `/v1/chats/${encodeURIComponent(chatId)}/messages`, headers: { cookie } });
    return (res.json().messages || []).filter((m) => m.fromMe);
  };
  return { server, sentTo, state };
}

test('event member ke nomor yang belum chat duluan ditahan, tidak ada WA keluar', async (t) => {
  const { server, sentTo } = await app(t);
  const res = await server.inject({ method: 'POST', url: '/webhook/event', ...signed(eventBody) });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { ok: true, sent: false, reason: 'no_inbound' });
  assert.equal((await sentTo(CHAT)).length, 0);
});

test('event member terkirim setelah nomor itu pernah menulis', async (t) => {
  const { server, sentTo } = await app(t, { inbound: [CHAT] });
  const res = await server.inject({ method: 'POST', url: '/webhook/event', ...signed(eventBody) });
  assert.deepEqual(res.json(), { ok: true, sent: true });
  assert.equal((await sentTo(CHAT)).length, 1);
});

test('saklar dimatikan: event terkirim walau belum chat duluan', async (t) => {
  const { server, sentTo } = await app(t, { gateOn: false });
  const res = await server.inject({ method: 'POST', url: '/webhook/event', ...signed(eventBody) });
  assert.deepEqual(res.json(), { ok: true, sent: true });
  assert.equal((await sentTo(CHAT)).length, 1);
});

test('sambutan lead dari form ditahan bila belum chat duluan, lead tetap tercatat', async (t) => {
  const { server, sentTo } = await app(t);
  const res = await server.inject({ method: 'POST', url: '/webhook/lead', ...signed(leadBody) });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().welcomed, false);
  assert.equal(res.json().reason, 'no_inbound');
  assert.equal((await sentTo(CHAT)).length, 0);
});

test('sambutan lead terkirim bila nomornya sudah chat duluan', async (t) => {
  const { server, sentTo } = await app(t, { inbound: [CHAT] });
  const res = await server.inject({ method: 'POST', url: '/webhook/lead', ...signed(leadBody) });
  assert.equal(res.json().welcomed, true);
  assert.equal((await sentTo(CHAT)).length, 1);
});

test('tindak lanjut funnel: tanpa pesan masuk tercatat tidak dikirim, dengan saklar mati tetap jalan', async () => {
  const H = 3600 * 1000;
  const now = new Date('2026-12-01T03:00:00Z');
  const mk = (gate) => {
    const sent = [];
    const rows = [{
      chatId: '6281@c.us', lang: 'id', broker: 'valetax', answers: {}, memberStatus: 'unknown', memberStage: null,
      memberStageAt: new Date(now.getTime() - 30 * H), welcomes: [], followUps: {}, connectSubmitted: false, lastInboundAt: null,
    }];
    const runner = fu.createRunner({
      store: { listFollowUpCandidates: async () => rows, claimFollowUp: async () => true },
      resolveCompanyId: async () => 'c1',
      optedOut: async () => false,
      isHumanHandled: async () => false,
      requireInbound: async () => gate,
      sendMessage: async (_c, chat, text) => { sent.push({ chat, text }); },
    });
    return { runner, sent };
  };
  const on = mk(true);
  await on.runner.runOnce?.(now) ?? await on.runner.tick?.(now);
  assert.equal(on.sent.length, 0, 'saklar nyala + tanpa lastInboundAt = tidak dikirim');
  const off = mk(false);
  await off.runner.runOnce?.(now) ?? await off.runner.tick?.(now);
  assert.equal(off.sent.length, 1, 'saklar mati = perilaku lama');
});

const DB_URL = process.env.DATABASE_URL;
test('database: saklar bawaan nyala, bisa diubah; riwayat masuk dikenali lewat @c.us dan @lid', { skip: !DB_URL && 'DATABASE_URL tidak diset' }, async (t) => {
  const db = new Database({ connectionString: DB_URL, logger: { info() {}, warn() {} } });
  await db.connect();
  const slug = `uji-gate-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const { rows } = await db.pool.query('INSERT INTO companies (name, slug) VALUES ($1, $2) RETURNING id', ['Uji gate', slug]);
  const companyId = rows[0].id;
  t.after(async () => { await db.pool.query('DELETE FROM companies WHERE id = $1', [companyId]); await db.close(); });

  assert.equal(await db.getOutboundRequiresInbound(companyId), true, 'bawaan menyala');
  assert.equal((await db.getCompanyConfig(companyId)).outboundRequiresInbound, true);
  assert.equal(await db.hasInboundFromPhone(companyId, '6281234567890'), false);

  await db.recordInboundMessage(companyId, { chatId: '6281234567890@c.us', provider: 'whatsapp_web', waMessageId: 'm1', body: 'halo', messageType: 'chat', timestamp: Math.floor(Date.now() / 1000) });
  assert.equal(await db.hasInboundFromPhone(companyId, '+62 812-3456-7890'), true, 'format nomor dinormalkan');
  assert.equal(await db.hasInboundFromPhone(companyId, '6289999999999'), false);

  await db.pool.query('INSERT INTO lid_phone_map (company_id, lid, phone) VALUES ($1, $2, $3)', [companyId, '555111@lid', '6282222222222']);
  assert.equal(await db.hasInboundFromPhone(companyId, '6282222222222'), false, 'belum ada pesan dari lid itu');
  await db.recordInboundMessage(companyId, { chatId: '555111@lid', provider: 'whatsapp_web', waMessageId: 'm2', body: 'hai', messageType: 'chat', timestamp: Math.floor(Date.now() / 1000) });
  assert.equal(await db.hasInboundFromPhone(companyId, '6282222222222'), true, 'pesan dari @lid yang dipetakan ke nomornya terhitung');

  await db.updateCompanyConfig({ outboundRequiresInbound: false }, companyId);
  assert.equal(await db.getOutboundRequiresInbound(companyId), false);
});

test('pesan masuk pertama mengirim event chat_started ke WordPress tanpa menunggu AI (sekali saja)', { skip: !DB_URL && 'DATABASE_URL tidak diset' }, async (t) => {
  const db = new Database({ connectionString: DB_URL, logger: { info() {}, warn() {} } });
  await db.connect();
  const slug = `uji-cs-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const { rows } = await db.pool.query('INSERT INTO companies (name, slug, ai_enabled) VALUES ($1, $2, false) RETURNING id', ['Uji chat_started', slug]);
  const companyId = rows[0].id;
  const events = [];
  const realFetch = global.fetch;
  global.fetch = async (url, init) => {
    if (String(url).startsWith('https://bb.test/')) {
      events.push(JSON.parse(init.body));
      return { status: 200, json: async () => ({ ok: true, status: 'recorded' }) };
    }
    return realFetch(url, init);
  };
  const env = { MEMBER_FUNNEL_WA_ENABLED: '1', MEMBER_FUNNEL_COMPANY: companyId, MEMBER_EVENT_URL: 'https://bb.test/agnee/event', MEMBER_FUNNEL_SECRET: 's' };
  Object.assign(process.env, env);
  const server = await buildApp({ logger: false, startupEnabled: false, demoMode: true, database: db, sessionSecret: 'cs-session' });
  t.after(async () => {
    global.fetch = realFetch;
    for (const k of Object.keys(env)) delete process.env[k];
    await db.pool.query('DELETE FROM companies WHERE id = $1', [companyId]);
    await server.close(); // menutup pool database juga
  });

  const msg = (body, id) => ({ id: { id, _serialized: `false_${CHAT}_${id}` }, from: CHAT, body, type: 'chat', timestamp: Math.floor(Date.now() / 1000), fromMe: false });
  await server.handleInboundMessage(companyId, msg('Halo, saya mau mendaftar akun Exness', 'A1'), {});
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(events.length, 1, 'tepat satu event');
  assert.equal(events[0].type, 'chat_started');
  assert.equal(events[0].whatsapp, '628123456789');

  await server.handleInboundMessage(companyId, msg('halo?', 'A2'), {});
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(events.length, 1, 'pesan kedua tidak mengirim ulang');
  const row = (await db.pool.query('SELECT chat_started_sent_at, last_inbound_at FROM member_chat_funnel WHERE company_id = $1', [companyId])).rows[0];
  assert.ok(row.chat_started_sent_at && row.last_inbound_at);
});
