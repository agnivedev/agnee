'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildApp } = require('../src/server');

const OWNER = {
  id: 'owner-a', userId: 'owner-a', companyId: 'company-a', email: 'a@toko.test',
  displayName: 'Owner A', role: 'owner', status: 'active', isPlatformAdmin: false,
};
const AGENT = { ...OWNER, id: 'agent-a', userId: 'agent-a', email: 'agent@toko.test', role: 'agent' };

function fakeDatabase() {
  const known = {
    enabled: true, connected: true,
    async connect() {}, async close() {},
    status() { return { driver: 'postgresql', connected: true }; },
    async ping() { return { driver: 'postgresql', connected: true, enabled: true }; },
    async authenticateUser(email, password) { return [OWNER, AGENT].find((u) => u.email === email && password === 'password-123') || null; },
    async getActiveSessionUser(userId) { return [OWNER, AGENT].find((u) => u.id === userId) || null; },
    async setPresence() {},
    async getCompanyConfig() { return { planStatus: 'active', status: 'active' }; },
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
  const app = await buildApp({ logger: false, startupEnabled: false, demoMode: true, sessionSecret: 'wa-delete', database: fakeDatabase() });
  t.after(() => app.close());
  const login = async (user) => {
    const res = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: user.email, password: 'password-123' } });
    return { cookie: res.headers['set-cookie'].split(';')[0] };
  };
  const call = (who, chatId, payload) => app.inject({
    method: 'POST', url: `/v1/chats/${encodeURIComponent(chatId)}/wa-delete`, headers: { cookie: who.cookie }, payload,
  });
  return { call, owner: await login(OWNER), agent: await login(AGENT) };
}

test('hapus chat WA: hanya supervisor, wajib confirm + connectionId, grup ditolak, nomor asing 404', async (t) => {
  const { call, owner, agent } = await setup(t);
  const body = { confirm: true, connectionId: 'conn-x' };
  assert.equal((await call(agent, '123@lid', body)).statusCode, 403);
  assert.equal((await call(owner, '123@lid', { confirm: true })).statusCode, 400);
  assert.equal((await call(owner, '123@lid', { confirm: false, connectionId: 'conn-x' })).statusCode, 400);
  assert.equal((await call(owner, '123-456@g.us', body)).statusCode, 400);
  assert.equal((await call(owner, '123@lid', body)).statusCode, 404);
});
