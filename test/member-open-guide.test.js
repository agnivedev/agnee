'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const f = require('../src/member-wa-funnel.js');
const gimg = require('../src/member-guide-image.js');

/* 12 Des 2026: gambar "buka akun baru" (broker_signup) + rute Valetax Ganti Mitra. */

const BASE = 'https://bullbabecapital.com/wp-content/plugins/bull-babe-fx-elementor/assets/';
const OPEN = [`${BASE}buka-akun/a.jpg`, `${BASE}buka-akun/b.jpg`];
const signup = (extra = {}) => ({
  lang: 'id', broker: 'vantage', prefill: true, hasPhone: true, memberKnown: true, firstName: 'Tes', isFirstMessage: true, answers: {},
  wp: { stage: 'broker_signup', broker: 'vantage', broker_url: 'https://bullbabecapital.com/go/vantage/', guide_open_image_urls: OPEN }, ...extra,
});

test('wpStageInfo: guide_open_image_urls hanya untuk broker_signup, lolos aturan host, maks 3', () => {
  const ok = f.wpStageInfo({ stage: 'broker_signup', broker: 'Vantage', guide_open_image_urls: [...OPEN, 'https://evil.example/x.jpg', `${BASE}c.jpg`, `${BASE}d.jpg`] });
  assert.deepEqual(ok.guide_open_image_urls, [...OPEN, `${BASE}c.jpg`]);
  assert.equal(f.wpStageInfo({ stage: 'broker_move', broker: 'Vantage', guide_open_image_urls: OPEN }).guide_open_image_urls, undefined);
  assert.equal(f.wpStageInfo({ stage: 'broker_signup', broker: 'Vantage' }).guide_open_image_urls, undefined);
});

test('broker_signup + gambar buka akun dari WP: rencana kirim sekali, penanda guide_open_sent terpisah, keterangan ID', () => {
  const plan = f.guideImagePlan(signup());
  assert.equal(plan.kind, 'open');
  assert.equal(plan.id, 'ib-open:vantage');
  assert.equal(plan.marker, 'guide_open_sent');
  assert.deepEqual(plan.urls, OPEN);
  assert.match(plan.caption, /Ini contoh halaman buka akun di portal Vantage/);
  assert.equal(f.guideImagePlan(signup({ answers: { guide_open_sent: 'vantage' } })), null, 'sudah dikirim');
  // penanda pindah IB tidak menghalangi gambar buka akun
  assert.ok(f.guideImagePlan(signup({ answers: { guide_image_sent: 'vantage' } })));
  // penanda broker lain tidak menghalangi broker ini
  assert.ok(f.guideImagePlan(signup({ answers: { guide_open_sent: 'valetax' } })));
});

test('broker_signup EN: keterangan English', () => {
  assert.match(f.guideImagePlan(signup({ lang: 'en' })).caption, /example of the account opening page in the Vantage portal/);
});

const MANIFEST_OPEN = {
  vantage: ['vantage-buka.jpg', 'vantage-buka-2.jpg'], puprime: ['pu-prime-buka.jpg', 'pu-prime-buka-2.jpg'], ultima: ['ultima-buka.jpg', 'ultima-buka-2.jpg'],
  vtmarkets: ['vt-markets-buka.jpg'], valetax: ['valetax-buka.jpg', 'valetax-tetapkan.jpg'], exness: ['exness-buka.jpg', 'exness-buka-2.jpg'],
};
const ASSET = 'https://bullbabecapital.com/wp-content/plugins/bull-babe-fx-elementor/assets/panduan-ib/';

test('fallback statis = manifest situs #139 (open.images, urutan persis) dan semua URL lolos aturan host', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(f.STATIC_OPEN_GUIDES).map(([k, v]) => [k, v.images])), MANIFEST_OPEN);
  for (const key of Object.keys(MANIFEST_OPEN)) {
    assert.ok(f.BROKERS[key], `kunci broker ${key} ada di BROKERS`);
    assert.deepEqual(f.openGuideImages({ broker: key }), MANIFEST_OPEN[key].map((n) => ASSET + n));
    assert.ok(f.openGuideImages({ broker: key }).every((u) => gimg.safeImageUrl(u)));
  }
});

