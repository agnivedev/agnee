'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { finalizeReply, OPEN_QUESTION_ACK } = require('../src/customer-reply-final');

// ESBEJE 12 Nov 17.21 (chat 96714241): catatan untuk staf terkirim ke customer.
const LEAK = `Untuk Granit 15x60 dan 15x90 di katalog, isi per dus hanya tercantum di beberapa nama produk:

- ELEGANZA NANTUCKET PINE 15X60: 1,00 m² per dus, Rp 343.300 per dus
- VALENTINO NEW NORWAY PINE WOOD 15X60 KW1: 1,44 m² per dus, Rp 324.000 per dus

Varian lain di 15x60 (Valentino Virginia, Roman Alder) dan keramik Milan 25x40 tidak mencantumkan isi per dus di POS.

Harga yang sudah saya sebut ke customer (Rp 35.800 per dus keramik dan Rp 25.600 per lembar granit) tidak ada di daftar POS, jadi tidak bisa saya pastikan. Keramik Milan 25x40 juga tidak ketemu di POS. Saya sudah menanyakan ke Management soal harga dan isi per dus yang berlaku. Sebelum jawabannya masuk, jangan kirim angka itu ke customer sebagai harga final.`;

test('catatan untuk staf dibuang, daftar harga tetap', () => {
  const out = finalizeReply({ text: LEAK, departmentNames: ['Management', 'Finance'] });
  assert.doesNotMatch(out.text, /customer/i);
  assert.doesNotMatch(out.text, /Management/);
  assert.doesNotMatch(out.text, /jangan kirim/i);
  assert.match(out.text, /ELEGANZA NANTUCKET PINE 15X60: 1,00 m² per dus, Rp 343\.300 per dus/);
  assert.match(out.text, /Keramik Milan 25x40 juga tidak ketemu di POS\./);
  assert.ok(out.dropped.some((d) => d.code === 'staff_note'));
});

test('"customer service" dan sapaan biasa bukan catatan staf', () => {
  const text = 'Layanan customer service kami buka jam 08.00–17.00 ya kak. Ada yang bisa saya bantu?';
  assert.deepEqual(finalizeReply({ text, departmentNames: ['Management'] }), { text, dropped: [] });
});

test('balasan yang seluruhnya catatan staf tidak dikirim', () => {
  const out = finalizeReply({ text: 'Customer minta diskon 10%. Mohon Management putuskan dulu sebelum dijawab ke customer.', departmentNames: ['Management'] });
  assert.equal(out.text, null);
});

// ESBEJE 18 Nov 09.06 (chat 69638633): pertanyaan masih menggantung, AI menawarkan "kebutuhan lain".
test('tawaran kosong dibuang selama pertanyaan departemen masih terbuka', () => {
  assert.equal(finalizeReply({ text: 'Baik kak. Ada kebutuhan lain yang bisa saya bantu?', openQuestion: true }).text, 'Baik kak.');
  assert.equal(
    finalizeReply({ text: 'Baik kak, kalau nanti ada kebutuhan material bangunan lainnya jangan ragu untuk menghubungi kami lagi ya. Selamat melanjutkan aktivitas!', openQuestion: true }).text,
    OPEN_QUESTION_ACK,
  );
});

test('tanpa pertanyaan terbuka tawaran tetap utuh', () => {
  const text = 'Baik kak. Ada kebutuhan lain yang bisa saya bantu?';
  assert.equal(finalizeReply({ text, openQuestion: false }).text, text);
});

// ESBEJE 17 Nov 09.04 (chat 28142409): customer yang sudah chat kemarin diperkenalkan ulang.
test('perkenalan dibuang bila AI sudah pernah membalas di chat ini', () => {
  const text = 'Halo kak, saya Agnes dari ESBEJE.\n\nUntuk keramik 40x40 glossy, kami ada *Accura Artic White* seharga Rp 43.400 per dus.';
  const history = [{ role: 'user', content: 'minta katalog keramik' }, { role: 'assistant', content: 'Baik kak, ini katalognya.' }];
  assert.equal(finalizeReply({ text, history }).text, 'Untuk keramik 40x40 glossy, kami ada *Accura Artic White* seharga Rp 43.400 per dus.');
});

