'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { claimsForward, buildNotice, createCooldown } = require('../src/handoff-notice');

test('janji meneruskan ke orang terdeteksi', () => {
  for (const text of [
    'Akan aku sampaikan ke Bang Al ya kak.',
    'Soal deposit aku belum punya infonya kak, aku teruskan ke tim ya.',
    'Baik, saya teruskan percakapan ini ke tim kami.',
    'Permintaan kakak ini aku teruskan ke mereka.',
    'Sudah aku kabari tim ya kak',
  ]) assert.equal(claimsForward(text), true, text);
});

test('kalimat biasa tidak dianggap janji meneruskan', () => {
  for (const text of [
    'Gabungnya lewat link ini kak: https://example.com',
    'Aku sampaikan harga nanti',
    'Tolong teruskan ke link tadi',
    '',
    null,
  ]) assert.equal(claimsForward(text), false, String(text));
});

test('pesan pemberitahuan memuat customer, pertanyaan, dan balasan, dipangkas', () => {
  const text = buildNotice({
    chatId: '6281234567890@c.us', name: 'Budi',
    customerText: 'Bang Al kemana?', aiText: 'Akan aku sampaikan ke Bang Al ya kak.',
  });
  assert.match(text, /Budi \(\+6281234567890\)/);
  assert.match(text, /Bang Al kemana\?/);
  assert.match(text, /Akan aku sampaikan/);
  const long = buildNotice({ chatId: '62811@c.us', customerText: 'x'.repeat(2000), aiText: 'y' });
  assert.ok(long.length < 900);
  assert.match(buildNotice({ chatId: '62811@c.us', customerText: 'a', aiText: 'b' }), /Customer: \+62811\n/);
});

test('pembatas: satu per jendela, bisa dilepas, jendela habis boleh lagi', () => {
  let now = 0;
  const cd = createCooldown({ windowMs: 1000, now: () => now });
  assert.equal(cd.take('a'), true);
  assert.equal(cd.take('a'), false);
  assert.equal(cd.take('b'), true);
  cd.release('a');
  assert.equal(cd.take('a'), true);
  now = 1500;
  assert.equal(cd.take('a'), true);
});

test('label customer: chat @lid tidak pernah menampilkan id lid sebagai nomor', () => {
  const { describeCustomer } = require('../src/handoff-notice');
  // lid + nomor hasil peta + nama
  assert.equal(describeCustomer({ chatId: '214915969200380@lid', name: 'Yohanes', phone: '6281234567890' }), 'Yohanes (+6281234567890)');
  assert.equal(describeCustomer({ chatId: '214915969200380@lid', phone: '6281234567890' }), '+6281234567890');
  // lid tanpa peta: nama saja, tanpa angka lid
  const nameOnly = describeCustomer({ chatId: '214915969200380@lid', name: 'Yohanes' });
  assert.doesNotMatch(nameOnly, /214915969200380/);
  assert.match(nameOnly, /Yohanes/);
  const none = describeCustomer({ chatId: '214915969200380@lid' });
  assert.doesNotMatch(none, /2149/);
  // nama yang sama dengan id lid dianggap tidak ada
  assert.doesNotMatch(describeCustomer({ chatId: '214915969200380@lid', name: '214915969200380' }), /2149/);
  // chat biasa tetap seperti semula
  assert.equal(describeCustomer({ chatId: '6281234567890@c.us', name: 'Budi' }), 'Budi (+6281234567890)');
  assert.equal(describeCustomer({ chatId: '6281234567890@c.us' }), '+6281234567890');
});

test('buildNotice memakai nomor hasil peta untuk chat @lid', () => {
  const text = buildNotice({ chatId: '99999999999999@lid', phone: '6285550001111', name: 'Sari', customerText: 'a', aiText: 'b' });
  assert.match(text, /Customer: Sari \(\+6285550001111\)\n/);
  assert.doesNotMatch(text, /99999999999999/);
});

const { buildContext, redactSecrets } = require('../src/handoff-notice');