for (const key of Object.keys(MANIFEST_OPEN)) {
  test(`${key}: WP kosong (chat tak terpetakan) -> fallback statis dipakai; WP menang bila mengirim; tidak dikirim ulang`, () => {
    const noWp = signup({ broker: key, wp: { stage: 'broker_signup', broker: key, broker_url: `https://bullbabecapital.com/go/${key}/` } });
    assert.equal(f.nextStep(noWp).key, 'broker_signup');
    const plan = f.guideImagePlan(noWp);
    assert.equal(plan.kind, 'open');
    assert.deepEqual(plan.urls, MANIFEST_OPEN[key].map((n) => ASSET + n));
    // WP menang
    const withWp = signup({ broker: key, wp: { stage: 'broker_signup', broker: key, broker_url: `https://bullbabecapital.com/go/${key}/`, guide_open_image_urls: OPEN } });
    assert.deepEqual(f.guideImagePlan(withWp).urls, OPEN);
    // sudah dikirim
    assert.equal(f.guideImagePlan({ ...noWp, answers: { guide_open_sent: key } }), null);
  });
}

test('alur tanya-jawab (chat belum dikenal WP): gambar buka akun ikut langkah daftar_broker yang membawa link; sebelum itu tidak', () => {
  const qa = (answers) => ({ lang: 'id', broker: 'valetax', prefill: true, hasPhone: true, memberKnown: true, memberStage: null, isFirstMessage: false, answers: { jalur: 'new', ...answers } });
  const early = qa({});
  assert.notEqual(f.nextStep(early).key, 'daftar_broker');
  assert.equal(f.guideImagePlan(early), null, 'masih pertanyaan edukasi: belum ada link daftar, belum ada gambar');
  const link = qa({ paham_rebate: 'sudah', broker_biasa: 'ada', frekuensi: 'harian', punya_akun: 'belum' });
  const step = f.nextStep(link);
  assert.ok(['daftar_broker', 'broker_signup'].includes(step.key), step.key);
  assert.deepEqual(f.guideImagePlan(link).urls, MANIFEST_OPEN.valetax.map((n) => ASSET + n));
  assert.equal(f.guideImagePlan({ ...link, answers: { ...link.answers, guide_open_sent: 'valetax' } }), null);
});

test('gambar buka akun tidak ikut di jalur pindah IB, dan gambar pindah IB tidak ikut di broker_signup', () => {
  const move = { lang: 'id', broker: 'vantage', prefill: true, hasPhone: true, memberKnown: true, firstName: 'Tes', answers: { jalur: 'other_ib' }, wp: { stage: 'broker_move', broker: 'vantage', guide_open_image_urls: OPEN } };
  assert.equal(f.guideImagePlan(move).kind, 'move');
  const s = signup({ wp: { stage: 'broker_signup', broker: 'vantage', broker_url: 'https://bullbabecapital.com/go/vantage/', guide_image_urls: OPEN } });
  assert.equal(f.guideImagePlan(s)?.kind, 'open', 'bukan kind move');
  assert.notDeepEqual(f.guideImagePlan(s).urls, OPEN);
});

test('contextSection menyebut gambar buka akun dikirim otomatis (tanpa menjanjikannya)', () => {
  assert.match(f.contextSection(signup()), /Contoh halaman buka akun baru dikirim otomatis sebagai gambar terpisah/);
});

test('captionText kind=open tidak menyebut pindah IB', () => {
  assert.doesNotMatch(gimg.captionText({ lang: 'id', broker: 'Vantage', kind: 'open' }), /pindah/i);
});

for (const lang of ['id', 'en']) {
  test(`Valetax pindah IB (${lang}): Ganti Mitra, kode IB, tanpa Tetapkan Akun, tanpa janji akun tetap sama`, () => {
    const msg = f.moveIbText({ lang, brokerKey: 'valetax', broker: 'Valetax', variant: 'move' });
    assert.match(msg, lang === 'id' ? /"Ganti Mitra"/ : /"Change Partner"/);
    assert.match(msg, /7583914/);
    assert.match(msg, lang === 'id' ? /seluruh aktivitas akunmu/ : /all of your Valetax account activity/);
    assert.doesNotMatch(msg, /Tetapkan Akun|Assign Account/);
    assert.doesNotMatch(msg, /tetap sama|stay the same/);
    // broker lain tetap boleh janji akun sama
    assert.match(f.moveIbText({ lang, brokerKey: 'vantage', broker: 'Vantage', variant: 'move' }), lang === 'id' ? /tetap sama/ : /stay the same/);
  });
}