test('perkenalan di balasan pertama chat baru tetap ada', () => {
  const text = 'Halo kak, saya Agnes dari ESBEJE.\n\nUntuk keramik 40x40 glossy, kami ada Accura Artic White.';
  assert.equal(finalizeReply({ text, history: [{ role: 'user', content: 'halo' }] }).text, text);
});

test('format paragraf dan daftar tidak diubah bila tak ada yang dibuang', () => {
  const text = 'Pilihannya:\n\n- A Rp 1.000\n- B Rp 2.000\n\nMau yang mana kak?';
  assert.equal(finalizeReply({ text, openQuestion: true, history: [{ role: 'assistant', content: 'x' }] }).text, text);
});

test('balasan yang hanya perkenalan tetap terkirim (lebih baik daripada diam)', () => {
  const text = 'Halo kak, saya Agnes dari ESBEJE 🙏';
  assert.equal(finalizeReply({ text, history: [{ role: 'assistant', content: 'x' }] }).text, text);
});

// Review P1: Beweix menjual Agnee; balasannya sah menyebut customer milik calon pengguna.
test('kalimat tentang customer milik calon pengguna (Beweix/Agnee) tidak dibuang', () => {
  const text = 'Agnee menjawab customer dari Knowledge perusahaan kakak. Broadcast bawaannya hanya ke customer yang pernah membalas, dengan jeda acak.';
  assert.deepEqual(finalizeReply({ text, departmentNames: ['Management'] }), { text, dropped: [] });
  const en = 'As our valued customer, you get priority support.';
  assert.equal(finalizeReply({ text: en }).text, en);
});

// Bull Babe 7 Des (uji Hanny): broker sudah dijawab "Go hfm" dan diakui Rosa ("HFM bisa"), lalu Rosa
// meminta "nama broker-nya" lagi dan lupa pengingat password saat meminta email login.
const BB_HISTORY = [
  { role: 'assistant', content: 'Biasanya Kakak trading di broker apa?' },
  { role: 'user', content: 'Go hfm' },
  { role: 'assistant', content: 'Siap, Kak. HFM bisa, tinggal lanjut daftar lewat link ini.' },
  { role: 'user', content: 'Akun trading liat nya dimana' },
];
const BB_REPLY = 'Biasanya nomor akun trading ada di email dari broker saat akun dibuat, Kak. Kalau belum ketemu, kirim saja email login broker dan nama broker-nya, nanti aku teruskan ke tim ya.';

test('yang sudah dijawab dan diakui tidak ditanyakan ulang; pengingat password ditambahkan', () => {
  const out = finalizeReply({ text: BB_REPLY, history: BB_HISTORY });
  assert.equal(out.text, 'Biasanya nomor akun trading ada di email dari broker saat akun dibuat, Kak. Kalau belum ketemu, kirim saja email login broker (jangan kirim password ya), nanti aku teruskan ke tim ya.');
  assert.deepEqual(out.dropped.map((d) => d.code), ['reasked', 'password_reminder']);
});

test('pertanyaan utuh yang sudah dijawab dibuang; yang belum dijawab tetap ditanyakan', () => {
  const out = finalizeReply({ text: 'Siap kak. Brokernya apa kak?', history: BB_HISTORY });
  assert.equal(out.text, 'Siap kak.');
  // Customer tidak menjawab (bertanya balik) dan CS tidak pernah menyebut jawabannya: boleh ditanya lagi.
  const unanswered = [
    { role: 'assistant', content: 'Kakak trading di broker apa?' },
    { role: 'user', content: 'Bagusan mana?' },
    { role: 'assistant', content: 'Aku nggak bisa menilai broker mana yang lebih bagus, Kak.' },
  ];
  const text = 'Biasanya Kakak trading di broker apa?';
  assert.deepEqual(finalizeReply({ text, history: unanswered }), { text, dropped: [] });
});

test('pengingat password: hanya saat meminta data login, tidak dobel, bahasa Inggris', () => {
  assert.equal(finalizeReply({ text: 'Boleh kirim email login broker dan nomor akun tradingnya?' }).text,
    'Boleh kirim email login broker dan nomor akun tradingnya (jangan kirim password ya)?');
  assert.equal(finalizeReply({ text: 'Please send your login email and account ID.' }).text,
    "Please send your login email and account ID (please don't send your password).");
  const already = 'Kirim email login dan nomor akun ya kak (jangan kirim password ya).';
  assert.deepEqual(finalizeReply({ text: already }), { text: already, dropped: [] });
  const info = 'Nomor akun trading biasanya ada di email dari broker, Kak.';
  assert.deepEqual(finalizeReply({ text: info }), { text: info, dropped: [] });
});

