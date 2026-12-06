'use strict';

/** Eksekusi task AI oleh penyapu (manusia -> AI): jalur kirim, pagar, percobaan ulang. Model dan WA tiruan. */

const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, CHAT } = require('./support/behavior-harness');

const baseTask = (over = {}) => ({
  id: 't1', companyId: 'co-1', title: 'Follow up Budi soal penawaran besi', body: 'tanyakan masih berminat atau tidak', assigneeKind: 'ai',
  chatId: CHAT, createdByKind: 'user', createdByUserId: '11111111-1111-4111-8111-111111111111', execAttempts: 1, status: 'open', ...over,
});

async function setup(t, { task = baseTask(), inbound = 3, optOuts = [], script, routingMode = 'ai', aiEnabled = true, exceeded = false, extra = {} } = {}) {
  const st = { finished: [], notified: [], prompts: [] };
  const h = await harness(t, {
    captureSend: true, routingMode, script: script || (async (text, opts) => { st.prompts.push({ text, opts }); return 'Halo kak Budi, kami mau menanyakan kembali penawaran besinya kemarin, apakah kakak masih berminat?'; }),
    extra: {
      async claimDueAiTasks() { return [task]; },
      async claimOverdueTasks() { return []; },
      async finishAiTask(id, _c, r) { st.finished.push({ id, ...r }); return { id, ...r }; },
      async supervisorUserIds() { return ['sup-1']; },
      async notifyTaskUsers(n) { st.notified.push(n); return n.userIds; },
      async countInboundMessages() { return inbound; },
      async listBroadcastOptOuts() { return optOuts; },
      async getAiSettings() { return { enabled: aiEnabled, modelChain: [], identity: 'team_member' }; },
      async incrementAiMessageCount() { return { exceeded, count: 1, limit: 0 }; },
      async listRecentChatTexts() { return [{ fromMe: false, body: 'minta penawaran besi 10mm' }, { fromMe: true, body: 'Baik kak, saya siapkan' }]; },
      ...extra,
    },
  });
  return { h, st };
}
const last = (st) => st.finished[st.finished.length - 1];

test('task AI jatuh tempo: pesan dikirim lewat jalur WA, dicatat sebagai balasan AI, task selesai dengan hasil', async (t) => {
  const { h, st } = await setup(t);
  await h.server.sweepTasksForTest();
  assert.equal(h.state.sent.length, 1);
  assert.equal(h.state.sent[0].chatId, CHAT);
  assert.match(h.state.sent[0].text, /penawaran besinya/);
  assert.equal(h.state.outbound[0].author, 'ai');
  assert.equal(last(st).execStatus, 'sent');
  assert.equal(last(st).result, h.state.sent[0].text);
  assert.deepEqual(st.notified[0].userIds, ['11111111-1111-4111-8111-111111111111'], 'pembuat dikabari saat selesai');
});

test('prompt eksekusi memuat tugas dan riwayat chat; tidak memuat alat departemen', async (t) => {
  const { h, st } = await setup(t);
  await h.server.sweepTasksForTest();
  assert.match(st.prompts[0].text, /Follow up Budi soal penawaran besi/);
  assert.match(st.prompts[0].text, /Customer: minta penawaran besi 10mm/);
  assert.equal((st.prompts[0].opts.tools || []).length, 0, 'tanpa alat: tidak ada efek samping selain pesan');
});

test('chat dipegang staf: tidak dikirim, task tetap terbuka butuh staf, supervisor dan pembuat dilonceng', async (t) => {
  const { h, st } = await setup(t, { routingMode: 'human' });
  await h.server.sweepTasksForTest();
  assert.equal(h.state.sent.length, 0);
  assert.equal(last(st).execStatus, 'needs_human');
  assert.match(last(st).result, /dipegang staf/);
  assert.deepEqual(st.notified[0].userIds.sort(), ['11111111-1111-4111-8111-111111111111', 'sup-1'].sort());
});

