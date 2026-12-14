'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { buildApp } = require('../src/server');

/*
 * (Tes sambutan per langkah memakai kerangka yang sama dengan member-event-webhook.test.js.)
 * WordPress member → Agnee: satu event member (account terhubung, penarikan,
 * login perangkat baru) menjadi satu WhatsApp ke member itu. Bertanda tangan
 * dengan secret lead, dedupe per id, jeda per chat per type, kuota per jam,
 * dan respons tanpa data pribadi.
 */

const LEGACY_SECRET = 'event-legacy-secret';
const owner = { id: 'owner-1', companyId: 'c-acme', email: 'own@acme.test', displayName: 'Owner', role: 'owner' };
const CHAT = '628123456789@c.us';

const sign = (body, secret, timestamp = Date.now()) => {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  const signature = 'sha256=' + crypto.createHmac('sha256', secret).update(`${timestamp}.${raw}`).digest('hex');
  return { payload: raw, headers: { 'content-type': 'application/json', 'x-agnive-timestamp': String(timestamp), 'x-agnive-signature': signature } };
};
const eventBody = (over = {}, source = 'bullbabe-member') => ({
  version: 1, source,
  event: { id: 'acct-42-linked', type: 'account_linked', whatsapp: '08123456789', name: 'Budi Santoso', language: 'id', text: 'Halo Budi, account Valetax kamu sudah terhubung.', ...over },
});

/**
 * Fake DB gaya lead-webhook-company.test.js, ditambah company 'bb' untuk rute
 * lama (env LEAD_WEBHOOK_SECRET + LEAD_WEBHOOK_COMPANY seperti lead-webhook.test.js).
 */
async function app(t, { legacySecret = LEGACY_SECRET, optOuts = [], demoMode = true, logs = null, waConns = null, funnelRow = null } = {}) {
  const hooks = {
    'c-acme': { companyId: 'c-acme', companyName: 'Acme Trading', slug: 'acme', leadSecret: 'secret-lead-acme', verifySecret: 'secret-verify-acme', pullSecret: 'secret-pull-acme', enabled: true, welcomeId: '', welcomeEn: '', confirmId: '', confirmEn: '' },
    'c-beta': { companyId: 'c-beta', companyName: 'Beta', slug: 'beta', leadSecret: 'secret-lead-beta', verifySecret: null, enabled: true, welcomeId: '', welcomeEn: '', confirmId: '', confirmEn: '' },
    'c-gamma': { companyId: 'c-gamma', companyName: 'Gamma', slug: 'gamma', leadSecret: null, verifySecret: 'secret-verify-gamma', enabled: true, welcomeId: '', welcomeEn: '', confirmId: '', confirmEn: '' },
  };
  const database = {
    enabled: true, connected: true,
    async connect() {}, async close() {},
    status() { return { driver: 'postgresql', connected: true }; },
    async resolveCompanyId(ref) { return { bb: 'company-bb', acme: 'c-acme', 'c-acme': 'c-acme', beta: 'c-beta', gamma: 'c-gamma' }[ref] || null; },
    async getLeadWebhook(id) { return hooks[id] || null; },
    async authenticateUser(email, password) { return password === 'pass-12345' && email === owner.email ? owner : null; },
    async getActiveSessionUser(userId) { return userId === owner.id ? owner : null; },
    async setPresence() {},
    async getCompanyConfig() { return null; },
    async recordAuditLog() { return { id: 1 }; },
    async listBroadcastOptOuts() { return typeof optOuts === 'function' ? optOuts() : optOuts; },
  };
  if (funnelRow) {
    // Baris funnel WA (member_chat_funnel) saja; query lain kosong.
    database.pool = { async query(sql) { return { rows: /FROM member_chat_funnel/.test(sql) ? [funnelRow] : [] }; } };
  }
  if (waConns) {
    // Bentuk produksi: chat belum menempel ke nomor mana pun, nomor company ada tapi belum siap.
    database.getWhatsappChatNumber = async () => null;
    database.listWhatsappConnections = async () => waConns;
  }
  process.env.LEAD_WEBHOOK_SECRET = legacySecret;
  process.env.LEAD_WEBHOOK_COMPANY = 'bb';
  const logger = logs ? { level: 'debug', stream: { write: (line) => logs.push(line) } } : false;
  const instance = await buildApp({ logger, startupEnabled: false, demoMode, database, sessionSecret: 'mev-session' });
  delete process.env.LEAD_WEBHOOK_SECRET;
  delete process.env.LEAD_WEBHOOK_COMPANY;
  t.after(() => instance.close());
  const cookie = (await instance.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: owner.email, password: 'pass-12345' } })).headers['set-cookie'].split(';')[0];
  const sentTo = async (chatId) => {
    const res = await instance.inject({ method: 'GET', url: `/v1/chats/${encodeURIComponent(chatId)}/messages`, headers: { cookie } });
    return (res.json().messages || []).filter((m) => m.fromMe);
  };
  return { server: instance, hooks, sentTo };
}


