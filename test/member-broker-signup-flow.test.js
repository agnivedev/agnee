'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildApp } = require('../src/server');
const Database = require('../src/database.js');

/*
 * Kasus nyata 3 Des 23.57 WIB lewat jalur server sungguhan (handleInboundMessage -> buildReplyContext):
 * pendaftar baru menekan Kirim teks terkunci "saya mau mendaftar akun Valetax". Dulu Rosa membalas
 * "Akun Valetax Kakak masih Processing" lalu bertanya soal rebate. Sekarang catatan funnel di prompt
 * memuat satu pesan berisi link daftar broker, tanpa pertanyaan edukasi dan tanpa label Processing.
 * Model diganti penangkap prompt; WordPress diganti fetch palsu. Butuh Postgres (DATABASE_URL).
 */

const DB_URL = process.env.DATABASE_URL;
const skip = !DB_URL && 'DATABASE_URL tidak diset';
const CHAT = '628123456789@c.us';
const LINK = 'https://bullbabecapital.com/go/valetax/';

async function setup(t, { eventBody, account = '' }) {
  const db = new Database({ connectionString: DB_URL, logger: { info() {}, warn() {} } });
  await db.connect();
  const slug = `uji-bs-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const { rows } = await db.pool.query('INSERT INTO companies (name, slug, reply_delay_enabled) VALUES ($1, $2, false) RETURNING id', ['Uji broker_signup', slug]);
  const companyId = rows[0].id;
  // Tahap Agnee lama yang membuat label "Processing" di catatan STATUS MEMBER.
  await db.pool.query('INSERT INTO member_funnel (company_id, chat_id, stage) VALUES ($1, $2, $3)', [companyId, CHAT, 'processing']);

  const calls = [];
  const realFetch = global.fetch;
  global.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith('https://bb.test/agnee/event')) {
      calls.push({ endpoint: 'event', body: JSON.parse(init.body) });
      return { status: 200, json: async () => eventBody };
    }
    if (u.startsWith('https://bb.test/agnee/member')) {
      calls.push({ endpoint: 'member' });
      // Sign up di situs membuat baris akun pending tanpa nomor (WP sebelum broker_signup).
      return { ok: true, status: 200, json: async () => ({ ok: true, found: true, member: { first_name: 'Tes', accounts: [{ broker: 'Valetax', status: 'pending', account }], rebate: {}, wd: {} } }) };
    }
    return realFetch(url, init);
  };
  const env = {
    MEMBER_FUNNEL_WA_ENABLED: '1', MEMBER_FUNNEL_COMPANY: companyId, MEMBER_EVENT_URL: 'https://bb.test/agnee/event', MEMBER_FUNNEL_SECRET: 's',
    MEMBER_LOOKUP_URL: 'https://bb.test/agnee/member', MEMBER_LOOKUP_SECRET: 'r', MEMBER_LOOKUP_COMPANY: companyId,
  };
  Object.assign(process.env, env);
  const prompts = [];
  const llmService = {
    enabled: true,
    async generateReply(text, opts = {}) {
      if (opts.tools?.length) prompts.push(opts.systemPrompt || '');
      return { text: 'Halo Kak Tes, akun Bull Babe Kakak sudah jadi.', model: 'uji' };
    },
  };
  const server = await buildApp({ logger: false, startupEnabled: false, demoMode: true, database: db, llmService, llmEnabled: true, openrouterApiKey: 'k', sessionSecret: 'bs-session' });
  t.after(async () => {
    global.fetch = realFetch;
    for (const k of Object.keys(env)) delete process.env[k];
    await db.pool.query('DELETE FROM companies WHERE id = $1', [companyId]);
    await server.close();
  });
  const send = async (body, id) => {
    await server.handleInboundMessage(companyId, { id: { id, _serialized: `false_${CHAT}_${id}` }, from: CHAT, body, type: 'chat', timestamp: Math.floor(Date.now() / 1000), fromMe: false, reply: async () => ({ id: { _serialized: `true_${CHAT}_r${id}` } }) }, {});
    for (let i = 0; i < 50 && !prompts.length; i += 1) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 200));
  };
  return { db, companyId, calls, prompts, send };
}

const funnelNote = (sp) => (sp.match(/## FUNNEL WHATSAPP BULL BABE[\s\S]*?(?=\n## |$)/) || [''])[0];
const statusNote = (sp) => (sp.match(/## STATUS MEMBER[\s\S]*?(?=\n## |$)/) || [''])[0];

test('kasus 3 Des: WP lama (pending, akun kosong) -> prompt pertama berisi template T1 (link daftar Valetax, wizard, video), tanpa edukasi/Processing', { skip }, async (t) => {
  const { prompts, calls, send } = await setup(t, { eventBody: { ok: true, status: 'recorded', member: true, stage: 'pending' } });
  await send('saya mau mendaftar akun Valetax', 'B1');
  assert.ok(prompts.length >= 1, 'model dipanggil');
  const sp = prompts[0];
  const note = funnelNote(sp);
  assert.match(note, /Ini pesan pertama dari pendaftar baru/);
  assert.ok(note.includes(`Halo Kak Tes, akun Bull Babe kamu sudah jadi. Tinggal 2 langkah:\n1. Daftar akun Valetax lewat link ini (pakai email yang sama): ${LINK}`), note);
  assert.ok(note.includes('app.bullbabecapital.com/#connect') && note.includes('youtu.be/EHt2E3863M4'));
  assert.doesNotMatch(note, /Pertanyaan berikutnya/);
  assert.doesNotMatch(note, /Udah pernah denger soal rebate/);
  assert.doesNotMatch(note, /Jangan langsung mengirim link/);
  assert.doesNotMatch(statusNote(sp), /Processing/);
  assert.match(statusNote(sp), /akun broker belum dibuat/);
  assert.ok(calls.some((c) => c.endpoint === 'member'), 'cek_member dibaca sekali untuk tahu akun broker belum ada');
});

test('WP baru: respons event broker_signup + broker_url disimpan di baris funnel chat', { skip }, async (t) => {
  const { db, companyId, send } = await setup(t, { eventBody: { ok: true, status: 'recorded', member: true, stage: 'broker_signup', broker: 'Valetax', broker_url: LINK } });
  await send('saya mau mendaftar akun Valetax', 'C1');
  let wp = null;
  for (let i = 0; i < 30 && !wp; i += 1) {
    wp = (await db.pool.query('SELECT answers FROM member_chat_funnel WHERE company_id = $1 AND chat_id = $2', [companyId, CHAT])).rows[0]?.answers?.wp || null;
    if (!wp) await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(wp?.stage, 'broker_signup');
  assert.equal(wp?.broker_url, LINK);
  assert.equal(wp?.broker, 'valetax');
});

test('pembanding: pending dengan nomor akun (hasil Hubungkan akun) tidak dianggap pendaftar baru', { skip }, async (t) => {
  const { prompts, send } = await setup(t, { eventBody: { ok: true, status: 'recorded', member: true, stage: 'pending' }, account: '12345678' });
  await send('saya mau mendaftar akun Valetax', 'D1');
  const note = funnelNote(prompts[0] || '');
  assert.match(note, /FUNNEL WHATSAPP BULL BABE/);
  assert.doesNotMatch(note, /pendaftar baru/);
  assert.doesNotMatch(note, /broker signup/);
  assert.match(statusNote(prompts[0]), /Processing/);
});