/* 14 Des 2026: model menulis ulang pesan pindah IB Valetax dengan "Tetapkan Akun" + janji balance sama. */
test('Valetax pindah IB: "Tetapkan Akun" jadi "Ganti Mitra", janji akun/balance sama dibuang', () => {
  const bug = 'Siap kak, akun Valetax yang udah Kakak punya tinggal dipindah ke IB Bull Babe. Akun trading dan balance-nya tetap sama. Caranya: buka *Pengaturan Akun > Mitra Saya*, lalu pakai *Tetapkan Akun* untuk akun trading itu ke mitra Bull Babe, kode IB 7583914.';
  const out = require('../src/customer-reply-final').finalizeReply({ text: bug }).text;
  assert.match(out, /Ganti Mitra/);
  assert.doesNotMatch(out, /Tetapkan Akun/);
  assert.doesNotMatch(out, /balance/i);
  assert.match(out, /7583914/);
});

test('Valetax akun BARU tetap boleh menyebut Tetapkan Akun; Transfer IB broker lain tetap boleh janji akun sama', () => {
  const { finalizeReply } = require('../src/customer-reply-final');
  const open = 'Untuk akun baru: buka akun Valetax, lalu di Mitra Saya pakai Tetapkan Akun untuk membuat akun trading baru.';
  assert.equal(finalizeReply({ text: open }).text, open);
  const vantage = 'Akun trading dan balance-nya tetap sama. Caranya: buka Profile > Transfer IB/CPA, lalu isi kode IB 36012709.';
  assert.equal(finalizeReply({ text: vantage }).text, vantage);
});

// 16 Des 2026 (chat Rosa …3094, semua company): tanpa em dash dan tanpa "belum tercatat di informasiku".
const { stripEmDash, dropNoDataClaims } = require('../src/customer-reply-final.js');

test('em dash dibuang dari balasan; en dash rentang tetap', () => {
  assert.equal(stripEmDash('Isi alasan sesuai kondisi Kakak—misalnya ingin bergabung.').text, 'Isi alasan sesuai kondisi Kakak, misalnya ingin bergabung.');
  assert.equal(stripEmDash('Siap kak — nanti dicek.').text, 'Siap kak, nanti dicek.');
  assert.equal(stripEmDash('— langkah satu\n— langkah dua').text, '- langkah satu\n- langkah dua');
  assert.equal(stripEmDash('Jeda 5–60 detik.').text, 'Jeda 5–60 detik.');
  assert.equal(stripEmDash('Oke kak —').text, 'Oke kak');
  const out = finalizeReply({ text: 'Akun trading tetap sama—balance juga.' });
  assert.equal(out.text, 'Akun trading tetap sama, balance juga.');
  assert.ok(out.dropped.some((d) => d.code === 'em_dash'));
});

test('kalimat "belum tercatat di informasiku" / "tidak ada di data saya" dibuang, saran praktis tetap', () => {
  const t = 'Isi dengan alasan netral, misalnya "Ingin bergabung dengan komunitas dan layanan IB Bull Babe Capital." Alasan resmi dari Vantage belum tercatat di informasiku.';
  const out = finalizeReply({ text: t });
  assert.doesNotMatch(out.text, /informasiku/);
  assert.match(out.text, /Ingin bergabung dengan komunitas/);
  assert.ok(out.dropped.some((d) => d.code === 'no_data_claim'));
  for (const claim of ['Itu tidak ada di data saya.', 'Informasi saya belum mencakup hal itu.', 'Hal itu di luar informasiku.', "That isn't in my data."]) {
    assert.equal(dropNoDataClaims(`Aku teruskan ke tim ya. ${claim}`).text, 'Aku teruskan ke tim ya.', claim);
  }
  assert.equal(dropNoDataClaims('Belum tercatat di informasiku.').text, 'Belum tercatat di informasiku.', 'tanpa sisa: balasan asli tetap terkirim');
  assert.equal(dropNoDataClaims('Akun Kakak belum ada di IB Bull Babe.').dropped.length, 0, 'status akun biasa tidak tersentuh');
});
