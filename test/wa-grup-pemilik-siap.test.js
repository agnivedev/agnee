'use strict';

/*
 * Grup tujuan pemberitahuan tim (15 Des 2026): lihat tes bertanda "grup:" di bawah.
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

const LAIN = { id: 'conn-lain', connectionKey: 'whatsapp-main', label: 'Milik company lain', isActive: true };

async function setup(t, { phases, attached = {}, lastInbound = {}, conns: connsOf = null }) {
  const clients = { 'conn-utama': fakeClient('utama'), 'conn-kedua': fakeClient('kedua'), 'conn-lain': fakeClient('lain') };
  const asli = { getState: WhatsappManager.prototype.getState, getClient: WhatsappManager.prototype.getClient };
  WhatsappManager.prototype.getState = function (id) { return { phase: phases[id] || 'disabled', syncPercent: null }; };
  WhatsappManager.prototype.getClient = function (id) { return phases[id] === 'ready' ? clients[id] : null; };
  t.after(() => Object.assign(WhatsappManager.prototype, asli));

  const pins = { ...attached };
  const conns = { 'conn-utama': UTAMA, 'conn-kedua': KEDUA, 'conn-lain': LAIN };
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
    async listWhatsappConnections(company) { return connsOf ? connsOf(company) : [UTAMA, KEDUA]; },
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
  method: 'POST', url: '/v1/messages/send', headers: { cookie }, payload: { text: 'Halo tim', ...payload },
});

const GRUP = '120363432167344861@g.us';
const jadikanAnggota = (client) => { client.getChatById = async (id) => { if (id !== GRUP) throw new Error('bukan anggota'); return { isGroup: true }; }; };
const bukanAnggota = (client) => { client.getChatById = async () => { throw new Error('bukan anggota'); }; };

test('grup: pemilik terakhir (XL) mati, Rosa ready dan anggota: dikirim lewat Rosa, grup TIDAK menempel ke XL', async (t) => {
  const { app, cookie, clients, pins } = await setup(t, {
    phases: { 'conn-utama': 'ready', 'conn-kedua': 'disconnected' },
    lastInbound: { [GRUP]: 'conn-kedua' },
  });
  jadikanAnggota(clients['conn-utama']);
  const res = await kirim(app, cookie, { chatId: GRUP });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(res.json().connectionId, 'conn-utama');
  assert.equal(clients['conn-utama'].sent.length, 1);
  assert.equal(clients['conn-utama'].sent[0].chatId, GRUP);
  assert.equal(pins[GRUP], undefined, 'grup tidak ditempelkan ke nomor yang mati');
});

test('grup: tempelan lama ke nomor mati tidak membuat grup macet, pakai nomor ready yang memuat grup', async (t) => {
  const { app, cookie, clients, pins } = await setup(t, {
    phases: { 'conn-utama': 'ready', 'conn-kedua': 'disconnected' },
    attached: { [GRUP]: 'conn-kedua' },
  });
  jadikanAnggota(clients['conn-utama']);
  const res = await kirim(app, cookie, { chatId: GRUP });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(res.json().connectionId, 'conn-utama');
  assert.equal(pins[GRUP], 'conn-kedua', 'tempelan tersimpan tidak diubah');
});

test('grup: nomor ready yang bukan anggota tidak dipakai; ditolak dengan nama pemilik', async (t) => {
  const { app, cookie, clients, pins } = await setup(t, {
    phases: { 'conn-utama': 'ready', 'conn-kedua': 'disconnected' },
    lastInbound: { [GRUP]: 'conn-kedua' },
  });
  bukanAnggota(clients['conn-utama']);
  const res = await kirim(app, cookie, { chatId: GRUP });
  assert.equal(res.statusCode, 503);
  assert.match(res.json().error, /XL/);
  assert.equal(clients['conn-utama'].sent.length, 0);
  assert.equal(pins[GRUP], undefined);
});

test('grup: pemilik siap tetap dipakai dan menempel seperti biasa', async (t) => {
  const { app, cookie, clients, pins } = await setup(t, {
    phases: { 'conn-utama': 'ready', 'conn-kedua': 'ready' },
    lastInbound: { [GRUP]: 'conn-kedua' },
  });
  const res = await kirim(app, cookie, { chatId: GRUP });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(res.json().connectionId, 'conn-kedua');
  assert.equal(clients['conn-utama'].sent.length, 0);
  assert.equal(pins[GRUP], 'conn-kedua');
});

test('isolasi tenant: koneksi READY milik company lain yang anggota grup tidak pernah dipakai', async (t) => {
  // company-1 hanya punya UTAMA (mati) dan KEDUA (mati); LAIN milik company-2 ready dan "anggota" grup yang sama.
  const { app, cookie, clients } = await setup(t, {
    phases: { 'conn-utama': 'disconnected', 'conn-kedua': 'disconnected', 'conn-lain': 'ready' },
    lastInbound: { [GRUP]: 'conn-kedua' },
    conns: (company) => (company === COMPANY ? [UTAMA, KEDUA] : [LAIN]),
  });
  jadikanAnggota(clients['conn-lain']);
  const res = await kirim(app, cookie, { chatId: GRUP });
  assert.equal(res.statusCode, 503, res.body);
  assert.equal(clients['conn-lain'].sent.length, 0, 'tidak ada pesan company-1 keluar lewat nomor company lain');
});
