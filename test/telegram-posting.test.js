'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const posting = require('../src/telegram-posting.js');
const { parsePayment } = require('../src/telegram-mayar.js');

const MIX = { tips: 60, ebook: 25, affiliate: 15 };

test('bauran 60/25/15: 100 posting berurutan jatuh pada target (selisih paling banyak 2)', () => {
  const posted = [];
  const stock = { tips: 999, ebook: 999, affiliate: 999 };
  for (let i = 0; i < 100; i += 1) posted.push(posting.pickKind(MIX, posted, stock));
  const count = (k) => posted.filter((x) => x === k).length;
  // Jendela 20 posting membuat angka bisa bergeser satu-dua dari target, tidak lebih.
  assert.ok(Math.abs(count('tips') - 60) <= 2, `tips ${count('tips')}`);
  assert.ok(Math.abs(count('ebook') - 25) <= 2, `ebook ${count('ebook')}`);
  assert.ok(Math.abs(count('affiliate') - 15) <= 2, `affiliate ${count('affiliate')}`);
});

test('bauran tetap seimbang di jangka pendek (tiap 20 posting)', () => {
  const posted = [];
  for (let i = 0; i < 60; i += 1) posted.push(posting.pickKind(MIX, posted, { tips: 9, ebook: 9, affiliate: 9 }));
  const window = posted.slice(20, 40);
  assert.ok(window.filter((k) => k === 'tips').length >= 11 && window.filter((k) => k === 'tips').length <= 13);
});

test('jenis yang stoknya habis dilewati, channel tidak diam selama masih ada konten lain', () => {
  assert.equal(posting.pickKind(MIX, [], { tips: 0, ebook: 3, affiliate: 0 }), 'ebook');
  assert.equal(posting.pickKind(MIX, [], { tips: 0, ebook: 0, affiliate: 0 }), null);
  // Target 0% tidak dipilih selagi ada jenis lain, tapi dipakai bila hanya itu stok yang ada.
  assert.equal(posting.pickKind({ tips: 100, ebook: 0, affiliate: 0 }, [], { tips: 2, ebook: 2, affiliate: 2 }), 'tips');
  assert.equal(posting.pickKind({ tips: 100, ebook: 0, affiliate: 0 }, [], { tips: 0, ebook: 2, affiliate: 0 }), 'ebook');
});

test('affiliate selalu berlabel "link affiliate"; tips dan ebook menaruh link di bawah', () => {
  const a = posting.formatPost({ kind: 'affiliate', body: 'Piyama satin nyaman.', linkUrl: 'https://shope.ee/abc' });
  assert.match(a, /link affiliate/i);
  assert.ok(a.includes('https://shope.ee/abc'));
  const already = posting.formatPost({ kind: 'affiliate', body: 'Ini link affiliate kami.', linkUrl: 'https://tokopedia.link/x' });
  assert.equal((already.match(/link affiliate/gi) || []).length, 2, 'label di teks dipakai, label di baris link tetap ada');
  assert.equal(posting.formatPost({ kind: 'tips', body: 'Tips A', linkUrl: 'https://instagram.com/p/1' }), 'Tips A\n\nhttps://instagram.com/p/1');
  assert.equal(posting.formatPost({ kind: 'tips', body: 'Tips B' }), 'Tips B');
});

test('validasi antrean: jenis, panjang, https, link wajib untuk ebook/affiliate', () => {
  const ok = { kind: 'tips', body: 'Tips yang cukup panjang.' };
  assert.equal(posting.validateQueueItem(ok), null);
  assert.match(posting.validateQueueItem({ ...ok, kind: 'iklan' }), /Jenis/);
  assert.match(posting.validateQueueItem({ ...ok, body: 'x' }), /pendek/);
  assert.match(posting.validateQueueItem({ ...ok, linkUrl: 'http://x.co' }), /https/);
  assert.match(posting.validateQueueItem({ ...ok, linkUrl: 'javascript:alert(1)' }), /https/);
  assert.match(posting.validateQueueItem({ kind: 'affiliate', body: 'Piyama satin' }), /wajib punya link/);
  assert.match(posting.validateQueueItem({ kind: 'ebook', body: 'Ebook TAHAN LAMA' }), /wajib punya link/);
  assert.equal(posting.validateQueueItem({ kind: 'ebook', body: 'Ebook TAHAN LAMA', linkUrl: 'https://mayar.id/x' }), null);
  // Layar menerjemahkan kode, bukan teks server, supaya bahasa tidak campur.
  assert.equal(posting.queueItemProblem({ kind: 'affiliate', body: 'Piyama satin' }), 'link_required');
  assert.equal(posting.queueItemProblem({ ...ok, photoUrl: 'http://x.co/a.jpg' }), 'photo_https');
  assert.equal(posting.queueItemProblem(ok), null);
});

test('validateMix: bulat dan berjumlah 100', () => {
  assert.equal(posting.validateMix({ tips: 60, ebook: 25, affiliate: 15 }), true);
  assert.equal(posting.validateMix({ tips: 60, ebook: 25, affiliate: 10 }), false);
  assert.equal(posting.validateMix({ tips: 60.5, ebook: 24.5, affiliate: 15 }), false);
  assert.equal(posting.validateMix({ tips: -10, ebook: 60, affiliate: 50 }), false);
});

test('localSlot memakai zona waktu company, bukan zona server', () => {
  const at = new Date('2026-12-09T02:30:00Z'); // 09.30 WIB
  assert.deepEqual(posting.localSlot(at, 'Asia/Jakarta'), { hour: 9, slot: '2026-12-09T09' });
  assert.equal(posting.localSlot(at, 'UTC').hour, 2);
  assert.equal(posting.localSlot(new Date('2026-12-09T17:30:00Z'), 'Asia/Jakarta').slot, '2026-12-10T00');
});

test('parsePayment: lunas dengan email -> pembeli; belum lunas, tanpa email, event lain, produk lain -> diabaikan', () => {
  const paid = { event: 'payment.received', data: { id: 'tx-1', status: 'SUCCESS', customerEmail: ' Budi@Contoh.COM ', customerName: 'Budi', productName: 'Ebook TAHAN LAMA' } };
  assert.deepEqual(parsePayment(paid), { ok: true, buyer: { email: 'budi@contoh.com', name: 'Budi', product: 'Ebook TAHAN LAMA', txId: 'tx-1' } });
  assert.equal(parsePayment({ ...paid, data: { ...paid.data, status: 'pending' } }).reason, 'belum_lunas');
  assert.equal(parsePayment({ event: 'payment.received', data: { status: 'success' } }).reason, 'tanpa_email');
  assert.equal(parsePayment({ event: 'membership.updated', data: paid.data }).reason, 'bukan_event_bayar');
  assert.equal(parsePayment(paid, { productMatch: ['tahan lama'] }).ok, true);
  assert.equal(parsePayment(paid, { productMatch: ['webinar'] }).reason, 'bukan_produk_ini');
  assert.equal(parsePayment(null).reason, 'payload_kosong');
  // Email di bentuk datar tanpa pembungkus data juga dikenali.
  assert.equal(parsePayment({ status: 'paid', email: 'a@b.co' }).ok, true);
});