test('playbook Bull Babe: Valetax = Ganti Mitra, Tetapkan Akun hanya akun baru', () => {
  const md = fs.readFileSync(path.join(__dirname, '../playbooks/bull-babe-capital/umum.md'), 'utf8');
  assert.match(md, /Di Valetax, pakai "Ganti Mitra"/);
  assert.match(md, /"Tetapkan Akun" di Valetax membuat akun trading BARU/);
  assert.doesNotMatch(md, /Di Valetax, pakai "Tetapkan Akun"/);
});

test('playbook: janji "akun dan balance tetap sama" dikecualikan untuk Valetax', () => {
  const md = fs.readFileSync(path.join(__dirname, '../playbooks/bull-babe-capital/umum.md'), 'utf8');
  const lines = md.split('\n').filter((l) => /akun trading dan balance tetap sama/i.test(l));
  assert.ok(lines.length >= 3);
  for (const m of lines) assert.match(m, /Valetax|hanya boleh bila pesan siap kirim/i, `tanpa pengecualian Valetax: ${m.slice(0, 80)}`);
  assert.match(md, /\| Valetax \|[^\n]*"Ganti Mitra"[^\n]*bukan "Tetapkan Akun"/);
});

test('funnel broker_move: guidance Valetax melarang Tetapkan Akun + janji balance sama; broker lain tidak', () => {
  const mk = (broker) => f.nextStep({ lang: 'id', broker, prefill: true, hasPhone: true, memberKnown: true, firstName: 'Tes', isFirstMessage: true, answers: {}, wp: { stage: 'broker_move', broker } });
  const vx = mk('valetax');
  assert.ok(vx.guidance.some((g) => /JANGAN menulis "Tetapkan Akun"/.test(g) && /balance tetap sama/.test(g)));
  assert.ok(!mk('vantage').guidance.some((g) => /JANGAN menulis "Tetapkan Akun"/.test(g)));
  assert.doesNotMatch(vx.message, /Tetapkan Akun|tetap sama/);
  assert.match(mk('vantage').message, /tetap sama/);
});

// S1 Hanny 14 Des 2026: chat @lid belum terpetakan ke WP (tanpa guide_* dari WP), Valetax pindah IB harus tetap
// membawa link Mitra Saya dan gambar Ganti Mitra (fallback statis = salinan manifest situs).
test('Valetax pindah IB tanpa data WP: link Mitra Saya + valetax.jpg lewat fallback statis', () => {
  const state = { lang: 'id', broker: 'valetax', prefill: true, hasPhone: false, memberKnown: false, memberStage: null, isFirstMessage: false, answers: { jalur: 'other_ib' } };
  const plan = f.guideImagePlan(state);
  assert.ok(plan, 'gambar dijadwalkan');
  assert.equal(plan.kind, 'move');
  assert.deepEqual(plan.urls, [`${ASSET}valetax.jpg`]);
  const step = f.nextStep(state);
  assert.equal(step.key, 'broker_move');
  assert.match(step.message, /https:\/\/ma\.valetax-indonesia\.com\/user\/settings\/partner/);
  assert.match(step.message, /Mitra Saya/);
  assert.doesNotMatch(step.message, /halaman Transfer IB/);
  // sekali per chat
  assert.equal(f.guideImagePlan({ ...state, answers: { ...state.answers, guide_image_sent: 'valetax' } }), null);
});

