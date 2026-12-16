'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const mf = require('../src/member-funnel.js');

/*
 * Funnel member Bull Babe: tahap dari event, catatan untuk AI, dan alat
 * cek_member (permintaan bertanda tangan, data disaring, nomor tidak bisa
 * dipilih model).
 */

test('tahap dari event: eksplisit menang, tipe umum tidak menggeser', () => {
  assert.equal(mf.stageForEvent('account_linked'), 'connected');
  assert.equal(mf.stageForEvent('withdrawal_done'), 'wd');
  assert.equal(mf.stageForEvent('account_rejected'), 'processing');
  assert.equal(mf.stageForEvent('generic'), null);
  assert.equal(mf.stageForEvent('login_new_device'), null);
  assert.equal(mf.stageForEvent('generic', 'rebate'), 'rebate');
  assert.equal(mf.stageForEvent('generic', 'nonsense'), null);
  assert.deepEqual(['signup', 'processing', 'connected', 'rebate', 'wd'].map(mf.pipelineFor), ['warm', 'hot', 'closing', 'closing', 'closing']);
});

test('catatan internal: kosong tanpa tahap, menyebut tahap dan kabar terakhir', () => {
  assert.equal(mf.contextSection(null), '');
  assert.equal(mf.contextSection({ stage: 'aneh' }), '');
  const now = new Date('2026-11-27T10:00:00Z');
  const s = mf.contextSection({ stage: 'processing', stageAt: '2026-11-24T09:00:00Z', lastEvent: 'account_rejected', lastEventAt: '2026-11-27T08:00:00Z' }, { now });
  assert.match(s, /Processing/);
  assert.match(s, /sejak 3 hari lalu/);
  assert.match(s, /akun broker ditolak/);
  assert.match(s, /jangan diulang/);
  assert.match(s, /cek_member/);
});

test('konfigurasi: hanya company yang disebut, https wajib (kecuali localhost)', () => {
  const cfg = mf.readConfig({ MEMBER_LOOKUP_URL: 'https://bb.test/wp-json/bb/v1/agnee/member', LEAD_WEBHOOK_SECRET: 's', LEAD_WEBHOOK_COMPANY: 'bull-babe-capital' });
  assert.equal(cfg.secret, 's');
  assert.equal(mf.enabledFor(cfg, { companyId: 'x', slug: 'bull-babe-capital' }), true);
  assert.equal(mf.enabledFor(cfg, { companyId: 'x', slug: 'esbeje' }), false);
  assert.equal(mf.enabledFor({ ...cfg, url: 'http://bb.test/x' }, { slug: 'bull-babe-capital' }), false);
  assert.equal(mf.enabledFor({ ...cfg, url: 'http://localhost:8080/x' }, { slug: 'bull-babe-capital' }), true);
  assert.equal(mf.enabledFor({ ...cfg, secret: '' }, { slug: 'bull-babe-capital' }), false);
  assert.equal(mf.enabledFor(mf.readConfig({}), { slug: 'bull-babe-capital' }), false);
});

test('nomor chat: hanya @c.us yang jadi nomor; grup dan @lid tidak', () => {
  assert.equal(mf.phoneOf('6281234567890@c.us'), '6281234567890');
  assert.equal(mf.phoneOf('1203630@g.us'), '');
  assert.equal(mf.phoneOf('98765432101234@lid'), '');
  assert.equal(mf.phoneOf(''), '');
});

