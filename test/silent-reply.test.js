'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { isSilentReply, SILENT_MARKER } = require('../src/silent-reply.js');

test('penanda diam dikenali, termasuk bentuk lama yang bocor', () => {
  assert.equal(SILENT_MARKER, '[DIAM]');
  assert.ok(isSilentReply('[DIAM]'));
  assert.ok(isSilentReply('  [diam] pesan pribadi'));
  assert.ok(isSilentReply('[Tidak dibalas. Pesan ini bersifat personal dan di luar cakupan playbook aktif. Diteruskan ke pemilik nomor.]'));
});

test('balasan biasa tidak dianggap diam', () => {
  assert.ok(!isSilentReply('Saya akan membayar, mohon pembayarannya diatur.'));
  assert.ok(!isSilentReply('Diam di rumah ya'));
  assert.ok(!isSilentReply(''));
  assert.ok(!isSilentReply(null));
});
