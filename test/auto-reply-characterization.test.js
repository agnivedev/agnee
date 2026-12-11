'use strict';

/**
 * Tes karakterisasi jalur balasan otomatis (composeAutoReply → generateAutoReply).
 *
 * Mengunci perilaku yang ada SEBELUM bagian generate + penjaga diekstrak ke
 * satu fungsi bersama (draftReply) yang nanti juga dipakai saran "/" dan
 * /v1/coach/simulate. Tes ini tidak menilai benar-salahnya perilaku; ia hanya
 * memastikan ekstraksi tidak mengubah apa yang sampai ke customer.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildApp } = require('../src/server');
const { WhatsappManager } = require('../src/whatsapp-manager');

const CO = 'co-1';
const CHAT = '6281200001111@c.us';
const KONEKSI = { id: 'conn-1', companyId: CO, connectionKey: 'wa-main', label: 'Utama' };
const NOW = Math.floor(Date.now() / 1000);
const SUP = { id: 'sup-1', userId: 'sup-1', companyId: CO, email: 's@t.test', displayName: 'Sup', role: 'supervisor', status: 'active' };

const msg = (i, fromMe, body) => ({ id: { _serialized: `${fromMe}_${CHAT}_M${i}` }, fromMe, type: 'chat', body, timestamp: NOW - 1000 + i });
const BIASA = [
  msg(1, false, 'Halo kak, mau tanya semen'),
  msg(2, true, 'Halo kak, semen apa yang dicari?'),
];
const JANJI_TELEPON = [
  msg(1, false, 'Bisa ditelepon besok?'),
  msg(2, true, 'Bisa kak, tim kami akan telepon kakak besok jam 10.'),
];
const SUDAH_TERIMA_KASIH = [
  ...JANJI_TELEPON,
  msg(3, false, 'oke'),
  msg(4, true, 'Siap kak, terima kasih ya.'),
];

async function setup(t, { reply = 'Baik kak.', history = BIASA } = {}) {
  const state = { calls: [], sent: [], behavior: [], routing: [] };
  const chat = { id: { _serialized: CHAT }, isGroup: false, async fetchMessages() { return history; } };
  const klien = { async getChatById() { return chat; }, async getChats() { return [chat]; } };
  const asliGetClient = WhatsappManager.prototype.getClient;
  const asliGetState = WhatsappManager.prototype.getState;
  WhatsappManager.prototype.getClient = function getClient(id) { return id === KONEKSI.id ? klien : asliGetClient.call(this, id); };
  WhatsappManager.prototype.getState = function getState(id) { return id === KONEKSI.id ? { phase: 'ready' } : asliGetState.call(this, id); };
  t.after(() => { WhatsappManager.prototype.getClient = asliGetClient; WhatsappManager.prototype.getState = asliGetState; });

  const known = {
    enabled: true, connected: true,
    async connect() {}, async close() {},
    status() { return { driver: 'postgresql', connected: true }; },
    async getAiSettings() { return { enabled: true, modelChain: [], identity: 'team_member' }; },
    async getCompanyConfig() { return { planStatus: 'active', status: 'active', knowledgeClient: 'bzone', whatsappProvider: 'whatsapp_web', aiMessageLimit: 0, aiMessageCount: 0 }; },
    async incrementAiMessageCount() { return { exceeded: false, count: 1, limit: 0 }; },
    async listWhatsappConnections() { return [KONEKSI]; },
    async listTeamMembers() { return [SUP]; },
    async getReplyDelaySettings() { return { replyDelayEnabled: false }; },
    async getFollowUpSettings() { return { enabled: false }; },
    async getHandoffNotifyNumbers() { return []; },
    async getPlaybookContext() { return ''; },
    async getConversationRouting() { return { mode: 'ai' }; },
    async saveConversationRouting(change) { state.routing.push(change); return { ...change, status: 'open' }; },
    async recordAiBehaviorEvent(entry) { state.behavior.push(entry); return true; },
    async recordOutboundReply() { return true; },
    async recordInboundMessage() { return true; },
    async createTaskNotification() { return []; },
  };
  const database = new Proxy(known, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === 'then') return undefined;
      return async () => (String(prop).startsWith('list') ? [] : null);
    },
  });
  const llmService = {
    enabled: true,
    async generateReply(text, opts) {
      state.calls.push({ text, ...opts });
      const out = typeof reply === 'function' ? reply(text, opts, state.calls.length) : reply;
      return { text: out, model: 'tiruan', usage: {} };
    },
    async generateJson() { return null; },
  };
  const server = await buildApp({
    logger: false, startupEnabled: false, demoMode: false, database, llmService, llmEnabled: true, openrouterApiKey: 'k',
    sessionSecret: 'karakter', phoneReplySettleMs: 0,
  });
  t.after(() => server.close());
  const customer = (body) => ({
    from: CHAT, body, type: 'chat', hasMedia: false, timestamp: NOW, id: { _serialized: `false_${CHAT}_CUR` },
    _data: {}, async reply(text) { state.sent.push(text); },
  });
  const say = async (body) => { await server.handleInboundMessage(CO, customer(body), {}); };
  const autoCalls = () => state.calls.filter((c) => c.purpose === 'auto_reply');
  return { state, say, autoCalls };
}

test('karakter: pesan biasa → satu panggilan model dengan riwayat WA, alat, dan batas riwayat 14', async (t) => {
  const { state, say, autoCalls } = await setup(t, { reply: 'Semen Tiga Roda ada kak.' });
  await say('Ada semen Tiga Roda?');
  const calls = autoCalls();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].text, 'Ada semen Tiga Roda?');
  assert.equal(calls[0].historyLimit, 14);
  assert.ok(Array.isArray(calls[0].tools));
  assert.deepEqual(calls[0].history.map((h) => h.role), ['user', 'assistant']);
  assert.equal(calls[0].history.some((h) => h.content === 'Ada semen Tiga Roda?'), false, 'pesan yang sedang dijawab tidak masuk riwayat');
  assert.deepEqual(state.sent, ['Semen Tiga Roda ada kak.']);
});

test('karakter: lebih dari dua baris link → hanya dua yang terkirim', async (t) => {
  const { state, say } = await setup(t, { reply: 'Katalog semen:\nhttps://a.test/1\nhttps://a.test/2\nhttps://a.test/3' });
  await say('Minta katalognya');
  assert.equal(state.sent.length, 1);
  assert.equal((state.sent[0].match(/https:\/\//g) || []).length, 2);
});

test('karakter: "oke" sesudah janji telepon → instruksi penutup ronde pertama, balasan berisi terima kasih', async (t) => {
  const { state, say, autoCalls } = await setup(t, { history: JANJI_TELEPON, reply: 'Sampai besok kak.' });
  await say('oke');
  const calls = autoCalls();
  assert.equal(calls.length, 1);
  assert.match(calls[0].text, /Itu tanda mengerti/);
  assert.equal(state.sent.length, 1);
  assert.match(state.sent[0], /terima kasih/i);
});

test('karakter: "ok" sesudah AI sudah berterima kasih, model kosong → kalimat lanjutan bawaan', async (t) => {
  const { state, say, autoCalls } = await setup(t, { history: SUDAH_TERIMA_KASIH, reply: '' });
  await say('ok');
  const calls = autoCalls();
  assert.equal(calls.length, 1);
  assert.match(calls[0].text, /SUDAH berterima kasih/);
  assert.equal(state.sent.length, 1);
  assert.match(state.sent[0], /standby/);
});

test('karakter: "oke" tanpa rujukan → instruksi ambigu; model kosong → lanjut ke jalur normal', async (t) => {
  const { state, say, autoCalls } = await setup(t, {
    history: [msg(1, false, 'Halo'), msg(2, true, 'Semen Tiga Roda Rp 70.000 per sak kak.')],
    reply: (text) => (/belum tahu persis maksudnya/.test(text) ? '' : 'Siap kak, mau berapa sak?'),
  });
  await say('oke');
  const calls = autoCalls();
  assert.equal(calls.length, 2);
  assert.match(calls[0].text, /belum tahu persis maksudnya/);
  assert.equal(calls[1].text, 'oke');
  assert.deepEqual(state.sent, ['Siap kak, mau berapa sak?']);
});

test('karakter: model tidak menghasilkan apa pun → tidak ada yang terkirim', async (t) => {
  const { state, say } = await setup(t, { reply: '' });
  await say('Ada semen Tiga Roda?');
  assert.deepEqual(state.sent, []);
});

test('karakter: playbook menyuruh diam ([DIAM]) → tidak ada yang terkirim', async (t) => {
  const { state, say } = await setup(t, { reply: '[DIAM]' });
  await say('Ada semen Tiga Roda?');
  assert.deepEqual(state.sent, []);
});

test('karakter: balasan melempar ke tim dicatat sebagai deflect tanpa mengubah teks', async (t) => {
  const { state, say } = await setup(t, { reply: 'Saya tanyakan ke tim dulu ya kak.' });
  await say('Stok semen Tiga Roda ada berapa?');
  const deflect = state.behavior.find((b) => b.kind === 'deflect');
  assert.ok(deflect, 'kejadian deflect dicatat');
  assert.equal(deflect.customerText, 'Stok semen Tiga Roda ada berapa?');
});
