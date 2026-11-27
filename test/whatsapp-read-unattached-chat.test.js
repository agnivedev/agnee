'use strict';

/*
 * Bug MCP `read_conversation` "WhatsApp is not ready": nomor utama company
 * disabled, nomor kedua ready, chat tampil di /v1/chats (yang membaca semua
 * nomor ready) tetapi belum punya baris di whatsapp_chat_numbers. Membaca satu
 * chat jatuh ke nomor utama yang mati. Tidak ada pesan WhatsApp yang dikirim;
 * client-nya tiruan.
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
const UTAMA = { id: 'conn-utama', connectionKey: 'whatsapp-main', label: 'Utama', isActive: true };
const KEDUA = { id: 'conn-kedua', connectionKey: 'whatsapp-2', label: '+6287780728233', isActive: true };

function fakeClient(body) {
  return {
    async getChatById() {
      return { isGroup: false, async fetchMessages() { return [{ id: { _serialized: 'm1' }, type: 'chat', body, fromMe: false, timestamp: 1 }]; } };
    },
  };
}

async function setup(t, { phases, attached = {} }) {
  const clients = { 'conn-utama': fakeClient('dari-utama'), 'conn-kedua': fakeClient('dari-kedua') };
  const asli = { getState: WhatsappManager.prototype.getState, getClient: WhatsappManager.prototype.getClient };
  WhatsappManager.prototype.getState = function (id) { return { phase: phases[id] || 'disabled', syncPercent: null }; };
  WhatsappManager.prototype.getClient = function (id) { return phases[id] === 'ready' ? clients[id] : null; };
  t.after(() => Object.assign(WhatsappManager.prototype, asli));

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
    async getWhatsappChatNumber(_company, chatId) { return attached[chatId] || null; },
  };
  const app = await buildApp({ logger: false, startupEnabled: false, demoMode: false, database, sessionSecret: 'read-unattached' });
  t.after(() => app.close());
  const login = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: OWNER.email, password: 'password-123' } });
  return { app, cookie: login.headers['set-cookie'].split(';')[0] };
}

const baca = (app, cookie, chatId) => app.inject({ method: 'GET', url: `/v1/chats/${encodeURIComponent(chatId)}/messages?limit=5`, headers: { cookie } });

test('chat belum terikat + nomor utama mati: dibaca lewat nomor yang ready', async (t) => {
  const { app, cookie } = await setup(t, { phases: { 'conn-utama': 'disabled', 'conn-kedua': 'ready' } });
  const res = await baca(app, cookie, '6281@c.us');
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(res.json().messages[0].body, 'dari-kedua');
});

test('chat belum terikat + nomor utama ready: tetap nomor utama', async (t) => {
  const { app, cookie } = await setup(t, { phases: { 'conn-utama': 'ready', 'conn-kedua': 'ready' } });
  const res = await baca(app, cookie, '6281@c.us');
  assert.equal(res.json().messages[0].body, 'dari-utama');
});

test('chat yang sudah terikat tidak pernah dipindah, meski nomornya mati', async (t) => {
  const { app, cookie } = await setup(t, {
    phases: { 'conn-utama': 'ready', 'conn-kedua': 'disconnected' },
    attached: { '6282@c.us': KEDUA },
  });
  const res = await baca(app, cookie, '6282@c.us');
  assert.equal(res.statusCode, 503);
  assert.equal(res.json().phase, 'disconnected');
});

test('tidak ada nomor ready: 503 dengan fase nomor utama', async (t) => {
  const { app, cookie } = await setup(t, { phases: { 'conn-utama': 'disabled', 'conn-kedua': 'disconnected' } });
  const res = await baca(app, cookie, '6281@c.us');
  assert.equal(res.statusCode, 503);
  assert.equal(res.json().phase, 'disabled');
});

test('/v1/whatsapp/status melaporkan semua nomor', async (t) => {
  const { app, cookie } = await setup(t, { phases: { 'conn-utama': 'disabled', 'conn-kedua': 'ready' } });
  const body = (await app.inject({ method: 'GET', url: '/v1/whatsapp/status', headers: { cookie } })).json();
  assert.equal(body.phase, 'disabled', 'bidang atas tetap nomor utama (kompatibel dengan UI)');
  assert.deepEqual(body.connections.map((c) => [c.connectionId, c.phase, c.isPrimary]),
    [['conn-utama', 'disabled', true], ['conn-kedua', 'ready', false]]);
});