// Retest …2800 14 Des 2026 (setelah #32): broker tersangkut di PU Prime (pesan "belum punya akun PU Prime" lebih dulu), lalu
// "saya sudah punya akun Valetax, tapi masih di IB lain" dijawab tanpa link/gambar Valetax dan "jelaskan detail" membahas PU Prime.
test('member menekan tombol broker lain di chat yang sama: broker pindah, jawaban Valetax membawa link + gambar (chat @lid tanpa WP)', () => {
  const row = { broker: 'puprime', answers: { jalur: 'new', ib_status: 'belum', cek_minta: 'email', sudah_pindah_ib: 'sudah' } };
  const prefill = f.detectPrefill('saya sudah punya akun Valetax, tapi masih di IB lain');
  assert.equal(prefill.broker, 'valetax');
  const pick = f.brokerFromPrefill(row, prefill);
  assert.deepEqual(pick, { broker: 'valetax', switched: true });
  // jawaban per-broker lama dibuang, jalur mengikuti teks
  const answers = { ...row.answers, jalur: prefill.path };
  for (const k of f.PER_BROKER_ANSWERS) delete answers[k];
  const state = { lang: 'id', broker: pick.broker, prefill: true, hasPhone: false, memberKnown: false, isFirstMessage: false, answers };
  const step = f.nextStep(state);
  assert.equal(step.key, 'broker_move');
  assert.match(step.message, /Ganti Mitra/);
  assert.match(step.message, /https:\/\/ma\.valetax-indonesia\.com\/user\/settings\/partner/);
  assert.deepEqual(f.guideImagePlan(state).urls, [`${ASSET}valetax.jpg`]);
});

test('brokerFromPrefill: broker dari WP/form tidak pernah ditimpa; broker kosong diisi; sama = tetap', () => {
  const p = (broker) => ({ broker, path: 'other_ib' });
  assert.deepEqual(f.brokerFromPrefill({ broker: 'vantage', answers: { wp: { broker: 'vantage', stage: 'broker_move' } } }, p('hfm')), { broker: 'vantage', switched: false });
  assert.deepEqual(f.brokerFromPrefill({ broker: null, answers: {} }, p('hfm')), { broker: 'hfm', switched: false });
  assert.deepEqual(f.brokerFromPrefill({ broker: 'hfm', answers: {} }, p('hfm')), { broker: 'hfm', switched: false });
  assert.deepEqual(f.brokerFromPrefill({ broker: 'hfm', answers: {} }, null), { broker: 'hfm', switched: false });
});

// Balasan VT Markets (retest …2800): model menulis ulang langkah pindah IB tanpa link, padahal link tersedia.
test('ensureGuideLink: balasan pindah IB tanpa link diberi satu baris link; selain itu tak disentuh', () => {
  const state = { lang: 'id', broker: 'vtmarkets', prefill: true, hasPhone: false, memberKnown: false, isFirstMessage: false, answers: { jalur: 'other_ib' } };
  const required = f.requiredGuideLink(state);
  assert.equal(required.link, 'https://myaccount.idvtmarkets.com/profile/transfer-ib-affiliate');
  assert.match(required.line, /^Buka halaman Transfer IB di sini: https:/);
  const model = 'Siap kak, kalau akun VT Markets-nya sudah ada dan masih di IB lain, tinggal pindahkan lewat *Profile > Transfer IB/CPA* lalu isi kode IB *34904799*.';
  const fixed = f.ensureGuideLink({ text: model, required });
  assert.equal(fixed.added, true);
  assert.ok(fixed.text.startsWith(model) && fixed.text.endsWith(required.link));
  // sudah ada link / sudah pernah dikirim / bukan soal pindah IB
  assert.equal(f.ensureGuideLink({ text: `${model} ${required.link}`, required }).added, false);
  assert.equal(f.ensureGuideLink({ text: model, required, history: [{ role: 'assistant', content: `Buka: ${required.link}` }] }).added, false);
  assert.equal(f.ensureGuideLink({ text: 'Rebate dibayar tiap Jumat ya kak.', required }).added, false);
  assert.equal(f.ensureGuideLink({ text: model, required: null }).added, false);
  // Valetax memakai label Mitra Saya; langkah bukan pindah IB = tanpa link wajib
  assert.match(f.requiredGuideLink({ ...state, broker: 'valetax' }).line, /halaman Mitra Saya \(Ganti Mitra\)/);
  assert.equal(f.requiredGuideLink({ ...state, answers: { jalur: 'new' } }), null);
  assert.equal(f.requiredGuideLink({ ...state, broker: 'mahadana' }), null);
});
