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
  assert.deepEqual(f.detectPrefill('saya mau mendaftar akun Valetax'), { lang: 'id', broker: 'valetax', brokerText: 'Valetax' });
  assert.deepEqual(f.detectPrefill('Saya mau mendaftar akun PU Prime'), { lang: 'id', broker: 'puprime', brokerText: 'PU Prime' });
  assert.equal(f.detectPrefill('saya  mau  daftar akun vt markets.').broker, 'vtmarkets');
  assert.equal(f.detectPrefill('Halo, saya mau mendaftar akun HFM!').broker, 'hfm');
  assert.equal(f.detectPrefill('saya mau mendaftar akun Ultima Markets').broker, 'ultima');
  assert.equal(f.detectPrefill('saya mau mendaftar akun Exness\nsekalian tanya').broker, 'exness');
  for (const [text, key] of [['Vantage', 'vantage'], ['KVB', 'kvb'], ['Dupoin', 'dupoin'], ['Mahadana', 'mahadana'], ['TMGM', 'tmgm']]) {
    assert.equal(f.detectPrefill(`saya mau mendaftar akun ${text}`).broker, key, text);
  }
});

test('prefill EN: "I want to register a <Broker> account", termasuk "an"', () => {
  assert.deepEqual(f.detectPrefill('I want to register a Valetax account'), { lang: 'en', broker: 'valetax', brokerText: 'Valetax' });
  assert.deepEqual(f.detectPrefill('I want to register an Exness account.'), { lang: 'en', broker: 'exness', brokerText: 'Exness' });
  assert.equal(f.detectPrefill('i want to register a VT Markets account').broker, 'vtmarkets');
  assert.equal(f.detectPrefill('Hi! I want to register a PU Prime account').lang, 'en');
});

test('prefill: broker tak dikenal tetap prefill (broker ditanya ulang); teks biasa bukan prefill', () => {
  assert.deepEqual(f.detectPrefill('saya mau mendaftar akun XYZ Capital'), { lang: 'id', broker: null, brokerText: 'XYZ Capital' });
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
