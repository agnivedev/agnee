'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const tasks = require('../src/tasks');

const ID = '11111111-1111-4111-8111-111111111111';
const MON_10 = Date.parse('2026-12-07T10:00:00+07:00');
const MON_17_50 = Date.parse('2026-12-07T17:50:00+07:00');

test('validateCreate: judul wajib, jenis pemegang valid, id harus UUID', () => {
  assert.match(tasks.validateCreate({ title: '  ', assigneeKind: 'user', assigneeId: ID }).error, /Judul/);
  assert.match(tasks.validateCreate({ title: 'x', assigneeKind: 'robot' }).error, /Pemegang/);
  assert.match(tasks.validateCreate({ title: 'x', assigneeKind: 'user', assigneeId: 'bukan-uuid' }).error, /valid/);
  const ok = tasks.validateCreate({ title: ' Cek   transfer ', assigneeKind: 'department', assigneeId: ID, priority: 'high' }, { nowMs: MON_10 });
  assert.equal(ok.value.title, 'Cek transfer');
  assert.ok(ok.value.dueAt instanceof Date, 'task manusia mendapat tenggat dari SLA');
});

test('validateCreate: task untuk AI hanya supervisor, wajib chat, bukan grup, tanpa tenggat paksa', () => {
  const base = { title: 'Follow up Budi', assigneeKind: 'ai', chatId: '628111@c.us' };
  assert.match(tasks.validateCreate(base, { supervisor: false }).error, /supervisor/);
  assert.match(tasks.validateCreate({ ...base, chatId: undefined }, { supervisor: true }).error, /chat/);
  assert.match(tasks.validateCreate({ ...base, chatId: '120363@g.us' }, { supervisor: true }).error, /grup/);
  const ok = tasks.validateCreate(base, { supervisor: true });
  assert.equal(ok.value.assigneeId, null);
  assert.equal(ok.value.dueAt, null, 'tanpa dueAt: jalan di penyapu berikutnya');
});

test('validateCreate: tenggat tidak valid atau lebih dari 90 hari ditolak', () => {
  const base = { title: 'x', assigneeKind: 'user', assigneeId: ID };
  assert.match(tasks.validateCreate({ ...base, dueAt: 'kapan-kapan' }).error, /tidak valid/);
  assert.match(tasks.validateCreate({ ...base, dueAt: '2027-12-01T00:00:00Z' }, { nowMs: MON_10 }).error, /90 hari/);
  assert.ok(tasks.validateCreate({ ...base, dueAt: '2026-12-08T10:00:00+07:00' }, { nowMs: MON_10 }).value.dueAt);
});

test('dueFromPriority memakai menit KERJA: urgent 15 mnt di jam kerja, normal 120 mnt melompati malam', () => {
  assert.equal(tasks.dueFromPriority(MON_10, 'urgent').getTime() - MON_10, 15 * 60_000);
  assert.equal(tasks.dueFromPriority(MON_10, 'normal').getTime() - MON_10, 120 * 60_000);
  // 17.50 Senin: 10 menit tersisa, 110 menit sisanya Selasa 09.00 -> 10.50.
  const due = tasks.dueFromPriority(MON_17_50, 'normal');
  assert.equal(due.toISOString(), new Date('2026-12-08T10:50:00+07:00').toISOString());
});

test('view: overdue hanya untuk task manusia yang terbuka', () => {
  const past = new Date(MON_10 - 3600_000).toISOString();
  const row = { id: 'a', title: 't', assigneeKind: 'user', assigneeId: ID, priority: 'normal', dueAt: past, status: 'open', createdByKind: 'ai', createdAt: past, updatedAt: past };
  assert.equal(tasks.view(row, { nowMs: MON_10 }).overdue, true);
  assert.equal(tasks.view({ ...row, status: 'done' }, { nowMs: MON_10 }).overdue, false);
  assert.equal(tasks.view({ ...row, assigneeKind: 'ai', assigneeId: null }, { nowMs: MON_10 }).overdue, false);
  assert.equal(tasks.view({ ...row, createdByKind: 'ai' }, { nowMs: MON_10 }).createdByName, 'AI');
});

test('pertanyaan departemen tampil sebagai task virtual tanpa menyalin data', () => {
  const v = tasks.departmentQuestionAsTask({ id: 'q1', question: 'Stok MU 480?', customerText: 'ada MU 480?', status: 'open', departmentId: 'd1', department: 'Management', chatId: 'c', createdAt: 'x' });
  assert.equal(v.kind, 'department_question');
  assert.equal(v.source, 'department_question');
  assert.equal(v.createdByKind, 'ai');
  assert.equal(v.id, 'q1');
  assert.equal(tasks.departmentQuestionAsTask({ id: 'q2', question: 'q', status: 'answered', answer: 'ada 20', departmentId: 'd1' }).status, 'done');
});

