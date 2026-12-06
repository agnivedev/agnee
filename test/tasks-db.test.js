'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { seed } = require('./support/tasks-pg');

const SKIP = !process.env.DATABASE_URL && 'DATABASE_URL tidak diset';
const CHAT = '628111222333@c.us';

test('tasks: saklar mati bawaan, patch parsial, per company', { skip: SKIP }, async (t) => {
  const s = await seed(t);
  assert.deepEqual(await s.db.getTaskSettings(s.a), { aiTaskCreate: false, aiTaskRun: false, aiTaskDailyLimit: null });
  let got = await s.db.setTaskSettings(s.a, { aiTaskRun: true });
  assert.deepEqual([got.aiTaskCreate, got.aiTaskRun], [false, true]);
  got = await s.db.setTaskSettings(s.a, { aiTaskDailyLimit: 3, aiTaskCreate: true });
  assert.deepEqual([got.aiTaskCreate, got.aiTaskRun, got.aiTaskDailyLimit], [true, true, 3]);
  assert.equal((await s.db.getTaskSettings(s.b)).aiTaskRun, false, 'company lain tidak ikut');
});

test('tasks: buat, daftar, selesai; pemegang harus anggota/departemen company yang sama', { skip: SKIP }, async (t) => {
  const s = await seed(t);
  const task = await s.db.createTask({ title: 'Cek transfer Budi', assigneeKind: 'department', assigneeId: s.financeDept, chatId: CHAT, priority: 'high', createdByKind: 'ai' }, s.a);
  assert.equal(task.assigneeName, 'Finance');
  assert.equal(task.createdByKind, 'ai');
  assert.equal(task.execStatus, null);
  await assert.rejects(s.db.createTask({ title: 'x', assigneeKind: 'department', assigneeId: s.deptB, createdByKind: 'ai' }, s.a), /Departemen/);
  await assert.rejects(s.db.createTask({ title: 'x', assigneeKind: 'user', assigneeId: s.ownerB.id, createdByKind: 'user', createdByUserId: s.owner.id }, s.a), /anggota/);
  assert.equal((await s.db.listTasks(s.a)).length, 1);
  assert.equal((await s.db.listTasks(s.b)).length, 0, 'company lain tidak melihat');
  assert.equal(await s.db.getTask(task.id, s.b), null, 'id company lain = tidak ada');
  const done = await s.db.updateTask(task.id, s.a, { status: 'done', result: 'Sudah masuk' }, { actorKind: 'user', actorUserId: s.finance1.id });
  assert.equal(done.status, 'done');
  assert.equal(done.result, 'Sudah masuk');
  assert.equal((await s.db.listTasks(s.a)).length, 0, 'selesai tidak ikut daftar terbuka');
  assert.equal((await s.db.listTasks(s.a, { includeClosed: true })).length, 1);
  assert.equal(await s.db.updateTask(task.id, s.b, { status: 'open' }), null, 'update lintas company ditolak');
  const reopened = await s.db.updateTask(task.id, s.a, { status: 'open' });
  assert.equal(reopened.status, 'open');
});

test('tasks: penerima notifikasi = pemegang user atau semua anggota aktif departemen; tak memberi tahu diri sendiri', { skip: SKIP }, async (t) => {
  const s = await seed(t);
  const task = await s.db.createTask({ title: 'x', assigneeKind: 'department', assigneeId: s.financeDept, createdByKind: 'ai' }, s.a);
  const ids = await s.db.taskRecipients(s.a, task);
  assert.deepEqual(ids.sort(), [s.finance1.id, s.finance2.id].sort());
  const notified = await s.db.notifyTaskUsers({ userIds: ids, body: 'Tugas baru', actorUserId: s.finance1.id, actorKind: 'human' }, s.a);
  assert.deepEqual(notified, [s.finance2.id]);
  assert.deepEqual(await s.db.notifyTaskUsers({ userIds: [s.ownerB.id], body: 'lintas' }, s.a), [], 'bukan anggota company ini');
  assert.deepEqual((await s.db.userDepartmentIds(s.a, s.finance1.id)), [s.financeDept]);
});

test('tasks: klaim task AI hanya untuk company yang menyalakan eksekusi, jatuh tempo, sekali saja', { skip: SKIP }, async (t) => {
  const s = await seed(t);
  const mk = (over = {}) => s.db.createTask({ title: 'Follow up Budi', assigneeKind: 'ai', chatId: CHAT, createdByKind: 'user', createdByUserId: s.owner.id, ...over }, s.a);
  const due = await mk();
  const future = await mk({ title: 'Nanti', dueAt: new Date(Date.now() + 3600_000) });
  const now = Date.now() + 50;
  assert.equal(due.execStatus, 'queued');
  assert.deepEqual(await s.db.claimDueAiTasks({ nowMs: now }), [], 'saklar eksekusi mati = tidak diklaim');
  await s.db.setTaskSettings(s.a, { aiTaskRun: true });
  const first = await s.db.claimDueAiTasks({ nowMs: now });
  assert.deepEqual(first.map((x) => x.id), [due.id], 'yang belum jatuh tempo tidak ikut');
  assert.equal(first[0].execStatus, 'running');
  assert.equal(first[0].execAttempts, 1);
  assert.deepEqual(await s.db.claimDueAiTasks({ nowMs: now }), [], 'klaim atomik: tidak dobel');
  const later = await s.db.claimDueAiTasks({ nowMs: now + 2 * 3600_000 });
  assert.deepEqual(later.map((x) => x.id), [future.id]);
});

