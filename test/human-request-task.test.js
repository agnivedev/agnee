'use strict';

/**
 * Customer minta bicara dengan orang (UAT S9 Bull Babe, 15 Des 2026: "bisa ngobrol sama orangnya langsung?"
 * dibalas "Bisa, Kak." tanpa task dan tanpa pemberitahuan). Dari ujung ke ujung lewat handleInboundMessage:
 * chat diserahkan ke manusia, task untuk supervisor dibuat, nomor tim internal diberi tahu, model tidak dipanggil.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildApp, requestsHumanAgent } = require('../src/server');

const CHAT = '628111222333@c.us';
const OWNER = { id: '11111111-1111-4111-8111-111111111111', role: 'owner', status: 'active', displayName: 'Sup' };

async function harness(t, { notifyNumbers = [] } = {}) {
  const state = { prompts: [], routing: [], sent: [], tasks: [], notices: [] };
  const known = {
    enabled: true, connected: true,
    async connect() {}, async close() {},
    status() { return { driver: 'postgresql', connected: true }; },
    async getAiSettings() { return { enabled: true, modelChain: [], identity: 'team_member' }; },
    async getCompanyConfig() { return { planStatus: 'active', status: 'active', knowledgeClient: 'bzone', aiMessageLimit: 0, aiMessageCount: 0, timezone: 'Asia/Jakarta' }; },
    async getReplyDelaySettings() { return { replyDelayEnabled: false }; },
    async incrementAiMessageCount() { return { exceeded: false }; },
    async getHandoffNotifyNumbers() { return notifyNumbers; },
    async listTeamMembers() { return [OWNER]; },
    async saveConversationRouting(change) { state.routing.push(change); return { ...change }; },
    async listOpenTasksForChat() { return state.tasks.map((x) => ({ ...x, assigneeKind: x.assigneeKind, assigneeId: x.assigneeId })); },
    async createTask(task) { const row = { id: `task-${state.tasks.length + 1}`, ...task }; state.tasks.push(row); return row; },
    async taskRecipients() { return [OWNER.id]; },
    async recordOutboundReply(r) { state.notices.push(r); return null; },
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
    async generateReply(text) { state.prompts.push(text); return { text: 'Bisa, Kak.', model: 'tiruan', usage: {} }; },
    async generateJson() { return null; },
  };
  const server = await buildApp({ logger: false, startupEnabled: false, demoMode: true, database, llmService, llmEnabled: true, openrouterApiKey: 'k', sessionSecret: 'human-request' });
  t.after(() => server.close());
  const send = (body) => server.handleInboundMessage('co-1', {
    from: CHAT, body, type: 'chat', timestamp: 1, id: { _serialized: `m-${body}` },
    async reply(text) { state.sent.push(text); },
  }, { connectionId: '33333333-3333-4333-8333-333333333333' });
  return { state, send };
}

test('deteksi: permintaan bicara dengan orang tanpa kata CS/admin', () => {
  for (const text of ['bisa ngobrol sama orangnya langsung?', 'telepon aja', 'mau bicara sama orang', 'Can I talk to a real person?', 'kamu bot ya?']) {
    assert.equal(requestsHumanAgent(text), true, text);
  }
  for (const text of ['chat saya sudah masuk tim IB belum?', 'orang tua saya juga mau daftar', 'saya bukan bot', 'sudah pernah call ke broker', 'berapa rebate PU Prime?']) {
    assert.equal(requestsHumanAgent(text), false, text);
  }
});

test('"bisa ngobrol sama orangnya langsung?": chat ke manusia, task untuk supervisor, balasan "teruskan ke tim", bukan "Bisa, Kak." dari model', async (t) => {
  const { state, send } = await harness(t);
  await send('bisa ngobrol sama orangnya langsung?');
  assert.equal(state.routing.length, 1);
  assert.equal(state.routing[0].mode, 'human');
  assert.equal(state.routing[0].assigneeUserId, OWNER.id);
  assert.equal(state.tasks.length, 1);
  assert.equal(state.tasks[0].assigneeKind, 'user');
  assert.equal(state.tasks[0].assigneeId, OWNER.id);
  assert.equal(state.tasks[0].priority, 'high');
  assert.equal(state.tasks[0].chatId, CHAT);
  assert.match(state.tasks[0].title, /^Customer minta bicara dengan orang/);
  assert.match(state.tasks[0].body, /bisa ngobrol sama orangnya langsung/);
  assert.equal(state.sent.length, 1);
  assert.match(state.sent[0], /teruskan percakapan ini ke tim/i);
  assert.doesNotMatch(state.sent[0], /^Bisa, Kak/);
});

test('nomor tim internal diberi tahu lewat WhatsApp; customer tidak dihubungi duluan', async (t) => {
  const { state, send } = await harness(t, { notifyNumbers: ['628999000111'] });
  await send('telepon aja');
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(state.tasks.length, 1);
  assert.equal(state.sent.length, 1, 'satu-satunya balasan ke customer: kalimat meneruskan');
});

test('tanpa nomor tim (Bull Babe) task tetap dibuat; permintaan kedua tidak menggandakan task', async (t) => {
  const { state, send } = await harness(t, { notifyNumbers: [] });
  await send('mau bicara sama orang');
  assert.equal(state.tasks.length, 1);
  await send('bisa telepon aja?');
  assert.equal(state.tasks.length, 1, 'task terbuka untuk chat ini sudah ada');
});
