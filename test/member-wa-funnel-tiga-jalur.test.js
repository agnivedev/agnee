'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const f = require('../src/member-wa-funnel.js');
const mf = require('../src/member-funnel.js');

/*
 * Tiga jalur akun broker (keputusan Hanny 10 Des 2026), tanpa jaringan dan tanpa model:
 *   new        "saya mau mendaftar akun X"                                  -> broker_signup (template 2 langkah)
 *   other_ib   "saya sudah punya akun X, tapi masih di IB lain"             -> broker_move
 *   unknown_ib "saya sudah punya akun X, tapi tidak tahu IB-nya"            -> broker_check
 */

const URL_RE = /https?:\/\/bullbabecapital\.com\/go\//;
const base = { lang: 'id', answers: {}, hasPhone: true, prefill: true, memberKnown: true, isFirstMessage: true, firstName: 'Tes' };
const other = (extra = {}) => ({ ...base, broker: 'vantage', answers: { jalur: 'other_ib', ...(extra.answers || {}) }, ...extra, ...(extra.answers ? { answers: { jalur: 'other_ib', ...extra.answers } } : {}) });
const unknown = (extra = {}) => ({ ...base, broker: 'vantage', ...extra, answers: { jalur: 'unknown_ib', ...(extra.answers || {}) } });

/* ── prefill ─────────────────────────────────────────────────────────── */

const PREFILL_CASES = [
  // [teks, lang, path, broker]
  ['saya mau mendaftar akun Vantage', 'id', 'new', 'vantage'],
  ['I want to register a Vantage account', 'en', 'new', 'vantage'],
  ['saya sudah punya akun Vantage, tapi masih di IB lain', 'id', 'other_ib', 'vantage'],
  ['I already have a Vantage account, but it is still under another IB', 'en', 'other_ib', 'vantage'],
  ['saya sudah punya akun Vantage, tapi tidak tahu IB-nya', 'id', 'unknown_ib', 'vantage'],
  ['I already have a Vantage account, but I do not know which IB it is under', 'en', 'unknown_ib', 'vantage'],
  // toleran huruf besar/kecil, spasi ganda, koma/titik
  ['SAYA SUDAH PUNYA AKUN PU Prime TAPI MASIH DI IB LAIN.', 'id', 'other_ib', 'puprime'],
  ['saya  sudah  punya  akun  VT Markets ,  tapi  masih  di  IB  lain', 'id', 'other_ib', 'vtmarkets'],
  ['Saya sudah punya akun Valetax tapi tidak tahu IB-nya!', 'id', 'unknown_ib', 'valetax'],
  ['i already have an exness account, but it is still under another ib', 'en', 'other_ib', 'exness'],
  ['I already have a HFM account,  but I don\'t know which IB it is under.', 'en', 'unknown_ib', 'hfm'],
  ['Halo, saya sudah punya akun Ultima, tapi masih di IB lain', 'id', 'other_ib', 'ultima'],
];

test('prefill: tiga jalur ID dan EN dikenali dengan broker dan jalur yang benar, toleran huruf/spasi/koma', () => {
  for (const [text, lang, p, broker] of PREFILL_CASES) {
    const r = f.detectPrefill(text);
    assert.ok(r, text);
    assert.deepEqual({ lang: r.lang, path: r.path, broker: r.broker }, { lang, path: p, broker }, text);
  }
});

test('prefill: broker tak dikenal tetap prefill di jalur sudah-punya-akun; teks biasa bukan prefill', () => {
  assert.deepEqual(f.detectPrefill('saya sudah punya akun XYZ Capital, tapi masih di IB lain'), { lang: 'id', path: 'other_ib', broker: null, brokerText: 'XYZ Capital' });
  assert.equal(f.detectPrefill('saya sudah punya akun Vantage'), null);
  assert.equal(f.detectPrefill('saya sudah punya akun Vantage dan mau tanya rebate'), null);
  assert.equal(f.detectPrefill('I already have a Vantage account'), null);
});

/* ── tahap dari WordPress ────────────────────────────────────────────── */