const legacy = (server, body, secret = LEGACY_SECRET) => server.inject({ method: 'POST', url: '/webhook/event', ...sign(body, secret) });
const fakeClock = (t) => { t.mock.timers.enable({ apis: ['Date'], now: Date.now() }); return (ms) => t.mock.timers.tick(ms); };
const stepBody = (step, over = {}) => eventBody({ id: `st-${step}-1`, type: 'stage', step, text: 'TEKS PENGIRIM DIABAIKAN', ...over });

const mf = require('../src/member-funnel.js');

test('sambutan: tiap langkah satu langkah berikutnya, sapaan Kak, tanpa kata terlarang', () => {
  const must = {
    otp: [/Verification code/, /spam/, /Resend code/],
    broker: [/pilih broker/i, /sudah punya akun broker/, /link daftarnya/],
    connect: [/Connect account/, /email login broker/, /nomor akun/, /Password broker tidak perlu/],
    processing: [/sedang kami cek/, /Connected/],
    connected: [/Selamat/, /Connected/, /tinggal trading seperti biasa/],
  };
  for (const step of mf.STEPS.slice(0, 6).filter((st) => st !== 'password')) {
    const text = mf.welcomeText({ step, name: 'Budi Santoso' });
    assert.match(text, /^Halo Kak Budi, aku Rosa dari Bull Babe Capital\./, step);
    assert.match(text, /90% komisi IB/, step);
    assert.doesNotMatch(text, /\bkamu\b|gagal|ditolak|profit|untung/i, step);
    for (const re of must[step]) assert.match(text, re, `${step} ${re}`);
  }
  assert.doesNotMatch(mf.welcomeText({ step: 'otp', intro: false }), /90%/);
  assert.match(mf.welcomeText({ step: 'otp', language: 'en' }), /^Hi, I'm Rosa/);
  assert.equal(mf.welcomeText({ step: 'aneh' }), '');
});

test('sambutan password: pendaftar form dapat template T1 (link /go/ + wizard), hanya akun dari chat yang Atur password', () => {
  // Sejak bullbabe PR #113 (6 Des 2026) password dibuat sendiri sebelum OTP; email akun jadi tanpa link atur password.
  const form = mf.welcomeText({ step: 'password', name: 'Budi Santoso', broker: 'Valetax', url: 'https://bullbabecapital.com/go/valetax/' });
  assert.match(form, /^Halo Kak Budi, akun Bull Babe kamu sudah jadi\. Tinggal 2 langkah:/);
  assert.match(form, /1\. Daftar akun Valetax lewat link ini \(pakai email yang sama\): https:\/\/bullbabecapital\.com\/go\/valetax\//);
  assert.match(form, /2\. Buka web app dan ikuti wizard Hubungkan broker: https:\/\/app\.bullbabecapital\.com\/#connect \(web app yang dibuka di browser/);
  assert.match(form, /youtu\.be\/EHt2E3863M4/);
  assert.doesNotMatch(form, /Atur password|gagal|ditolak/i);
  // Broker tak dikenal / tanpa link: tetap 2 langkah, link ke daftar broker di situs.
  const noLink = mf.welcomeText({ step: 'password', name: 'Budi' });
  assert.match(noLink, /Daftar akun broker pilihan kamu lewat link ini \(pakai email yang sama\): https:\/\/bullbabecapital\.com\/#broker/);
  const en = mf.welcomeText({ step: 'password', name: 'Budi', language: 'en', broker: 'Exness', url: 'https://bullbabecapital.com/go/exness/' });
  assert.match(en, /^Hi Budi, your Bull Babe account is ready\. Two steps left:/);
  assert.match(en, /Connect broker wizard: https:\/\/app\.bullbabecapital\.com\/#connect \(a web app you open in your browser/);
  // Akun dari chat (member-create, password acak): tetap Atur password.
  const chat = mf.welcomeText({ step: 'password', name: 'Budi Santoso', chatCreated: true });
  assert.match(chat, /^Halo Kak Budi, aku Rosa dari Bull Babe Capital\./);
  assert.match(chat, /Atur password/);
  assert.match(chat, /Login/);
});

test('sambutan: langkah memetakan ke tahap funnel yang benar', () => {
  assert.deepEqual(mf.STEPS.map((s) => mf.STAGE_BY_STEP[s]), ['signup', 'signup', 'signup', 'signup', 'processing', 'connected', 'connected', 'rebate', 'rebate', undefined]);
});

test('sambutan step baru (funnel WA 1 Des): ID + EN, tanpa intro, tanpa sinyal/janji/kata terlarang', () => {
  const must = {
    first_trade: [/Trade pertama/, /H\+1/, /berisiko/], first_rebate: [/Rebate pertama/, /Dashboard/, /Forgot password/],
    share_invite: [/menu Friends/, /95% dari komisi IB/, /Network Reward/], idle_14: [/tetap Connected/, /balas chat ini/],
  };
  for (const step of ['first_trade', 'first_rebate', 'share_invite', 'idle_14']) {
    const id = mf.welcomeText({ step, name: 'Budi Santoso', intro: true });
    const en = mf.welcomeText({ step, name: 'Budi Santoso', language: 'en', intro: true });
    assert.match(id, /^Halo Kak Budi, aku Rosa dari Bull Babe Capital\./, step);
    assert.match(en, /^Hi Budi, I'm Rosa from Bull Babe Capital\./, step);
    // Penjelasan pendaftaran tidak ditempel ke sapaan member lama, walau ini sambutan pertama yang tercatat.
    assert.doesNotMatch(id, /90% komisi IB balik/, step);
    assert.doesNotMatch(`${id} ${en}`, /\bkamu\b|gagal|ditolak|sinyal|signal|entry|pasti|guarantee(?!d)|tambah lot|cuan/i, step);
    assert.doesNotMatch(en, /\bKak\b|Kakak|sudah|akun/, step);
    for (const re of must[step]) assert.match(id, re, `${step} ${re}`);
  }
  assert.deepEqual(mf.stepChain('idle_14'), ['idle_14']);
  assert.equal(mf.stepChain('first_rebate').indexOf('first_rebate'), 7);
});

test('event dengan step: Agnee menulis teks Rosa sendiri (text pengirim diabaikan) dan mengirim ke member', async (t) => {
  const { server, sentTo } = await app(t);
  const res = await legacy(server, stepBody('otp'));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { ok: true, sent: true });
  const sent = await sentTo(CHAT);
  assert.equal(sent.length, 1);
  assert.match(sent[0].body, /^Halo Kak Budi, aku Rosa/);
  assert.match(sent[0].body, /Resend code/);
  assert.doesNotMatch(sent[0].body, /DIABAIKAN/);
});

test('enam langkah berurutan: enam pesan berbeda, penjelasan Bull Babe hanya di yang pertama', async (t) => {
  const { server, sentTo } = await app(t);
  for (const step of mf.STEPS.slice(0, 6)) assert.equal((await legacy(server, stepBody(step))).json().sent, true, step);
  const sent = await sentTo(CHAT);
  assert.equal(sent.length, 6);
  assert.match(sent[0].body, /90% komisi IB/);
  for (const m of sent.slice(1)) assert.doesNotMatch(m.body, /90% komisi IB/);
  assert.equal(new Set(sent.map((m) => m.body)).size, 6);
});

test('satu pesan per member per langkah: id baru untuk langkah yang sama tidak mengirim lagi', async (t) => {
  const tick = fakeClock(t);
  const { server, sentTo } = await app(t);
  assert.equal((await legacy(server, stepBody('password'))).json().sent, true);
  tick(2 * 60_000);
  const again = await legacy(server, stepBody('password', { id: 'st-password-2' }));
  assert.deepEqual(again.json(), { ok: true, sent: false, reason: 'already_welcomed' });
  assert.equal((await sentTo(CHAT)).length, 1);
});

test('tidak mundur: langkah lebih awal datang terlambat setelah langkah lebih lanjut, tidak dikirim', async (t) => {
  const { server, sentTo } = await app(t);
  assert.equal((await legacy(server, stepBody('connect'))).json().sent, true);
  const late = await legacy(server, stepBody('otp'));
  assert.equal(late.json().reason, 'already_welcomed');
  assert.equal((await sentTo(CHAT)).length, 1);
});

test('id event sama dibuang sebagai duplikat (kiriman ulang WordPress)', async (t) => {
  const { server, sentTo } = await app(t);
  assert.equal((await legacy(server, stepBody('broker'))).json().sent, true);
  assert.equal((await legacy(server, stepBody('broker'))).json().reason, 'duplicate');
  assert.equal((await sentTo(CHAT)).length, 1);
});

test('langkah otp tidak menggandakan sambutan lead yang baru terkirim', async (t) => {
  const { server, sentTo } = await app(t);
  const lead = { version: 1, source: 'bullbabe-landing', lead: { submissionId: 's1', name: 'Budi Santoso', whatsapp: '08123456789', language: 'id', broker: '', accountStatus: 'new' } };
  const l = await server.inject({ method: 'POST', url: '/webhook/lead', ...sign(lead, LEGACY_SECRET) });
  assert.equal(l.statusCode, 200);
  const before = (await sentTo(CHAT)).length;
  const res = await legacy(server, stepBody('otp'));
  assert.equal(res.json().reason, 'lead_welcomed');
  assert.equal((await sentTo(CHAT)).length, before);
  // Langkah berikutnya tetap dikirim.
  assert.equal((await legacy(server, stepBody('password'))).json().sent, true);
});

test('daftar berhenti dihormati dan klaim dilepas bila tidak terkirim', async (t) => {
  const optOuts = [{ chatId: CHAT }];
  const state = { list: optOuts };
  const { server, sentTo } = await app(t, { optOuts: () => state.list });
  assert.equal((await legacy(server, stepBody('otp'))).json().reason, 'opted_out');
  state.list = [];
  const res = await legacy(server, stepBody('otp', { id: 'st-otp-2' }));
  assert.equal(res.json().sent, true);
  assert.equal((await sentTo(CHAT)).length, 1);
});

test('batas laju per chat lintas langkah (6 per jam) menahan banjir', async (t) => {
  const { server, sentTo } = await app(t);
  for (const step of mf.STEPS) await legacy(server, stepBody(step));
  const extra = await legacy(server, stepBody('connected', { id: 'x' }));
  assert.equal(extra.json().sent, false);
  assert.equal((await sentTo(CHAT)).length, 6);
});

test('step tidak dikenal ditolak 400; event step tanpa DB tetap lewat mode demo', async (t) => {
  const { server, sentTo } = await app(t);
  assert.equal((await legacy(server, stepBody('aneh'))).statusCode, 400);
  assert.equal((await sentTo(CHAT)).length, 0);
});

test('catatan Rosa menyebut sambutan yang baru terkirim supaya tidak diulang', () => {
  const s = mf.contextSection({ stage: 'signup', stageAt: new Date().toISOString(), lastEvent: 'welcome_connect', lastEventAt: new Date().toISOString() });
  assert.match(s, /sambutan Rosa: Connect account/);
  assert.match(s, /jangan diulang/);
});

test('lead dengan step password: sambutan Rosa dari Agnee (welcomeText diabaikan), event password sesudahnya tidak dobel', async (t) => {
  const { server, sentTo } = await app(t);
  // Langkah otp lebih dulu (pendaftar belum punya akun), lalu lead dari akun yang baru jadi.
  assert.equal((await legacy(server, stepBody('otp'))).json().sent, true);
  const lead = { version: 1, source: 'bullbabe-member', lead: { submissionId: 'member-9', name: 'Budi Santoso', whatsapp: '08123456789', language: 'id', broker: 'Valetax', accountStatus: 'pending', step: 'password', welcomeText: 'TEKS LAMA' } };
  const l = await server.inject({ method: 'POST', url: '/webhook/lead', ...sign(lead, LEGACY_SECRET) });
  assert.deepEqual(l.json(), { ok: true, welcomed: true });
  const sent = await sentTo(CHAT);
  assert.equal(sent.length, 2);
  // Pendaftar form: template T1 2 langkah dengan link /go/ broker dari lead, bukan "Atur password".
  assert.match(sent[1].body, /akun Bull Babe kamu sudah jadi/);
  assert.match(sent[1].body, /https:\/\/bullbabecapital\.com\/go\/valetax\//);
  assert.match(sent[1].body, /app\.bullbabecapital\.com\/#connect/);
  assert.doesNotMatch(sent[1].body, /TEKS LAMA|90% komisi IB|Atur password/);
  const dup = await legacy(server, stepBody('password', { id: 'st-password-9' }));
  assert.equal(dup.json().reason, 'already_welcomed');
  assert.equal((await sentTo(CHAT)).length, 2);
});

test('lead dengan step langkah tak dikenal: step diabaikan, teks lama dipakai', async (t) => {
  const { server, sentTo } = await app(t);
  const lead = { version: 1, source: 'bullbabe-member', lead: { submissionId: 'member-10', name: 'Budi', whatsapp: '08123456789', language: 'id', step: 'aneh', welcomeText: 'TEKS LAMA' } };
  await server.inject({ method: 'POST', url: '/webhook/lead', ...sign(lead, LEGACY_SECRET) });
  assert.equal((await sentTo(CHAT))[0].body, 'TEKS LAMA');
});

test('step baru: first_trade -> first_rebate -> share_invite urut dan tidak mundur; idle_14 berdiri sendiri', async (t) => {
  const tick = fakeClock(t);
  const { server, sentTo } = await app(t);
  assert.equal((await legacy(server, stepBody('connected'))).json().sent, true);
  tick(2 * 60_000);
  assert.equal((await legacy(server, stepBody('first_rebate'))).json().sent, true);
  tick(2 * 60_000);
  // first_trade datang terlambat setelah first_rebate: tidak mundur.
  assert.deepEqual((await legacy(server, stepBody('first_trade'))).json(), { ok: true, sent: false, reason: 'already_welcomed' });
  tick(2 * 60_000);
  // idle_14 tidak terhalang langkah urut, dan sesudahnya share_invite tetap boleh.
  assert.equal((await legacy(server, stepBody('idle_14'))).json().sent, true);
  tick(2 * 60_000);
  assert.equal((await legacy(server, stepBody('share_invite'))).json().sent, true);
  tick(2 * 60_000);
  assert.deepEqual((await legacy(server, stepBody('idle_14', { id: 'st-idle-2' }))).json(), { ok: true, sent: false, reason: 'already_welcomed' });
  const sent = await sentTo(CHAT);
  assert.equal(sent.length, 4);
  assert.match(sent[1].body, /Rebate pertama/);
  assert.match(sent[2].body, /tetap Connected/);
  assert.match(sent[3].body, /menu Friends/);
});

test('event step password: akun dari chat (member-create) tetap Atur password; akun dari form dapat T1 dengan broker dari funnel', async (t) => {
  const chat = await app(t, { funnelRow: { memberStatus: 'created', broker: 'exness' } });
  assert.equal((await legacy(chat.server, stepBody('password'))).json().sent, true);
  const [fromChat] = await chat.sentTo(CHAT);
  assert.match(fromChat.body, /Atur password/);
  assert.doesNotMatch(fromChat.body, /#connect/);

  const form = await app(t, { funnelRow: { memberStatus: 'exists', broker: 'exness' } });
  assert.equal((await legacy(form.server, stepBody('password'))).json().sent, true);
  const [fromForm] = await form.sentTo(CHAT);
  assert.match(fromForm.body, /Daftar akun Exness lewat link ini \(pakai email yang sama\): https:\/\/bullbabecapital\.com\/go\/exness\//);
  assert.match(fromForm.body, /wizard Hubungkan broker: https:\/\/app\.bullbabecapital\.com\/#connect/);
  assert.doesNotMatch(fromForm.body, /Atur password/);
});

test('event step password: broker di event menang atas funnel', async (t) => {
  const { server, sentTo } = await app(t);
  assert.equal((await legacy(server, stepBody('password', { broker: 'Valetax' }))).json().sent, true);
  assert.match((await sentTo(CHAT))[0].body, /Daftar akun Valetax lewat link ini \(pakai email yang sama\): https:\/\/bullbabecapital\.com\/go\/valetax\//);
});
