'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const deflection = require('../src/deflection-guard');

test('detect: menunda atau menyerahkan ke tim', () => {
  assert.equal(deflection.detect('Baik kak, saya tanyakan ke tim dulu ya').deflect, true);
  assert.equal(deflection.detect('Segera kami get back ke kakak ya, ini sedang kami pastikan dulu ke tim terkait.').deflect, true);
  assert.equal(deflection.detect("I'll check with our team and get back to you").deflect, true);
  assert.equal(deflection.detect('Pesanan kakak akan diteruskan ke admin ya.').deflect, true);
  assert.equal(deflection.detect('Nanti tim kami hubungi kakak ya.').deflect, true);
  assert.match(deflection.detect('Halo kak. Saya tanyakan ke tim dulu ya').sentence, /tanyakan ke tim/);
});

test('detect: bukan deflection', () => {
  assert.equal(deflection.detect('Boleh saya tanyakan ukurannya kak?').deflect, false);
  assert.equal(deflection.detect('Harga MU 480 Rp 313.000 per sak ya kak').deflect, false);
  assert.equal(deflection.detect('').deflect, false);
  assert.equal(deflection.detect(null).deflect, false);
});

test('isGeneralQuestion: pengetahuan umum tanpa topik niaga', () => {
  assert.equal(deflection.isGeneralQuestion('cat tembok luar sama dalam bedanya apa?'), true);
  assert.equal(deflection.isGeneralQuestion('beda semen PCC dan OPC apa?'), true);
  assert.equal(deflection.isGeneralQuestion('what is the difference between PCC and OPC'), true);
  assert.equal(deflection.isGeneralQuestion('cat tembok luar harganya berapa?'), false);
  assert.equal(deflection.isGeneralQuestion('bisa garansi berapa lama?'), false, 'kebijakan');
  assert.equal(deflection.isGeneralQuestion('ok kak'), false);
});

test('COMMERCIAL_TOPICS memuat kebijakan', () => {
  assert.ok(deflection.COMMERCIAL_TOPICS.includes('kebijakan'));
  assert.ok(deflection.COMMERCIAL_TOPICS.includes('harga'));
});
