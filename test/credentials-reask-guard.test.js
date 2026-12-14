'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { finalizeReply } = require('../src/customer-reply-final');
const { credentialsShared, FALLBACK } = require('../src/credentials-reask-guard');
const mf = require('../src/member-funnel');

// Bull Babe 14 Des 2026, S7 (chat uji …2800).
const HISTORY = [
  { role: 'user', content: 'email saya dewi.trade@gmail.com, nomor akun 12345678' },
  { role: 'assistant', content: 'Siap kak, kami cek yah.' },
];
const ASK = 'akunnya apakah sudah bisa';
const LOOP = 'Kak, aku belum bisa lihat statusnya dari sini. Boleh kirim email login broker dan nomor akun tradingnya lagi (jangan kirim password ya)?';

test('credentialsShared: email dan nomor akun boleh di pesan berbeda', () => {
  assert.equal(credentialsShared(['email saya a@b.co', 'akun 1234567']), true);
  assert.equal(credentialsShared(['email saya a@b.co']), false);
  assert.equal(credentialsShared(['akun 1234567']), false);
  assert.equal(credentialsShared(['hp 081234567890 a@b.co']), false, 'nomor HP bukan nomor akun');
});

test('S7: email+nomor sudah ada, minta ulang dibuang diganti jawaban jujur', () => {
  const out = finalizeReply({ text: LOOP, history: HISTORY, customerText: ASK });
  assert.equal(out.text, FALLBACK);
  assert.doesNotMatch(out.text, /kirim email|teruskan ke tim|kami cek/i);
  assert.ok(out.dropped.some((d) => d.code === 'reask_credentials'));
});

test('S7: "kami cek yah / aku teruskan ke tim" setelah data diterima dibuang', () => {
  const out = finalizeReply({ text: 'Siap kak, kami cek yah. Aku teruskan ke tim ya.', history: HISTORY, customerText: 'ini email saya a@b.co nomor akun 7654321 broker HFM' });
  assert.equal(out.text, FALLBACK);
});

test('data belum lengkap: permintaan email/nomor akun tetap boleh', () => {
  const text = 'Boleh kirim email login broker dan nomor akun tradingnya (jangan kirim password ya)?';
  assert.deepEqual(finalizeReply({ text, history: [], customerText: 'akunnya apakah sudah bisa' }), { text, dropped: [] });
  assert.deepEqual(finalizeReply({ text, history: [{ role: 'user', content: 'email saya a@b.co' }], customerText: 'sudah belum?' }), { text, dropped: [] });
});

test('bukan soal akun broker (email + nomor pesanan): tidak disentuh', () => {
  const text = 'Baik kak, saya teruskan ke tim ya.';
  assert.deepEqual(finalizeReply({ text, history: [{ role: 'user', content: 'email saya a@b.co' }], customerText: 'nomor pesanan 123456' }), { text, dropped: [] });
});

test('cek_member tak terbaca + data sudah dikirim: arahan tidak lagi menyuruh minta data', async () => {
  const cfg = { url: 'https://x.test/m', secret: 's', company: 'c1' };
  const noPhone = await mf.check(cfg, { companyId: 'c1', phone: '', dataSent: false });
  assert.ok(noPhone.pesan.includes(mf.SAFE_NEXT));
  const sent = await mf.check(cfg, { companyId: 'c1', phone: '', dataSent: true });
  assert.ok(sent.pesan.includes(mf.DATA_SENT_NEXT));
  assert.doesNotMatch(sent.pesan, /Minta email login broker/);
  assert.match(sent.pesan, /JANGAN minta lagi/);
  assert.match(sent.pesan, /tab Connect/);
});

// Retest …2800 18.17 WIB: kredensial lama (tes VT/Vantage) di riwayat, lalu tombol Exness dijawab "email dan nomor sudah saya terima".
test('tombol broker baru sesudah kredensial lama: pagar TIDAK memicu, jalur pindah IB Exness tetap', () => {
  const f = require('../src/member-wa-funnel');
  const history = [
    { role: 'user', content: 'saya sudah punya akun VT Markets, tapi masih di IB lain' },
    { role: 'assistant', content: 'Siap kak, pindahkan lewat Profile > Transfer IB/CPA.' },
    { role: 'user', content: 'email saya hannyfx20+tes7@gmail.com, nomor akun 12345678' },
    { role: 'assistant', content: 'Siap kak, kami cek yah.' },
  ];
  const button = 'saya sudah punya akun Exness, tapi masih di IB lain';
  // balasan yang benar (langkah pindah IB, bisa mengandung "kirim email") tidak boleh diganti
  const reply = 'Siap kak, portal Exness belum punya menu pindah IB; minta support memindahkan akunmu. Boleh kirim email login Exness dan nomor akun tradingnya (jangan kirim password ya)?';
  assert.deepEqual(finalizeReply({ text: reply, history, customerText: button }), { text: reply, dropped: [] });
  // rangkaian penuh: tombol → jalur pindah IB Exness (link + gambar), bukan jawaban pagar S7
  const state = { lang: 'id', broker: 'exness', prefill: true, hasPhone: false, memberKnown: false, isFirstMessage: false, answers: { jalur: 'other_ib' } };
  assert.equal(f.nextStep(state).key, 'broker_move');
  assert.ok(f.guideImagePlan(state));
  const required = f.requiredGuideLink(state);
  const fixed = f.ensureGuideLink({ text: 'Email dan nomor akunnya sudah saya terima ya kak.', required, history, customerText: button });
  assert.ok(fixed.text.includes('https://my.extrade.global/pa/support_hub/help_center'));
});

