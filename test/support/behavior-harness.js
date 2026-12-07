'use strict';

/**
 * Harness bersama tes P2 (cari dulu, kabar tunggu, kabar staf diam): app sungguhan dengan database tiruan dan
 * model tiruan berskrip, supaya jalur balasan sungguhan (handleInboundMessage) dan simulator
 * (/v1/coach/simulate) diuji dengan penilaian yang sama.
 */

const { buildApp } = require('../../src/server');
const { WhatsappManager } = require('../../src/whatsapp-manager');

const sup = { id: '11111111-1111-4111-8111-111111111111', userId: '11111111-1111-4111-8111-111111111111', companyId: 'co-1', email: 'sup@t.test', displayName: 'Sup', role: 'owner', status: 'active' };
const agent = { id: '22222222-2222-4222-8222-222222222222', userId: '22222222-2222-4222-8222-222222222222', companyId: 'co-1', email: 'agent@t.test', displayName: 'Agent', role: 'agent', status: 'active' };
const CHAT = '628111222333@c.us';
const DEPTS = [
  { id: 'd1', name: 'Management', description: 'x', whatsappGroupId: '120363000000000001@g.us', members: [] },
  { id: 'd2', name: 'Finance', description: 'x', whatsappGroupId: '120363000000000002@g.us', members: [] },
];
const CHECKED = [{ tool: 'cek_harga', query: 'barang', result: 'tidak ketemu' }];
const OFF = { searchFirst: false, webGeneral: false, promiseGuard: false, waitUpdates: null, humanSilenceMinutes: null };

