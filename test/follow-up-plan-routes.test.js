'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildApp } = require('../src/server');

/*
 * Rute jadwal tindak lanjut: simpan dinormalisasi, produk company lain
 * ditolak, dan "Isi pakai AI" membaca playbook produk lalu mengembalikan draf
 * dengan bentuk persis yang diminta (tidak disimpan).
 */

const OWNER = {
  id: 'owner-p', userId: 'owner-p', companyId: 'beweix', email: 'owner@beweix.test',
  displayName: 'Owner', role: 'owner', status: 'active', isPlatformAdmin: false,
};
const PRODUCT = '11111111-1111-4111-8111-111111111111';

async function setup(t) {
  const saved = [];
  const seen = [];
  const llm = {
    enabled: true, model: 'tiruan',
    async generateReply(message, options) {
      seen.push({ message, purpose: options.purpose });
      return { text: '{"days":[{"slots":[{"hour":10,"goal":"ingatkan","text":"tanya kabar"}]},{"slots":[{"hour":14,"goal":"promo","text":"promo dari playbook"}]}]}', usage: {} };
    },
  };
  const known = {
    enabled: true, connected: true,
    async connect() {}, async close() {},
    status() { return { driver: 'postgresql', connected: true }; },
    async ping() { return { driver: 'postgresql', connected: true, enabled: true }; },
    async authenticateUser(email, password) { return email === OWNER.email && password === 'password-123' ? OWNER : null; },
    async getActiveSessionUser(userId) { return userId === OWNER.id ? OWNER : null; },
    async setPresence() {},
    async getAiSettings() { return { enabled: true, modelChain: [], identity: 'chatbot' }; },
    async getCompanyConfig() { return { planStatus: 'active', status: 'active', knowledgeClient: 'agnee', aiIdentity: 'chatbot' }; },
    async listPlaybookProducts() { return [{ id: PRODUCT, name: 'Nila CGI', active: true }]; },
    async listPlaybookDocs(companyId, productId) {
      return productId ? [{ kind: 'followup', contentMd: 'Promo Nila: gratis konsultasi.' }] : [];
    },
    async listFollowUpPlans() { return [{ productId: PRODUCT, days: [] }]; },
    async saveFollowUpPlan(plan) { saved.push(plan); return plan; },
  };
  const database = new Proxy(known, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === 'then') return undefined;
      return async () => (String(prop).startsWith('list') ? [] : null);
    },
  });
  const app = await buildApp({ logger: false, startupEnabled: false, demoMode: true, sessionSecret: 'fu-plan', database, llmService: llm });
  t.after(() => app.close());
  const login = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: OWNER.email, password: 'password-123' } });
  const cookie = login.headers['set-cookie'].split(';')[0];
  return { app, cookie, saved, seen };
}

test('GET jadwal mengembalikan produk, tujuan, dan batas', async (t) => {
  const { app, cookie } = await setup(t);
  const res = await app.inject({ method: 'GET', url: '/v1/follow-up/plans', headers: { cookie } });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.deepEqual(body.products, [{ id: PRODUCT, name: 'Nila CGI' }]);
  assert.ok(body.goals.includes('promo'));
  assert.deepEqual(body.limits, { maxDays: 14, maxSlots: 3, maxStageMessages: 3, firstHour: 8, lastHour: 20 });
});

test('PUT menyimpan jadwal ternormalisasi; hari kosong di ujung dibuang', async (t) => {
  const { app, cookie, saved } = await setup(t);
  const res = await app.inject({
    method: 'PUT', url: '/v1/follow-up/plans', headers: { cookie },
    payload: { productId: PRODUCT, days: [{ slots: [{ hour: 19, mode: 'ai' }, { hour: 9, mode: 'manual', text: 'Halo {nama}' }] }, { slots: [] }] },
  });
  assert.equal(res.statusCode, 200);
  assert.equal(saved[0].days.length, 1);
  assert.deepEqual(saved[0].days[0].slots.map((s) => s.hour), [9, 19]);
});

test('PUT menolak produk yang bukan milik company dan slot lebih dari 3', async (t) => {
  const { app, cookie, saved } = await setup(t);
  const foreign = await app.inject({
    method: 'PUT', url: '/v1/follow-up/plans', headers: { cookie },
    payload: { productId: '22222222-2222-4222-8222-222222222222', days: [] },
  });
  assert.equal(foreign.statusCode, 404);
  const tooMany = await app.inject({
    method: 'PUT', url: '/v1/follow-up/plans', headers: { cookie },
    payload: { days: [{ slots: [{ hour: 8 }, { hour: 9 }, { hour: 10 }, { hour: 11 }] }] },
  });
  assert.equal(tooMany.statusCode, 400);
  assert.equal(saved.length, 0);
});

test('Isi pakai AI membaca playbook produk dan mengembalikan draf ukuran persis', async (t) => {
  const { app, cookie, seen, saved } = await setup(t);
  const res = await app.inject({
    method: 'POST', url: '/v1/follow-up/plans/ai-fill', headers: { cookie },
    payload: { productId: PRODUCT, dayCount: 3, perDay: 1 },
  });
  assert.equal(res.statusCode, 200);
  const { days } = res.json();
  assert.equal(days.length, 3);
  assert.equal(days[1].slots[0].goal, 'promo');
  assert.equal(days[2].slots[0].goal, 'penutup');
  assert.equal(seen[0].purpose, 'follow_up_plan');
  assert.match(seen[0].message, /Promo Nila/);
  assert.equal(saved.length, 0, 'draf tidak disimpan');
});