test('wpStageInfo: broker_move dan broker_check diterima; tahap asing dibuang', () => {
  assert.deepEqual(f.wpStageInfo({ ok: true, stage: 'broker_move', broker: 'Vantage', broker_url: 'https://bullbabecapital.com/go/vantage/' }),
    { stage: 'broker_move', broker: 'vantage', broker_url: 'https://bullbabecapital.com/go/vantage/' });
  assert.deepEqual(f.wpStageInfo({ stage: 'broker_check', broker: 'Exness' }), { stage: 'broker_check', broker: 'exness' });
  assert.equal(f.wpStageInfo({ stage: 'broker_lain' }), null);
});

test('member-funnel: broker_move/broker_check diterima sebagai event tahap (senyap, setara Sign up)', () => {
  for (const s of ['broker_move', 'broker_check']) {
    assert.equal(mf.knownStage(s), true);
    assert.equal(mf.stageForEvent('stage', s), 'signup');
  }
});

/* ── accountPath ─────────────────────────────────────────────────────── */

test('accountPath: WP menentukan; tanpa WP, kata member di prefill; connected/akun dibuat di chat tidak ikut', () => {
  assert.equal(f.accountPath({ ...base, broker: 'vantage', wp: { stage: 'broker_move' } }), 'broker_move');
  assert.equal(f.accountPath({ ...base, broker: 'vantage', wp: { stage: 'broker_check' } }), 'broker_check');
  // Tanpa tahap WP: jalur dari prefill, syarat member sudah dikenal situs.
  assert.equal(f.accountPath(other({ memberStatus: 'exists' })), 'broker_move');
  assert.equal(f.accountPath(unknown({ lookupFound: true })), 'broker_check');
  assert.equal(f.accountPath(other({ memberStage: 'signup' })), 'broker_move');
  // Ucapan member menang atas broker_signup yang telat dari WP.
  assert.equal(f.accountPath(other({ wp: { stage: 'broker_signup' } })), 'broker_move');
  // Jalur new tetap broker_signup.
  assert.equal(f.accountPath({ ...base, broker: 'vantage', answers: { jalur: 'new' }, wp: { stage: 'broker_signup' } }), 'broker_signup');
  // Tidak berlaku.
  assert.equal(f.accountPath(other({ memberStage: 'connected', wp: { stage: 'broker_move' } })), null);
  assert.equal(f.accountPath(other({ wp: { stage: 'connected' } })), null);
  assert.equal(f.accountPath(other({ hasAccountNumber: true, wp: { stage: 'broker_move' } })), null);
  assert.equal(f.accountPath(other({ connectSubmitted: true, wp: { stage: 'broker_move' } })), null);
  assert.equal(f.accountPath(other({ memberStatus: 'created', wp: { stage: 'broker_move' } })), null);
});

/* ── broker_move ─────────────────────────────────────────────────────── */

test('broker_move: balasan pertama = langkah pindah IB broker itu, tanpa link daftar baru dan tanpa pertanyaan lain', () => {
  const step = f.nextStep(other({ wp: { stage: 'broker_move', broker: 'vantage' } }));
  assert.equal(step.key, 'broker_move');
  assert.equal(step.question, undefined);
  assert.match(step.message, /Siap Kak Tes/);
  assert.match(step.message, /Transfer IB\/CPA/);
  assert.match(step.message, /36012709/);
  assert.match(step.message, /sistem mendeteksi sendiri dan Kakak dapat email/);
  assert.doesNotMatch(step.message, /kabari aku/, "16 Des 2026: tidak lagi meminta member mengabari");
  assert.doesNotMatch(step.message, URL_RE, 'tanpa link daftar');
  assert.doesNotMatch(step.message, /gagal|ditolak|Processing|password:|OTP:/i);
  assert.equal((step.message.match(/\?/g) || []).length, 0, 'tidak ada pertanyaan; satu aksi');
  assert.doesNotMatch(step.message, /\b(anda|tidak)\b/i, 'casual: kamu/nggak, bukan Anda');
  assert.ok(step.guidance.some((g) => /Jangan pernah minta password/.test(g)));
  assert.ok(step.guidance.some((g) => /BUKAN|tempat kosong/.test(g)), 'placeholder cek_member diabaikan');
});

