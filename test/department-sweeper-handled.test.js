'use strict';

/**
 * Audit grup ESBEJE 18 Nov (temuan 7): pertanyaan tetap diingatkan ke grup walau customer sudah
 * ditangani CS (datang ke toko, dibalas manual). Penyapu kini menutupnya tanpa pengingat.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildApp } = require('../src/server');

const CHAT = '62811@c.us';
const ROW = {
  id: 'aaaaaa00-0000-4000-8000-000000000001', companyId: 'co-1', departmentId: 'd1', chatId: CHAT,
  question: 'Minimal order pasir eceran?', reminderCount: 1, final: false, createdAt: new Date('2026-11-17T04:26:00Z'),
  department: 'Management', whatsappGroupId: '120363@g.us', members: [{ userId: 'u1', whatsappNumber: '628123456789' }], payload: null,
};

async function harness(t, { lastHumanAt = null, routingMode = 'ai', kind = 'general' } = {}) {
  const state = { closed: [], outbound: [] };
  const known = {
    enabled: true, connected: true,
    async connect() {}, async close() {},
    status() { return { driver: 'postgresql', connected: true }; },
    async claimDueDepartmentReminders() { return [{ ...ROW, kind }]; },
    async getLastHumanReplyAt() { return lastHumanAt; },
    async getConversationRouting() { return { chatId: CHAT, mode: routingMode }; },
    async closeDepartmentQuestion(id) { state.closed.push(id); return { id }; },
    async recordOutboundReply(entry) { state.outbound.push(entry); return entry; },
  };
  const database = new Proxy(known, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === 'then') return undefined;
      return async () => (String(prop).startsWith('list') ? [] : null);
    },
  });
  const server = await buildApp({ logger: false, startupEnabled: false, demoMode: true, database, llmService: { enabled: false }, sessionSecret: 'sweeper-handled' });
  t.after(() => server.close());
  return { server, state };
}

test('CS sudah membalas sesudah pertanyaan dibuat: ditutup, tanpa pengingat', async (t) => {
  const { server, state } = await harness(t, { lastHumanAt: new Date('2026-11-17T05:00:00Z') });
  await server.sweepDepartmentQuestionsForTest();
  assert.deepEqual(state.closed, [ROW.id]);
  assert.equal(state.outbound.length, 0);
});

test('chat dipegang manusia: ditutup, tanpa pengingat', async (t) => {
  const { server, state } = await harness(t, { routingMode: 'human' });
  await server.sweepDepartmentQuestionsForTest();
  assert.deepEqual(state.closed, [ROW.id]);
});

test('balasan CS sebelum pertanyaan dibuat tidak menutup; pengingat tetap jalan', async (t) => {
  const { server, state } = await harness(t, { lastHumanAt: new Date('2026-11-17T04:00:00Z') });
  await server.sweepDepartmentQuestionsForTest();
  assert.deepEqual(state.closed, []);
});

test('review P1: pertanyaan kendaraan Lalamove tidak ditutup walau chat dipegang manusia', async (t) => {
  const { server, state } = await harness(t, { routingMode: 'human', kind: 'lalamove_vehicle' });
  await server.sweepDepartmentQuestionsForTest();
  assert.deepEqual(state.closed, []);
});
