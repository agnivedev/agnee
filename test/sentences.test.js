'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const sentences = require('../src/sentences');
const priceGuard = require('../src/price-guard');
const uncertainty = require('../src/uncertainty-guard');

// ESBEJE 17 Nov 09.09: alamat customer dipotong jadi "No. / 41, Ds. / Situgadung, Kec. / Pagedangan."
const ADDRESS = 'Kp. Cisauk Rt.007/004 No. 41 Ds. Situgadung Kec. Pagedangan. Ongkirnya saya pastikan dulu ya kak.';

test('singkatan alamat tidak memotong kalimat', () => {
  assert.deepEqual(sentences.split(ADDRESS), [
    'Kp. Cisauk Rt.007/004 No. 41 Ds. Situgadung Kec. Pagedangan.',
    'Ongkirnya saya pastikan dulu ya kak.',
  ]);
});

test('titik kalimat biasa dan baris baru tetap memecah', () => {
  assert.deepEqual(sentences.split('Harga Rp 51.000 per btg. Mau berapa?'), ['Harga Rp 51.000 per btg.', 'Mau berapa?']);
  assert.deepEqual(sentences.split('Baik kak\nDi Jl. Mawar No. 5. Besok dikirim.'), ['Baik kak', 'Di Jl. Mawar No. 5.', 'Besok dikirim.']);
});

test('sapaan dan kata biasa di akhir kalimat tetap memecah', () => {
  assert.deepEqual(sentences.split('Baik pak. Saya cek dulu.'), ['Baik pak.', 'Saya cek dulu.']);
  assert.deepEqual(sentences.split('Bisa lewat WA. Besok dikirim.'), ['Bisa lewat WA.', 'Besok dikirim.']);
});

test('pola pemecah pemanggil tetap dipakai (lookahead huruf besar)', () => {
  const re = /(?<=[.!?])\s+(?=[A-Z0-9])|\n+/;
  assert.deepEqual(sentences.split('Ds. Situgadung Kec. Pagedangan. oke kak. Siap.', re), ['Ds. Situgadung Kec. Pagedangan. oke kak.', 'Siap.']);
});

test('compose penjaga ketidakyakinan tidak memotong alamat', () => {
  assert.equal(uncertainty.compose({
    finalText: ADDRESS,
    customerText: 'Kp. Cisauk ...',
    assessment: { reasons: [], topic: 'ongkir' },
    plan: { action: 'acknowledge' },
  }), 'Kp. Cisauk Rt.007/004 No. 41 Ds. Situgadung Kec. Pagedangan.');
});

test('penjaga harga memecah dengan singkatan terlindungi', () => {
  assert.deepEqual(priceGuard.splitSentencesForTest(ADDRESS), sentences.split(ADDRESS, /(?<=[.!?])\s+(?=[A-Z0-9👉✅🙏])|\n+/));
  assert.equal(priceGuard.splitSentencesForTest(ADDRESS).length, 2);
});
