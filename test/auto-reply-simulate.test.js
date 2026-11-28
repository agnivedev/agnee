'use strict';

// /v1/coach/simulate sejalur dengan chat sungguhan: balasan otomatis WA Business dilewati.
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildApp } = require('../src/server');

const SUP = {
  id: 'sup-1', userId: 'sup-1', companyId: 'company-1', email: 'sup@toko.test',
  displayName: 'Supervisor', role: 'supervisor', status: 'active', isPlatformAdmin: false,
};

function fakeDatabase() {
  const known = {
    enabled: true, connected: true,
    async connect() {}, async close() {},
    status() { return { driver: 'postgresql', connected: true }; },
    async ping() { return { driver: 'postgresql', connected: true, enabled: true }; },
    async authenticateUser(email, password) { return email === SUP.email && password === 'password-123' ? SUP : null; },
    async getActiveSessionUser(userId) { return userId === SUP.id ? SUP : null; },
    async setPresence() {},
    async getAiSettings() { return { enabled: true, modelChain: [], identity: 'team_member' }; },
    async getCompanyConfig() { return { planStatus: 'active', status: 'active', knowledgeClient: 'agnee', aiIdentity: 'team_member' }; },
    async recordSimulationRun() { return { id: 'run-1' }; },
  };
  return new Proxy(known, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === 'then') return undefined;
      return async () => (String(prop).startsWith('list') ? [] : null);
    },
  });
}

async function setup(t) {
  let calls = 0;
  const llm = {
    enabled: true, model: 'tiruan',
    async generateReply(message, options) {
      if (options.purpose !== 'simulate') return { text: '{}', model: 'tiruan', usage: {} };
      calls += 1;
      return { text: 'Rebate masuk tiap Senin, kak.', model: 'tiruan', usage: {} };
    },
  };
  const app = await buildApp({ logger: false, startupEnabled: false, demoMode: true, sessionSecret: 'auto-sim', database: fakeDatabase(), llmService: llm });
  t.after(() => app.close());
  const login = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: SUP.email, password: 'password-123' } });
  const cookie = login.headers['set-cookie'].split(';')[0];
  const say = async (customerMessage) => (await app.inject({
    method: 'POST', url: '/v1/coach/simulate', headers: { cookie }, payload: { mode: 'ai', grade: false, customerMessage },
  })).json();
  return { say, calls: () => calls };
}

test('simulator: dua kalimat balasan otomatis tidak dibalas', async (t) => {
  const { say, calls } = await setup(t);
  for (const text of ['Terima kasih telah menghubungi kami. Jam operasional 09.00-17.00', 'Ini adalah pesan otomatis']) {
    const out = await say(text);
    assert.equal(out.reply, null);
    assert.equal(out.skipped, 'auto_reply');
  }
  assert.equal(calls(), 0);
});

test('simulator: customer asli tidak terlewat', async (t) => {
  const { say, calls } = await setup(t);
  for (const text of ['terima kasih sudah menghubungi saya, kapan rebate masuk?', 'Kak saya dapat pesan otomatis, rebate kapan masuk?', 'mau tanya cara withdraw']) {
    const out = await say(text);
    assert.ok(out.reply, text);
    assert.equal(out.skipped, undefined);
  }
  assert.equal(calls(), 3);
});
