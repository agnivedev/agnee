'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const f = require('../src/member-wa-funnel.js');

/*
 * Funnel WA Bull Babe (plan 1 Des 2026 bagian 9-10): deteksi prefill ID/EN, tanya-jawab satu
 * pertanyaan per pesan dengan arahan per jawaban, dan event ke WordPress. Tanpa jaringan.
 */

test('prefill ID: teks tombol Daftar dikenali, broker dinormalkan, variasi wajar diterima', () => {
  assert.deepEqual(f.detectPrefill('saya mau mendaftar akun Valetax'), { lang: 'id', path: 'new', broker: 'valetax', brokerText: 'Valetax' });
  assert.deepEqual(f.detectPrefill('Saya mau mendaftar akun PU Prime'), { lang: 'id', path: 'new', broker: 'puprime', brokerText: 'PU Prime' });
  assert.equal(f.detectPrefill('saya  mau  daftar akun vt markets.').broker, 'vtmarkets');
  assert.equal(f.detectPrefill('Halo, saya mau mendaftar akun HFM!').broker, 'hfm');
  assert.equal(f.detectPrefill('saya mau mendaftar akun Ultima Markets').broker, 'ultima');
  assert.equal(f.detectPrefill('saya mau mendaftar akun Exness\nsekalian tanya').broker, 'exness');
  for (const [text, key] of [['Vantage', 'vantage'], ['KVB', 'kvb'], ['Dupoin', 'dupoin'], ['Mahadana', 'mahadana'], ['TMGM', 'tmgm']]) {
    assert.equal(f.detectPrefill(`saya mau mendaftar akun ${text}`).broker, key, text);
  }
});

test('prefill EN: "I want to register a <Broker> account", termasuk "an"', () => {
  assert.deepEqual(f.detectPrefill('I want to register a Valetax account'), { lang: 'en', path: 'new', broker: 'valetax', brokerText: 'Valetax' });
  assert.deepEqual(f.detectPrefill('I want to register an Exness account.'), { lang: 'en', path: 'new', broker: 'exness', brokerText: 'Exness' });
  assert.equal(f.detectPrefill('i want to register a VT Markets account').broker, 'vtmarkets');
  assert.equal(f.detectPrefill('Hi! I want to register a PU Prime account').lang, 'en');
});

test('prefill: broker tak dikenal tetap prefill (broker ditanya ulang); teks biasa bukan prefill', () => {
  assert.deepEqual(f.detectPrefill('saya mau mendaftar akun XYZ Capital'), { lang: 'id', path: 'new', broker: null, brokerText: 'XYZ Capital' });
  assert.equal(f.detectPrefill('halo kak mau tanya rebate'), null);
  assert.equal(f.detectPrefill('akun saya sudah connected?'), null);
  assert.equal(f.detectPrefill('saya mau mendaftar'), null);
  assert.equal(f.detectPrefill(''), null);
  assert.equal(f.detectPrefill('I want to register'), null);
});

test('bahasa tanpa prefill: Inggris jelas -> en, ragu -> id', () => {
  assert.equal(f.detectLanguage('Hello, how do I get the rebate? I already have an account'), 'en');
  assert.equal(f.detectLanguage('kak saya mau tanya rebate gimana'), 'id');
  assert.equal(f.detectLanguage('ok'), 'id');
});

test('broker: alias utuh, bukan substring sembarang; link /go/ resmi', () => {
  assert.equal(f.brokerKey('hotforex'), 'hfm');
  assert.equal(f.brokerKey('akun exness standard'), 'exness');
  assert.equal(f.brokerKey('pu'), 'puprime');
  assert.equal(f.brokerKey('computer'), null);
  assert.equal(f.brokerKey('octafx'), null);
  assert.equal(f.goLink('puprime'), 'https://bullbabecapital.com/go/pu-prime/');
  assert.equal(f.goLink('vtmarkets'), 'https://bullbabecapital.com/go/vt-markets/');
  assert.equal(f.goLink('tmgm'), null);
});

const base = { broker: 'valetax', lang: 'id', answers: {}, hasPhone: true, memberKnown: false };

test('tanya-jawab 9.2: satu pertanyaan per langkah, urut, dan tidak menanyakan ulang', () => {
  const order = [];
  const answers = {};
  const fill = { paham_rebate: 'belum', broker_biasa: 'Valetax', punya_akun: 'belum', frekuensi: 'baru_mulai' };
  for (let i = 0; i < 6; i += 1) {
    const step = f.nextStep({ ...base, answers });
    order.push(step.key);
    if (!fill[step.key]) break;
    answers[step.key] = fill[step.key];
  }
  assert.deepEqual(order, ['paham_rebate', 'broker_biasa', 'punya_akun', 'frekuensi', 'email']);
  // Pertanyaan tunggal (satu tanda tanya) dan memuat nama broker.
  assert.equal((f.nextStep({ ...base, answers: { paham_rebate: 'sudah', broker_biasa: 'Valetax' } }).question.match(/\?/g) || []).length, 1);
  assert.match(f.nextStep({ ...base, answers: { paham_rebate: 'sudah', broker_biasa: 'Valetax' } }).question, /Valetax/);
});

test('tanya-jawab: tanpa broker -> tanya broker dulu; EN -> pertanyaan Inggris', () => {
  assert.equal(f.nextStep({ ...base, broker: null }).key, 'broker');
  // TMGM ditunda: tetap diminta memilih broker lain, tidak lanjut ke tanya-jawab.
  assert.equal(f.nextStep({ ...base, broker: 'tmgm', answers: { paham_rebate: 'sudah' } }).key, 'broker');
  const en = f.nextStep({ ...base, lang: 'en' });
  assert.equal(en.key, 'paham_rebate');
  assert.match(en.question, /^Have you heard about getting rebate/);
});