test('hasil disaring: nomor akun disamarkan, field asing dibuang, status dikenal saja', () => {
  const out = mf.shapeResult({
    ok: true, found: true,
    member: {
      first_name: 'Budi', joined: '2026-11-01', email: 'rahasia@x.co',
      accounts: [{ broker: 'Valetax', status: 'connected', account: '12345678', connected_at: '2026-11-03 10:00:00', password: 'x' },
        { broker: 'Exness', status: 'hacked', account: '99', note: 'Email belum dikonfirmasi\nbaris dua' }],
      rebate: { total_usd: 12.3456, available_usd: '4.5', period: '2026-11', period_usd: 1.2 },
      wd: { last: { status: 'done', amount_usd: 4, amount_idr: 66000, created_at: '2026-11-20 08:00:00' }, schedule: 'Jumat 11.00 dan 15.00 WIB' },
      app_url: 'https://bullbabe.test/app/#broker',
    },
  });
  assert.equal(out.status, 'ok');
  assert.equal(JSON.stringify(out).includes('rahasia'), false);
  assert.equal(JSON.stringify(out).includes('password'), false);
  assert.equal(out.akun_broker[0].akun, '•••5678');
  assert.equal(out.akun_broker[0].terhubung_sejak, '2026-11-03');
  assert.equal(out.akun_broker[0].status, 'Connected (sudah terhubung)');
  assert.equal(out.akun_broker[1].status, 'status belum jelas, perlu dicek tim');
  assert.equal(JSON.stringify(out).includes('rejected'), false);
  const emails = mf.shapeResult({ ok: true, found: true, member: { accounts: [{ account: 'ti•••@mail.test' }, { account: 'budi@mail.test' }] } }).akun_broker;
  assert.deepEqual(emails.map((a) => a.akun), ['ti•••@mail.test', '•••@mail.test']);
  assert.equal(out.akun_broker[1].catatan, 'Email belum dikonfirmasi baris dua');
  assert.equal(out.rebate.total_usd, 12.35);
  assert.equal(out.rebate.saldo_bisa_ditarik_usd, 4.5);
  assert.equal(out.wd.terakhir.status, 'done');
  assert.equal(out.wd.terakhir.idr, 66000);
  assert.equal(mf.shapeResult({ ok: true, found: false }).status, 'tidak_ditemukan');
  assert.equal(mf.shapeResult({ ok: true, found: false, reason: 'multiple' }).status, 'tidak_pasti');
  assert.equal(mf.shapeResult({ ok: false }).status, 'gagal');
  assert.equal(mf.shapeResult(null).status, 'gagal');
});

test('lookup: GET bertanda tangan atas `${ts}.${query}`, nomor dari chat', async () => {
  const cfg = { url: 'https://bb.test/wp-json/bb/v1/agnee/member', secret: 'rahasia', company: 'bb' };
  let seen;
  const fetchImpl = async (url, init) => { seen = { url, init }; return { ok: true, json: async () => ({ ok: true, found: false }) }; };
  await mf.lookup(cfg, '6281234567890', { fetchImpl, now: 1795000000000 });
  assert.equal(seen.url, 'https://bb.test/wp-json/bb/v1/agnee/member?whatsapp=6281234567890');
  assert.equal(seen.init.method, 'GET');
  const expected = 'sha256=' + crypto.createHmac('sha256', 'rahasia').update('1795000000000.whatsapp=6281234567890').digest('hex');
  assert.equal(seen.init.headers['x-agnive-signature'], expected);
  assert.equal(seen.init.headers['x-agnive-timestamp'], '1795000000000');
});

test('check: tanpa nomor tidak memanggil server; hasil dicache semenit; gagal tidak dicache', async () => {
  mf._cache.clear();
  const cfg = { url: 'https://bb.test/m', secret: 's', company: 'bb' };
  let calls = 0;
  const ok = async () => { calls += 1; return { ok: true, json: async () => ({ ok: true, found: true, member: { first_name: 'A' } }) }; };
  assert.equal((await mf.check(cfg, { companyId: 'c', phone: '' }, { fetchImpl: ok })).status, 'gagal');
  assert.equal(calls, 0);
  assert.equal((await mf.check(cfg, { companyId: 'c', phone: '628111' + '22233' }, { fetchImpl: ok })).status, 'ok');
  await mf.check(cfg, { companyId: 'c', phone: '62811122233' }, { fetchImpl: ok });
  assert.equal(calls, 1);
  let failCalls = 0;
  const down = async () => { failCalls += 1; throw new Error('timeout'); };
  assert.equal((await mf.check(cfg, { companyId: 'c', phone: '62899988877' }, { fetchImpl: down })).status, 'gagal');
  await mf.check(cfg, { companyId: 'c', phone: '62899988877' }, { fetchImpl: down });
  assert.equal(failCalls, 2);
  const http500 = async () => ({ ok: false, status: 500 });
  assert.equal((await mf.check(cfg, { companyId: 'c', phone: '62877766655' }, { fetchImpl: http500 })).status, 'gagal');
});

