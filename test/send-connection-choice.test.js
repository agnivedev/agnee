'use strict';

/*
 * Bug 3 Des 2026: MCP send_whatsapp_message tidak menyebut nomor, dan chat
 * yang masuk lewat nomor kedua (belum menempel di whatsapp_chat_numbers)
 * dibalas dari nomor utama — di sisi customer itu chat dari nomor asing.
 *
 * Aturan yang diuji di POST /v1/messages/send:
 * - chat tanpa tempelan dibalas dari pemiliknya (pesan masuk terakhir, atau
 *   satu-satunya nomor yang memuat chat itu), lalu menempel ke sana;
 * - pemilik tidak siap: ditolak dengan namanya, tidak pindah ke nomor utama;
 * - `connectionId` yang bertentangan dengan pemilik chat ditolak;
 * - nomor baru (`to`) tanpa `connectionId`: perilaku lama.
 * Tidak ada pesan WhatsApp sungguhan: client-nya tiruan yang mencatat kiriman.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildApp } = require('../src/server');
const { WhatsappManager } = require('../src/whatsapp-manager');

const COMPANY = 'company-1';
const OWNER = {
  id: 'sup-1', userId: 'sup-1', companyId: COMPANY, email: 'sup@pelanggan.test',
  displayName: 'Supervisor', role: 'owner', status: 'active', isPlatformAdmin: false,
};
const UTAMA = { id: 'conn-utama', connectionKey: 'whatsapp-main', label: 'Rosa', isActive: true };
const KEDUA = { id: 'conn-kedua', connectionKey: 'whatsapp-2', label: 'XL', isActive: true };

function fakeClient(name, { chats = [] } = {}) {
  const sent = [];
  return {
    name,
    sent,
    pupPage: {
      async evaluate(_fn, chatId, text) {
        sent.push({ chatId, text });
        return { messageId: `${name}-${sent.length}`, timestamp: 1 };
      },
    },
    async isRegisteredUser() { return true; },
    async getChats() { return chats; },
    async getChatById() {
      return { isGroup: false, async fetchMessages() { return [{ id: { _serialized: `${name}-m1` }, type: 'chat', body: `dari-${name}`, fromMe: false, timestamp: 1 }]; } };
    },
  };
}

async function setup(t, { phases, attached = {}, lastInbound = {} }) {
  const clients = { 'conn-utama': fakeClient('utama'), 'conn-kedua': fakeClient('kedua') };
  const asli = { getState: WhatsappManager.prototype.getState, getClient: WhatsappManager.prototype.getClient };
  WhatsappManager.prototype.getState = function (id) { return { phase: phases[id] || 'disabled', syncPercent: null }; };
  WhatsappManager.prototype.getClient = function (id) { return phases[id] === 'ready' ? clients[id] : null; };
  t.after(() => Object.assign(WhatsappManager.prototype, asli));

  const pins = { ...attached };
  const conns = { 'conn-utama': UTAMA, 'conn-kedua': KEDUA };
  const database = {
    enabled: true, connected: true,
    async connect() {}, async close() {},
    status() { return { driver: 'postgresql', connected: true }; },
    async ping() { return { driver: 'postgresql', connected: true, enabled: true }; },
    async authenticateUser(email, password) { return email === OWNER.email && password === 'password-123' ? OWNER : null; },
    async getActiveSessionUser() { return OWNER; },
    async setPresence() {},
    async getAiSettings() { return { enabled: true, modelChain: [] }; },
    async getCompanyConfig() { return { planStatus: 'active', knowledgeClient: 'bzone' }; },
    async listWhatsappConnections() { return [UTAMA, KEDUA]; },
    async getWhatsappChatNumber(_company, chatId) { return pins[chatId] ? conns[pins[chatId]] : null; },
    async assignWhatsappChatNumber(_company, chatId, connectionId) {
      if (!pins[chatId]) pins[chatId] = connectionId;
      return null;
    },
    async lastInboundConnectionId(_company, chatId) { return lastInbound[chatId] || null; },
    async recordOutboundReply() {},
    async getFollowUpSettings() { return null; },
    async getConversationRouting() { return null; },
    async saveConversationRouting() {},
  };
  const app = await buildApp({ logger: false, startupEnabled: false, demoMode: false, database, sessionSecret: 'send-connection-choice' });
  t.after(() => app.close());
  const login = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: OWNER.email, password: 'password-123' } });
  return { app, cookie: login.headers['set-cookie'].split(';')[0], clients, pins };
}

const kirim = (app, cookie, payload) => app.inject({
  method: 'POST', url: '/v1/messages/send', headers: { cookie }, payload: { text: 'Halo kak', ...payload },
});

test('chat tanpa tempelan, pesan masuk terakhir lewat nomor kedua: dibalas dari nomor kedua', async (t) => {
  const { app, cookie, clients, pins } = await setup(t, {
    phases: { 'conn-utama': 'ready', 'conn-kedua': 'ready' },
    lastInbound: { '6281@c.us': 'conn-kedua' },
  });
  const res = await kirim(app, cookie, { chatId: '6281@c.us' });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(res.json().connectionId, 'conn-kedua');
  assert.equal(clients['conn-kedua'].sent.length, 1);
  assert.equal(clients['conn-utama'].sent.length, 0, 'nomor utama tidak boleh mengirim');
  assert.equal(pins['6281@c.us'], 'conn-kedua', 'chat menempel ke pemiliknya');
});

test('pemilik chat tidak siap: ditolak dengan nama nomornya, tidak pindah ke nomor utama', async (t) => {
  const { app, cookie, clients } = await setup(t, {
    phases: { 'conn-utama': 'ready', 'conn-kedua': 'disconnected' },
    lastInbound: { '6281@c.us': 'conn-kedua' },
  });
  const res = await kirim(app, cookie, { chatId: '6281@c.us' });
  assert.equal(res.statusCode, 503);
  assert.equal(res.json().connectionId, 'conn-kedua');
  assert.match(res.json().error, /XL/);
  assert.equal(clients['conn-utama'].sent.length, 0);
});

test('chat tanpa catatan masuk tetapi hanya ada di daftar chat nomor kedua: dibalas dari nomor kedua', async (t) => {
  const { app, cookie, clients } = await setup(t, { phases: { 'conn-utama': 'ready', 'conn-kedua': 'ready' } });
  // Daftar chat dibaca dulu (seperti list_conversations), lalu kirim.
  clients['conn-kedua'].getChats = async () => [{
    id: { _serialized: '6283@c.us', user: '6283' }, name: 'Calon member', timestamp: 2,
    lastMessage: { type: 'chat', body: 'Halo', fromMe: false, timestamp: 2 },
  }];
  const daftar = await app.inject({ method: 'GET', url: '/v1/chats?filter=all', headers: { cookie } });
  assert.equal(daftar.statusCode, 200, daftar.body);
  const res = await kirim(app, cookie, { chatId: '6283@c.us' });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(res.json().connectionId, 'conn-kedua');
  assert.equal(clients['conn-utama'].sent.length, 0);
});

test('connectionId yang bertentangan dengan nomor pemegang chat ditolak 409', async (t) => {
  const { app, cookie, clients } = await setup(t, {
    phases: { 'conn-utama': 'ready', 'conn-kedua': 'ready' },
    attached: { '6282@c.us': 'conn-kedua' },
  });
  const res = await kirim(app, cookie, { chatId: '6282@c.us', connectionId: 'conn-utama' });
  assert.equal(res.statusCode, 409, res.body);
  assert.equal(res.json().ownerConnectionId, 'conn-kedua');
  assert.equal(clients['conn-utama'].sent.length + clients['conn-kedua'].sent.length, 0);
});

test('connectionId yang cocok dengan pemegang chat: terkirim dari nomor itu', async (t) => {
  const { app, cookie, clients } = await setup(t, {
    phases: { 'conn-utama': 'ready', 'conn-kedua': 'ready' },
    attached: { '6282@c.us': 'conn-kedua' },
  });
  const res = await kirim(app, cookie, { chatId: '6282@c.us', connectionId: 'conn-kedua' });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(clients['conn-kedua'].sent.length, 1);
});

test('connectionId yang disebut tetapi tidak siap: 503, tidak pindah nomor', async (t) => {
  const { app, cookie, clients, pins } = await setup(t, { phases: { 'conn-utama': 'ready', 'conn-kedua': 'qr' } });
  const res = await kirim(app, cookie, { chatId: '6284@c.us', connectionId: 'conn-kedua' });
  assert.equal(res.statusCode, 503);
  assert.equal(res.json().connectionId, 'conn-kedua');
  assert.equal(clients['conn-utama'].sent.length, 0);
  assert.equal(pins['6284@c.us'], undefined, 'tidak menempel ke nomor yang mati');
});

test('connectionId milik company lain / tidak dikenal: 404', async (t) => {
  const { app, cookie } = await setup(t, { phases: { 'conn-utama': 'ready', 'conn-kedua': 'ready' } });
  const res = await kirim(app, cookie, { chatId: '6281@c.us', connectionId: 'conn-asing' });
  assert.equal(res.statusCode, 404);
});

test('connectionId untuk nomor baru: terkirim dari nomor itu dan menempel', async (t) => {
  const { app, cookie, clients, pins } = await setup(t, { phases: { 'conn-utama': 'ready', 'conn-kedua': 'ready' } });
  const res = await kirim(app, cookie, { to: '6285712345678', connectionId: 'conn-kedua' });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(clients['conn-kedua'].sent.length, 1);
  assert.equal(pins['6285712345678@c.us'], 'conn-kedua');
});

test('nomor baru tanpa connectionId: perilaku lama (nomor utama)', async (t) => {
  const { app, cookie, clients } = await setup(t, { phases: { 'conn-utama': 'ready', 'conn-kedua': 'ready' } });
  const res = await kirim(app, cookie, { to: '6285712345679' });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(res.json().connectionId, 'conn-utama');
  assert.equal(clients['conn-utama'].sent.length, 1);
});

test('membaca chat tanpa tempelan memakai pemiliknya, bukan nomor utama', async (t) => {
  const { app, cookie } = await setup(t, {
    phases: { 'conn-utama': 'ready', 'conn-kedua': 'ready' },
    lastInbound: { '6281@c.us': 'conn-kedua' },
  });
  const res = await app.inject({ method: 'GET', url: '/v1/chats/6281%40c.us/messages?limit=5', headers: { cookie } });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(res.json().messages[0].body, 'dari-kedua');
});

test('pesan masuk menempelkan chat ke nomor penerima (whatsapp-web.js saja), tanpa memindah tempelan lama', async (t) => {
  const { app, pins } = await setup(t, {
    phases: { 'conn-utama': 'ready', 'conn-kedua': 'ready' },
    attached: { '6289@c.us': 'conn-utama' },
  });
  const masuk = (from, meta) => app.handleInboundMessage(COMPANY, {
    from, body: 'Halo, mau tanya member', type: 'chat', id: { _serialized: `in-${from}` }, timestamp: 1,
    async reply() { throw new Error('tes tidak boleh membalas'); },
  }, meta).catch(() => {}); // sisa alur (AI dll.) tidak diuji di sini
  await masuk('6286@c.us', { connectionId: 'conn-kedua', provider: 'whatsapp_web' });
  await masuk('6287@c.us', { connectionId: 'conn-kedua', provider: 'cloud_api' });
  await masuk('6289@c.us', { connectionId: 'conn-kedua', provider: 'whatsapp_web' });
  assert.equal(pins['6286@c.us'], 'conn-kedua');
  assert.equal(pins['6287@c.us'], undefined, 'Cloud API punya tempelannya sendiri');
  assert.equal(pins['6289@c.us'], 'conn-utama', 'tempelan lama tidak dipindah');
});
