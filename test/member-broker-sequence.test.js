'use strict';

// Retest …2800 14 Des 2026 (setelah #33/#34): urutan tombol PU Prime → Valetax → Exness → HFM → KVB dari chat @lid yang belum
// terpetakan ke WP (tanpa answers.wp). Balasan model asli dari chat itu harus berakhir dengan link panduan, bukan "teruskan ke tim".
const test = require('node:test');
const assert = require('node:assert/strict');
const f = require('../src/member-wa-funnel');

const BUTTONS = [
  ['saya mau mendaftar akun PU Prime', 'puprime', 'new'],
  ['saya sudah punya akun Valetax, tapi masih di IB lain', 'valetax', 'other_ib'],
  ['saya sudah punya akun Exness, tapi masih di IB lain', 'exness', 'other_ib'],
  ['saya sudah punya akun HFM, tapi masih di IB lain', 'hfm', 'other_ib'],
  ['saya sudah punya akun KVB, tapi masih di IB lain', 'kvb', 'other_ib'],
  ['saya sudah punya akun Dupoin, tapi masih di IB lain', 'dupoin', 'other_ib'],
];
// Balasan model asli dari chat uji (10.41-10.59 UTC) yang tidak boleh lolos.
const MODEL = {
  valetax: 'Siap kak, untuk Valetax tinggal pindah lewat *Pengaturan Akun > Mitra Saya* lalu pilih *Ganti Mitra* ke IB Bull Babe, kode IB *7583914*.',
  exness: 'Siap kak, jalur Exness yang sudah ada tapi masih di IB lain belum kucek langsung, jadi aku teruskan ke tim ya.',
  hfm: 'Siap kak, untuk HFM yang masih di IB lain, aku teruskan ke tim ya. Setelah itu, kalau akun barunya sudah di bawah Bull Babe, rebate-nya mulai kebaca.',
  kvb: 'Aku teruskan ke tim ya, Kak. Boleh kirim *email login KVB* dan *nomor akun trading*-nya dalam satu pesan ya, jangan kirim password.',
  dupoin: 'Aku teruskan ke tim ya, Kak. Boleh kirim *email login Dupoin* dan *nomor akun trading*-nya dalam satu pesan?',
};
const LINKS = {
  valetax: 'https://ma.valetax-indonesia.com/user/settings/partner',
  exness: 'https://my.extrade.global/pa/support_hub/help_center',
  hfm: 'https://my.hfmtrade-ind.com/',
  kvb: 'https://portal.kvb.co.id/im',
  dupoin: 'https://portal.dupoin.co.id/im',
};

test('urutan tombol di chat @lid tanpa WP: tiap giliran broker benar, guidance benar, balasan akhir memuat link', () => {
  let row = { broker: null, answers: {} };
  const history = [];
  for (const [text, broker, path] of BUTTONS) {
    const prefill = f.detectPrefill(text);
    assert.equal(prefill.broker, broker, text);
    const pick = f.brokerFromPrefill(row, prefill);
    const answers = { ...row.answers, jalur: prefill.path };
    if (pick.switched) for (const k of f.PER_BROKER_ANSWERS) delete answers[k];
    row = { broker: pick.broker, answers };
    assert.equal(row.broker, broker, `broker pindah untuk: ${text}`);
    if (path !== 'other_ib') { history.push({ role: 'user', content: text }, { role: 'assistant', content: 'Siap kak, ini jalur cepatnya.' }); continue; }

    const state = { lang: 'id', broker: row.broker, prefill: true, hasPhone: false, memberKnown: false, memberStage: null, isFirstMessage: false, memberStatus: 'unknown', answers: row.answers };
    const step = f.nextStep(state);
    assert.equal(step.key, 'broker_move', broker);
    const guidance = step.guidance.join('\n');
    // arahan Valetax hanya untuk Valetax; arahan "terpandu tim" tidak ikut bila jalur pindah IB tercatat
    if (broker !== 'valetax') assert.doesNotMatch(guidance, /tulis menu persis|JANGAN menulis "Tetapkan Akun"/, `${broker}: arahan Valetax bocor`);
    assert.doesNotMatch(guidance, /diproses terpandu tim/, broker);
    if (broker !== 'valetax') assert.match(guidance, /minta support|persis seperti di pesan di atas/, broker);
    const plan = f.guideImagePlan(state);
    assert.ok(plan && plan.urls.length === 1 && plan.urls[0].endsWith(`${{ valetax: 'valetax', exness: 'exness', hfm: 'hfm', kvb: 'kvb', dupoin: 'dupoin' }[broker]}.jpg`), `gambar ${broker}`);

    // balasan model yang meleset diganti pesan siap kirim, lengkap dengan link
    const required = f.requiredGuideLink(state);
    assert.equal(required.link, LINKS[broker]);
    const fixed = f.ensureGuideLink({ text: MODEL[broker], required, history, customerText: text });
    assert.ok(fixed.text.includes(LINKS[broker]), `${broker}: link ikut`);
    assert.doesNotMatch(fixed.text, /belum kucek|teruskan ke tim/, `${broker}: tanpa "teruskan ke tim"`);
    history.push({ role: 'user', content: text }, { role: 'assistant', content: fixed.text });
  }
});