test('hak lihat dan ubah: supervisor semua; anggota hanya miliknya, departemennya, buatannya', () => {
  const actor = { userId: 'u1', supervisor: false, departmentIds: new Set(['d1']) };
  const sup = { userId: 'u9', supervisor: true, departmentIds: new Set() };
  const mine = { assigneeKind: 'user', assigneeId: 'u1', createdByKind: 'ai' };
  const dept = { assigneeKind: 'department', assigneeId: 'd1', createdByKind: 'ai' };
  const otherDept = { assigneeKind: 'department', assigneeId: 'd2', createdByKind: 'ai' };
  const created = { assigneeKind: 'ai', assigneeId: null, createdByKind: 'user', createdByUserId: 'u1' };
  const aiForOther = { assigneeKind: 'ai', assigneeId: null, createdByKind: 'user', createdByUserId: 'u2' };
  assert.deepEqual([mine, dept, otherDept, created, aiForOther].map((t) => tasks.canSee(t, actor)), [true, true, false, true, false]);
  assert.equal(tasks.canAct(aiForOther, sup), true);
  assert.equal(tasks.canAct(otherDept, actor), false);
});

test('matchesFilter: untuk saya, untuk AI, dari AI, per departemen', () => {
  const actor = { userId: 'u1', supervisor: false, departmentIds: new Set(['d1']) };
  const forMe = { assigneeKind: 'user', assigneeId: 'u1', createdByKind: 'user' };
  const forAi = { assigneeKind: 'ai', assigneeId: null, createdByKind: 'user' };
  const fromAi = { assigneeKind: 'department', assigneeId: 'd1', createdByKind: 'ai' };
  const f = (t, filter, departmentId) => tasks.matchesFilter(t, filter, { actor, departmentId });
  assert.deepEqual([f(forMe, 'mine'), f(forAi, 'mine'), f(fromAi, 'mine')], [true, false, true]);
  assert.deepEqual([f(forMe, 'ai'), f(forAi, 'ai')], [false, true]);
  assert.deepEqual([f(forMe, 'from_ai'), f(fromAi, 'from_ai')], [false, true]);
  assert.deepEqual([f(fromAi, 'department'), f(fromAi, 'department', 'd1'), f(fromAi, 'department', 'd2')], [true, true, false]);
});

test('alat buat_tugas: enum departemen, judul wajib; panduan menyebut beda dengan ask_department', () => {
  const spec = tasks.toolSpec({ departments: [{ name: 'Finance' }, { name: 'Gudang' }], run() {} });
  assert.equal(spec.name, 'buat_tugas');
  assert.deepEqual(spec.parameters.properties.department.enum, ['Finance', 'Gudang']);
  assert.deepEqual(spec.parameters.required, ['department', 'title']);
  assert.match(tasks.guide([{ name: 'Finance' }]), /ask_department/);
});

test('executionPrompt: tugas + riwayat, tanpa membocorkan istilah internal ke aturan keluaran', () => {
  const p = tasks.executionPrompt({ task: { title: 'Follow up Budi soal penawaran', body: 'tanya masih minat?' }, history: [{ role: 'user', content: 'minta penawaran besi' }, { role: 'assistant', content: 'Baik kak' }] });
  assert.match(p, /Follow up Budi/);
  assert.match(p, /Customer: minta penawaran besi/);
  assert.match(p, /\[DIAM\]/);
  assert.match(p, /jangan menyebut tugas, staf, atau sistem/);
});

test('dailyLimit dan validateSettings: bawaan 10, maksimal 100, saklar harus boolean', () => {
  assert.equal(tasks.dailyLimit(null), 10);
  assert.equal(tasks.dailyLimit(25), 25);
  assert.equal(tasks.dailyLimit(5000), 100);
  assert.equal(tasks.validateSettings({ aiTaskRun: true, aiTaskDailyLimit: 20 }), null);
  assert.match(tasks.validateSettings({ aiTaskRun: 'ya' }), /true atau false/);
  assert.match(tasks.validateSettings({ aiTaskDailyLimit: 0 }), /Batas harian/);
  assert.match(tasks.validateSettings({ aiTaskDailyLimit: 1000 }), /Batas harian/);
});