test('konteks di atas: ringkasan, chat terakhir berlabel lama ke baru, lalu identitas dan permintaan', () => {
  const text = buildNotice({
    chatId: '6281234567890@c.us', name: 'Budi', customerText: 'bisa ngobrol sama orangnya langsung?', aiText: 'Customer meminta bicara dengan orang.',
    summary: 'Budi mau pindah IB PU Prime.\nMenunggu tim.',
    turns: [{ role: 'customer', body: 'halo' }, { role: 'ai', body: 'Hai kak' }, { role: 'human', body: 'Sebentar ya' }],
  });
  const i = (re) => text.search(re);
  assert.ok(i(/Ringkasan/) < i(/Chat terakhir/) && i(/Chat terakhir/) < i(/Customer: Budi/) && i(/Customer: Budi/) < i(/Mohon dibalas/));
  assert.match(text, /Budi mau pindah IB PU Prime\. Menunggu tim\./);
  assert.ok(i(/Pelanggan: halo/) < i(/AI: Hai kak/) && i(/AI: Hai kak/) < i(/Tim: Sebentar ya/));
  assert.match(text, /\+6281234567890|Budi \(\+6281234567890\)/, 'nomor penuh tetap tampil');
});

test('konteks: label AI bisa diganti, tiap pesan dipotong 200, total sekitar 1500, yang lama dibuang dulu', () => {
  const turns = Array.from({ length: 8 }, (_, n) => ({ role: 'customer', body: `${n}${'x'.repeat(400)}` }));
  const ctx = buildContext({ turns, aiLabel: 'Rosa-AI' }).join('\n');
  assert.ok(ctx.length < 1700, String(ctx.length));
  assert.ok(!/0x{50}/.test(ctx), 'pesan tertua dibuang');
  assert.match(ctx, /7x+…/);
  for (const line of ctx.split('\n').filter((l) => l.startsWith('Pelanggan:'))) assert.ok(line.length <= 'Pelanggan: '.length + 200);
  assert.match(buildContext({ turns: [{ role: 'ai', body: 'hai' }], aiLabel: 'Rosa-AI' }).join('\n'), /Rosa-AI: hai/);
});

test('saringan rahasia: kode 4-8 digit dan kata sandi dibuang, nomor HP dan nominal utuh', () => {
  const out = redactSecrets('kode otp 123456, password saya Abc123x, pin: 4321, atau 998877. hp 081377008899 rp 1.500.000 akun 77665544332');
  assert.doesNotMatch(out, /123456|Abc123x|4321|998877/);
  assert.match(out, /081377008899/);
  assert.match(out, /1\.500\.000/);
  assert.match(out, /77665544332/);
  assert.equal(redactSecrets('kode broker PU Prime'), 'kode broker PU Prime');
});

test('tanpa ringkasan dan tanpa chat: format lama tetap utuh', () => {
  const text = buildNotice({ chatId: '62811@c.us', customerText: 'a', aiText: 'b' });
  assert.doesNotMatch(text, /Ringkasan|Chat terakhir/);
  assert.match(text, /^\*Perlu ditindaklanjuti\*\nCustomer: \+62811\n/);
});

test('saringan rahasia: kode IB, nomor akun, ID dan nominal LOLOS; OTP dengan atau tanpa penanda tetap tersaring', () => {
  for (const text of [
    'Aku pindahkan ke kode IB 27136264 ya', 'IB code 27136264', 'kode IB: 27136264', 'ID IB 12345', 'akun 123456 sudah aktif',
    'nomor akun 77665544332', 'Rp 5000 dan 1.500.000', 'tahun 2026', 'kode broker PU Prime',
  ]) assert.equal(redactSecrets(text), text, text);
  assert.equal(redactSecrets('kode otp 123456'), 'kode otp [disaring]');
  assert.equal(redactSecrets('OTP: 12345678'), 'OTP: [disaring]');
  assert.equal(redactSecrets('verification code 998877'), 'verification code [disaring]');
  assert.equal(redactSecrets('kode 4821'), 'kode [disaring]');
  assert.equal(redactSecrets('kode login 556677'), 'kode login [disaring]');
  assert.equal(redactSecrets('kode IB: 27136264, kode 123456'), 'kode IB: 27136264, kode [disaring]');
  assert.equal(redactSecrets('ini 123456'), 'ini [kode disaring]');
  // Kalimat Rosa yang dipotong di grup: angka IB harus ikut sampai habis.
  assert.match(buildNotice({ chatId: '62811@c.us', customerText: 'x', aiText: 'y', turns: [{ role: 'ai', body: 'Silakan pindahkan ke kode IB 27136264 lewat Profile.' }] }), /kode IB 27136264 lewat/);
});