test('pagar chat duluan berlaku selalu: nomor yang belum pernah menulis tidak dikirimi', async (t) => {
  const { h, st } = await setup(t, { inbound: 0 });
  await h.server.sweepTasksForTest();
  assert.equal(h.state.sent.length, 0);
  assert.match(last(st).result, /belum pernah menulis/);
  assert.equal(last(st).execStatus, 'needs_human');
});

test('customer yang meminta STOP tidak dikirimi', async (t) => {
  const { h, st } = await setup(t, { optOuts: [{ chatId: CHAT }] });
  await h.server.sweepTasksForTest();
  assert.equal(h.state.sent.length, 0);
  assert.match(last(st).result, /berhenti/);
});

test('task tanpa chat atau menunjuk grup: butuh staf, tidak mengirim apa pun', async (t) => {
  for (const chatId of [null, '120363000000000001@g.us']) {
    const { h, st } = await setup(t, { task: baseTask({ chatId }) });
    await h.server.sweepTasksForTest();
    assert.equal(h.state.sent.length, 0);
    assert.equal(last(st).execStatus, 'needs_human');
  }
});

test('model menjawab [DIAM] atau hanya catatan internal: tidak dikirim, butuh staf', async (t) => {
  const silent = await setup(t, { script: async () => '[DIAM]' });
  await silent.h.server.sweepTasksForTest();
  assert.equal(silent.h.state.sent.length, 0);
  assert.match(last(silent.st).result, /tidak yakin/);
  const note = await setup(t, { script: async () => '[Catatan untuk staf: tolong cek stok dulu]' });
  await note.h.server.sweepTasksForTest();
  assert.equal(note.h.state.sent.length, 0);
  assert.equal(last(note.st).execStatus, 'needs_human');
});

test('AI company mati atau kuota habis: tidak dikirim', async (t) => {
  const off = await setup(t, { aiEnabled: false });
  await off.h.server.sweepTasksForTest();
  assert.equal(off.h.state.sent.length, 0);
  assert.match(last(off.st).result, /dimatikan/);
  const quota = await setup(t, { exceeded: true });
  await quota.h.server.sweepTasksForTest();
  assert.equal(quota.h.state.sent.length, 0);
  assert.match(last(quota.st).result, /Kuota/);
});

test('galat model: antre ulang 15 menit; setelah 3 percobaan gagal dan staf dilonceng', async (t) => {
  const boom = async () => { throw new Error('model timeout'); };
  const first = await setup(t, { script: boom, task: baseTask({ execAttempts: 1 }) });
  await first.h.server.sweepTasksForTest();
  assert.equal(last(first.st).execStatus, 'queued');
  assert.ok(last(first.st).retryAt.getTime() > Date.now() + 14 * 60_000);
  assert.equal(first.st.notified.length, 0, 'belum dilonceng pada percobaan pertama');
  const third = await setup(t, { script: boom, task: baseTask({ execAttempts: 3 }) });
  await third.h.server.sweepTasksForTest();
  assert.equal(last(third.st).execStatus, 'failed');
  assert.match(last(third.st).result, /Gagal 3 kali/);
  assert.ok(third.st.notified.length >= 1);
});

test('lonceng tenggat task manusia dikirim ke pemegang dan supervisor', async (t) => {
  const st = { notified: [] };
  const h = await harness(t, { extra: {
    async claimOverdueTasks() { return [{ id: 'o1', companyId: 'co-1', title: 'Cek transfer Budi', chatId: CHAT, assigneeKind: 'department', assigneeId: 'd2' }]; },
    async claimDueAiTasks() { return []; },
    async taskRecipients() { return ['fin-1']; },
    async supervisorUserIds() { return ['sup-1']; },
    async notifyTaskUsers(n) { st.notified.push(n); return n.userIds; },
  } });
  await h.server.sweepTasksForTest();
  assert.deepEqual(st.notified[0].userIds.sort(), ['fin-1', 'sup-1']);
  assert.match(st.notified[0].body, /lewat tenggat: Cek transfer Budi/);
});
