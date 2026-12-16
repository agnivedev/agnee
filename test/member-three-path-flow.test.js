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

async function setup(t, { eventBody, lookupBody = null, lookupHttp = null }) {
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
    if (u.startsWith('https://bb.test/agnee/member') && lookupHttp) return { ok: false, status: lookupHttp, json: async () => ({}) };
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
    const before = prompts.length;
    await server.handleInboundMessage(companyId, { id: { id, _serialized: `false_${CHAT}_${id}` }, from: CHAT, body, type: 'chat', timestamp: Math.floor(Date.now() / 1000), fromMe: false, reply: async () => ({ id: { _serialized: `true_${CHAT}_r${id}` } }) }, {});
    for (let i = 0; i < 50 && prompts.length === before; i += 1) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 200));
  };
  return { db, companyId, prompts, send, server };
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

test('broker_check ID: WP kirim broker_check -> arahkan ke wizard Hubungkan broker, tanpa meminta data lewat chat, tanpa link daftar', { skip }, async (t) => {
  const { prompts, send } = await setup(t, { eventBody: WP_CHECK });
  await send('saya sudah punya akun Vantage, tapi tidak tahu IB-nya', 'K1');
  const note = funnelNote(prompts[0]);
  assert.match(note, /tambahkan akun Vantage kamu di wizard Hubungkan broker/);
  assert.match(note, /nomor akun trading boleh menyusul/);
  assert.match(note, /Jangan kirim password atau kode OTP/);
  assert.doesNotMatch(note, /boleh kirim email login Vantage/);
  assert.doesNotMatch(note, /kami cek yah|ib_status=/);
  assert.doesNotMatch(note, GO);
  assert.doesNotMatch(note, /Pertanyaan berikutnya|Udah pernah denger soal rebate/);
});