test('broker_move: tiap broker yang jalurnya tercatat memakai kode IB-nya; kode IB sama dengan tabel di playbook', () => {
  const playbook = fs.readFileSync(path.join(__dirname, '..', 'playbooks', 'bull-babe-capital', 'umum.md'), 'utf8');
  const expected = { valetax: '7583914', puprime: '27136264', vtmarkets: '34904799', vantage: '36012709', ultima: '33823763' };
  for (const [key, code] of Object.entries(expected)) {
    const step = f.nextStep(other({ broker: key, wp: { stage: 'broker_move' } }));
    assert.equal(step.key, 'broker_move', key);
    assert.match(step.message, new RegExp(code), key);
    assert.ok(playbook.includes(code), `${key}: kode ${code} harus ada di playbook`);
  }
  assert.deepEqual(Object.keys(f.MOVE_IB).filter((k) => !f.MOVE_IB[k].support).sort(), Object.keys(expected).sort());
  // Valetax (12 Des 2026): Ganti Mitra; Tetapkan Akun = akun trading baru di bawah mitra lain, bukan pindah IB.
  const vx = f.nextStep(other({ broker: 'valetax', wp: { stage: 'broker_move' } })).message;
  assert.match(vx, /Ganti Mitra/);
  assert.doesNotMatch(vx, /Tetapkan Akun/);
});

test('broker_move: jalur belum tercatat (Mahadana) -> jujur, teruskan ke tim, tanpa mengarang dan tanpa link daftar', () => {
  for (const key of ['mahadana']) {
    const step = f.nextStep(other({ broker: key, wp: { stage: 'broker_move' } }));
    assert.equal(step.key, 'broker_move_tim', key);
    assert.match(step.message, /teruskan ke tim/, key);
    // 15 Des 2026: data akun diisi di wizard, bukan dikirim ke chat.
    assert.match(step.message, /wizard Hubungkan broker/, key);
    assert.doesNotMatch(step.message, /kirim email login|nomor akun tradingnya/, key);
    assert.doesNotMatch(step.message, URL_RE, key);
    assert.doesNotMatch(step.message, /Transfer IB|kode IB \d/, key);
  }
});

