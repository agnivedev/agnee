'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildApp } = require('../src/server');
const Database = require('../src/database.js');

/*
 * Tiga jalur akun broker (keputusan Hanny 10 Des 2026) lewat jalur server sungguhan
 * (handleInboundMessage -> buildReplyContext), seperti test/member-broker-signup-flow.test.js:
 * customer menekan tombol situs dan mengirim teks prefill ID/EN; WordPress palsu mengembalikan
 * tahap (atau tahap lama tanpa jalur baru); model diganti penangkap prompt. Tanpa saldo AI.
 * Butuh Postgres (DATABASE_URL).
 */

const DB_URL = process.env.DATABASE_URL;
const skip = !DB_URL && 'DATABASE_URL tidak diset';
const CHAT = '628123456790@c.us';
const GO = /bullbabecapital\.com\/go\//;

async function setup(t, { eventBody, lookupBody = null }) {
  const db = new Database({ connectionString: DB_URL, logger: { info() {}, warn() {} } });
  await db.connect();
  const slug = `uji-3j-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const { rows } = await db.pool.query('INSERT INTO companies (name, slug, reply_delay_enabled) VALUES ($1, $2, false) RETURNING id', ['Uji tiga jalur', slug]);
  const companyId = rows[0].id;
  await db.pool.query('INSERT INTO member_funnel (company_id, chat_id, stage) VALUES ($1, $2, $3)', [companyId, CHAT, 'processing']);
  const realFetch = global.fetch;
  global.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith('https://bb.test/agnee/event')) return { status: 200, json: async () => eventBody };
    // Sign up di situs membuat baris akun pending tanpa nomor (tempat kosong).
    if (u.startsWith('https://bb.test/agnee/member') && lookupBody) return { ok: true, status: 200, json: async () => lookupBody };
    if (u.startsWith('https://bb.test/agnee/member')) return { ok: true, status: 200, json: async () => ({ ok: true, found: true, member: { first_name: 'Tes', accounts: [{ broker: 'Vantage', status: 'pending', account: '' }], rebate: {}, wd: {} } }) };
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
      return { text: 'Halo Kak Tes.', model: 'uji' };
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
  return { db, companyId, prompts, send };
}

const funnelNote = (sp) => (sp.match(/## FUNNEL WHATSAPP BULL BABE[\s\S]*?(?=\n## |$)/) || [''])[0];
const statusNote = (sp) => (sp.match(/## STATUS MEMBER[\s\S]*?(?=\n## |$)/) || [''])[0];
const WP_MOVE = { ok: true, status: 'recorded', member: true, stage: 'broker_move', broker: 'Vantage', broker_url: 'https://bullbabecapital.com/go/vantage/' };
const WP_CHECK = { ok: true, status: 'recorded', member: true, stage: 'broker_check', broker: 'Vantage', broker_url: 'https://bullbabecapital.com/go/vantage/' };
const WP_OLD = { ok: true, status: 'recorded', member: true, stage: 'pending' };

test('broker_move ID: WP kirim broker_move -> pesan langkah pindah IB Vantage, tanpa link daftar, tanpa Processing, tanpa edukasi', { skip }, async (t) => {
  const { prompts, send } = await setup(t, { eventBody: WP_MOVE });
  await send('saya sudah punya akun Vantage, tapi masih di IB lain', 'M1');
  assert.ok(prompts.length >= 1, 'model dipanggil');
  const note = funnelNote(prompts[0]);
  assert.match(note, /Ini pesan pertama dari pendaftar yang sudah punya akun broker/);
  assert.match(note, /Siap Kak Tes, akun Vantage yang udah kamu punya tinggal dipindah ke IB Bull Babe/);
  assert.match(note, /Transfer IB\/CPA/);
  assert.match(note, /36012709/);
  assert.doesNotMatch(note, GO, 'tanpa link daftar baru');
  assert.doesNotMatch(note, /Pertanyaan berikutnya|Udah pernah denger soal rebate|Jangan langsung mengirim link/);
  assert.doesNotMatch(statusNote(prompts[0]), /Processing/);
  assert.match(statusNote(prompts[0]), /sudah punya akun broker/);
});

test('broker_move EN dengan WP lama (tahap pending, belum tahu jalur baru): jalur dari teks prefill member -> full English', { skip }, async (t) => {
  const { db, companyId, prompts, send } = await setup(t, { eventBody: WP_OLD });
  await send('I already have a Vantage account, but it is still under another IB', 'M2');
  const note = funnelNote(prompts[0]);
  assert.match(note, /Hi Tes, got it\. Your existing Vantage account just needs to be moved to the Bull Babe IB\./);
  assert.match(note, /BAHASA: member menulis dalam bahasa Inggris/);
  assert.doesNotMatch(note, GO);
  const jalur = (await db.pool.query('SELECT answers FROM member_chat_funnel WHERE company_id = $1 AND chat_id = $2', [companyId, CHAT])).rows[0]?.answers?.jalur;
  assert.equal(jalur, 'other_ib', 'jalur dari prefill tersimpan di baris funnel chat');
});

test('broker_check ID: WP kirim broker_check -> minta email login dan nomor akun, arahan cek_member, tanpa link daftar', { skip }, async (t) => {
  const { prompts, send } = await setup(t, { eventBody: WP_CHECK });
  await send('saya sudah punya akun Vantage, tapi tidak tahu IB-nya', 'K1');
  const note = funnelNote(prompts[0]);
  assert.match(note, /boleh kirim email login Vantage dan nomor akun tradingnya/);
  assert.match(note, /jangan kirim password atau kode OTP/);
  assert.match(note, /cek_member/);
  assert.match(note, /ib_status=tidak_bisa_dicek/);
  assert.doesNotMatch(note, GO);
  assert.doesNotMatch(note, /Pertanyaan berikutnya|Udah pernah denger soal rebate/);
});

test('broker_check EN dengan WP lama: jalur dari prefill', { skip }, async (t) => {
  const { prompts, send } = await setup(t, { eventBody: WP_OLD });
  await send('I already have a Vantage account, but I do not know which IB it is under', 'K2');
  const note = funnelNote(prompts[0]);
  assert.match(note, /could you send the email you log in to Vantage with and your trading account number\?/);
  assert.match(note, /never your password or any OTP code/);
  assert.doesNotMatch(note, GO);
});

test('regresi jalur new: ID dan EN tetap template 2 langkah dengan link daftar', { skip }, async (t) => {
  const a = await setup(t, { eventBody: { ok: true, status: 'recorded', member: true, stage: 'broker_signup', broker: 'Vantage', broker_url: 'https://bullbabecapital.com/go/vantage/' } });
  await a.send('saya mau mendaftar akun Vantage', 'N1');
  assert.match(funnelNote(a.prompts[0]), /Daftar akun Vantage lewat link ini \(pakai email yang sama\): https:\/\/bullbabecapital\.com\/go\/vantage\//);
});

test('11 Des (chat uji XL): member TIDAK dikenal WP + prefill jalur 2 -> tetap broker_move dengan link Transfer IB dan link app', { skip }, async (t) => {
  const { prompts, send } = await setup(t, { eventBody: { ok: true, status: 'recorded', member: false }, lookupBody: { ok: true, found: false, reason: 'not_found' } });
  await send('saya sudah punya akun Vantage, tapi masih di IB lain', 'M9');
  const note = funnelNote(prompts[0]);
  assert.match(note, /akun Vantage yang udah kamu punya tinggal dipindah ke IB Bull Babe/);
  assert.match(note, /Buka halaman Transfer IB di sini: https:\/\/secure\.vtg-mkt-apac\.com\/profile\/transfer-ib-affiliate/);
  assert.match(note, /app\.bullbabecapital\.com\/#connect/);
  assert.match(note, /Jangan memakai kalimat lama/);
  assert.match(note, /gambar terpisah/);
  assert.doesNotMatch(note, GO);
});
