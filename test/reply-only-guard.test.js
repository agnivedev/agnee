'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createReplyOnlyGuard, isReplyOnlyBlock } = require('../src/reply-only-guard.js');

function fakeDb({ on = true, chatted = false, throwOn = null } = {}) {
  const state = { on, chatted, blocks: [], reads: 0, firstSeen: new Set() };
  return Object.assign(state, {
    enabled: true,
    async getReplyOnly() { if (throwOn === 'setting') throw new Error('db down'); return state.on; },
    async hasContactChatted() { state.reads += 1; if (throwOn === 'history') throw new Error('db down'); return state.chatted; },
    async recordOutboundBlock(_c, { chatId, source }) {
      const first = !state.firstSeen.has(chatId); state.firstSeen.add(chatId);
      state.blocks.push({ chatId, source }); return { first };
    },
  });
}
const quiet = () => { const logs = []; return { logs, warn: (...a) => logs.push(a), info() {} }; };

test('setelan mati: semua kirim lolos tanpa membaca riwayat', async () => {
  const db = fakeDb({ on: false });
  const g = createReplyOnlyGuard({ database: db, logger: quiet() });
  await g.check('c1', '6281@c.us');
  assert.equal(db.reads, 0);
});

test('setelan nyala + belum pernah chat: ditolak dengan reply_only_blocked, tercatat', async () => {
  const db = fakeDb();
  const g = createReplyOnlyGuard({ database: db, logger: quiet() });
  await assert.rejects(() => g.check('c1', '6281@c.us', 'x'), (e) => isReplyOnlyBlock(e) && e.statusCode === 409);
  assert.deepEqual(db.blocks, [{ chatId: '6281@c.us', source: 'x' }]);
});

test('log hanya sekali per chat dan nomor disamarkan', async () => {
  const db = fakeDb(); const log = quiet();
  const g = createReplyOnlyGuard({ database: db, logger: log });
  for (let i = 0; i < 3; i += 1) await assert.rejects(() => g.check('c1', '628123456789@c.us'));
  assert.equal(log.logs.length, 1);
  assert.doesNotMatch(JSON.stringify(log.logs), /628123456789/);
  assert.equal(db.blocks.length, 3);
});

test('kontak yang pernah chat lolos dan hasilnya di-cache', async () => {
  const db = fakeDb({ chatted: true });
  const g = createReplyOnlyGuard({ database: db, logger: quiet() });
  await g.check('c1', '6281@c.us'); await g.check('c1', '6281@c.us');
  assert.equal(db.reads, 1);
});

test('hasil "belum" tidak di-cache: pesan masuk langsung membuka', async () => {
  const db = fakeDb();
  const g = createReplyOnlyGuard({ database: db, logger: quiet() });
  await assert.rejects(() => g.check('c1', '6281@c.us'));
  db.chatted = true;
  await g.check('c1', '6281@c.us');
});

test('grup dikecualikan', async () => {
  const db = fakeDb();
  await createReplyOnlyGuard({ database: db, logger: quiet() }).check('c1', '1203@g.us');
  assert.equal(db.reads, 0);
});

test('database error = tutup (diblokir), bukan lolos', async () => {
  for (const throwOn of ['setting', 'history']) {
    const g = createReplyOnlyGuard({ database: fakeDb({ throwOn }), logger: quiet() });
    await assert.rejects(() => g.check('c1', '6281@c.us'), isReplyOnlyBlock, throwOn);
  }
});

test('tanpa database aktif (mode demo): tidak mengganggu', async () => {
  await createReplyOnlyGuard({ database: { enabled: false }, logger: quiet() }).check('c1', '6281@c.us');
});

test('simulator /v1/coach/simulate tidak terpengaruh reply-only (customer selalu chat dulu)', async () => {
  const { buildApp } = require('../src/server.js');
  const SUP = { id: 'sup-1', userId: 'sup-1', companyId: 'company-1', email: 'sup@toko.test', displayName: 'S', role: 'supervisor', status: 'active', isPlatformAdmin: false };
  const known = {
    enabled: true, connected: true, async connect() {}, async close() {},
    status() { return { driver: 'postgresql', connected: true }; },
    async authenticateUser(e, p) { return e === SUP.email && p === 'password-123' ? SUP : null; },
    async getActiveSessionUser() { return SUP; },
    async setPresence() {},
    async getAiSettings() { return { enabled: true, modelChain: [], identity: 'team_member' }; },
    async getCompanyConfig() { return { planStatus: 'active', status: 'active', knowledgeClient: 'agnee', aiIdentity: 'team_member' }; },
    async getReplyOnly() { return true; },
    async hasContactChatted() { return false; },
    async recordSimulationRun() { return { id: 'run-1' }; },
  };
  const database = new Proxy(known, { get(t, p) { if (p in t) return t[p]; if (p === 'then') return undefined; return async () => (String(p).startsWith('list') ? [] : null); } });
  const llm = { enabled: true, model: 'tiruan', async generateReply(m, o) { return { text: o.purpose === 'simulate' ? 'Rebate masuk tiap Senin, kak.' : '{}', model: 'tiruan', usage: {} }; } };
  const app = await buildApp({ logger: false, startupEnabled: false, demoMode: true, sessionSecret: 'ro-sim', database, llmService: llm });
  try {
    const login = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: SUP.email, password: 'password-123' } });
    const cookie = login.headers['set-cookie'].split(';')[0];
    const out = (await app.inject({ method: 'POST', url: '/v1/coach/simulate', headers: { cookie }, payload: { mode: 'ai', grade: false, customerMessage: 'kapan rebate masuk?' } })).json();
    assert.ok(out.reply);
  } finally { await app.close(); }
});

test('regresi: tidak ada pengiriman WhatsApp mentah di server.js di luar titik yang dijaga', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../src/server.js'), 'utf8')
    .split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
  const count = (re) => (src.match(re) || []).length;
  // definisi + sendOutbound + /v1/messages/send (setelah guard)
  assert.equal(count(/sendTextForUi\(/g), 3, 'pemanggil sendTextForUi baru harus lewat sendOutbound');
  // sendOutbound + balasan langsung ke pesan masuk Cloud API (customer sudah chat)
  assert.equal(count(/cloudApiManager\.sendText\(/g), 2, 'cloudApiManager.sendText baru harus lewat sendOutbound');
  assert.equal(count(/replyOnlyGuard\.check\(/g), 2);
});