test('alat tanpa argumen: model tidak bisa memilih nomor', () => {
  const spec = mf.toolSpec({ run: async () => ({}) });
  assert.equal(spec.name, 'cek_member');
  assert.deepEqual(spec.parameters.properties, {});
  assert.equal(spec.parameters.additionalProperties, false);
});

/* ── Webhook: tahap dicatat, event senyap tanpa WhatsApp ────────────── */

const { buildApp } = require('../src/server');
const owner = { id: 'owner-1', companyId: 'company-bb', email: 'own@bb.test', displayName: 'Owner', role: 'owner' };
const SECRET = 'funnel-secret';
const CHAT = '628123456789@c.us';
const sign = (body, timestamp = Date.now()) => {
  const raw = JSON.stringify(body);
  const signature = 'sha256=' + crypto.createHmac('sha256', SECRET).update(`${timestamp}.${raw}`).digest('hex');
  return { payload: raw, headers: { 'content-type': 'application/json', 'x-agnive-timestamp': String(timestamp), 'x-agnive-signature': signature } };
};
const ev = (over = {}) => ({ version: 1, source: 'bullbabe-wp', event: { id: 'acct-1-pending', type: 'stage', stage: 'processing', whatsapp: '08123456789', name: 'Budi', language: 'id', ...over } });

async function funnelApp(t, { withFunnel = true, failFunnel = false } = {}) {
  const stages = [];
  const pipeline = [];
  const database = {
    enabled: true, connected: true,
    async connect() {}, async close() {},
    status() { return { driver: 'postgresql', connected: true }; },
    async resolveCompanyId(ref) { return ref === 'bb' ? 'company-bb' : null; },
    async authenticateUser(email, password) { return password === 'pass-12345' && email === owner.email ? owner : null; },
    async getActiveSessionUser(userId) { return userId === owner.id ? owner : null; },
    async setPresence() {},
    async getCompanyConfig() { return null; },
    async recordAuditLog() { return { id: 1 }; },
    async listBroadcastOptOuts() { return []; },
  };
  if (withFunnel) {
    database.recordMemberStage = async (companyId, chatId, data) => {
      if (failFunnel) throw new Error('db down 628123456789');
      const prev = stages.filter((s) => s.chatId === chatId).pop();
      const order = mf.STAGES;
      const stage = data.stage && (!prev || order.indexOf(data.stage) > order.indexOf(prev.stage)) ? data.stage : (prev?.stage || 'signup');
      stages.push({ companyId, chatId, stage, event: data.event });
      return { stage, advanced: prev?.stage !== stage };
    };
    database.advancePipelineFromMember = async (companyId, chatId, p) => { pipeline.push(p); return { chatId, pipelineStage: p }; };
  }
  process.env.LEAD_WEBHOOK_SECRET = SECRET;
  process.env.LEAD_WEBHOOK_COMPANY = 'bb';
  const server = await buildApp({ logger: false, startupEnabled: false, demoMode: true, database, sessionSecret: 'mf-session' });
  delete process.env.LEAD_WEBHOOK_SECRET;
  delete process.env.LEAD_WEBHOOK_COMPANY;
  t.after(() => server.close());
  const cookie = (await server.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: owner.email, password: 'pass-12345' } })).headers['set-cookie'].split(';')[0];
  const sent = async () => ((await server.inject({ method: 'GET', url: `/v1/chats/${encodeURIComponent(CHAT)}/messages`, headers: { cookie } })).json().messages || []).filter((m) => m.fromMe);
  const post = (body) => server.inject({ method: 'POST', url: '/webhook/event', ...sign(body) });
  return { server, stages, pipeline, sent, post };
}

test('event senyap: tahap tercatat, pipeline maju, tidak ada WhatsApp', async (t) => {
  const { stages, pipeline, sent, post } = await funnelApp(t);
  const res = await post(ev());
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { ok: true, sent: false, reason: 'stage_recorded' });
  assert.deepEqual(stages.map((s) => [s.chatId, s.stage, s.event]), [[CHAT, 'processing', 'stage']]);
  assert.deepEqual(pipeline, ['hot']);
  assert.equal((await sent()).length, 0);
  // id sama: duplikat, tidak dicatat dua kali
  assert.equal((await post(ev())).json().reason, 'duplicate');
  assert.equal(stages.length, 1);
});