test('broker_move: sesudah member bilang sudah dipindah -> wizard Hubungkan broker (+ video), siapkan email login, nomor akun boleh menyusul, tanpa password', () => {
  const step = f.nextStep(other({ answers: { sudah_pindah_ib: 'sudah' }, wp: { stage: 'broker_move' } }));
  assert.equal(step.key, 'broker_move_hubungkan');
  assert.match(step.message, /app\.bullbabecapital\.com\/#connect/);
  assert.match(step.message, /email login/);
  assert.match(step.message, /nomor akun trading boleh menyusul/);
  assert.match(step.message, /youtu\.be\/EHt2E3863M4/);
  assert.match(step.message, /jangan password/);
  assert.doesNotMatch(step.message, URL_RE);
  assert.equal(step.action, 'ajukan_connect');
});

test('broker_move EN: full English, tanpa "Kak", tanpa link daftar', () => {
  const step = f.nextStep(other({ lang: 'en', wp: { stage: 'broker_move' } }));
  assert.match(step.message, /^Hi Tes, got it\./);
  assert.match(step.message, /Transfer IB\/CPA/);
  assert.doesNotMatch(step.message, /\bKak\b|kamu|akun|tinggal/i);
  assert.doesNotMatch(step.message, URL_RE);
  const done = f.nextStep(other({ lang: 'en', answers: { sudah_pindah_ib: 'sudah' }, wp: { stage: 'broker_move' } }));
  assert.match(done.message, /Connect broker wizard/);
  assert.match(done.message, /never your password/);
  assert.doesNotMatch(done.message, /\bKak\b|kamu|akun|tinggal/i);
});

/* ── broker_check ────────────────────────────────────────────────────── */

test('broker_check: balasan pertama mengarahkan ke wizard Hubungkan broker (bukan meminta data lewat chat), tanpa link daftar', () => {
  const step = f.nextStep(unknown({ wp: { stage: 'broker_check', broker: 'vantage' } }));
  assert.equal(step.key, 'broker_check');
  assert.match(step.message, /wizard Hubungkan broker: https:\/\/app\.bullbabecapital\.com\/#connect/);
  assert.match(step.message, /Isian wizard: cukup email login Vantage; nomor akun trading boleh menyusul\./);
  assert.match(step.message, /Jangan kirim password atau kode OTP/);
  assert.doesNotMatch(step.message, URL_RE);
  assert.doesNotMatch(step.message, /gagal|ditolak|Processing|boleh kirim email/i);
  // 11 Des 2026: bila member tetap menulis datanya, pengecekan diputuskan kode (lihat test/member-broker-check.test.js); model tak menjanjikan "kami cek".
  assert.ok(step.guidance.some((g) => /sistem langsung mengecek/.test(g) && /jangan memanggil catat_funnel ib_status sendiri/.test(g)));
  assert.ok(!step.guidance.some((g) => /ib_status=bull_babe/.test(g)), 'tak lagi menyuruh model mencatat ib_status');
});

test('broker_check: hasil cek bull_babe -> wizard Hubungkan; belum -> langkah pindah IB; tidak bisa dicek -> jujur lalu langkah pindah IB', () => {
  const a = f.nextStep(unknown({ answers: { ib_status: 'bull_babe' }, wp: { stage: 'broker_check' } }));
  assert.equal(a.key, 'broker_move_hubungkan');
  assert.match(a.message, /sudah terbaca di bawah IB Bull Babe/);
  assert.match(a.message, /#connect/);

  const b = f.nextStep(unknown({ answers: { ib_status: 'belum' }, wp: { stage: 'broker_check' } }));
  assert.equal(b.key, 'broker_move');
  assert.match(b.message, /Dari yang bisa kucek/);
  assert.match(b.message, /36012709/);
  assert.doesNotMatch(b.message, /pasti di IB lain|sudah di IB lain/);

  const c = f.nextStep(unknown({ answers: { ib_status: 'tidak_bisa_dicek' }, wp: { stage: 'broker_check' } }));
  assert.equal(c.key, 'broker_move');
  assert.match(c.message, /belum bisa lihat/);
  assert.match(c.message, /boleh dilewati/);
  assert.match(c.message, /36012709/);
  for (const s of [a, b, c]) assert.doesNotMatch(s.message, URL_RE);

  // Sesudah dipindah: Hubungkan.
  const d = f.nextStep(unknown({ answers: { ib_status: 'belum', sudah_pindah_ib: 'sudah' }, wp: { stage: 'broker_check' } }));
  assert.equal(d.key, 'broker_move_hubungkan');
  assert.doesNotMatch(d.message, /sudah terbaca di bawah IB Bull Babe/);
});

test('broker_check: broker jalur belum tercatat + belum/tidak bisa dicek -> teruskan ke tim', () => {
  const step = f.nextStep(unknown({ broker: 'mahadana', answers: { ib_status: 'tidak_bisa_dicek' }, wp: { stage: 'broker_check' } }));
  assert.equal(step.key, 'broker_move_tim');
  assert.match(step.message, /teruskan ke tim/);
});

test('broker_check EN', () => {
  const step = f.nextStep(unknown({ lang: 'en', wp: { stage: 'broker_check' } }));
  assert.match(step.message, /Never share your password or any OTP/);
  assert.doesNotMatch(step.message, /\bKak\b|kamu|akun/i);
  const bad = f.nextStep(unknown({ lang: 'en', answers: { ib_status: 'tidak_bisa_dicek' }, wp: { stage: 'broker_check' } }));
  assert.match(bad.message, /cannot see which IB/);
});

/* ── tidak mengubah jalur lain ───────────────────────────────────────── */

test('jalur new tetap broker_signup (template 2 langkah dengan link daftar); TMGM ditunda tetap minta broker lain', () => {
  const step = f.nextStep({ ...base, broker: 'vantage', answers: { jalur: 'new' }, wp: { stage: 'broker_signup' } });
  assert.equal(step.key, 'broker_signup');
  assert.match(step.message, URL_RE);
  assert.equal(f.nextStep(other({ broker: 'tmgm', wp: { stage: 'broker_move' } })).key, 'broker');
  assert.equal(f.nextStep(other({ memberStage: 'connected', wp: { stage: 'broker_move' } })).key, 'sudah_deposit');
});

/* ── catat_funnel, prompt, sambutan ──────────────────────────────────── */

test('catat_funnel: ib_status dan sudah_pindah_ib baku; nilai lain dibuang; tidak ikut event qualified', () => {
  const { answers } = f.cleanAnswers({ ib_status: 'belum', sudah_pindah_ib: 'sudah' });
  assert.deepEqual(answers, { ib_status: 'belum', sudah_pindah_ib: 'sudah' });
  assert.deepEqual(f.cleanAnswers({ ib_status: 'mungkin', sudah_pindah_ib: 'x' }).answers, {});
  assert.equal(f.qualifiedData({ broker: 'vantage', answers: { ib_status: 'belum', jalur: 'other_ib' } }).answers.ib_status, undefined);
  const spec = f.toolSpec({ run: () => {} });
  assert.deepEqual(spec.parameters.properties.ib_status.enum, ['bull_babe', 'belum', 'tidak_bisa_dicek']);
});

test('contextSection: pesan jalur sudah-punya-akun dikirim apa adanya; tanpa pertanyaan edukasi', () => {
  const text = f.contextSection(other({ wp: { stage: 'broker_move' } }));
  assert.match(text, /pendaftar yang sudah punya akun broker/);
  assert.match(text, /Transfer IB\/CPA/);
  assert.doesNotMatch(text, /Pertanyaan berikutnya/);
  assert.doesNotMatch(text, /Udah pernah denger soal rebate/);
  const t2 = f.contextSection(unknown({ wp: { stage: 'broker_check' } }));
  assert.match(t2, /email login Vantage/);
  assert.match(t2, /jangan pernah minta password\/OTP/);
});

test('sambutan langkah password: jalur sudah-punya-akun tidak mengirim link daftar baru', () => {
  const move = mf.welcomeText({ step: 'password', name: 'Tes', language: 'id', broker: 'Vantage', brokerKey: 'vantage', url: 'https://bullbabecapital.com/go/vantage/', accountPath: 'broker_move' });
  assert.match(move, /Transfer IB\/CPA/);
  assert.doesNotMatch(move, URL_RE);
  const check = mf.welcomeText({ step: 'password', name: 'Tes', language: 'en', broker: 'Vantage', accountPath: 'broker_check' });
  assert.match(check, /trading account number/);
  assert.doesNotMatch(check, URL_RE);
  // Jalur new tidak berubah.
  assert.match(mf.welcomeText({ step: 'password', name: 'Tes', language: 'id', broker: 'Vantage', url: 'https://bullbabecapital.com/go/vantage/' }), URL_RE);
});

// Chat uji …2800 14 Des 2026 (S3-S5): Exness/HFM/KVB/Dupoin dijawab "belum kucek langsung, aku teruskan ke tim" tanpa panduan.
// Portal-portal ini tak punya menu pindah IB; jalurnya lewat support broker (manifest situs, bullbabe PR #137).
const SUPPORT = { exness: 'my.extrade.global', hfm: 'my.hfmtrade-ind.com', kvb: 'portal.kvb.co.id', dupoin: 'portal.dupoin.co.id' };
for (const [key, host] of Object.entries(SUPPORT)) {
  test(`broker_move ${key} tanpa data WP (chat @lid): jalur support + link + 1 gambar, bukan "teruskan ke tim"`, () => {
    const st = { lang: 'id', broker: key, prefill: true, hasPhone: false, memberKnown: false, isFirstMessage: false, answers: { jalur: 'other_ib' } };
    const step = f.nextStep(st);
    assert.equal(step.key, 'broker_move');
    assert.match(step.message, new RegExp(host.replace(/\./g, '\\.')));
    assert.match(step.message, /minta support memindahkan akunmu ke IB Bull Babe Capital/);
    assert.doesNotMatch(step.message, /belum kucek|teruskan ke tim|Transfer IB|kode IB \d|tetap sama/);
    const plan = f.guideImagePlan(st);
    assert.equal(plan.urls.length, 1);
    assert.match(plan.urls[0], new RegExp(`/${key}\\.jpg$`));
    assert.match(plan.caption, /support/);
    assert.equal(f.guideImagePlan({ ...st, answers: { ...st.answers, guide_image_sent: key } }), null, 'sekali per broker per chat');
  });
}