test('Valetax: arahan Ganti Mitra tetap ada; broker support memakai arahan support', () => {
  const st = (broker) => ({ lang: 'id', broker, prefill: true, hasPhone: false, memberKnown: false, isFirstMessage: false, answers: { jalur: 'other_ib' } });
  assert.match(f.nextStep(st('valetax')).guidance.join('\n'), /persis "Ganti Mitra"/);
  assert.doesNotMatch(f.nextStep(st('hfm')).guidance.join('\n'), /persis "Ganti Mitra"/);
  assert.match(f.nextStep(st('hfm')).guidance.join('\n'), /minta support HFM memindahkan/);
});

test('ensureGuideLink: pesan bukan tombol (pertanyaan lain) tidak diganti; link yang sudah terkirim tidak diulang', () => {
  const state = { lang: 'id', broker: 'exness', prefill: true, hasPhone: false, memberKnown: false, isFirstMessage: false, answers: { jalur: 'other_ib' } };
  const required = f.requiredGuideLink(state);
  const r = f.ensureGuideLink({ text: 'Rebate dibayar tiap Jumat ya kak.', required, customerText: 'kapan rebate dibayar?' });
  assert.equal(r.text, 'Rebate dibayar tiap Jumat ya kak.');
  const sent = f.ensureGuideLink({ text: MODEL.exness, required, history: [{ role: 'assistant', content: required.message }], customerText: 'saya sudah punya akun Exness, tapi masih di IB lain' });
  // balasan yang isinya cuma klaim "teruskan ke tim" diganti pesan siap kirim (link sudah ada di riwayat, tapi balasan ini kosong)
  assert.doesNotMatch(sent.text, /teruskan ke tim/i);
  const clean = f.ensureGuideLink({ text: 'Caranya lewat support Exness ya kak.', required, history: [{ role: 'assistant', content: required.message }], customerText: 'oke' });
  assert.equal(clean.added, false);
});

/* ── Pesan bebas (bukan teks tombol): broker + pindah IB (retest …2800, 14 Des 2026, PU Prime) ── */

const BAD_PUPRIME = 'Kalau akun PU Prime masih di IB lain, Kakak bisa pindah lewat Profile > Transfer IB/CPA dengan kode IB 27136264. Posisi terbuka perlu ditutup dulu; aku belum punya link langsung ke halaman Transfer IB PU Prime. Kalau menunya tidak ketemu, aku teruskan ke tim ya.';

function freeMoveState(row, fm) {
  const pick = f.brokerFromPrefill(row, fm);
  const answers = { ...row.answers, jalur: fm.path };
  if (pick.switched) for (const k of f.PER_BROKER_ANSWERS) delete answers[k];
  return { row: { broker: pick.broker, answers }, state: { lang: 'id', broker: pick.broker, prefill: false, hasPhone: false, memberKnown: false, memberStage: null, isFirstMessage: false, memberStatus: 'unknown', answers } };
}

test('detectFreeMove: variasi frasa bebas untuk tiap broker; bukan tombol dan bukan obrolan biasa', () => {
  const cases = [
    ['saya sudah punya akun PU Prime, tapi kayaknya masih nyangkut di ib lain yah?', 'puprime'],
    ['akun puprime saya masih di IB lain', 'puprime'],
    ['pindah ke VT Markets aja deh', 'vtmarkets'],
    ['sudah punya akun VT Markets tapi di IB lain', 'vtmarkets'],
    ['saya udah punya akun Vantage, nyangkut di ib lain kak', 'vantage'],
    ['gimana cara pindah ib vantage?', 'vantage'],
    ['pindah ke HFM aja', 'hfm'],
    ['akun hfm saya masih di ib orang, gimana pindahnya', 'hfm'],
    ['dari exness mau pindah ke HFM', 'hfm'],
    ['I already have a PU Prime account but it is stuck with another IB', 'puprime'],
  ];
  for (const [text, broker] of cases) {
    const r = f.detectFreeMove(text);
    assert.ok(r, text);
    assert.equal(r.broker, broker, text);
    assert.equal(r.path, 'other_ib', text);
  }
  assert.equal(f.detectFreeMove('saya sudah punya akun PU Prime, tapi masih di IB lain'), null, 'teks tombol ditangani detectPrefill');
  for (const t of ['halo kak', 'rebate itu apa ya?', 'saya trading di exness', 'berapa minimal deposit hfm?', 'pindah rumah dulu ya kak']) {
    assert.equal(f.detectFreeMove(t), null, t);
  }
});