test('event berpesan: terkirim lalu tahap dicatat; tahap tidak mundur', async (t) => {
  const { stages, pipeline, sent, post } = await funnelApp(t);
  const r1 = await post(ev({ id: 'acct-1-linked', type: 'account_linked', stage: undefined, text: 'Halo Budi, akun kamu terhubung.' }));
  assert.deepEqual(r1.json(), { ok: true, sent: true });
  assert.equal((await sent()).length, 1);
  assert.equal(stages.at(-1).stage, 'connected');
  assert.deepEqual(pipeline, ['closing']);
  // Rebate lewat tipe generic + stage eksplisit
  await post(ev({ id: 'reb-1-2026-11', type: 'generic', stage: 'rebate', text: 'Rebate kamu mulai masuk.' }));
  assert.equal(stages.at(-1).stage, 'rebate');
  // Pengingat connect (processing) setelah connected: pesan tetap, tahap tetap rebate, pipeline tidak diulang
  await post(ev({ id: 'nudge-9-s0', type: 'generic', stage: 'processing', text: 'Pengingat.' }));
  assert.equal(stages.at(-1).stage, 'rebate');
  // connected -> rebate maju (closing diminta lagi, SQL menolak karena tidak lebih tinggi); processing tidak memanggil lagi
  assert.deepEqual(pipeline, ['closing', 'closing']);
  // generic tanpa tahap: hanya kabar terakhir
  await post(ev({ id: 'g-1', type: 'generic', stage: undefined, text: 'Info.' }));
  assert.equal(stages.at(-1).event, 'generic');
});

test('payload tahap tidak sah ditolak 400', async (t) => {
  const { post, stages } = await funnelApp(t);
  assert.equal((await post(ev({ stage: 'vip' }))).statusCode, 400);
  assert.equal((await post(ev({ id: 'a', silent: 'yes' }))).statusCode, 400);
  // senyap tanpa tahap tidak bermakna
  assert.equal((await post(ev({ id: 'b', type: 'generic', stage: undefined, silent: true }))).statusCode, 400);
  assert.equal(stages.length, 0);
});

test('database tahap mati: event senyap 503 (boleh diulang), event berpesan tetap 200', async (t) => {
  const { post, sent } = await funnelApp(t, { failFunnel: true });
  assert.equal((await post(ev())).statusCode, 503);
  assert.equal((await post(ev())).statusCode, 503, 'id dilepas, bukan duplikat');
  const r = await post(ev({ id: 'w-1-done', type: 'withdrawal_done', stage: undefined, text: 'WD kamu sudah dibayar.' }));
  assert.deepEqual(r.json(), { ok: true, sent: true });
  assert.equal((await sent()).length, 1);
});

test('webhook lead: lead baru tercatat sebagai Sign up', async (t) => {
  const { server, stages } = await funnelApp(t);
  const body = { version: 1, source: 'bullbabe-member', lead: { submissionId: 'member-7', name: 'Budi', whatsapp: '08123456789', email: 'b@x.co', broker: 'Valetax', accountStatus: 'pending', language: 'id' } };
  const res = await server.inject({ method: 'POST', url: '/webhook/lead', ...sign(body) });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(stages.map((s) => [s.chatId, s.stage, s.event]), [[CHAT, 'signup', 'lead']]);
});

test('broker_signup (kontrak WP 4 Des): event senyap diterima sebagai Sign up, tidak 400', async (t) => {
  const { stages, sent, post } = await funnelApp(t);
  const res = await post(ev({ id: 'bs-1', stage: 'broker_signup', broker: 'Valetax', broker_url: 'https://bullbabecapital.com/go/valetax/' }));
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().reason, 'stage_recorded');
  assert.deepEqual(stages.map((s) => [s.stage, s.event]), [['signup', 'stage']]);
  assert.equal((await sent()).length, 0);
  // Tahap asing tetap ditolak; nama properti Object bukan tahap.
  assert.equal((await post(ev({ id: 'bs-2', stage: 'constructor' }))).statusCode, 400);
});