test('tasks: batas harian eksekusi AI dipatuhi per company', { skip: SKIP }, async (t) => {
  const s = await seed(t);
  await s.db.setTaskSettings(s.a, { aiTaskRun: true, aiTaskDailyLimit: 2 });
  for (let i = 0; i < 4; i += 1) {
    await s.db.createTask({ title: `Follow up ${i}`, assigneeKind: 'ai', chatId: `62811${i}@c.us`, createdByKind: 'user', createdByUserId: s.owner.id }, s.a);
  }
  const batch = await s.db.claimDueAiTasks({ nowMs: Date.now() });
  assert.equal(batch.length, 2, 'hanya sisa batas harian');
  for (const task of batch) await s.db.finishAiTask(task.id, s.a, { execStatus: 'sent', result: 'terkirim' });
  assert.deepEqual(await s.db.claimDueAiTasks({ nowMs: Date.now() }), [], 'batas habis: sisanya menunggu besok');
  await s.db.setTaskSettings(s.a, { aiTaskDailyLimit: 3 });
  assert.equal((await s.db.claimDueAiTasks({ nowMs: Date.now() })).length, 1);
});

test('tasks: hasil eksekusi AI (sent selesai, needs_human tetap terbuka, queued ditunda)', { skip: SKIP }, async (t) => {
  const s = await seed(t);
  await s.db.setTaskSettings(s.a, { aiTaskRun: true });
  const mk = () => s.db.createTask({ title: 'Follow up', assigneeKind: 'ai', chatId: CHAT, createdByKind: 'user', createdByUserId: s.owner.id }, s.a);
  const [t1, t2, t3] = [await mk(), await mk(), await mk()];
  await s.db.claimDueAiTasks({ nowMs: Date.now() });
  const sent = await s.db.finishAiTask(t1.id, s.a, { execStatus: 'sent', result: 'Halo kak Budi' });
  assert.deepEqual([sent.status, sent.execStatus, sent.result], ['done', 'sent', 'Halo kak Budi']);
  const held = await s.db.finishAiTask(t2.id, s.a, { execStatus: 'needs_human', result: 'Chat dipegang staf' });
  assert.deepEqual([held.status, held.execStatus], ['open', 'needs_human']);
  const retry = await s.db.finishAiTask(t3.id, s.a, { execStatus: 'queued', result: 'gagal', retryAt: new Date(Date.now() + 900_000) });
  assert.equal(retry.execStatus, 'queued');
  assert.ok(new Date(retry.dueAt).getTime() > Date.now() + 800_000);
  assert.equal(await s.db.finishAiTask(t1.id, s.b, { execStatus: 'failed' }).then((x) => x), null, 'lintas company ditolak');
});

test('tasks: pindah ke AI mengantre ulang; pindah ke manusia menghapus status eksekusi', { skip: SKIP }, async (t) => {
  const s = await seed(t);
  const task = await s.db.createTask({ title: 'x', assigneeKind: 'department', assigneeId: s.financeDept, chatId: CHAT, createdByKind: 'ai' }, s.a);
  const toAi = await s.db.updateTask(task.id, s.a, { assigneeKind: 'ai', assigneeId: null });
  assert.deepEqual([toAi.assigneeKind, toAi.assigneeId, toAi.execStatus], ['ai', null, 'queued']);
  const toUser = await s.db.updateTask(task.id, s.a, { assigneeKind: 'user', assigneeId: s.finance1.id });
  assert.deepEqual([toUser.assigneeKind, toUser.assigneeId, toUser.execStatus], ['user', s.finance1.id, null]);
});

test('tasks: tenggat lewat dilonceng sekali', { skip: SKIP }, async (t) => {
  const s = await seed(t);
  const past = new Date(Date.now() - 3600_000);
  const task = await s.db.createTask({ title: 'Terlambat', assigneeKind: 'user', assigneeId: s.finance1.id, dueAt: past, createdByKind: 'ai' }, s.a);
  await s.db.createTask({ title: 'Belum', assigneeKind: 'user', assigneeId: s.finance1.id, dueAt: new Date(Date.now() + 3600_000), createdByKind: 'ai' }, s.a);
  const first = await s.db.claimOverdueTasks({ nowMs: Date.now() });
  assert.deepEqual(first.filter((x) => x.companyId === s.a).map((x) => x.id), [task.id]);
  assert.deepEqual((await s.db.claimOverdueTasks({ nowMs: Date.now() })).filter((x) => x.companyId === s.a), [], 'sekali saja');
});