test('riwayat nyata (Exness/HFM/KVB → email+nomor → VT → Vantage → Ultima → pesan bebas PU Prime): link + gambar + tanpa "teruskan ke tim"', () => {
  let row = { broker: null, answers: {} };
  const history = [];
  for (const text of [
    'saya sudah punya akun Exness, tapi masih di IB lain', 'saya sudah punya akun HFM, tapi masih di IB lain', 'saya sudah punya akun KVB, tapi masih di IB lain',
    'email saya a@b.co nomor akun 12345678',
    'saya sudah punya akun VT Markets, tapi masih di IB lain', 'saya sudah punya akun Vantage, tapi masih di IB lain', 'saya sudah punya akun Ultima, tapi masih di IB lain',
  ]) {
    const pf = f.detectPrefill(text);
    if (!pf) { history.push({ role: 'user', content: text }, { role: 'assistant', content: 'Oke kak.' }); continue; }
    const pick = f.brokerFromPrefill(row, pf);
    const answers = { ...row.answers, jalur: pf.path };
    if (pick.switched) for (const k of f.PER_BROKER_ANSWERS) delete answers[k];
    row = { broker: pick.broker, answers };
    history.push({ role: 'user', content: text }, { role: 'assistant', content: `Panduan ${pick.broker}` });
  }
  assert.equal(row.broker, 'ultima');

  const text = 'saya sudah punya akun PU Prime, tapi kayaknya masih nyangkut di ib lain yah?';
  const fm = f.detectFreeMove(text);
  const { state } = freeMoveState(row, fm);
  assert.equal(state.broker, 'puprime');
  assert.equal(f.nextStep(state).key, 'broker_move');
  const plan = f.guideImagePlan(state);
  assert.ok(plan && plan.urls[0].endsWith('pu-prime.jpg'), 'gambar PU Prime ikut');
  const required = f.requiredGuideLink(state);
  assert.equal(required.link, 'https://myaccount.puprime.pro/profile/transfer-ib-affiliate');
  const fixed = f.ensureGuideLink({ text: BAD_PUPRIME, required, history, customerText: text });
  assert.ok(fixed.text.includes(required.link), 'link ikut');
  assert.doesNotMatch(fixed.text, /belum punya link|teruskan ke tim/i);
  assert.match(fixed.text, /Transfer IB/, 'isi penjelasan model tetap ada');
});

test('pesan bebas untuk VT Markets, Vantage, HFM: broker pindah, link + gambar ada, klaim "belum punya link" dibuang', () => {
  for (const [text, broker] of [
    ['pindah ke VT Markets aja deh', 'vtmarkets'], ['akun vantage saya nyangkut di ib lain', 'vantage'],
    ['sudah punya akun HFM tapi di IB lain', 'hfm'], ['masih di ib lain nih akun pu prime saya', 'puprime'],
  ]) {
    const { state } = freeMoveState({ broker: 'ultima', answers: { jalur: 'other_ib' } }, f.detectFreeMove(text));
    assert.equal(state.broker, broker, text);
    const plan = f.guideImagePlan(state);
    assert.ok(plan && plan.urls.length >= 1, `gambar ${broker}`);
    const required = f.requiredGuideLink(state);
    const model = `Bisa Kak, caranya pindah IB ${broker}. Aku belum punya link langsung ke halamannya. Kalau bingung aku teruskan ke tim ya.`;
    const fixed = f.ensureGuideLink({ text: model, required, history: [], customerText: text });
    assert.ok(fixed.text.includes(required.link), broker);
    assert.doesNotMatch(fixed.text, /belum punya link|teruskan ke tim/i, broker);
  }
});

test('broker dari WP tidak ditimpa pesan bebas; jawaban per broker direset saat pindah', () => {
  const fm = f.detectFreeMove('pindah ke HFM aja');
  assert.deepEqual(f.brokerFromPrefill({ broker: 'exness', answers: { wp: { broker: 'exness' } } }, fm), { broker: 'exness', switched: false });
  assert.deepEqual(f.brokerFromPrefill({ broker: 'exness', answers: {} }, fm), { broker: 'hfm', switched: true });
});