test('kredensial dikirim lalu tombol broker lain lalu "sudah bisa?": kredensial lama tidak dihitung', () => {
  const history = [
    { role: 'user', content: 'email saya a@b.co, nomor akun 12345678' },
    { role: 'user', content: 'saya sudah punya akun Exness, tapi masih di IB lain' },
  ];
  assert.equal(credentialsShared(history.map((h) => h.content)), false);
  const text = 'Boleh kirim email login Exness dan nomor akun trading (jangan kirim password ya)?';
  assert.equal(finalizeReply({ text, history, customerText: 'akunnya sudah bisa belum?' }).text, text);
});

test('pesan terbaru bukan soal status/kredensial: pagar tidak mengganti walau kredensial ada di riwayat', () => {
  const history = [{ role: 'user', content: 'email saya a@b.co, nomor akun 12345678 broker HFM' }];
  const text = 'Rebate dibayar tiap Jumat ya kak. Boleh kirim email login broker dan nomor akun lagi (jangan kirim password ya)?';
  assert.equal(finalizeReply({ text, history, customerText: 'rebate dibayar kapan' }).text, text);
});

// Retest …2800 19.40 WIB (S9): riwayat = pindah IB Exness/HFM/KVB, email+nomor akun, "akunnya apakah sudah bisa";
// pesan terakhir "boleh dijelaskan lebih detail, atau telepon saya aja" dijawab soal status akun, bukan penjelasan yang diminta.
test('S9 dengan riwayat status/kredensial: cek_member tidak menyeret ke status akun; call rule menyuruh menjawab isi permintaan', async () => {
  const { CALL_RULE, asksForCall } = require('../src/call-request-guard');
  const { latestIsAboutStatus } = require('../src/credentials-reask-guard');
  const history = [
    'saya sudah punya akun Exness, tapi masih di IB lain',
    'saya sudah punya akun HFM, tapi masih di IB lain',
    'saya sudah punya akun KVB, tapi masih di IB lain',
    'email saya hannyfx20+tes7@gmail.com, nomor akun 12345678',
    'akunnya apakah sudah bisa',
  ];
  const last = 'boleh dijelaskan lebih detail, atau telepon saya aja';
  // data tersimpan SESUDAH tombol terakhir: kredensial tetap dihitung, tetapi pesan sekarang bukan soal status
  assert.equal(credentialsShared([...history.slice(2), last]), true);
  assert.equal(latestIsAboutStatus(last), false);
  assert.equal(latestIsAboutStatus('akunnya apakah sudah bisa'), true);
  assert.equal(asksForCall(last), true);
  const cfg = { url: 'https://x.test/m', secret: 's', company: 'c1' };
  const neutral = await mf.check(cfg, { companyId: 'c1', phone: '', dataSent: true, statusAsk: false });
  assert.ok(neutral.pesan.includes(mf.NEUTRAL_NEXT));
  assert.doesNotMatch(neutral.pesan, /tab Connect|berjalan otomatis|Minta email login broker/);
  assert.match(neutral.pesan, /jangan membahas status akun/);
  assert.match(neutral.pesan, /Jawab dulu isi pesan member/);
  // pesan status asli tetap memakai arahan status (S7 tidak mundur)
  const status = await mf.check(cfg, { companyId: 'c1', phone: '', dataSent: true, statusAsk: true });
  assert.ok(status.pesan.includes(mf.DATA_SENT_NEXT));
  // aturan prompt telepon: jawab isi permintaan, tidak mengulang status
  assert.match(CALL_RULE, /JAWAB isi permintaannya/);
  assert.match(CALL_RULE, /jangan mengulang soal status akun/);
  // pagar kredensial tidak mengganti jawaban penjelasan yang benar
  const explain = 'Maaf kak, saya belum bisa telepon, semua bantuan lewat chat WhatsApp ini ya. Alurnya: pindahkan IB akun KVB lewat Obrolan Langsung, lalu Connect account di app supaya rebate kebaca. Mau saya jelaskan bagian mana dulu?';
  assert.deepEqual(finalizeReply({ text: explain, history: history.map((c) => ({ role: 'user', content: c })), customerText: last }), { text: explain, dropped: [] });
});