test('broker_signup: stageForEvent memetakan ke signup; label Processing diganti untuk pendaftar baru', () => {
  assert.equal(mf.stageForEvent('stage', 'broker_signup'), 'signup');
  assert.equal(mf.knownStage('broker_signup'), true);
  assert.equal(mf.knownStage('toString'), false);
  const row = { stage: 'processing', stageAt: new Date() };
  assert.match(mf.contextSection(row), /Processing/);
  const fresh = mf.contextSection(row, { brokerSignup: true });
  assert.doesNotMatch(fresh, /Processing/);
  assert.match(fresh, /akun broker belum dibuat/);
});

test('cek_member: akun pending tanpa nomor (tempat kosong dari sign up) bukan "Processing"; tahap broker_signup diteruskan', () => {
  const out = mf.shapeResult({
    ok: true, found: true,
    member: {
      first_name: 'Tes', stage: 'broker_signup', broker_url: 'https://bullbabecapital.com/go/valetax/',
      accounts: [{ broker: 'Valetax', status: 'pending', account: '' }],
    },
  });
  assert.equal(out.tahap, 'broker_signup');
  assert.equal(out.link_daftar_broker, 'https://bullbabecapital.com/go/valetax/');
  assert.doesNotMatch(out.akun_broker[0].status, /Processing/);
  assert.match(out.akun_broker[0].status, /daftar akun broker dulu/);
  // Akun yang sudah diajukan dengan nomor (hasil Hubungkan akun) tetap Processing.
  const real = mf.shapeResult({ ok: true, found: true, member: { stage: 'pending', accounts: [{ broker: 'Valetax', status: 'pending', account: '12345678' }] } });
  assert.equal(real.akun_broker[0].status, 'Processing (sedang dicek)');
  assert.equal(real.tahap, 'pending');
  assert.equal(real.arahan_tahap, undefined);
  // Link selain /go/ resmi dibuang.
  assert.equal(mf.shapeResult({ ok: true, found: true, member: { broker_url: 'https://evil.test/go/x/' } }).link_daftar_broker, undefined);
});

test('sambutan Connected (Tahap 3 template 4 Des): selamat + tinggal trading, tanpa janji angka', () => {
  const id = mf.welcomeText({ step: 'connected', name: 'Tes', intro: false });
  assert.match(id, /sudah terhubung/);
  assert.match(id, /tinggal trading seperti biasa, rebate dari tiap lot kami catat otomatis/);
  assert.doesNotMatch(id, /gagal|\$|profit/i);
  assert.match(mf.welcomeText({ step: 'connected', language: 'en', intro: false }), /Just trade as usual/);
});

test('tahap trading dari WP = alias connected (tidak menurunkan tahap)', () => {
  assert.equal(mf.knownStage('trading'), true);
  assert.equal(mf.stageForEvent('stage', 'trading'), 'connected');
});

test('trading (tahap 4, trade pertama kebaca di WP): event senyap diterima, tahap tidak mundur dari rebate, tanpa WhatsApp', async (t) => {
  const { stages, sent, post } = await funnelApp(t);
  const res = await post(ev({ id: 'tr-1', stage: 'trading', broker: 'Exness' }));
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().reason, 'stage_recorded');
  assert.equal(stages.at(-1).stage, 'connected');
  await post(ev({ id: 'reb-tr', type: 'generic', stage: 'rebate', silent: true }));
  await post(ev({ id: 'tr-2', stage: 'trading' }));
  assert.equal(stages.at(-1).stage, 'rebate');
  assert.equal((await sent()).length, 0);
});

test('cek_member: akun tercatat (pending/connected) memberi arahan_akun, tanpa meminta data lewat chat', () => {
  const r = mf.shapeResult({ ok: true, found: true, member: { stage: 'broker_move', accounts: [
    { broker: 'Vantage', status: 'pending', account: 'ha•••@gmail.com' },
    { broker: 'PU Prime', status: 'pending', account: '' },
  ] } });
  assert.equal(r.status, 'ok');
  assert.match(r.arahan_akun, /Akun broker Vantage SUDAH tercatat/);
  assert.doesNotMatch(r.arahan_akun, /PU Prime/);
  assert.match(r.arahan_akun, /JANGAN meminta email login/);
  assert.equal(r.arahan_tahap, undefined, 'arahan "jangan sebut Processing" tidak boleh bertabrakan dengan akun tercatat');
  const kosong = mf.shapeResult({ ok: true, found: true, member: { stage: 'broker_move', accounts: [{ broker: 'Vantage', status: 'pending', account: '' }] } });
  assert.equal(kosong.arahan_akun, undefined);
  assert.match(kosong.arahan_tahap, /pindah IB/);
});

