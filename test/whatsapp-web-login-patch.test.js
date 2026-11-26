'use strict';

// Patch pairing /login/ harus benar-benar terpasang di node_modules: tanpa itu
// setiap pairing nomor baru gagal "Waiting failed" (lihat scripts/patch-whatsapp-web.cjs).

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

test('whatsapp-web.js Client.js terpasang dengan patch halaman /login/', () => {
  const installed = path.join(root, 'node_modules', 'whatsapp-web.js', 'src', 'Client.js');
  const patch = path.join(root, 'patches', 'whatsapp-web.js', 'Client.js');
  assert.equal(sha256(installed), sha256(patch));
});

test('pengecekan auth tahan modul yang belum siap dan memakai BackendEventBus di /login/', () => {
  const src = fs.readFileSync(path.join(root, 'patches', 'whatsapp-web.js', 'Client.js'), 'utf8');
  const start = src.indexOf('const needAuthHandle = await this.pupPage.waitForFunction(');
  const block = src.slice(start, src.indexOf('{ timeout: authTimeout }', start));
  assert.match(block, /try \{/);
  assert.match(block, /pathname\.startsWith\('\/login'\)/);
  assert.match(block, /WAWebBackendEventBus/);
});