test('arahan per jawaban: belum paham -> edukasi + simulasi sekali; broker beda; baru mulai; ditunda/terpandu', () => {
  const g = (answers, extra = {}) => f.nextStep({ ...base, answers, ...extra }).guidance.join(' ');
  assert.match(g({ paham_rebate: 'belum' }), /SATU contoh simulasi dan kalimat risiko/);
  assert.match(g({ paham_rebate: 'sudah', broker_biasa: 'Exness' }), /Exness, beda dari pilihan Valetax/);
  assert.match(g({ paham_rebate: 'sudah', broker_biasa: 'OctaFX' }), /belum didukung/);
  assert.match(g({ paham_rebate: 'sudah', broker_biasa: 'belum_pernah' }), /akun kecil\/Cent/);
  assert.match(g({ paham_rebate: 'sudah', broker_biasa: 'Valetax', punya_akun: 'sudah', frekuensi: 'baru_mulai' }), /Tanpa saran lot/);
  assert.match(g({}, { broker: 'tmgm' }), /ditunda/);
  assert.match(g({}, { broker: 'kvb' }), /terpandu tim/);
});

test('sesudah semua jawaban: member baru -> email (daftar_member); @lid -> no_phone; member lama -> link atau nomor akun', () => {
  const full = { paham_rebate: 'sudah', broker_biasa: 'Valetax', punya_akun: 'belum', frekuensi: 'harian' };
  assert.equal(f.nextStep({ ...base, answers: full }).action, 'daftar_member');
  assert.equal(f.nextStep({ ...base, answers: full, hasPhone: false }).key, 'no_phone');
  const daftar = f.nextStep({ ...base, answers: full, memberKnown: true });
  assert.equal(daftar.key, 'daftar_broker');
  assert.match(daftar.guidance.join(' '), /https:\/\/bullbabecapital\.com\/go\/valetax\//);
  const nomor = f.nextStep({ ...base, answers: { ...full, punya_akun: 'sudah' }, memberKnown: true });
  assert.equal(nomor.key, 'nomor_akun');
  assert.equal(nomor.action, 'ajukan_connect');
  assert.match(nomor.guidance.join(' '), /pindah IB/);
  // Sejak T1 2 langkah: connect lewat wizard app (+ video); nomor akun lewat chat hanya cadangan bila member minta dibantu.
  assert.match(daftar.guidance.join(' '), /Jangan meminta nomor akun trading dikirim ke chat/);
  assert.doesNotMatch(daftar.guidance.join(' '), /kirim nomor akun trading-nya ke sini/);
  assert.match(nomor.guidance.join(' '), /wizard Hubungkan broker di https:\/\/app\.bullbabecapital\.com\/#connect/);
  assert.match(nomor.guidance.join(' '), /youtu\.be\/EHt2E3863M4/);
  assert.match(nomor.guidance.join(' '), /Jangan meminta email atau nomor akun dikirim ke chat/);
  assert.match(nomor.guidance.join(' '), /Hanya bila member sendiri sudah menulis email login brokernya di chat atau bilang tidak bisa membuka wizard/);
  assert.equal(f.nextStep({ ...base, answers: full, memberKnown: true, memberStage: 'processing' }).key, 'processing');
  assert.equal(f.nextStep({ ...base, answers: full, memberKnown: true, connectSubmitted: true }).key, 'processing');
});

test('sesudah connected: deposit? -> posisi pertama? -> tunggu robot; rebate -> share', () => {
  const s = { ...base, memberKnown: true, memberStage: 'connected' };
  assert.equal(f.nextStep(s).key, 'sudah_deposit');
  assert.match(f.nextStep(s).question, /deposit/);
  assert.equal(f.nextStep({ ...s, answers: { sudah_deposit: 'sudah' } }).key, 'sudah_posisi');
  assert.equal(f.nextStep({ ...s, answers: { sudah_deposit: 'sudah', sudah_posisi: 'sudah' } }).key, 'tunggu_trade');
  const share = f.nextStep({ ...s, memberStage: 'rebate' });
  assert.equal(share.key, 'share');
  assert.match(share.guidance.join(' '), /95% dari komisi IB/);
  assert.equal(f.nextStep({ ...s, memberStage: 'rebate', answers: { sudah_share: 'sudah' } }).key, 'done');
});

test('catatan prompt: EN wajib full English; prefill tidak menanyakan broker ulang; larangan tertulis', () => {
  const en = f.contextSection({ ...base, lang: 'en', prefill: true, isFirstMessage: true });
  assert.match(en, /full English/);
  assert.match(en, /Jangan bertanya ulang broker/);
  assert.match(en, /Pertanyaan berikutnya .*Have you heard/);
  const id = f.contextSection({ ...base, prefill: true, answers: { paham_rebate: 'sudah' } });
  assert.doesNotMatch(id, /full English/);
  assert.match(id, /paham rebate: sudah/);
  assert.match(id, /minta password\/OTP/);
  assert.match(id, /"gagal"\/"ditolak"/);
  const unknown = f.contextSection({ ...base, broker: null, prefill: true, prefillBrokerText: 'XYZ' });
  assert.match(unknown, /"XYZ" \(belum dikenal/);
});

test('catat_funnel: nilai di luar daftar dibuang, broker dinormalkan, belum pernah trading dikenali', () => {
  assert.deepEqual(f.cleanAnswers({ paham_rebate: 'mungkin', punya_akun: 'sudah', frekuensi: 'harian', broker_biasa: 'hot forex' }),
    { answers: { punya_akun: 'sudah', frekuensi: 'harian', broker_biasa: 'HFM' }, broker: null });
  assert.equal(f.cleanAnswers({ broker_biasa: 'belum pernah' }).answers.broker_biasa, 'belum_pernah');
  assert.equal(f.cleanAnswers({ broker_pilihan: 'exness' }).broker, 'exness');
  assert.equal(f.cleanAnswers({ broker_pilihan: 'apa saja' }).broker, null);
  assert.ok(f.preConnectComplete({ broker: 'exness', answers: { paham_rebate: 'sudah', broker_biasa: 'x', punya_akun: 'sudah', frekuensi: 'harian' } }));
  assert.ok(!f.preConnectComplete({ broker: null, answers: { paham_rebate: 'sudah', broker_biasa: 'x', punya_akun: 'sudah', frekuensi: 'harian' } }));
});

test('konfigurasi: mati bawaan; URL event/member-create diturunkan dari URL connect; secret tulis connect', () => {
  assert.equal(f.enabledFor(f.readConfig({}), { slug: 'bull-babe-capital' }), false);
  const cfg = f.readConfig({
    MEMBER_FUNNEL_WA_ENABLED: '1', MEMBER_LOOKUP_COMPANY: 'bull-babe-capital',
    MEMBER_CONNECT_URL: 'https://bb.test/wp-json/bb/v1/agnee/connect', MEMBER_CONNECT_SECRET: 'w',
  });
  assert.equal(cfg.eventUrl, 'https://bb.test/wp-json/bb/v1/agnee/event');
  assert.equal(cfg.createUrl, 'https://bb.test/wp-json/bb/v1/agnee/member-create');
  assert.equal(cfg.secret, 'w');
  assert.equal(cfg.followUp, false);
  assert.ok(f.enabledFor(cfg, { slug: 'bull-babe-capital' }));
  assert.ok(!f.enabledFor(cfg, { slug: 'esbeje' }));
  assert.ok(f.eventsReady(cfg) && f.createReady(cfg));
  assert.ok(!f.eventsReady({ ...cfg, eventUrl: 'http://bb.test/x' }));
});

test('event: tanda tangan kontrak bagian 10, nomor dari chat, hanya tipe yang dikenal, tidak melempar', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => { calls.push({ url, opts }); return { status: 200, json: async () => ({ ok: true }) }; };
  const cfg = { eventUrl: 'https://bb.test/wp-json/bb/v1/agnee/event', secret: 'rahasia' };
  assert.equal(await f.sendEvent(cfg, { type: 'qualified', phone: '6281234', chatId: '6281234@c.us', data: { answers: { frekuensi: 'harian' } } }, { fetchImpl, now: 1700000000000 }), true);
  const c = calls[0];
  const body = JSON.parse(c.opts.body);
  assert.deepEqual(body, { whatsapp: '6281234', type: 'qualified', data: { answers: { frekuensi: 'harian' } }, chat_ref: '6281234@c.us' });
  const expected = 'sha256=' + crypto.createHmac('sha256', 'rahasia').update(`1700000000000.POST.event.${crypto.createHash('sha256').update(c.opts.body).digest('hex')}`).digest('hex');
  assert.equal(c.opts.headers['x-agnive-signature'], expected);
  assert.equal(await f.sendEvent(cfg, { type: 'lain', phone: '1' }, { fetchImpl }), false);
  assert.equal(await f.sendEvent(cfg, { type: 'chat_started', phone: '' }, { fetchImpl }), false);
  assert.equal(await f.sendEvent(cfg, { type: 'chat_started', phone: '62' }, { fetchImpl: async () => { throw new Error('down'); } }), false);
  assert.equal(await f.sendEvent(cfg, { type: 'chat_started', phone: '62' }, { fetchImpl: async () => ({ status: 404, json: async () => ({}) }) }), false);
  assert.equal(calls.length, 1);
});

test('jawaban "belum" tidak ditanyakan ulang: deposit/posisi belum -> arahan tanpa pertanyaan', () => {
  const s = { ...base, memberKnown: true, memberStage: 'connected' };
  const noDep = f.nextStep({ ...s, answers: { sudah_deposit: 'belum' } });
  assert.equal(noDep.key, 'belum_deposit');
  assert.equal(noDep.question, undefined);
  assert.match(noDep.guidance.join(' '), /JANGAN menanyakan deposit lagi/);
  const noPos = f.nextStep({ ...s, answers: { sudah_deposit: 'sudah', sudah_posisi: 'belum' } });
  assert.equal(noPos.key, 'belum_posisi');
  assert.equal(noPos.question, undefined);
  assert.match(noPos.guidance.join(' '), /kebaca otomatis/);
  assert.match(noPos.guidance.join(' '), /rencana Kakak sendiri/);
  // SUDAH DEPOSIT sesudah "belum": lanjut ke pertanyaan posisi.
  assert.equal(f.nextStep({ ...s, answers: { sudah_deposit: 'sudah' } }).key, 'sudah_posisi');
  const ctx = f.contextSection({ ...s, answers: { sudah_deposit: 'sudah', sudah_posisi: 'belum' } });
  assert.doesNotMatch(ctx, /Pertanyaan berikutnya/);
});

test('sampaikan dulu: edukasi sekali saat paham_rebate=belum (ID/EN, simulasi D9 + risiko); broker tak didukung satu kalimat', () => {
  const id = f.preambleFor({}, { paham_rebate: 'belum' }, 'id');
  assert.equal(id.length, 1);
  assert.match(id[0], /Tanpa Bull Babe/);
  assert.match(id[0], /Contoh simulasi: komisi IB \$20 per lot/);
  assert.match(id[0], /\$180 balik ke Kakak/);
  assert.match(id[0], /Rebate bukan jaminan profit atau pengganti loss/);
  const en = f.preambleFor({}, { paham_rebate: 'belum' }, 'en');
  assert.match(en[0], /^Here is the difference/);
  assert.match(en[0], /Simulation example/);
  assert.doesNotMatch(en[0], /Kak|Kakak/);
  assert.deepEqual(f.preambleFor({ paham_rebate: 'belum' }, { paham_rebate: 'belum' }, 'id'), [], 'tidak diulang');
  assert.deepEqual(f.preambleFor({}, { paham_rebate: 'belum', edukasi: 'terkirim' }, 'id'), [], 'sudah terkirim');
  assert.deepEqual(f.preambleFor({}, { paham_rebate: 'sudah' }, 'id'), []);
  // Satu jalur: tanpa daftar broker, langsung lanjut broker pilihan.
  const octa = f.preambleFor({}, { broker_biasa: 'OctaFX' }, 'id', 'puprime');
  assert.deepEqual(octa, ['OctaFX belum didukung Bull Babe, Kak, jadi kita lanjut daftar PU Prime ya.']);
  assert.deepEqual(f.preambleFor({}, { broker_biasa: 'OctaFX' }, 'en', 'puprime'), ['OctaFX is not supported by Bull Babe yet, so we will continue with PU Prime.']);
  assert.match(f.preambleFor({}, { broker_biasa: 'OctaFX' }, 'id', 'tmgm')[0], /lanjut dengan broker yang didukung/);
  assert.deepEqual(f.preambleFor({}, { broker_biasa: 'Exness' }, 'id'), []);
  assert.deepEqual(f.preambleFor({}, { broker_biasa: 'belum_pernah' }, 'id'), []);
  // Penanda internal edukasi tidak bocor ke catatan prompt maupun event qualified.
  const st = { ...base, answers: { paham_rebate: 'belum', edukasi: 'terkirim' } };
  assert.doesNotMatch(f.contextSection(st), /edukasi: terkirim/);
  assert.doesNotMatch(f.nextStep(st).guidance.join(' '), /SATU contoh simulasi/);
  assert.equal(f.qualifiedData(st).answers.edukasi, undefined);
});

test('satu langkah per pesan: pertanyaan broker tanpa daftar opsi, edukasi pendek, aturan tertulis di catatan prompt', () => {
  assert.equal(f.QUESTION.broker.id, 'Mau daftar akun di broker mana, Kak?');
  assert.doesNotMatch(f.QUESTION.broker.en, /Valetax|,/);
  for (const lang of ['id', 'en']) {
    const lines = f.EDUCATION[lang].split('\n');
    assert.ok(lines.length <= 5, lang);
    assert.ok(f.EDUCATION[lang].length < 520, `${lang} ${f.EDUCATION[lang].length}`);
  }
  assert.match(f.contextSection(base), /SATU langkah per pesan: satu link ATAU satu pertanyaan, paling banyak dua pilihan/);
  const daftar = f.nextStep({ ...base, memberKnown: true, answers: { paham_rebate: 'sudah', broker_biasa: 'Valetax', punya_akun: 'belum', frekuensi: 'harian' } });
  assert.equal((daftar.guidance.join(' ').match(/https?:\/\//g) || []).length, 1, 'satu link');
  assert.match(daftar.guidance.join(' '), /SATU link saja/);
});

/* ── broker_signup: pendaftar baru sesudah OTP (4 Des 2026) ─────────────── */

const fresh = { broker: 'valetax', lang: 'id', answers: {}, hasPhone: true, prefill: true, memberKnown: true, isFirstMessage: true };

test('broker_signup: WP bilang broker_signup -> balasan pertama template T1 (link broker, wizard, video), tanpa pertanyaan edukasi', () => {
  const state = { ...fresh, firstName: 'Tes', wp: { stage: 'broker_signup', broker: 'valetax', broker_url: 'https://bullbabecapital.com/go/valetax/' } };
  const step = f.nextStep(state);
  assert.equal(step.key, 'broker_signup');
  assert.equal(step.question, undefined);
  assert.equal(step.message, [
    'Halo Kak Tes, akun Bull Babe kamu sudah jadi. Tinggal 2 langkah:',
    '1. Daftar akun Valetax lewat link ini (pakai email yang sama): https://bullbabecapital.com/go/valetax/',
    `2. Buka web app dan ikuti wizard Hubungkan broker: ${f.appLink('id')}`,
    '   Isian wizard: cukup email login Valetax; nomor akun trading boleh menyusul.',
    '',
    'Kalau bingung, ada videonya: youtu.be/EHt2E3863M4',
    'Langkah lengkapnya juga kami kirim ke email kamu. Masih ada pertanyaan?',
  ].join('\n'));
  assert.doesNotMatch(step.message, /Processing|gagal|cashback|jangan bingung|\$/i);
  assert.match(f.contextSection(state), /pengecualian aturan satu link per pesan/);
  const section = f.contextSection(state);
  assert.match(section, /Ini pesan pertama dari pendaftar baru/);
  assert.ok(section.includes(step.message));
  assert.doesNotMatch(section, /Pertanyaan berikutnya/);
  assert.doesNotMatch(section, /Udah pernah denger soal rebate/);
  assert.doesNotMatch(section, /Jangan langsung mengirim link/);
  assert.ok(step.guidance.some((g) => /Jangan pernah menyebut "Processing"/.test(g)));
});

test('broker_signup EN: padanan Inggris, nama depan tanpa "Kak"', () => {
  const step = f.nextStep({ ...fresh, lang: 'en', broker: 'puprime', wp: { stage: 'broker_signup' } });
  assert.equal(step.key, 'broker_signup');
  assert.equal(step.message, [
    'Hi, your Bull Babe account is ready. Two steps left:',
    '1. Open your PU Prime account with this link (same email): https://bullbabecapital.com/go/pu-prime/',
    `2. Open the web app and follow the Connect broker wizard: ${f.appLink('en')}`,
    '   In the wizard: your PU Prime login email and trading account number (the trading account number is required for PU Prime).',
    '',
    'Stuck? Watch the video: youtu.be/EHt2E3863M4',
    'We also sent the full steps to your email. Any questions?',
  ].join('\n'));
  assert.doesNotMatch(step.message, /Kak|Processing/);
});

test('kasus 3 Des 23.57: tahap pending + teks terkunci, belum ada nomor akun -> sama dengan broker_signup (link dari nama broker)', () => {
  const prefill = f.detectPrefill('saya mau mendaftar akun Valetax');
  const state = { ...fresh, broker: prefill.broker, lang: prefill.lang, prefill: true, memberStage: 'processing', wp: { stage: 'pending' } };
  const step = f.nextStep(state);
  assert.equal(step.key, 'broker_signup');
  assert.match(step.message, /https:\/\/bullbabecapital\.com\/go\/valetax\/$/m);
  // Sebelum WP ter-deploy dan tanpa kabar WP: member dari situs (tahap Agnee signup) atau ketemu lewat cek_member.
  assert.equal(f.nextStep({ ...fresh, memberStage: 'signup' }).key, 'broker_signup');
  assert.equal(f.nextStep({ ...fresh, lookupFound: true }).key, 'broker_signup');
  assert.equal(f.nextStep({ ...fresh, memberStatus: 'exists' }).key, 'broker_signup');
  assert.equal(f.nextStep({ ...fresh, wp: { stage: 'no_account' } }).key, 'broker_signup');
});

test('broker_signup tidak berlaku: sudah ada nomor akun/pengajuan, connected, akun dibuat di chat, atau tanpa teks terkunci', () => {
  // pending hasil Hubungkan akun (ada nomor akun / pengajuan) -> alur lama, bukan link daftar.
  assert.notEqual(f.nextStep({ ...fresh, wp: { stage: 'pending' }, hasAccountNumber: true }).key, 'broker_signup');
  assert.notEqual(f.nextStep({ ...fresh, wp: { stage: 'pending' }, connectSubmitted: true }).key, 'broker_signup');
  assert.equal(f.nextStep({ ...fresh, memberStage: 'processing' }).key, 'paham_rebate');
  // connected / trading tidak berubah.
  assert.equal(f.nextStep({ ...fresh, memberStage: 'connected', wp: { stage: 'broker_signup' } }).key, 'sudah_deposit');
  assert.equal(f.nextStep({ ...fresh, wp: { stage: 'trading' } }).key, 'paham_rebate');
  // Akun dibuat dari chat ini: tanya-jawab lama tetap.
  assert.equal(f.nextStep({ ...fresh, memberStatus: 'created' }).key, 'paham_rebate');
  // Tanpa teks terkunci dan tanpa kabar WP: alur lama.
  assert.equal(f.nextStep({ ...fresh, prefill: false, memberStage: 'signup' }).key, 'paham_rebate');
  // Bukan member (iklan langsung ke WA): tanya-jawab lama sampai daftar_member.
  assert.equal(f.nextStep({ ...base, prefill: true }).key, 'paham_rebate');
  // TMGM ditunda: tetap minta broker lain.
  assert.equal(f.nextStep({ ...fresh, broker: 'tmgm', wp: { stage: 'broker_signup' } }).key, 'broker');
});

test('broker_signup: sesudah member bilang sudah daftar -> wizard Hubungkan broker di #connect (+ video)', () => {
  const step = f.nextStep({ ...fresh, wp: { stage: 'broker_signup' }, answers: { punya_akun: 'sudah' } });
  assert.equal(step.key, 'hubungkan');
  assert.ok(step.guidance.some((g) => g.includes('https://app.bullbabecapital.com/#connect') && g.includes('https://youtu.be/EHt2E3863M4')));
  const later = f.contextSection({ ...fresh, isFirstMessage: false, wp: { stage: 'broker_signup' } });
  assert.match(later, /Bila pesan ini belum terkirim di chat ini/);
  // Pesan lain tetap satu langkah per pesan.
  assert.match(f.contextSection({ ...base, prefill: true }), /SATU langkah per pesan/);
});

test('wpStageInfo: hanya tahap dikenal, broker dinormalkan, link selain /go/ resmi dibuang', () => {
  assert.deepEqual(f.wpStageInfo({ ok: true, stage: 'broker_signup', broker: 'Valetax', broker_url: 'https://bullbabecapital.com/go/valetax/' }),
    { stage: 'broker_signup', broker: 'valetax', broker_url: 'https://bullbabecapital.com/go/valetax/' });
  assert.deepEqual(f.wpStageInfo({ stage: 'pending', broker_url: 'https://evil.test/go/valetax/' }), { stage: 'pending' });
  assert.equal(f.wpStageInfo({ stage: 'not_member' }), null);
  assert.equal(f.wpStageInfo(null), null);
  assert.equal(f.brokerSignupUrl({ broker: 'vtmarkets' }), 'https://bullbabecapital.com/go/vt-markets/');
});

test('sendEventDetail: tahap dari respons WP dibaca; sendEvent tetap boolean', async () => {
  const cfg = { eventUrl: 'https://wp.test/wp-json/bb/v1/agnee/event', secret: 's' };
  const fetchImpl = async () => ({ status: 200, json: async () => ({ ok: true, status: 'recorded', member: true, stage: 'broker_signup', broker: 'Exness', broker_url: 'https://bullbabecapital.com/go/exness/' }) });
  const out = await f.sendEventDetail(cfg, { type: 'chat_started', phone: '628123', chatId: '628123@c.us' }, { fetchImpl });
  assert.deepEqual(out, { ok: true, wp: { stage: 'broker_signup', broker: 'exness', broker_url: 'https://bullbabecapital.com/go/exness/' } });
  assert.equal(await f.sendEvent(cfg, { type: 'chat_started', phone: '628123', chatId: '628123@c.us' }, { fetchImpl }), true);
  const bad = await f.sendEventDetail(cfg, { type: 'chat_started', phone: '628123' }, { fetchImpl: async () => { throw new Error('x'); } });
  assert.deepEqual(bad, { ok: false, wp: null });
});

test('GUIDE: urutan sebelum connect berakhir di wizard Hubungkan broker, nomor akun tidak diminta lewat chat', () => {
  assert.match(f.GUIDE, /wizard Hubungkan broker https:\/\/app\.bullbabecapital\.com\/#connect/);
  assert.match(f.GUIDE, /Nomor akun trading TIDAK diminta lewat chat/);
  assert.doesNotMatch(f.GUIDE, /→ email login broker \+ nomor akun \(ajukan_connect\)/);
});

test('chat_started tidak membawa broker tebakan teks chat (kasus #900097: Valetax di form, HFM di teks)', () => {
  const state = { broker: 'hfm', prefill: true, lang: 'id', answers: {} };
  assert.equal(f.chatStartedData(state).broker, undefined);
  assert.equal(f.chatStartedData(state).prefill, true);
  assert.equal(f.chatStartedData(state).lang, 'id');
});

test('chat_started memakai broker dari WP (pilihan form) bila ada', () => {
  const state = { broker: 'hfm', prefill: true, lang: 'id', answers: { wp: { stage: 'broker_signup', broker: 'valetax' } } };
  assert.equal(f.chatStartedData(state).broker, 'Valetax');
});

test('brokerFromChat: teks chat hanya mengisi bila broker kosong, tidak pernah menimpa', () => {
  assert.equal(f.brokerFromChat('valetax', 'hfm'), 'valetax');
  assert.equal(f.brokerFromChat(null, 'hfm'), 'hfm');
  assert.equal(f.brokerFromChat('', null), null);
});

test('tahap 4: WP tahap trading (trade pertama kebaca) -> tidak ditanya deposit/posisi lagi', () => {
  const s = { lang: 'id', broker: 'exness', memberStage: 'connected', answers: {} };
  assert.equal(f.nextStep(s).key, 'sudah_deposit');
  assert.equal(f.nextStep({ ...s, wp: { stage: 'trading' } }).key, 'tunggu_trade');
  assert.equal(f.nextStep({ ...s, answers: { wp: { stage: 'trading' } } }).key, 'tunggu_trade');
  assert.deepEqual(f.wpStageInfo({ stage: 'trading', broker: 'Exness' }), { stage: 'trading', broker: 'exness' });
});

test('recordedAccountFrom: Connected menang, Processing = pending, placeholder/broker lain diabaikan', () => {
  const f = require('../src/member-wa-funnel.js');
  const ok = (akun_broker) => ({ status: 'ok', akun_broker });
  assert.deepEqual(f.recordedAccountFrom(ok([{ broker: 'Vantage', status: 'Processing (sedang dicek)', akun: 'ha•••@gmail.com' }]), 'vantage'), { status: 'pending', akun: 'ha•••@gmail.com' });
  assert.deepEqual(f.recordedAccountFrom(ok([
    { broker: 'Vantage', status: 'Processing (sedang dicek)', akun: '•••1111' },
    { broker: 'Vantage', status: 'Connected', akun: '•••2222' },
  ]), 'vantage'), { status: 'connected', akun: '•••2222' });
  assert.equal(f.recordedAccountFrom(ok([{ broker: 'Vantage', status: 'Processing (sedang dicek)', akun: '' }]), 'vantage'), null);
  assert.equal(f.recordedAccountFrom(ok([{ broker: 'PU Prime', status: 'Connected', akun: '•••3333' }]), 'vantage'), null);
  assert.equal(f.recordedAccountFrom({ status: 'tidak_pasti' }, 'vantage'), null);
});

test('isian wizard per broker = email langkah (BBFX_Broker_Fields): nomor wajib hanya PU Prime, HFM, Dupoin, KVB (UID)', () => {
  for (const key of ['puprime', 'hfm']) assert.match(f.wizardFields(key, 'id'), /nomor akun trading wajib untuk/);
  for (const key of ['dupoin', 'kvb']) {
    assert.match(f.wizardFields(key, 'id'), /dan UID \(UID wajib untuk/);
    assert.match(f.wizardFields(key, 'en'), /UID is required/);
  }
  for (const key of ['vantage', 'valetax', 'exness', 'ultima', 'vtmarkets', 'tmgm', 'mahadana']) {
    assert.match(f.wizardFields(key, 'id'), /^cukup email login .+; nomor akun trading boleh menyusul$/);
    assert.match(f.wizardFields(key, 'en'), /can come later/);
  }
  assert.equal(f.wizardFields('PU Prime'), f.wizardFields('puprime'), 'nama tampilan = key');
  assert.match(f.wizardFields('Broker Baru'), /cukup email login Broker Baru/, 'broker tak dikenal: bawaan WP (email wajib, nomor menyusul)');
  // Teks WA yang menyebut isian wizard memakai aturan yang sama.
  assert.match(f.brokerCheckText({ broker: 'KVB' }), /Isian wizard: email login KVB dan UID/);
  assert.match(f.moveDoneText({ broker: 'HFM' }), /email login HFM dan nomor akun trading \(nomor akun trading wajib untuk HFM\)/);
  assert.match(f.moveDoneText({ broker: 'Vantage' }), /cukup email login Vantage; nomor akun trading boleh menyusul/);
});

test('kenapa belum terhubung: tiga penyebab yang sama dengan email 72 jam ada di catatan funnel', () => {
  const section = f.contextSection({ lang: 'id', broker: 'vantage', answers: { jalur: 'unknown_ib' }, hasPhone: true });
  assert.match(section, /belum dibuat lewat link Bull Babe/);
  assert.match(section, /pakai email lain/);
  assert.match(section, /masih di bawah IB lain/);
  assert.match(section, /jangan menjanjikan waktu/);
});

test('anti-dobel: langkah yang sudah dikirim di riwayat (sambutan/AI) memberi catatan jangan diulang', () => {
  assert.equal(f.repeatNote([]), '');
  assert.equal(f.repeatNote([{ role: 'user', content: 'https://bullbabecapital.com/go/vantage/' }]), '', 'link dari customer tidak dihitung');
  const history = [
    { role: 'user', content: 'saya mau mendaftar akun Vantage' },
    { role: 'assistant', content: 'Halo Kak, tinggal 2 langkah: 1. https://bullbabecapital.com/go/vantage/ 2. https://app.bullbabecapital.com/#connect video youtu.be/EHt2E3863M4' },
  ];
  assert.deepEqual(f.sentMarkers(history), ['signup', 'connect', 'video']);
  const note = f.repeatNote(history);
  assert.match(note, /SUDAH TERKIRIM DI CHAT INI/);
  assert.match(note, /JANGAN mengulang blok langkah/);
  assert.match(note, /link daftar broker/);
  assert.doesNotMatch(note, /pindah IB/);
  assert.deepEqual(f.sentMarkers([{ role: 'assistant', content: 'Buka halaman Transfer IB lalu isi kode IB 36012709' }]), ['move']);
});

// 16 Des 2026 (uji WA asli Vantage): Rosa menebak "pindah IB dulu ... kabari aku kalau sudah diajukan" padahal robot sudah
// mencari akunnya 15 menit sebelumnya. Sekarang: status nyata + waktu relatif + satu langkah, sistem mendeteksi sendiri.
const CK_NOW = Date.parse('2026-12-16T03:26:00Z');
const ck = (state, extra = {}) => ({ state, at: CK_NOW - 15 * 60000, next: CK_NOW + 15 * 60000, now: CK_NOW, ...extra });

test('akun tercatat + hasil cek: status nyata dan waktunya, satu langkah per kasus, tanpa "kabari aku" (semua broker)', () => {
  const brokers = Object.values(f.BROKERS).map((b) => b.name);
  for (const broker of brokers) {
    const signup = f.recordedAccountText({ name: 'Rina', broker, check: ck('not_found'), path: 'broker_signup' });
    assert.match(signup, new RegExp(`akun ${broker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} Kakak sudah tercatat di Bull Babe dan belum ketemu di IB Bull Babe \\(terakhir dicek sekitar 15 menit lalu\\)`));
    assert.match(signup, /cek lagi email yang dipakai waktu daftar/);
    assert.match(signup, /Pengecekan otomatis berikutnya sekitar 15 menit lagi/);
    assert.match(signup, /sistem mendeteksi sendiri dan Kakak dapat email/);
    const move = f.recordedAccountText({ broker, check: ck('not_found'), path: 'broker_move' });
    assert.match(move, /pindahkan dulu ke IB Bull Babe/);
    assert.match(move, new RegExp(`Begitu ${broker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} menyetujuinya, sistem mendeteksi sendiri`));
    for (const t of [signup, move]) {
      assert.doesNotMatch(t, /kabari|kabarin|lapor|WhatsApp|WA /i, 'tanpa minta dikabari, tanpa janji WA');
      assert.doesNotMatch(t, /gagal|ditolak/i);
    }
  }
});

test('akun tercatat + hasil cek: tiap state punya langkahnya; EN full English', () => {
  assert.match(f.recordedAccountText({ broker: 'Valetax', check: ck('other_partner') }), /masih di bawah IB lain.*pindahkan dulu ke IB Bull Babe/s);
  assert.match(f.recordedAccountText({ broker: 'PU Prime', check: ck('no_account') }), /belum ada akun trading aktif.*selesaikan dulu pembukaan akun trading \(live\) di portal PU Prime/s);
  assert.match(f.recordedAccountText({ broker: 'Vantage', check: ck('confirm') }), /buka email konfirmasi dari Bull Babe/);
  const err = f.recordedAccountText({ broker: 'Vantage', check: ck('error') });
  assert.match(err, /dicoba lagi otomatis/);
  assert.doesNotMatch(err, /Supaya terhubung/, 'error: tidak ada yang perlu dilakukan member');
  const kemarin = f.recordedAccountText({ broker: 'Vantage', check: ck('not_found', { at: Date.parse('2026-12-15T13:05:00Z'), next: null }) });
  assert.match(kemarin, /terakhir dicek kemarin sekitar jam 20/);
  assert.doesNotMatch(kemarin, /Pengecekan otomatis berikutnya/);
  const en = f.recordedAccountText({ lang: 'en', name: 'Rina', broker: 'PU Prime', check: ck('not_found'), path: 'broker_check' });
  assert.match(en, /^Hi Rina, your PU Prime account is recorded at Bull Babe and is not found under the Bull Babe IB yet \(last checked about 15 minutes ago\)\. To connect it, the step is to move it to the Bull Babe IB first\. The next automatic check is in about 15 minutes\. As soon as PU Prime approves it/);
  assert.doesNotMatch(en, /sekitar|Kakak|let me know/i);
});

test('recordedAccountFrom membawa waktu cek mentah dari cek_member; tanpa field cek = jalur lama', () => {
  const mf = require('../src/member-funnel.js');
  const shaped = mf.shapeResult({ ok: true, found: true, member: { accounts: [{ broker: 'Vantage', status: 'pending', account: 'ri•••@mail.test', last_check_at: '2026-12-16T03:11:00Z', last_check_state: 'not_found', next_check_at: '2026-12-16T03:41:00Z' }] } }, { now: CK_NOW });
  const rec = f.recordedAccountFrom(shaped, 'vantage');
  assert.deepEqual(rec.check, { state: 'not_found', at: Date.parse('2026-12-16T03:11:00Z'), next: Date.parse('2026-12-16T03:41:00Z'), now: CK_NOW });
  const old = f.recordedAccountFrom(mf.shapeResult({ ok: true, found: true, member: { accounts: [{ broker: 'Vantage', status: 'pending', account: 'ri•••@mail.test' }] } }), 'vantage');
  assert.equal(old.status, 'pending');
  assert.equal(old.check, undefined);
});

test('langkah akun tercatat: hasil cek masuk catatan funnel; IB lain -> langkah pindah IB; tanpa "kabari aku"', () => {
  const state = (path, check) => ({ lang: 'id', broker: 'vantage', firstName: 'Rina', answers: { jalur: path === 'broker_move' ? 'other_ib' : 'new' }, hasPhone: true, recordedAccount: { status: 'pending', akun: 'ri•••@mail.test', check } });
  const signup = f.nextStep(state('broker_signup', ck('not_found')));
  assert.equal(signup.key, 'akun_tercatat');
  assert.match(signup.message, /belum ketemu di IB Bull Babe \(terakhir dicek sekitar 15 menit lalu\)/);
  assert.match(signup.guidance.join('\n'), /Hasil cek otomatis terakhir untuk Vantage: belum ketemu di IB Bull Babe, terakhir dicek sekitar 15 menit lalu/);
  assert.match(signup.guidance.join('\n'), /JANGAN menulis "kabari aku kalau sudah diajukan\/dipindah"/);
  const other = f.nextStep(state('broker_signup', ck('other_partner')));
  assert.match(other.message, /masih di bawah IB lain/);
  assert.match(other.message, /Transfer IB\/CPA/);
  assert.match(other.message, /36012709/);
  assert.match(other.message, /Begitu Vantage menyetujuinya, sistem mendeteksi sendiri/);
  for (const s of [signup, other]) assert.doesNotMatch(`${s.message}\n${s.guidance.join('\n')}`, /kabari aku ya|Lalu kabari|let me know|kabari kalau sudah dipindah/i);
});

test('pesan pindah IB (semua broker yang punya jalur): tidak lagi menutup dengan "kabari aku"', () => {
  for (const key of Object.keys(f.MOVE_IB)) {
    if (!f.moveIbRoute(key, 'id')) continue;
    const id = f.moveIbText({ brokerKey: key, broker: f.BROKERS[key]?.name || key });
    const en = f.moveIbText({ lang: 'en', brokerKey: key, broker: f.BROKERS[key]?.name || key });
    assert.doesNotMatch(id, /kabari aku|kabarin aku/i, key);
    assert.doesNotMatch(en, /let me know/i, key);
    assert.match(id, /sistem mendeteksi sendiri dan Kakak dapat email/, key);
    assert.match(en, /our system detects it automatically and you get an email/, key);
  }
  const g = f.nextStep({ lang: 'id', broker: 'vantage', answers: { jalur: 'other_ib' }, hasPhone: true }).guidance.join('\n');
  assert.doesNotMatch(g, /diakhiri satu aksi: kabari/);
  assert.match(g, /JANGAN meminta member mengabari kalau sudah diajukan\/dipindah/);
});

test('pagar link panduan: tidak menempel link broker funnel saat member bertanya soal broker lain', () => {
  const required = { broker: 'vantage', link: 'https://secure.vtg-mkt-apac.com/profile/transfer-ib-affiliate', line: 'Buka halaman Transfer IB di sini: https://secure.vtg-mkt-apac.com/profile/transfer-ib-affiliate' };
  const text = 'Akun PU Prime Kakak sudah dipindahkan ke IB Bull Babe?';
  assert.equal(f.ensureGuideLink({ text, required, customerText: 'akun PU Prime saya belum terhubung, kenapa ya?' }).added, false);
  assert.equal(f.ensureGuideLink({ text: 'Akun Vantage Kakak sudah dipindahkan ke IB Bull Babe?', required, customerText: 'akun Vantage saya belum terhubung' }).added, true);
  assert.equal(f.ensureGuideLink({ text: 'Akunnya sudah dipindahkan ke IB Bull Babe?', required, customerText: 'kenapa belum terhubung ya' }).added, true, 'tanpa sebut broker: perilaku lama');
});

test('pagar link panduan: "aku teruskan ke tim" untuk pertanyaan uang/non-pindah tidak dibuang; kutip penutup utuh', () => {
  const required = { broker: 'vantage', link: 'https://secure.vtg-mkt-apac.com/profile/transfer-ib-affiliate', line: 'Buka halaman Transfer IB di sini: https://secure.vtg-mkt-apac.com/profile/transfer-ib-affiliate' };
  const money = f.ensureGuideLink({ text: 'Soal saldo setelah transfer IB, aku teruskan ke tim ya.', required, customerText: 'kalau transfer IB, saldo saya hilang nggak?' });
  assert.match(money.text, /aku teruskan ke tim ya/);
  const reason = 'Isi dengan: “Ingin bergabung dengan komunitas dan layanan IB Bull Babe Capital.” Kalau kolomnya lain, aku teruskan ke tim ya.';
  assert.match(f.ensureGuideLink({ text: reason, required, customerText: 'Bukan alasan transfer di web vantage diisi apa' }).text, /Capital\.”/);
  // Pertanyaan jalur pindah IB: klaim "teruskan ke tim" tetap dibuang dan kutipan tetap utuh.
  const move = f.ensureGuideLink({ text: 'Caranya: tulis alasan “Ingin bergabung.” Kalau menunya tidak ketemu, aku teruskan ke tim ya.', required, customerText: 'akun vantage saya nyangkut di ib lain' });
  assert.doesNotMatch(move.text, /teruskan ke tim/);
  assert.match(move.text, /“Ingin bergabung\.”/);
});

test('akun belum ketemu + daftar lewat link: arahkan ubah email di app menu Broker (cek ulang otomatis), bukan langsung ke tim', () => {
  const t = f.recordedAccountText({ broker: 'Vantage', check: ck('not_found'), path: 'broker_signup' });
  assert.match(t, /ubah email akun Vantage di app menu Broker \(https:\/\/app\.bullbabecapital\.com\/#broker\) dan sistem cek ulang otomatis/);
  assert.doesNotMatch(t, /teruskan ke tim/);
  assert.match(f.contextSection({ lang: 'id', broker: 'vantage', answers: { jalur: 'unknown_ib' }, hasPhone: true }), /ubah email akun broker di app menu Broker/);
});
