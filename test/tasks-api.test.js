'use strict';

/** API /v1/tasks/items* dan /v1/tasks/settings di atas Postgres asli, termasuk isolasi antar company. */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildApp } = require('../src/server');
const { seed } = require('./support/tasks-pg');

const SKIP = !process.env.DATABASE_URL && 'DATABASE_URL tidak diset';
const PASS = 'pass-12345';
const CHAT = '628111222333@c.us';

async function boot(t) {
  const s = await seed(t, 'tapi');
  const users = [s.owner, s.finance1, s.finance2, s.outsider, s.ownerB];
  const overrides = {
    async authenticateUser(email, pw) { return pw === PASS ? users.find((u) => u.email === email) || null : null; },
    async getActiveSessionUser(id) { const u = users.find((x) => x.id === id); return u ? { ...u, isPlatformAdmin: false } : null; },
    async setPresence() {}, async setLastCompany() {}, async close() {}, async connect() {},
    async listCompaniesForUser(id) { const u = users.find((x) => x.id === id); return [{ id: u.companyId }]; },
  };
  const database = new Proxy(s.db, {
    get(target, prop) {
      if (prop in overrides) return overrides[prop];
      const v = target[prop];
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
  const app = await buildApp({ logger: false, startupEnabled: false, demoMode: true, database, sessionSecret: 'tasks-api', llmEnabled: false });
  t.after(() => app.close());
  const cookies = new Map();
  const as = async (u) => {
    if (!cookies.has(u.id)) {
      const login = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: u.email, password: PASS } });
      assert.equal(login.statusCode, 200, login.body);
      cookies.set(u.id, login.headers['set-cookie'].split(';')[0]);
    }
    return (method, url, payload) => app.inject({ method, url, headers: { cookie: cookies.get(u.id) }, ...(payload ? { payload } : {}) });
  };
  return { ...s, app, as };
}

test('supervisor membuat task untuk departemen; anggota departemen melihat, menyelesaikan; pembuat dikabari', { skip: SKIP }, async (t) => {
  const c = await boot(t);
  const owner = await c.as(c.owner);
  const created = await owner('POST', '/v1/tasks/items', { title: 'Cek transfer Budi', body: 'Rp 1.200.000', assigneeKind: 'department', assigneeId: c.financeDept, chatId: CHAT, priority: 'high' });
  assert.equal(created.statusCode, 201, created.body);
  const task = created.json().task;
  assert.equal(task.assigneeName, 'Finance');
  assert.ok(task.dueAt, 'tenggat dari SLA');
  assert.equal((await c.q("SELECT count(*)::int AS n FROM notifications WHERE company_id = $1 AND kind = 'task'", [c.a])).rows[0].n, 2, 'dua anggota Finance dilonceng');

  const fin = await c.as(c.finance1);
  const mine = (await fin('GET', '/v1/tasks/items?filter=mine')).json().tasks;
  assert.deepEqual(mine.map((x) => x.id), [task.id]);
  const out = await c.as(c.outsider);
  assert.deepEqual((await out('GET', '/v1/tasks/items?filter=mine')).json().tasks, [], 'anggota departemen lain tidak melihat');
  assert.equal((await out('PATCH', `/v1/tasks/items/${task.id}`, { status: 'done' })).statusCode, 403);

  const done = await fin('PATCH', `/v1/tasks/items/${task.id}`, { status: 'done', result: 'Sudah masuk' });
  assert.equal(done.statusCode, 200, done.body);
  assert.equal(done.json().task.status, 'done');
  assert.equal((await c.q("SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND body LIKE 'Tugas selesai%'", [c.owner.id])).rows[0].n, 1, 'pembuat dikabari');
  assert.equal((await fin('PATCH', `/v1/tasks/items/${task.id}`, { title: 'diubah' })).statusCode, 403, 'pemegang bukan pembuat tak boleh mengubah isi');
});

