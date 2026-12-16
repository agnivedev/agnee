'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { agoText, inText } = require('../src/relative-time.js');

// 16 Des 2026 10.26 WIB (03.26 UTC): saat Rosa menjawab member yang akunnya dicek robot pukul 10.11 WIB.
const NOW = Date.parse('2026-12-16T03:26:00Z');
const min = (m) => new Date(NOW - m * 60000).toISOString();

test('waktu relatif: perkiraan, bukan jam pasti (ID)', () => {
  assert.equal(agoText(min(0.5), { now: NOW }), 'baru saja');
  assert.equal(agoText(min(5), { now: NOW }), 'sekitar 5 menit lalu');
  assert.equal(agoText(min(15), { now: NOW }), 'sekitar 15 menit lalu');
  assert.equal(agoText(min(17), { now: NOW }), 'sekitar 15 menit lalu', 'menit >= 10 dibulatkan ke kelipatan 5');
  assert.equal(agoText(min(58), { now: NOW }), 'sekitar 1 jam lalu');
  assert.equal(agoText(min(62), { now: NOW }), 'sekitar 1 jam lalu');
  assert.equal(agoText(min(160), { now: NOW }), 'sekitar 3 jam lalu');
});

test('waktu relatif: kemarin pakai jam WIB, lebih lama pakai hari', () => {
  // Kemarin 20.05 WIB = 15 Des 13.05 UTC.
  assert.equal(agoText('2026-12-15T13:05:00Z', { now: NOW }), 'kemarin sekitar jam 20');
  assert.equal(agoText('2026-12-15T13:05:00Z', { now: NOW, lang: 'en' }), 'yesterday around 8 pm');
  // 16 Des 06.00 WIB masih hari ini walau sudah > 4 jam.
  assert.equal(agoText('2026-12-15T23:00:00Z', { now: NOW }), 'sekitar 4 jam lalu');
  assert.equal(agoText('2026-12-13T03:00:00Z', { now: NOW }), '3 hari lalu');
});

test('waktu relatif: EN, input buruk, dan waktu di masa depan', () => {
  assert.equal(agoText(min(15), { now: NOW, lang: 'en' }), 'about 15 minutes ago');
  assert.equal(agoText(min(120), { now: NOW, lang: 'en' }), 'about 2 hours ago');
  assert.equal(agoText('', { now: NOW }), null);
  assert.equal(agoText('bukan tanggal', { now: NOW }), null);
  assert.equal(agoText(new Date(NOW + 60000).toISOString(), { now: NOW }), 'baru saja');
});

test('perkiraan cek berikutnya', () => {
  const ahead = (m) => new Date(NOW + m * 60000).toISOString();
  assert.equal(inText(ahead(1), { now: NOW }), 'sebentar lagi');
  assert.equal(inText(ahead(-3), { now: NOW }), 'sebentar lagi', 'jadwal yang sudah lewat tidak ditulis sebagai masa lalu');
  assert.equal(inText(ahead(5), { now: NOW }), 'sekitar 5 menit lagi');
  assert.equal(inText(ahead(29), { now: NOW }), 'sekitar 30 menit lagi');
  assert.equal(inText(ahead(29), { now: NOW, lang: 'en' }), 'in about 30 minutes');
  assert.equal(inText(ahead(130), { now: NOW }), 'sekitar 2 jam lagi');
  assert.equal(inText(null, { now: NOW }), null);
});
