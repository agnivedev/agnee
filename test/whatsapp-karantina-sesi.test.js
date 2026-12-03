'use strict';

// 3 Des 2026: sesi login XL Bull Babe (dan Citilux) dipindahkan ke folder
// "-stale-" tiap nomor berstatus error lalu dialog dibuka, padahal errornya
// hanya Chromium kehabisan CPU/RAM. Nomor lalu minta scan QR ulang.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { WhatsappManager, isTransientRuntimeError, MAX_KEPT_SESSION_RETRIES } = require('../src/whatsapp-manager.js');

const silentLog = { info() {}, warn() {}, error() {}, debug() {} };

function withProfile(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-karantina-'));
  fs.mkdirSync(path.join(dir, 'session-agnee-x', 'Default'), { recursive: true });
  try { return fn(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('galat dari server sesak dikenali sebagai sementara', () => {
  for (const msg of [
    'Page crashed!',
    'Browser WhatsApp berhenti: Page crashed!',
    'auth timeout',
    'Timed out after 30000 ms while waiting for the WS endpoint URL to appear in stdout!',
    'Waiting failed: 120000ms exceeded',
    'WhatsApp tidak selesai tersambung dalam 5 menit. Coba hubungkan ulang.',
    'Runtime.callFunctionOn timed out.',
  ]) assert.equal(isTransientRuntimeError(msg), true, msg);
  for (const msg of [null, '', 'Session logged out', 'Profile is corrupt']) {
    assert.equal(isTransientRuntimeError(msg), false, String(msg));
  }
});

test('error sementara: profil sesi TIDAK dipindahkan', () => withProfile((dir) => {
  const m = new WhatsappManager();
  const res = m.quarantineIfCorrupt('xl', dir, 'agnee-x', 'Page crashed!', silentLog);
  assert.equal(res, null);
  assert.ok(fs.existsSync(path.join(dir, 'session-agnee-x')), 'profil harus tetap di tempat');
  assert.equal(fs.readdirSync(dir).length, 1);
}));

test('gagal sementara beruntun melewati batas: profil dianggap korup dan dipindah', () => withProfile((dir) => {
  const m = new WhatsappManager();
  for (let i = 0; i < MAX_KEPT_SESSION_RETRIES; i += 1) {
    assert.equal(m.quarantineIfCorrupt('xl', dir, 'agnee-x', 'auth timeout', silentLog), null);
  }
  const backup = m.quarantineIfCorrupt('xl', dir, 'agnee-x', 'auth timeout', silentLog);
  assert.match(backup, /^session-agnee-x-stale-/);
  assert.ok(!fs.existsSync(path.join(dir, 'session-agnee-x')));
  assert.equal(m._getEntry('xl').state.keptSessionRetries, 0, 'penghitung direset setelah karantina');
}));

test('galat bukan resource (atau kosong): perilaku lama, profil dipindah', () => withProfile((dir) => {
  const m = new WhatsappManager();
  assert.match(m.quarantineIfCorrupt('xl', dir, 'agnee-x', null, silentLog), /stale/);
}));