test('task untuk AI: hanya supervisor, wajib chat; tersimpan dengan peringatan bila eksekusi mati', { skip: SKIP }, async (t) => {
  const c = await boot(t);
  const fin = await c.as(c.finance1);
  const denied = await fin('POST', '/v1/tasks/items', { title: 'Follow up Budi', assigneeKind: 'ai', chatId: CHAT });
  assert.equal(denied.statusCode, 403);
  const owner = await c.as(c.owner);
  assert.equal((await owner('POST', '/v1/tasks/items', { title: 'Follow up Budi', assigneeKind: 'ai' })).statusCode, 400, 'tanpa chat');
  const ok = await owner('POST', '/v1/tasks/items', { title: 'Follow up Budi besok jam 10', assigneeKind: 'ai', chatId: CHAT, dueAt: '2026-12-31T10:00:00+07:00' });
  assert.equal(ok.statusCode, 201, ok.body);
  assert.match(ok.json().warning, /belum dinyalakan/);
  assert.equal(ok.json().task.execStatus, 'queued');
  assert.deepEqual((await owner('GET', '/v1/tasks/items?filter=ai')).json().tasks.map((x) => x.title), ['Follow up Budi besok jam 10']);
  assert.deepEqual((await fin('GET', '/v1/tasks/items?filter=ai')).json().tasks, [], 'anggota tak melihat task AI milik orang lain');
});

test('saringan layar: untuk saya, untuk AI, dari AI, per departemen + pertanyaan departemen sebagai task', { skip: SKIP }, async (t) => {
  const c = await boot(t);
  const owner = await c.as(c.owner);
  const ids = {};
  for (const [key, body] of Object.entries({
    forMe: { title: 'Untuk Finance1', assigneeKind: 'user', assigneeId: c.finance1.id },
    forAi: { title: 'Untuk AI', assigneeKind: 'ai', chatId: CHAT },
    gudang: { title: 'Untuk Gudang', assigneeKind: 'department', assigneeId: c.gudangDept },
  })) ids[key] = (await owner('POST', '/v1/tasks/items', body)).json().task.id;
  await c.db.createTask({ title: 'Dibuat AI', assigneeKind: 'department', assigneeId: c.financeDept, chatId: CHAT, createdByKind: 'ai' }, c.a);
  const dq = await c.db.createDepartmentQuestion({ departmentId: c.financeDept, chatId: CHAT, customerText: 'ada MU 480?', question: 'Stok MU 480 ada?' }, c.a);

  const titles = async (who, qs) => (await (await c.as(who))('GET', `/v1/tasks/items?${qs}`)).json().tasks.map((x) => x.title).sort();
  assert.deepEqual(await titles(c.finance1, 'filter=mine'), ['Dibuat AI', 'Stok MU 480 ada?', 'Untuk Finance1'].sort());
  assert.deepEqual(await titles(c.owner, 'filter=ai'), ['Untuk AI']);
  assert.deepEqual(await titles(c.owner, 'filter=from_ai'), ['Dibuat AI', 'Stok MU 480 ada?'].sort());
  assert.deepEqual(await titles(c.owner, `filter=department&departmentId=${c.gudangDept}`), ['Untuk Gudang']);
  assert.deepEqual(await titles(c.outsider, 'filter=department'), ['Untuk Gudang'], 'anggota hanya melihat departemennya');
  const all = (await owner('GET', '/v1/tasks/items?filter=from_ai')).json();
  const virtual = all.tasks.find((x) => x.source === 'department_question');
  assert.equal(virtual.id, dq.id);
  assert.equal(virtual.kind, 'department_question');
  assert.deepEqual(all.departments.map((d) => d.name).sort(), ['Finance', 'Gudang']);
  assert.equal((await owner('PATCH', `/v1/tasks/items/${dq.id}`, { status: 'done' })).statusCode, 404, 'task virtual dijawab lewat jalur departemen, bukan di sini');
});

