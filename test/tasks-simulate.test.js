'use strict';

/**
 * Alat buat_tugas (AI -> manusia) lewat /v1/coach/simulate dan lewat chat sungguhan (handleInboundMessage).
 * Model tiruan berskrip; database tiruan menyimpan task di memori.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./support/behavior-harness');

const ON = { aiTaskCreate: true, aiTaskRun: false, aiTaskDailyLimit: null };
const OFF = { aiTaskCreate: false, aiTaskRun: false, aiTaskDailyLimit: null };
const taskTool = (opts) => (opts.tools || []).find((x) => (x.name || x.spec?.name) === 'buat_tugas');
const TRANSFER = { department: 'Finance', title: 'Kirim nota pembelian Budi ke budi@contoh.com', detail: 'Pembelian kemarin, customer minta nota lewat email', priority: 'high' };

function store(settings) {
  const s = { tasks: [], notified: [], settings };
  s.extra = {
    async getTaskSettings() { return s.settings; },
    async listOpenTasksForChat() { return s.tasks.filter((x) => x.status === 'open'); },
    async createTask(t) {
      const row = { id: `t${s.tasks.length + 1}`, status: 'open', ...t };
      s.tasks.push(row);
      return row;
    },
    async taskRecipients() { return ['u-fin']; },
    async notifyTaskUsers(n) { s.notified.push(n); return n.userIds; },
  };
  return s;
}

const say = async (_text, opts) => {
  const tool = taskTool(opts);
  if (tool) await tool.run(TRANSFER);
  return 'Baik kak, permintaan nota ini kami teruskan ke tim terkait dan akan segera dikirim ke email kakak ya.';
};

test('simulate: AI membuat task untuk Finance; hanya dicatat, tidak ada task nyata atau lonceng', async (t) => {
  const st = store(ON);
  const h = await harness(t, { script: say, extra: st.extra });
  const res = await h.simulate('tolong kirim nota pembelian saya kemarin ke email budi@contoh.com');
  assert.equal(res.statusCode, 200, res.body);
  const body = res.json();
  assert.equal(body.tasks.length, 1);
  assert.deepEqual([body.tasks[0].department, body.tasks[0].title, body.tasks[0].priority], ['Finance', TRANSFER.title, 'high']);
  assert.match(body.reply, /teruskan ke tim terkait/);
  assert.equal(body.uncertainty, null, 'task yang dibuat = ada yang ditugasi: penjaga tidak menganggapnya janji kosong');
  assert.equal(st.tasks.length, 0, 'simulator tidak menyimpan task');
  assert.equal(st.notified.length, 0, 'simulator tidak membangunkan staf');
});

test('simulate: saklar buat tugas mati = alat tidak ada, respons tasks kosong', async (t) => {
  const st = store(OFF);
  let seenTool = null;
  const h = await harness(t, { extra: st.extra, script: async (_x, opts) => { seenTool = taskTool(opts) || null; return 'Siap kak.'; } });
  const body = (await h.simulate('halo kak')).json();
  assert.equal(seenTool, null);
  assert.deepEqual(body.tasks, []);
});

test('chat sungguhan: task dibuat untuk departemen, chat dirujuk, anggota dilonceng, tenggat dari SLA', async (t) => {
  const st = store(ON);
  const h = await harness(t, { script: say, extra: st.extra });
  const reply = await h.chat('tolong kirim nota pembelian saya kemarin ke email budi@contoh.com');
  assert.match(reply, /teruskan ke tim terkait/, 'balasan ke customer tidak ditimpa penjaga');
  assert.equal(st.tasks.length, 1);
  const task = st.tasks[0];
  assert.deepEqual([task.assigneeKind, task.assigneeId, task.createdByKind, task.priority], ['department', 'd2', 'ai', 'high']);
  assert.equal(task.chatId, '628111222333@c.us');
  assert.ok(task.dueAt instanceof Date);
  assert.equal(st.notified.length, 1);
  assert.equal(st.notified[0].actorKind, 'ai');
  assert.match(st.notified[0].body, /Tugas baru dari AI untuk Finance: Kirim nota/);
});

test('chat sungguhan: tugas kembar di chat yang sama tidak dibuat dua kali', async (t) => {
  const st = store(ON);
  const h = await harness(t, { script: say, extra: st.extra });
  await h.chat('tolong kirim nota pembelian saya kemarin ke email budi@contoh.com');
  await h.chat('mohon dikirim ya notanya ke email saya');
  assert.equal(st.tasks.length, 1);
});

test('chat sungguhan: paling banyak tiga task AI terbuka per chat', async (t) => {
  const st = store(ON);
  let n = 0;
  const topics = ['Siapkan barang pesanan Budi', 'Hubungi balik soal retur keramik', 'Kirim nota ke email customer', 'Jadwalkan pengiriman besok'];
  const h = await harness(t, { extra: st.extra, script: async (_x, opts) => {
    const tool = taskTool(opts);
    const out = tool ? await tool.run({ department: 'Finance', title: topics[n++ % topics.length] }) : null;
    return out?.error ? `GAGAL: ${out.error}` : 'Baik kak, kami tindak lanjuti.';
  } });
  const replies = [];
  for (let i = 0; i < 4; i += 1) replies.push(await h.chat(`pesan ${i}`));
  assert.equal(st.tasks.length, 3);
  assert.equal(n, 4, 'alat dipanggil empat kali; yang keempat ditolak');
});

test('alat buat_tugas tidak ada tanpa departemen berwenang atau saat chat sungguhan tanpa saklar', async (t) => {
  const st = store(OFF);
  let tool = 'belum';
  const h = await harness(t, { extra: st.extra, script: async (_x, opts) => { tool = taskTool(opts) || null; return 'Siap kak.'; } });
  await h.chat('halo');
  assert.equal(tool, null);
  assert.equal(st.tasks.length, 0);
});
