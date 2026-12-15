'use strict';

/**
 * Fitur "customer minta bicara dengan orang" berlaku untuk SEMUA company, tanpa apa pun yang khusus satu klien:
 * company A punya grup tim, company B belum punya nomor tim. Satu app, dua tenant. Tidak ada pesan WhatsApp
 * sungguhan: pengiriman Cloud API ditiru dan hanya mencatat.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildApp, requestsHumanAgent } = require('../src/server');
const { CloudApiManager } = require('../src/cloud-api-manager.js');

const A = 'company-a';
const B = 'company-b';
const OWNER = { id: '11111111-1111-4111-8111-111111111111', role: 'owner', status: 'active', displayName: 'Sup' };
const AGENT_ONLY = { id: '22222222-2222-4222-8222-222222222222', role: 'agent', status: 'active', displayName: 'Agen' };
const GRUP_A = '120363000000000001@g.us';
const CHAT_A = '628111000001@c.us';
const CHAT_B = '628222000002@c.us';

async function harness(t, { membersB = [OWNER] } = {}) {
  const state = { wa: [], tasks: [], routing: [], sent: [], logs: [] };
  const asli = CloudApiManager.prototype.sendText;
  CloudApiManager.prototype.sendText = async function (company, chatId, text) { state.wa.push({ company, chatId, text }); return { messageId: `m${state.wa.length}`, timestamp: 1 }; };
  t.after(() => { CloudApiManager.prototype.sendText = asli; });
  const known = {
    enabled: true, connected: true,
    async connect() {}, async close() {},
    status() { return { driver: 'postgresql', connected: true }; },
    async getAiSettings() { return { enabled: true, modelChain: [], identity: 'team_member' }; },
    async getCompanyConfig() { return { planStatus: 'active', status: 'active', knowledgeClient: 'bzone', aiMessageLimit: 0, aiMessageCount: 0, timezone: 'Asia/Jakarta', whatsappProvider: 'cloud_api' }; },
    async getReplyDelaySettings() { return { replyDelayEnabled: false }; },
    async incrementAiMessageCount() { return { exceeded: false }; },
    async getHandoffNotifyNumbers(company) { return company === A ? [GRUP_A] : []; },
    async listTeamMembers(company) { return company === A ? [OWNER] : membersB; },
    async saveConversationRouting(change) { state.routing.push(change); return { ...change }; },
    async listOpenTasksForChat() { return []; },
    async createTask(task, company) { const row = { id: `t${state.tasks.length + 1}`, company, ...task }; state.tasks.push(row); return row; },
    async taskRecipients() { return []; },
    async getConversationSummary(chatId, _locale, company) { return { summary: `Ringkasan rahasia ${company}` }; },
    async listRecentChatTurns(company, chatId) { return [{ role: 'customer', body: `isi chat milik ${company}` }]; },
    async recordOutboundReply() { return null; },
  };
  const database = new Proxy(known, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === 'then') return undefined;
      return async () => (String(prop).startsWith('list') ? [] : null);
    },
  });
  const llmService = { enabled: true, async generateReply() { return { text: 'Bisa, Kak.', model: 'tiruan', usage: {} }; }, async generateJson() { return null; } };
  const server = await buildApp({ logger: false, startupEnabled: false, demoMode: true, database, llmService, llmEnabled: true, openrouterApiKey: 'k', sessionSecret: 'multi-company' });
  t.after(() => server.close());
  const send = (company, chat, body) => server.handleInboundMessage(company, {
    from: chat, body, type: 'chat', timestamp: 1, id: { _serialized: `m-${company}-${body}` },
    async reply(text) { state.sent.push({ company, text }); },
  }, { connectionId: '33333333-3333-4333-8333-333333333333' });
  return { state, send };
}

test('pemicu bukan hanya Bahasa Indonesia, dan tanpa nama brand/persona', () => {
  for (const text of ['Can I speak to someone?', 'I want to talk to a real person', 'call me please', 'get me customer service', 'please connect me to a human', 'bisa ngobrol sama orangnya langsung?']) {
    assert.equal(requestsHumanAgent(text), true, text);
  }
  for (const text of ['what is your minimum deposit', 'I will talk to my broker', 'berapa rebate?']) assert.equal(requestsHumanAgent(text), false, text);
});

test('company A (grup tim) dan B (tanpa nomor tim): task untuk keduanya, notifikasi hanya A, tanpa campur data', async (t) => {
  const { state, send } = await harness(t);
  await send(A, CHAT_A, 'bisa ngobrol sama orangnya langsung?');
  await send(B, CHAT_B, 'can I speak to someone?');
  await new Promise((r) => setTimeout(r, 150));

  assert.deepEqual(state.tasks.map((x) => [x.company, x.chatId]).sort(), [[A, CHAT_A], [B, CHAT_B]]);
  const notices = state.wa.filter((m) => /Perlu ditindaklanjuti/.test(m.text));
  assert.equal(notices.length, 1, 'hanya company A yang punya tujuan notifikasi');
  assert.equal(notices[0].company, A);
  assert.equal(notices[0].chatId, GRUP_A);
  assert.match(notices[0].text, /isi chat milik company-a/);
  assert.match(notices[0].text, /Ringkasan rahasia company-a/);
  for (const m of state.wa) assert.doesNotMatch(m.text, /company-b/, 'tidak ada data B di pesan mana pun');
  const taskB = state.tasks.find((x) => x.company === B);
  assert.match(taskB.body, /isi chat milik company-b/);
  assert.doesNotMatch(taskB.body, /company-a/);
  const replyB = state.sent.find((x) => x.company === B);
  assert.match(replyB.text, /I’ll hand this conversation to our team/, 'balasan mengikuti bahasa customer');
  assert.equal(state.routing.length, 2);
});

test('company tanpa owner/supervisor: anggota aktif mana pun memegang chat dan task', async (t) => {
  const { state, send } = await harness(t, { membersB: [AGENT_ONLY] });
  await send(B, CHAT_B, 'mau bicara sama orang');
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(state.tasks.length, 1);
  assert.equal(state.tasks[0].assigneeId, AGENT_ONLY.id);
  assert.equal(state.routing[0].assigneeUserId, AGENT_ONLY.id);
  assert.equal(state.wa.length, 0, 'tanpa nomor tim: tidak ada WhatsApp keluar, tidak crash');
});