test('broker_check EN dengan WP lama: jalur dari prefill', { skip }, async (t) => {
  const { prompts, send } = await setup(t, { eventBody: WP_OLD });
  await send('I already have a Vantage account, but I do not know which IB it is under', 'K2');
  const note = funnelNote(prompts[0]);
  assert.match(note, /add your Vantage account in the Connect broker wizard/);
  assert.match(note, /Never share your password or any OTP code/);
  assert.doesNotMatch(note, /could you send the email/);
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

/* ── broker_check diputuskan di kode (11 Des 2026: "kami cek yah" lalu diam) ── */

const CONNECTED = { ok: true, found: true, member: { first_name: 'Tes', stage: 'broker_check', accounts: [{ broker: 'Vantage', status: 'connected', account: '12345678' }], rebate: {}, wd: {} } };
const NOT_CONNECTED = { ok: true, found: true, member: { first_name: 'Tes', stage: 'broker_check', accounts: [{ broker: 'Vantage', status: 'pending', account: '' }], rebate: {}, wd: {} } };
const NO_PROMISE = /Siap kak, kami cek yah|aku cek dulu ya|kami cek ya\b/i;
const ibStatus = async (db, companyId) => (await db.pool.query('SELECT answers FROM member_chat_funnel WHERE company_id = $1 AND chat_id = $2', [companyId, CHAT])).rows[0]?.answers || {};
const MAIL_AKUN = 'email saya hanny+tes7@gmail.com, nomor akun 12345678';

test('broker_check: akun Vantage sudah Connected di cek_member -> status Connected, tanpa meminta data dan tanpa wizard ulang', { skip }, async (t) => {
  const { db, companyId, prompts, send } = await setup(t, { eventBody: WP_CHECK, lookupBody: CONNECTED });
  await send('saya sudah punya akun Vantage, tapi tidak tahu IB-nya', 'C1');
  assert.match(funnelNote(prompts[0]), /akun Vantage kamu sudah terhubung \(Connected\) di Bull Babe/);
  await send(MAIL_AKUN, 'C2');
  const note = funnelNote(prompts[1]);
  assert.equal((await ibStatus(db, companyId)).ib_status, 'bull_babe');
  assert.match(note, /sudah terhubung \(Connected\)/);
  assert.match(note, /JANGAN meminta email login broker atau nomor akun trading/);
  assert.doesNotMatch(note, NO_PROMISE);
  assert.doesNotMatch(note, GO);
});

test('broker_check: data lengkap, akun belum Connected -> ib_status=belum, pesan pindah IB + link; gambar dijadwalkan', { skip }, async (t) => {
  const { db, companyId, prompts, send } = await setup(t, { eventBody: WP_CHECK, lookupBody: NOT_CONNECTED });
  await send('saya sudah punya akun Vantage, tapi tidak tahu IB-nya', 'C3');
  await send(MAIL_AKUN, 'C4');
  const note = funnelNote(prompts[1]);
  assert.equal((await ibStatus(db, companyId)).ib_status, 'belum');
  assert.match(note, /Dari yang bisa kucek, akun Vantage itu belum tercatat di bawah IB Bull Babe/);
  assert.match(note, /Buka halaman Transfer IB di sini:/);
  assert.match(note, /app\.bullbabecapital\.com\/#connect/);
  assert.match(note, /gambar terpisah/);
  assert.doesNotMatch(note, NO_PROMISE);
});

test('broker_check: lookup gagal (HTTP 500) -> ib_status=tidak_bisa_dicek, langkah pindah IB jujur, tanpa janji kami cek', { skip }, async (t) => {
  const { db, companyId, prompts, send } = await setup(t, { eventBody: WP_CHECK, lookupHttp: 500 });
  await send('saya sudah punya akun Vantage, tapi tidak tahu IB-nya', 'C5');
  await send(MAIL_AKUN, 'C6');
  const note = funnelNote(prompts[1]);
  assert.equal((await ibStatus(db, companyId)).ib_status, 'tidak_bisa_dicek');
  assert.match(note, /belum bisa lihat akun Vantage itu ada di bawah IB mana dari sini/);
  assert.match(note, /Buka halaman Transfer IB di sini:/);
  assert.doesNotMatch(note, NO_PROMISE);
});

test('broker_check: email saja -> langsung dicek (nomor akun boleh menyusul, tidak diminta)', { skip }, async (t) => {
  const { db, companyId, prompts, send } = await setup(t, { eventBody: WP_CHECK, lookupBody: NOT_CONNECTED });
  await send('saya sudah punya akun Vantage, tapi tidak tahu IB-nya', 'C7');
  await send('email saya hanny+tes7@gmail.com', 'C8');
  const note = funnelNote(prompts[1]);
  assert.doesNotMatch(note, /Tinggal satu lagi|nomor akun tradingnya \(jangan/);
  assert.doesNotMatch(note, NO_PROMISE);
  const a = await ibStatus(db, companyId);
  assert.equal(a.ib_status, 'belum');
  assert.equal(a.cek_minta, undefined);
  assert.ok(!JSON.stringify(a).includes('gmail'), 'isi email tidak disimpan');
});

test('broker_check: nomor akun saja -> langsung dicek, email tidak diminta', { skip }, async (t) => {
  const { db, companyId, prompts, send } = await setup(t, { eventBody: WP_CHECK, lookupBody: NOT_CONNECTED });
  await send('saya sudah punya akun Vantage, tapi tidak tahu IB-nya', 'C10');
  await send('nomor akun saya 12345678', 'C11');
  assert.doesNotMatch(funnelNote(prompts[1]), /email yang kamu pakai login Vantage/);
  assert.equal((await ibStatus(db, companyId)).ib_status, 'belum');
  assert.doesNotMatch(funnelNote(prompts[1]), NO_PROMISE);
});

const PENDING_RECORDED = { ok: true, found: true, member: { first_name: 'Tes', stage: 'broker_check', accounts: [{ broker: 'Vantage', status: 'pending', account: 'ha•••@gmail.com' }], rebate: {}, wd: {} } };

test('akun Vantage sudah tercatat (pending, email tersamar): status dicek otomatis, tanpa meminta email/nomor; masih di IB lain -> langkah pindah IB tanpa daftar ulang', { skip }, async (t) => {
  const check = await setup(t, { eventBody: WP_CHECK, lookupBody: PENDING_RECORDED });
  await check.send('saya sudah punya akun Vantage, tapi tidak tahu IB-nya', 'P1');
  const note = funnelNote(check.prompts[0]);
  assert.match(note, /akun Vantage kamu sudah tercatat di Bull Babe dan sedang dicek otomatis/);
  assert.match(note, /JANGAN meminta email login broker atau nomor akun trading/);
  assert.match(note, /Jangan menjanjikan menit, jam, atau hari tertentu/);
  assert.doesNotMatch(note, /boleh kirim email|kirim email login Vantage dan nomor/);
});

test('broker_check EN: data lengkap -> langkah berikutnya full English tanpa janji "we will check"', { skip }, async (t) => {
  const { db, companyId, prompts, send } = await setup(t, { eventBody: WP_OLD, lookupBody: NOT_CONNECTED });
  await send('I already have a Vantage account, but I do not know which IB it is under', 'E1');
  await send('my email is hanny+tes7@gmail.com and my account number is 12345678', 'E2');
  const note = funnelNote(prompts[1]);
  assert.equal((await ibStatus(db, companyId)).ib_status, 'belum');
  assert.match(note, /From what I can check, that Vantage account is not under the Bull Babe IB yet/);
  assert.match(note, /Open the Transfer IB page here:/);
  assert.doesNotMatch(note, /we will check|we.ll check|Siap kak, kami cek yah/i);
});

test('broker_check: pesan tanpa email/nomor (mis. "gak tau") tidak memicu cek dan tidak mengubah state', { skip }, async (t) => {
  const { db, companyId, send } = await setup(t, { eventBody: WP_CHECK, lookupBody: CONNECTED });
  await send('saya sudah punya akun Vantage, tapi tidak tahu IB-nya', 'C13');
  await send('wah aku lupa nomornya', 'C14');
  const a = await ibStatus(db, companyId);
  assert.equal(a.ib_status, undefined);
  assert.equal(a.cek_minta, undefined);
});

test('anti-dobel lewat jalur produksi (generateAutoReply dryRun): sambutan 2 langkah di riwayat -> catatan jangan diulang di prompt', { skip }, async (t) => {
  const { prompts, server, companyId } = await setup(t, { eventBody: WP_OLD });
  const sambutan = 'Halo Kak Tes, akun Bull Babe kamu sudah jadi. Tinggal 2 langkah:\n1. Daftar akun Vantage lewat link ini (pakai email yang sama): https://bullbabecapital.com/go/vantage/\n2. Buka web app dan ikuti wizard Hubungkan broker: https://app.bullbabecapital.com/#connect\n\nKalau bingung, ada videonya: youtu.be/EHt2E3863M4';
  const givenHistory = [
    { role: 'user', content: 'saya mau mendaftar akun Vantage' },
    { role: 'assistant', content: sambutan },
  ];
  const dry = { chatId: CHAT, givenHistory, ignoreRouting: true, transcript: [], questions: [], tasks: [], reasons: [], handoff: null };
  const message = { from: CHAT, body: 'linknya yang mana ya kak?', type: 'chat', fromMe: false, timestamp: Math.floor(Date.now() / 1000), id: { _serialized: 'sim-dobel' } };
  await server.generateAutoReplyForTest(message, companyId, { dryRun: dry });
  const sp = prompts.at(-1) || '';
  assert.match(sp, /## SUDAH TERKIRIM DI CHAT INI/);
  assert.match(sp, /link daftar broker/);
  assert.match(sp, /link wizard Hubungkan broker/);
  assert.match(sp, /JANGAN mengulang blok langkah/);
});

test('anti-dobel: riwayat tanpa langkah funnel -> tanpa catatan', { skip }, async (t) => {
  const { prompts, server, companyId } = await setup(t, { eventBody: WP_OLD });
  const dry = { chatId: CHAT, givenHistory: [{ role: 'user', content: 'halo' }, { role: 'assistant', content: 'Halo Kak, ada yang bisa dibantu?' }], ignoreRouting: true, transcript: [], questions: [], tasks: [], reasons: [], handoff: null };
  await server.generateAutoReplyForTest({ from: CHAT, body: 'mau tanya rebate', type: 'chat', fromMe: false, timestamp: Math.floor(Date.now() / 1000), id: { _serialized: 'sim-polos' } }, companyId, { dryRun: dry });
  assert.doesNotMatch(prompts.at(-1) || '', /SUDAH TERKIRIM DI CHAT INI/);
});

// 16 Des 2026: hasil cek otomatis terakhir dari WordPress (semua broker; API + robot roster).
const iso = (min) => new Date(Date.now() + min * 60000).toISOString();
// Dihitung saat tes berjalan, bukan saat file dimuat: runner CI bisa memuat file beberapa menit lebih awal (run 49713184215).
const pendingChecked = () => ({ ok: true, found: true, member: { first_name: 'Tes', stage: 'pending', accounts: [{ broker: 'Vantage', status: 'pending', account: 'ha•••@gmail.com', last_check_at: iso(-15), last_check_state: 'not_found', next_check_at: iso(15), check_via: 'robot' }], rebate: {}, wd: {} } });

test('akun tercatat + hasil cek robot (jalur produksi): Rosa diberi status nyata + waktu relatif, bukan tebakan "kabari aku"', { skip }, async (t) => {
  const { prompts, send } = await setup(t, { eventBody: WP_CHECK, lookupBody: pendingChecked() });
  await send('saya sudah punya akun Vantage, tapi tidak tahu IB-nya', 'Q1');
  const note = funnelNote(prompts[0]);
  assert.match(note, /belum ketemu di IB Bull Babe \(terakhir dicek sekitar 15 menit lalu\)/);
  assert.match(note, /pindahkan dulu ke IB Bull Babe/);
  assert.match(note, /sistem mendeteksi sendiri/);
  assert.doesNotMatch(note, /kabari aku ya|Lalu kabari/);
});

test('snapshot member buatan hanya di simulasi (dryRun): akun uji tak terbaca cek_member, snapshot mengisi statusnya; balasan asli tidak terpengaruh', { skip }, async (t) => {
  // Lookup asli = nomor akun uji/owner (dilewati WordPress): tidak ditemukan.
  const { prompts, server, companyId, send } = await setup(t, { eventBody: WP_OLD, lookupBody: { ok: true, found: false } });
  await send('saya sudah punya akun Vantage, tapi tidak tahu IB-nya', 'S1');
  assert.doesNotMatch(prompts.at(-1) || '', /terakhir dicek sekitar/, 'balasan asli: akun uji tak terbaca');
  const dry = { chatId: CHAT, givenHistory: [{ role: 'user', content: 'halo' }, { role: 'assistant', content: 'Halo Kak, ada yang bisa dibantu?' }], ignoreRouting: true, transcript: [], questions: [], tasks: [], reasons: [], handoff: null, memberSnapshot: pendingChecked() };
  const sim = (body, id) => server.generateAutoReplyForTest({ from: CHAT, body, type: 'chat', fromMe: false, timestamp: Math.floor(Date.now() / 1000), id: { _serialized: id } }, companyId, { dryRun: { ...dry, questions: [], tasks: [], reasons: [] } });
  await sim('Aku udah daftar Vantage tapi kayak nya belum di akun nya bb', 'sim-snap');
  assert.match(prompts.at(-1) || '', /belum ketemu di IB Bull Babe \(terakhir dicek sekitar 15 menit lalu\)/);
  // Broker lain yang disebut di pesan (chat tersimpan Vantage): status akun broker itu, tanpa link Transfer IB Vantage.
  const multi = { ok: true, found: true, member: { first_name: 'Tes', accounts: [
    pendingChecked().member.accounts[0],
    { broker: 'PU Prime', status: 'pending', account: '4321', last_check_at: iso(-62), last_check_state: 'not_found', next_check_at: iso(4) },
  ] } };
  await server.generateAutoReplyForTest({ from: CHAT, body: 'akun PU Prime saya belum terhubung, kenapa ya?', type: 'chat', fromMe: false, timestamp: Math.floor(Date.now() / 1000), id: { _serialized: 'sim-pu' } }, companyId, { dryRun: { ...dry, memberSnapshot: multi, questions: [], tasks: [], reasons: [] } });
  const note = funnelNote(prompts.at(-1) || '');
  assert.match(note, /akun PU Prime Kakak sudah tercatat di Bull Babe dan belum ketemu di IB Bull Babe \(terakhir dicek sekitar 1 jam lalu\)/);
  assert.doesNotMatch(note, /vtg-mkt|36012709/, 'tanpa link/kode IB Vantage');
  assert.match(note, /27136264/, 'langkah pindah IB milik PU Prime');
  // Pesan asli sesudahnya: snapshot tidak bocor ke produksi.
  await send('Aku udah daftar Vantage tapi kayak nya belum di akun nya bb', 'S2');
  assert.doesNotMatch(prompts.at(-1) || '', /terakhir dicek sekitar/);
});