test('isolasi antar company: daftar, ubah, dan pemegang lintas company ditolak', { skip: SKIP }, async (t) => {
  const c = await boot(t);
  const owner = await c.as(c.owner);
  const ownerB = await c.as(c.ownerB);
  const task = (await owner('POST', '/v1/tasks/items', { title: 'Rahasia A', assigneeKind: 'department', assigneeId: c.financeDept })).json().task;
  assert.deepEqual((await ownerB('GET', '/v1/tasks/items')).json().tasks, []);
  assert.equal((await ownerB('PATCH', `/v1/tasks/items/${task.id}`, { status: 'cancelled' })).statusCode, 404);
  assert.equal((await ownerB('POST', '/v1/tasks/items', { title: 'x', assigneeKind: 'department', assigneeId: c.financeDept })).statusCode, 400, 'departemen company A');
  assert.equal((await ownerB('POST', '/v1/tasks/items', { title: 'x', assigneeKind: 'user', assigneeId: c.finance1.id })).statusCode, 400, 'anggota company A');
  assert.equal((await c.db.getTask(task.id, c.a)).status, 'open', 'tidak berubah');
  await ownerB('PUT', '/v1/tasks/settings', { aiTaskRun: true });
  assert.equal((await c.db.getTaskSettings(c.a)).aiTaskRun, false, 'saklar company A tak ikut');
});

test('pindah pemegang: supervisor/pembuat saja; ke AI hanya supervisor; pemegang baru dilonceng', { skip: SKIP }, async (t) => {
  const c = await boot(t);
  const owner = await c.as(c.owner);
  const task = (await owner('POST', '/v1/tasks/items', { title: 'Kirim penawaran', assigneeKind: 'user', assigneeId: c.finance1.id, chatId: CHAT })).json().task;
  const moved = await owner('PATCH', `/v1/tasks/items/${task.id}`, { assigneeKind: 'department', assigneeId: c.gudangDept });
  assert.equal(moved.statusCode, 200, moved.body);
  assert.equal(moved.json().task.assigneeName, 'Gudang');
  assert.equal((await c.q("SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND body LIKE 'Tugas dipindahkan%'", [c.outsider.id])).rows[0].n, 1);
  const out = await c.as(c.outsider);
  assert.equal((await out('PATCH', `/v1/tasks/items/${task.id}`, { assigneeKind: 'ai' })).statusCode, 403, 'anggota Gudang bukan pembuat');
  const toAi = await owner('PATCH', `/v1/tasks/items/${task.id}`, { assigneeKind: 'ai' });
  assert.equal(toAi.statusCode, 200, toAi.body);
  assert.equal(toAi.json().task.execStatus, 'queued');
  assert.equal((await owner('PATCH', `/v1/tasks/items/${task.id}`, { assigneeId: c.finance1.id })).statusCode, 400, 'assigneeId tanpa assigneeKind');
});

test('saklar task: anggota boleh membaca, hanya supervisor mengubah, validasi batas', { skip: SKIP }, async (t) => {
  const c = await boot(t);
  const fin = await c.as(c.finance1);
  const owner = await c.as(c.owner);
  assert.deepEqual((await fin('GET', '/v1/tasks/settings')).json(), { aiTaskCreate: false, aiTaskRun: false, aiTaskDailyLimit: null, dailyLimitEffective: 10 });
  assert.equal((await fin('PUT', '/v1/tasks/settings', { aiTaskRun: true })).statusCode, 403);
  assert.equal((await owner('PUT', '/v1/tasks/settings', { aiTaskDailyLimit: 0 })).statusCode, 400);
  const on = await owner('PUT', '/v1/tasks/settings', { aiTaskRun: true, aiTaskCreate: true, aiTaskDailyLimit: 20 });
  assert.deepEqual(on.json(), { aiTaskCreate: true, aiTaskRun: true, aiTaskDailyLimit: 20, dailyLimitEffective: 20 });
  assert.equal((await c.q("SELECT count(*)::int AS n FROM audit_logs WHERE company_id = $1 AND action = 'task_settings.changed'", [c.a])).rows[0].n, 1);
  const created = await owner('POST', '/v1/tasks/items', { title: 'Follow up', assigneeKind: 'ai', chatId: CHAT });
  assert.equal(created.json().warning, undefined, 'eksekusi menyala: tanpa peringatan');
});

test('Tasks chat lama tetap jalan: /v1/tasks tidak terpengaruh', { skip: SKIP }, async (t) => {
  const c = await boot(t);
  const owner = await c.as(c.owner);
  const res = await owner('GET', '/v1/tasks');
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { tasks: [] });
});
