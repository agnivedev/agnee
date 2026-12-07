'use strict';

/**
 * Penjaga generik kontrak integrasi: angka/status tanpa sumber dari alat integrasi.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const guard = require('../src/integration-guard.js');

const manifest = (data) => ({ id: 'uji', data });
const MONEY_USD = { key: 'rebate', type: 'money', currency: 'USD' };
const MONEY_IDR = { key: 'price', type: 'money', currency: 'IDR' };
const TIME = { key: 'open', type: 'time' };
const STATUS = { key: 'member_status', type: 'status', values: ['aktif', 'nonaktif', 'pending'], keywords: ['status', 'akun'] };
const STOCK = { key: 'stock', type: 'number', keywords: ['stok', 'sisa'] };

// Seperti integration-registry.assess: hanya balasan toko di riwayat yang jadi sumber.
function judge(reply, data, outputs, history = []) {
  const said = history.filter((t) => t.role !== 'user').map((t) => t.content);
  return guard.check(reply, guard.specsFrom([manifest(data)]), guard.valuesFrom(outputs, said));
}

test('pengurai nominal: rupiah, dolar, peso, ringgit, singkatan rb/jt', () => {
  const pick = (t) => guard.extractMoney(t).map((m) => [m.currency, m.amount]);
  assert.deepEqual(pick('harganya Rp 116.400 per sak'), [['IDR', 116400]]);
  assert.deepEqual(pick('Rp116.400,50'), [['IDR', 116400.5]]);
  assert.deepEqual(pick('cuma 75rb kak'), []);
  assert.deepEqual(pick('Rp 1,5 jt'), [['IDR', 1500000]]);
  assert.deepEqual(pick('rebate $12.50 bulan ini'), [['USD', 12.5]]);
  assert.deepEqual(pick('US$ 1,234.56'), [['USD', 1234.56]]);
  assert.deepEqual(pick('12 dolar'), [['USD', 12]]);
  assert.deepEqual(pick('₱500 or PHP 1,000'), [['PHP', 500], ['PHP', 1000]]);
  assert.deepEqual(pick('S$20 dan RM 15'), [['SGD', 20], ['MYR', 15]]);
});

test('dolar: angka dari alat lolos, angka karangan dibuang', () => {
  const out = [{ status: 'ok', data: { rebate: '$12.50 (USD)', rebate_angka: 12.5 } }];
  assert.deepEqual(judge('Rebate kakak bulan ini $12.50 ya.', [MONEY_USD], out).violations, []);
  const bad = judge('Rebate kakak $15 ya. Ada lagi yang bisa dibantu?', [MONEY_USD], out);
  assert.equal(bad.violations.length, 1);
  assert.equal(bad.violations[0].kind, 'money');
  assert.equal(bad.kept, 'Ada lagi yang bisa dibantu?');
  assert.equal(judge('Rebatenya 15 dolar.', [MONEY_USD], out).violations.length, 1, 'ejaan "dolar" juga dijaga');
});

test('rupiah: hanya dijaga bila integrasi aktif menyatakan IDR; nilai di riwayat toko sah', () => {
  const out = [{ status: 'ok', data: [{ harga: 'Rp 116.400', harga_angka: 116400 }] }];
  assert.deepEqual(judge('MU 480 harganya Rp 116.400 kak.', [MONEY_IDR], out).violations, []);
  assert.equal(judge('MU 480 harganya Rp 75.000 kak.', [MONEY_IDR], out).violations.length, 1);
  assert.deepEqual(judge('MU 480 harganya Rp 75.000 kak.', [MONEY_USD], out).violations, [], 'integrasi USD tidak menjaga rupiah');
  const history = [{ role: 'assistant', content: 'Harga MU 301 Rp 62.000 per sak kak.' }];
  assert.deepEqual(judge('Yang MU 301 tetap Rp 62.000 ya.', [MONEY_IDR], out, history).violations, []);
  const customerSaid = [{ role: 'user', content: 'kemarin katanya Rp 50.000' }];
  assert.equal(judge('Iya kak Rp 50.000.', [MONEY_IDR], out, customerSaid).violations.length, 1, 'angka dari customer bukan sumber');
});

test('jam: jam dari integrasi lolos, jam karangan dibuang, harga dolar tidak terbaca sebagai jam', () => {
  const out = [{ status: 'ok', data: { kantor_buka: '08:30' } }];
  assert.deepEqual(judge('Kantor buka jam 08.30 kak.', [TIME], out).violations, []);
  assert.deepEqual(judge('Kantor buka pukul 8:30.', [TIME], out).violations, []);
  assert.equal(judge('Kantor buka jam 09.00 kak.', [TIME], out).violations[0].kind, 'time');
  assert.equal(judge('Kantor buka jam 9 kak.', [TIME], out).violations[0].value, 'jam 9');
  assert.deepEqual(judge('Biaya $12.50 ya.', [TIME, MONEY_USD], [{ data: { x: 12.5 } }]).violations, [], '"12.50" di nominal bukan jam');
  assert.deepEqual(judge('Buka 24 jam kak.', [TIME], out).violations, []);
});

test('status: status dari integrasi lolos, status karangan dibuang; "nonaktif" tidak tertukar "aktif"', () => {
  const aktif = [{ status: 'ok', data: { status: 'aktif' } }];
  const nonaktif = [{ status: 'ok', data: { status: 'nonaktif' } }];
  assert.deepEqual(judge('Status akun kakak aktif ya.', [STATUS], aktif).violations, []);
  assert.equal(judge('Status akun kakak aktif ya.', [STATUS], nonaktif).violations[0].value, 'aktif');
  assert.deepEqual(judge('Status akun kakak nonaktif.', [STATUS], nonaktif).violations, []);
  assert.equal(judge('Status akun kakak pending.', [STATUS], aktif).violations.length, 1);
  assert.deepEqual(judge('Semoga harimu aktif dan menyenangkan!', [STATUS], nonaktif).violations, [], 'tanpa kata kunci bukan klaim status');
});

test('angka berkata kunci: stok dijaga hanya di kalimat yang menyebut stok', () => {
  const out = [{ status: 'ok', data: [{ stok: 28 }] }];
  assert.deepEqual(judge('Stok tersedia 28 sak kak.', [STOCK], out).violations, []);
  assert.equal(judge('Stoknya sisa 40 sak kak.', [STOCK], out).violations.length, 1);
  assert.deepEqual(judge('Pengiriman 2 hari kak.', [STOCK], out).violations, []);
});

test('metadata hasil alat (tanggal tarik) tidak mensahkan angka', () => {
  const out = [{ status: 'ok', diambil_pada: '2026-12-07T03:00:00.000Z', data: { rebate_angka: 12.5 } }];
  assert.equal(judge('Rebate $7 ya.', [MONEY_USD], out).violations.length, 1);
});

test('tanpa integrasi deklaratif yang menjaga: balasan tidak disentuh', () => {
  const res = guard.check('Harga Rp 99.000 buka jam 10.00', guard.specsFrom([]), guard.valuesFrom([]));
  assert.deepEqual(res.violations, []);
  assert.equal(res.kept, 'Harga Rp 99.000 buka jam 10.00');
});
