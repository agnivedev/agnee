'use strict';

/**
 * Penerima pemberitahuan serah-terima per company: validasi, duplikat, batas, dua company tanpa
 * kebocoran silang, daftar kosong, peran, audit, dan pesan uji. Tanpa WhatsApp sungguhan
 * (Cloud API ditiru lewat fetch) dan tanpa Postgres; atomisitas di Postgres diuji di bagian bawah.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('../src/database.js');
const { buildApp } = require('../src/server.js');
const team = require('../src/handoff-team.js');

const A = 'co-a';
const B = 'co-b';
const mk = (n, companyId, role) => ({ id: `${n}${n}${n}${n}${n}${n}${n}${n}-${n}${n}${n}${n}-4${n}${n}${n}-8${n}${n}${n}-${n.repeat(12)}`, companyId, email: `u${n}@t.test`, displayName: `User ${n}`, role, status: 'active' });
const ownerA = mk('1', A, 'owner');
const agentA = mk('2', A, 'agent');
const ownerB = mk('3', B, 'owner');
const users = [ownerA, agentA, ownerB].map((u) => ({ ...u, userId: u.id }));
const GRUP = '120363000000000001@g.us';

test('parseRecipient: nomor dinormalkan ke E.164, format salah ditolak', () => {
  assert.equal(team.parseRecipient('0812-3456-7890', '62').value, '+6281234567890');
  assert.equal(team.parseRecipient('+62 812 3456 7890').value, '+6281234567890');
  assert.equal(team.parseRecipient('6281234567890').key, '6281234567890');
  assert.equal(team.parseRecipient('0062 812 3456 7890').value, '+6281234567890');
  for (const bad of ['', '   ', 'abc', '0812abc', '12345', '+0123456789012', '1'.repeat(16), '081234567@c.us', 'x@g.us', '120363@g.us', "62812'; DROP TABLE--", null, 5]) {
    assert.equal(team.parseRecipient(bad).ok, false, String(bad));
  }
  const grup = team.parseRecipient(GRUP.toUpperCase());
  assert.deepEqual([grup.ok, grup.kind, grup.value], [true, 'group', GRUP]);
  assert.equal(team.parseRecipient('628123456789-1600000000@g.us').ok, true, 'id grup lama');
});

test('planAdd/planRemove: duplikat lintas format, batas jumlah, entri lama yang rusak bisa dihapus', () => {
  let plan = team.planAdd(['08123456789'], '+62 812-3456-789', '62');
  assert.deepEqual([plan.ok, plan.code], [false, 'duplicate'], 'format lain, nomor sama');
  assert.equal(team.planAdd([], '0812345678', '62', 1).ok, true);
  assert.deepEqual(team.planAdd(['+628111111111'], '0812345678', '62', 1).code, 'limit_reached');
  plan = team.planRemove(['08123456789', GRUP], '+628123456789', '62');
  assert.deepEqual([plan.ok, plan.next], [true, [GRUP]], 'hapus lewat nomor format lain');
  plan = team.planRemove(['sampah??'], 'sampah??', '62');
  assert.equal(plan.ok, true, 'entri rusak dari SQL lama tetap bisa dibuang');
  assert.equal(team.planRemove([], '0812345678', '62').code, 'not_found');
  assert.deepEqual(team.planAdd(undefined, '0812345678', '62').next, ['+62812345678'], 'daftar kosong/null tidak crash');
});

async function boot(t) {
  const state = { lists: { [A]: ['08123456789'], [B]: [] }, audit: [], sent: [] };
  const realFetch = global.fetch;
  global.fetch = async (url, init) => {
    if (String(url).startsWith('https://graph.facebook.com/')) {
      const body = JSON.parse(init.body);
      state.sent.push(body);
      return new Response(JSON.stringify({ messages: [{ id: `wamid.${state.sent.length}` }] }), { status: 200 });
    }
    return realFetch(url, init);
  };
  t.after(() => { global.fetch = realFetch; });
  const known = {
    enabled: true, connected: true,
    async connect() {}, async close() {},
    status() { return { driver: 'postgresql', connected: true }; },
    async authenticateUser(email, password) { return password === 'pass-12345' ? users.find((u) => u.email === email) || null : null; },
    async getActiveSessionUser(id) { return users.find((u) => u.id === id) || null; },
    async getCompanyConfig() { return { planStatus: 'active', status: 'active', whatsappProvider: 'cloud_api' }; },
    async getCompanyName(c) { return c === A ? 'Toko A' : 'Toko B'; },
    async listTeamMembers(c) { return users.filter((u) => u.companyId === c); },
    async getHandoffNotifyNumbers(c) { return [...(state.lists[c] || [])]; },
    async mutateHandoffNotifyNumbers(c, mutate) {
      const plan = mutate([...(state.lists[c] || [])]);
      if (plan.ok) state.lists[c] = plan.next;
      return plan;
    },
    async recordAuditLog(row, c) { state.audit.push({ ...row, companyId: c }); return { id: state.audit.length }; },
    async recordCloudMessage() {},
    async getCloudChatNumber() { return { id: 'n1', phoneNumberId: 'pn-1', accessToken: 'tok', isActive: true, status: 'connected' }; },
  };
  const database = new Proxy(known, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === 'then') return undefined;
      return async () => (String(prop).startsWith('list') ? [] : null);
    },
  });
  const app = await buildApp({ logger: false, startupEnabled: false, demoMode: false, database, sessionSecret: 'handoff-team' });
  t.after(() => app.close());
  const login = async (u) => (await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: u.email, password: 'pass-12345' } })).headers['set-cookie'].split(';')[0];
  const call = (cookie, method, url, payload) => app.inject({ method, url, headers: { cookie }, payload });
  return { state, call, a: await login(ownerA), agent: await login(agentA), b: await login(ownerB) };
}

test('daftar kosong tidak crash; company lain tidak melihat milik A', async (t) => {
  const { call, a, b } = await boot(t);
  const lb = await call(b, 'GET', '/v1/handoff-team');
  assert.equal(lb.statusCode, 200, lb.body);
  assert.deepEqual(lb.json().recipients, []);
  const la = (await call(a, 'GET', '/v1/handoff-team')).json();
  assert.deepEqual(la.recipients.map((r) => r.value), ['+628123456789']);
  assert.equal(la.max, team.MAX_RECIPIENTS);
  const kosong = await call(b, 'POST', '/v1/handoff-team/test', {});
  assert.deepEqual([kosong.statusCode, kosong.json().code], [409, 'no_recipients']);
});

test('hanya supervisor/owner: agent ditolak di semua rute', async (t) => {
  const { call, agent, state } = await boot(t);
  for (const [m, u, p] of [['GET', '/v1/handoff-team'], ['POST', '/v1/handoff-team', { recipient: '0812999999' }], ['DELETE', '/v1/handoff-team?recipient=0812345678'], ['POST', '/v1/handoff-team/test', {}]]) {
    assert.equal((await call(agent, m, u, p)).statusCode, 403, `${m} ${u}`);
  }
  assert.deepEqual(state.lists[A], ['08123456789']);
  assert.equal(state.audit.length, 0);
});

test('tambah: validasi, duplikat, batas; hapus; tiap perubahan tercatat di audit company yang benar', async (t) => {
  const { call, a, b, state } = await boot(t);
  assert.equal((await call(a, 'POST', '/v1/handoff-team', { recipient: 'bukan nomor' })).json().code, 'invalid_format');
  assert.equal((await call(a, 'POST', '/v1/handoff-team', { recipient: '123@g.us' })).json().code, 'invalid_group_id');
  const dup = await call(a, 'POST', '/v1/handoff-team', { recipient: '+62 812 3456 789' });
  assert.deepEqual([dup.statusCode, dup.json().code], [409, 'duplicate']);
  assert.equal((await call(a, 'POST', '/v1/handoff-team', {})).statusCode, 400);

  let res = await call(a, 'POST', '/v1/handoff-team', { recipient: GRUP });
  assert.equal(res.statusCode, 201, res.body);
  assert.equal(res.json().recipients.find((r) => r.kind === 'group').warning, 'group_unsupported', 'Cloud API tidak mengirim ke grup');
  assert.deepEqual(state.lists[B], [], 'company B tidak tersentuh');

  for (let i = 0; i < team.MAX_RECIPIENTS; i += 1) await call(a, 'POST', '/v1/handoff-team', { recipient: `+6285000000${String(i).padStart(2, '0')}` });
  const penuh = await call(a, 'POST', '/v1/handoff-team', { recipient: '+62859999999' });
  assert.deepEqual([penuh.statusCode, penuh.json().code], [409, 'limit_reached']);
  assert.equal(state.lists[A].length, team.MAX_RECIPIENTS);

  assert.equal((await call(a, 'DELETE', `/v1/handoff-team?recipient=${encodeURIComponent(GRUP)}`)).statusCode, 200);
  assert.equal((await call(a, 'DELETE', `/v1/handoff-team?recipient=${encodeURIComponent(GRUP)}`)).statusCode, 404);
  assert.equal((await call(b, 'DELETE', '/v1/handoff-team?recipient=08123456789')).statusCode, 404, 'B tidak bisa menghapus milik A');
  assert.ok(state.lists[A].includes('08123456789'));

  const actions = state.audit.map((x) => [x.companyId, x.action, x.actorUserId, x.entityType]);
  assert.ok(actions.every(([c, , actor, type]) => c === A && actor === ownerA.id && type === 'handoff_team'));
  assert.ok(actions.some(([, act]) => act === 'handoff_team.added') && actions.some(([, act]) => act === 'handoff_team.removed'));
  assert.equal(state.audit.filter((x) => x.action === 'handoff_team.removed').length, 1, 'hapus gagal (404) tidak dicatat');
  assert.equal(state.audit.filter((x) => x.action === 'handoff_team.added').length, team.MAX_RECIPIENTS - 1, 'tambah ditolak (duplikat/batas/salah) tidak dicatat');
});

test('pesan uji: terkirim hanya ke daftar company sendiri, ada jeda, tercatat', async (t) => {
  const { call, a, b, state } = await boot(t);
  await call(a, 'POST', '/v1/handoff-team', { recipient: '+6281300000001' });
  const res = await call(a, 'POST', '/v1/handoff-team/test', {});
  assert.equal(res.statusCode, 200, res.body);
  assert.deepEqual([res.json().sent, res.json().failed], [2, 0]);
  assert.deepEqual(state.sent.map((m) => m.to).sort(), ['628123456789@c.us', '6281300000001@c.us']);
  assert.ok(state.sent.every((m) => /Pesan uji dari Agnee \(Toko A\)/.test(m.text?.body || '')));
  const lagi = await call(a, 'POST', '/v1/handoff-team/test', {});
  assert.deepEqual([lagi.statusCode, lagi.json().code], [429, 'cooldown']);
  const satu = await call(b, 'POST', '/v1/handoff-team/test', { recipient: '08123456789' });
  assert.equal(satu.statusCode, 404, 'B kosong; nomor A tidak bisa dipakai lewat B');
  assert.equal(state.audit.filter((x) => x.action === 'handoff_team.test_sent').length, 1);
});

const DB_URL = process.env.DATABASE_URL;
test('Postgres: mutateHandoffNotifyNumbers atomik, per company, dan batal tidak menulis', { skip: !DB_URL && 'DATABASE_URL tidak diset' }, async (t) => {
  const db = new Database({ connectionString: DB_URL, logger: { info() {}, warn() {} } });
  await db.connect();
  const q = (sql, params) => db.pool.query(sql, params);
  const stamp = Date.now();
  const { rows: [x] } = await q("INSERT INTO companies (slug, name) VALUES ($1, 'Tim X') RETURNING id", [`tim-x-${stamp}`]);
  const { rows: [y] } = await q("INSERT INTO companies (slug, name) VALUES ($1, 'Tim Y') RETURNING id", [`tim-y-${stamp}`]);
  t.after(async () => { await q('DELETE FROM companies WHERE id = ANY($1::uuid[])', [[x.id, y.id]]); await db.pool.end(); });

  assert.deepEqual(await db.getHandoffNotifyNumbers(x.id), [], 'bawaan kosong');
  // 8 penambahan bersamaan (batas 5): tidak ada yang hilang/ditimpa, tidak melewati batas.
  const hasil = await Promise.all(Array.from({ length: 8 }, (_, i) => db.mutateHandoffNotifyNumbers(x.id, (cur) => team.planAdd(cur, `+6281200000${i}0`, '62', 5))));
  assert.equal(hasil.filter((r) => r.ok).length, 5);
  assert.equal(hasil.filter((r) => r.code === 'limit_reached').length, 3);
  assert.equal((await db.getHandoffNotifyNumbers(x.id)).length, 5);
  assert.deepEqual(await db.getHandoffNotifyNumbers(y.id), [], 'company lain tak tersentuh');
  const dup = await db.mutateHandoffNotifyNumbers(x.id, (cur) => team.planAdd(cur, '+62 812 0000 000', '62'));
  assert.equal(dup.code, 'duplicate');
  const del = await db.mutateHandoffNotifyNumbers(x.id, (cur) => team.planRemove(cur, '+628120000000', '62'));
  assert.equal(del.ok, true);
  assert.equal((await db.getHandoffNotifyNumbers(x.id)).length, 4);
  assert.equal((await db.mutateHandoffNotifyNumbers('00000000-0000-4000-8000-000000000000', () => ({ ok: true, next: [] }))).code, 'company_not_found');
});