test('SAFE_NEXT tidak lagi menyuruh minta email/nomor akun lewat chat', () => {
  assert.match(mf.SAFE_NEXT, /app\.bullbabecapital\.com\/#connect/);
  assert.match(mf.SAFE_NEXT, /^Jangan meminta email login broker atau nomor akun trading lewat chat/);
  assert.doesNotMatch(mf.SAFE_NEXT, /kirim(kan)? email/i);
});

// 16 Des 2026: cek_member membawa hasil cek otomatis terakhir (WordPress member_snapshot) supaya Rosa menyebut status nyata.
const CHECK_NOW = Date.parse('2026-12-16T03:26:00Z');
const CHECK_BODY = { ok: true, found: true, member: { first_name: 'Rina', accounts: [
  { broker: 'Vantage', status: 'pending', account: 'ri•••@mail.test', last_check_at: '2026-12-16T03:11:00+00:00', last_check_state: 'not_found', next_check_at: '2026-12-16T03:41:00+00:00', check_via: 'robot' },
  { broker: 'PU Prime', status: 'pending', account: '4321', last_check_at: '2026-12-16T03:20:00+00:00', last_check_state: 'aneh' },
  { broker: 'Valetax', status: 'connected', account: '9876', connected_at: '2026-12-01', last_check_at: '2026-12-16T03:20:00+00:00', last_check_state: 'connected' },
  { broker: 'HFM', status: 'pending', account: '1111', last_check_at: '', last_check_state: '' },
], rebate: {}, wd: {} } };

test('shapeResult: hasil cek terakhir jadi kalimat aman + waktu relatif; waktu mentah tidak ikut JSON ke model', () => {
  const out = mf.shapeResult(CHECK_BODY, { now: CHECK_NOW });
  const [vantage, puprime, valetax, hfm] = out.akun_broker;
  assert.equal(vantage.status_cek, 'not_found');
  assert.equal(vantage.hasil_cek, 'belum ketemu di IB Bull Babe');
  assert.equal(vantage.dicek_terakhir, 'sekitar 15 menit lalu');
  assert.equal(vantage.cek_berikutnya, 'sekitar 15 menit lagi');
  assert.equal(puprime.status_cek, undefined, 'state tak dikenal dibuang');
  assert.equal(valetax.status_cek, undefined, 'akun connected tanpa field cek');
  assert.equal(hfm.dicek_terakhir, undefined, 'belum pernah dicek: tanpa field');
  const json = JSON.stringify(out);
  assert.doesNotMatch(json, /2026-12-16T03:11|last_check|check_via|robot/);
  assert.match(out.arahan_akun, /hasil_cek/);
  assert.match(out.arahan_akun, /JANGAN meminta member mengabari kalau sudah diajukan/);
});

test('shapeResult: WordPress lama tanpa field cek = jawaban lama apa adanya', () => {
  const out = mf.shapeResult({ ok: true, found: true, member: { accounts: [{ broker: 'Vantage', status: 'pending', account: 'ri•••@mail.test' }] } });
  assert.deepEqual(Object.keys(out.akun_broker[0]).sort(), ['akun', 'broker', 'catatan', 'status', 'terhubung_sejak']);
});

test('check: snapshot buatan (simulasi) menggantikan lookup tanpa memanggil server, tanpa cache, tanpa nomor', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return { ok: true, json: async () => ({ ok: true, found: false }) }; };
  const cfg = { url: 'https://bb.test/agnee/member', secret: 's' };
  const fake = await mf.check(cfg, { companyId: 'c-snap', phone: '' }, { snapshot: CHECK_BODY, now: CHECK_NOW, fetchImpl });
  assert.equal(fake.status, 'ok');
  assert.equal(fake.akun_broker[0].dicek_terakhir, 'sekitar 15 menit lalu');
  assert.equal(calls, 0);
  const real = await mf.check(cfg, { companyId: 'c-snap', phone: '628111' }, { fetchImpl });
  assert.equal(real.status, 'tidak_ditemukan', 'lookup asli sesudahnya tidak memakai snapshot (tidak di-cache)');
  assert.equal(calls, 1);
});
