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
