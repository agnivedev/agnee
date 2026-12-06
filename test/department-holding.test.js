'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const departmentAsk = require('../src/department-ask');

const FALLBACK = departmentAsk.HOLDING_FALLBACK();

// ESBEJE 18 Nov 09.33: "saya pastikan dulu" tidak dikenali sebagai kabar tunggu, jadi kalimat cadangan ikut ditempel.
test('"saya pastikan dulu" sudah kabar tunggu: cadangan tidak ditempel', () => {
  const text = 'Baik kak, saya pastikan dulu ketersediaan stok 272 dus keramik PLATINUM Kennedy Grey 30x60 Matt KW1 ini ya.';
  const out = departmentAsk.ensureHolding(text);
  assert.ok(!out.includes(FALLBACK), out);
  assert.match(out, /pastikan dulu/);
});

test('dua kalimat tunggu jadi satu', () => {
  const text = 'Baik kak, saya pastikan dulu ya ke bagian terkait. Mohon ditunggu sebentar, begitu sudah jelas langsung saya kabari kakak.';
  const out = departmentAsk.ensureHolding(text);
  const waits = out.split('\n').filter((line) => departmentAsk.mentionsWaiting(line));
  assert.equal(waits.length, 1, out);
});

test('kalimat fakta di samping kabar tunggu dipertahankan', () => {
  const text = 'Harga Rp 130.000 per dus.\nSaya pastikan dulu stoknya ya kak.\nMohon ditunggu, nanti saya kabari.';
  const out = departmentAsk.ensureHolding(text);
  assert.match(out, /Rp 130\.000/);
  assert.equal(out.split('\n').filter((l) => departmentAsk.mentionsWaiting(l)).length, 1, out);
});

test('tanpa kabar tunggu: cadangan tetap ditempel', () => {
  assert.equal(departmentAsk.ensureHolding('Baik kak.'), `Baik kak.\n\n${FALLBACK}`);
  assert.equal(departmentAsk.ensureHolding(''), FALLBACK);
});