async function harness(t, {
  behavior = {}, playbook = 'Toko bahan bangunan ESBEJE. MU 480 Rp 313.000 per sak.', facts = [], answered = [], script,
  departments = DEPTS, toolCalls = CHECKED, schedules = [], aiIdentity, waitRows = [], silentRows = [], lastHumanAt = null,
  routingMode = 'ai', captureSend = false, serperKey = '', serperBody = null, history = [], extra = {},
} = {}) {
  const state = {
    questions: [], events: [], cards: [], routing: [], prompts: [], behaviorEvents: [], outbound: [], audit: [], bell: [],
    behavior: { ...OFF, ...behavior },
  };
  const users = { [sup.email]: sup, [agent.email]: agent };
  const known = {
    enabled: true, connected: true,
    async connect() {}, async close() {},
    status() { return { driver: 'postgresql', connected: true }; },
    async authenticateUser(email, pw) { return pw === 'pass-12345' && users[email] ? users[email] : null; },
    async getActiveSessionUser(id) { const u = Object.values(users).find((x) => x.id === id); return u ? { ...u, isPlatformAdmin: false } : null; },
    async setPresence() {}, async setLastCompany() {},
    async listCompaniesForUser() { return [{ id: 'co-1' }]; },
    async recordAuditLog(entry) { state.audit.push(entry); return { id: state.audit.length }; },
    async getAiSettings() { return { enabled: true, modelChain: [], identity: 'team_member' }; },
    async getCompanyConfig() { return { planStatus: 'active', status: 'active', knowledgeClient: 'bzone', aiMessageLimit: 0, aiMessageCount: 0, timezone: 'Asia/Jakarta', ...(aiIdentity ? { aiIdentity } : {}) }; },
    async getPlaybookContext() { return playbook; },
    async listPlaybookFacts() { return facts; },
    async listDepartments() { return departments.map((d) => ({ ...d })); },
    async listTeamMembers() { return [{ id: sup.id, role: 'owner', status: 'active', displayName: 'Sup' }]; },
    async saveConversationRouting(change) { state.routing.push(change); return { ...change }; },
    async getConversationRouting() { return { chatId: CHAT, mode: routingMode }; },
    async createDepartmentQuestion(q) {
      const dept = departments.find((d) => d.id === q.departmentId);
      const row = { id: `a1b2c3d4-0000-4000-8000-00000000000${state.questions.length + 1}`, ...q, department: dept?.name, status: 'open' };
      state.questions.push(row);
      return { id: row.id, department: dept?.name, whatsappGroupId: dept?.whatsappGroupId, members: [] };
    },
    async listDepartmentQuestions(_companyId, opts = {}) {
      if (opts.status === 'answered') return answered;
      return state.questions.filter((q) => q.status === 'open').map((q) => ({ ...q, chatId: q.chatId }));
    },
    async addDepartmentQuestionGroupMessage() {},
    async getUncertaintyGuard() { return 'on'; },
    async recordUncertaintyEvent(e) { state.events.push(e); return { id: state.events.length }; },
    async listUncertaintyEvents() { return state.events; },
    async getAiBehavior() { return { ...state.behavior }; },
    async setAiBehavior(_c, patch) { Object.assign(state.behavior, patch); return { ...state.behavior }; },
    async recordAiBehaviorEvent(e) { state.behaviorEvents.push(e); return { id: state.behaviorEvents.length }; },
    async aiBehaviorStats() { return { aiReplies: 10, deflect: 3, searchFound: 2, searchEmpty: 1, waitUpdates: 4, humanSilence: 0 }; },
    async listOpeningSchedules() { return schedules; },
    async claimDueCustomerWaitUpdates() { const rows = waitRows.splice(0); return rows; },
    async claimSilentHumanChats() { const rows = silentRows.splice(0); return rows; },
    async getLastHumanReplyAt() { return lastHumanAt; },
    async createHubReminder(entry) { state.bell.push(entry); return [entry.userId || 'sup']; },
    async addConversationNote(note) { state.cards.push(note); return note; },
    async incrementAiMessageCount() { return { exceeded: false, count: 1, limit: 0 }; },
    async recordOutboundReply(entry) { state.outbound.push(entry); return true; },
    async getFollowUpSettings() { return { enabled: false }; },
    async recordSimulationRun() { return { id: 'r1' }; },
    async recordInboundMessage() { return true; },
    async markFollowUpReplied() {}, async stopFollowUpSequence() {}, async upsertContactName() {},
    async listCatalogForAi() { return { enabled: false, items: [], tags: [], syncedAt: null }; },
    async getHandoffNotifyNumbers() { return []; },
    async recentToolCalls() { return toolCalls; },
    async getReplyDelaySettings() { return { replyDelayEnabled: false }; },
    ...(captureSend ? {
      async getWhatsappChatNumber() { return { id: 'conn-1', connectionKey: 'whatsapp-main', label: 'Utama', isActive: true }; },
      async listWhatsappConnections() { return [{ id: 'conn-1', connectionKey: 'whatsapp-main', label: 'Utama', isActive: true }]; },
    } : {}),
    ...extra,
  };
  const database = new Proxy(known, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === 'then') return undefined;
      return async () => (String(prop).startsWith('list') ? [] : null);
    },
  });
  state.sent = [];
  if (captureSend) {
    const original = { getState: WhatsappManager.prototype.getState, getClient: WhatsappManager.prototype.getClient };
    const fakeClient = {
      pupPage: { async evaluate(_fn, chatId, text, options) { state.sent.push({ chatId, text, ...(options?.attachment ? { attachment: options.attachment } : {}) }); return { messageId: `fake-${state.sent.length}`, timestamp: 1 }; } },
    };
    WhatsappManager.prototype.getState = function () { return { phase: 'ready', syncPercent: null }; };
    WhatsappManager.prototype.getClient = function () { return fakeClient; };
    t.after(() => Object.assign(WhatsappManager.prototype, original));
  }
  const llmCalls = [];
  const llmService = {
    enabled: true,
    async generateReply(text, opts) {
      state.prompts.push({ text, ...opts });
      llmCalls.push(text);
      const out = script ? await script(text, opts, state) : 'Siap kak.';
      return { text: out, model: 'tiruan', usage: {} };
    },
    async generateJson() { return null; },
  };
  const realFetch = globalThis.fetch;
  const realKey = process.env.SERPER_API_KEY;
  if (serperKey) process.env.SERPER_API_KEY = serperKey; else delete process.env.SERPER_API_KEY;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('serper')) return new Response(JSON.stringify(serperBody || { organic: [] }), { status: 200 });
    if (String(url).includes('nominatim.openstreetmap.org')) return new Response('[]', { status: 200 });
    return realFetch(url, init);
  };
  const server = await buildApp({ logger: false, startupEnabled: false, demoMode: true, database, llmService, llmEnabled: true, openrouterApiKey: 'k', sessionSecret: 'behavior-session' });
  t.after(async () => {
    globalThis.fetch = realFetch;
    if (realKey === undefined) delete process.env.SERPER_API_KEY; else process.env.SERPER_API_KEY = realKey;
    await server.close();
  });
  const loginAs = async (who = sup) => (await server.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: who.email, password: 'pass-12345' } })).headers['set-cookie'].split(';')[0];
  const login = await loginAs(sup);
  const chat = async (body) => {
    const sent = [];
    const message = { from: CHAT, body, type: 'chat', timestamp: 1, id: { _serialized: `m-${body}-${Math.random()}` }, async reply(text) { sent.push(text); } };
    await server.handleInboundMessage('co-1', message, { connectionId: '33333333-3333-4333-8333-333333333333' });
    return sent.join('\n');
  };
  const simulate = (customerMessage, transcript) => server.inject({
    method: 'POST', url: '/v1/coach/simulate', headers: { cookie: login }, payload: { mode: 'ai', grade: false, customerMessage, ...(transcript ? { transcript } : {}) },
  });
  return { server, state, chat, simulate, login, loginAs, llmCalls, sup, agent };
}

module.exports = { harness, sup, agent, CHAT, DEPTS, CHECKED, OFF };
