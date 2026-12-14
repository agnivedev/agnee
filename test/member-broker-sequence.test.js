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
  assert.equal(sent.added, false);
});
