import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { findPriceMentions, hasPriceMention } from '../web/src/features/knowledge/price-detect.ts';

const require = createRequire(import.meta.url);
const priceGuard = require('../src/price-guard.js');

/**
 * Detektor harga untuk peringatan "Harga di bagian Umum tidak dipakai AI" (Latih AI > Playbook, bagian Umum).
 * Harus sejalan dengan penjaga harga di server (price-guard.extractAmounts), supaya yang diperingatkan
 * di layar sama dengan yang dihitung penjaga.
 */

test('bentuk harga yang umum ditulis terdeteksi', () => {
  const cases = [
    ['Paket A Rp 150.000', 150000],
    ['Paket A Rp150.000,-', 150000],
    ['harga 150rb saja', 150000],
    ['cuma 150 ribu', 150000],
    ['biaya Rp 1,5 juta', 1500000],
    ['DP 2jt', 2000000],
    ['Rp. 75.000 per sak', 75000],
    ['Rp 50k', 50000],
  ];
  for (const [text, amount] of cases) {
    const found = findPriceMentions(text);
    assert.equal(found.length, 1, text);
    assert.equal(found[0].amount, amount, text);
    assert.ok(hasPriceMention(text), text);
  }
});

test('angka yang bukan harga tidak terdeteksi', () => {
  for (const text of ['Kirim 10 sak', 'Proses 3 hari kerja', 'Buka jam 08.00', 'Nomor 0812 3456 7890', 'Rp 500', 'Tahun 2026', '']) {
    assert.equal(hasPriceMention(text), false, text);
  }
});

test('beberapa harga: urut sesuai kemunculan, "Rp 2,5 juta" tidak terhitung dua kali', () => {
  const found = findPriceMentions('Basic 99rb, Pro Rp 2,5 juta, Max Rp 5.000.000');
  assert.deepEqual(found.map((f) => f.amount), [99000, 2500000, 5000000]);
  assert.equal(found[0].text, '99rb');
});

test('sejalan dengan penjaga harga server (price-guard.extractAmounts)', () => {
  const samples = [
    'Paket A Rp 150.000, paket B 200rb, paket C 1,5 juta. Kirim 10 sak, 3 hari.',
    'DP 2jt lalu cicil Rp 500.000/bulan selama 12 bulan',
    'Konsultasi gratis. Biaya admin Rp 5.000. Rp 2,5 juta untuk paket lengkap.',
  ];
  for (const text of samples) {
    const ours = findPriceMentions(text).map((f) => f.amount).sort((a, b) => a - b);
    const theirs = priceGuard.extractAmounts(text).map((f) => f.amount).sort((a, b) => a - b);
    assert.deepEqual(ours, theirs, text);
  }
});
