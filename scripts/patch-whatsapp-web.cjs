#!/usr/bin/env node
// Pasang patches/whatsapp-web.js/Client.js ke node_modules (dipanggil postinstall).
//
// Sejak ~23 Nov 2026 WhatsApp Web mengarahkan profil yang belum login ke
// halaman /login/. Di sana modul WAWebSocketModel tidak ada dan require() yang
// terlalu dini melempar "unresolved dependencies", sehingga whatsapp-web.js
// 1.34.8 menunggu selamanya, event 'qr' tidak pernah keluar, dan setiap pairing
// baru gagal "Waiting failed". Upstream: issue wwebjs/whatsapp-web.js#201988,
// perbaikan 38eb45b (belum dirilis ke npm). Diff lengkap: Client.js.diff.
//
// Hanya menimpa bila file terpasang persis 1.34.8 asli (checksum cocok). Versi
// lain gagal keras supaya upgrade library tidak diam-diam kehilangan atau
// merusak patch: cek apakah rilis baru sudah memuat perbaikannya, lalu hapus
// patch ini atau perbarui.
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const VERSION = '1.34.8';
const ORIGINAL_SHA256 = '38555755f0ca880acb7d0bcbeb85917e75c557d965513481259ddc2a8caeeed1';

const root = path.resolve(__dirname, '..');
const pkgDir = path.join(root, 'node_modules', 'whatsapp-web.js');
const target = path.join(pkgDir, 'src', 'Client.js');
const source = path.join(root, 'patches', 'whatsapp-web.js', 'Client.js');

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

if (!fs.existsSync(target)) {
  console.log('[patch-whatsapp-web] whatsapp-web.js tidak terpasang, lewati.');
  process.exit(0);
}

const { version } = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
const current = sha256(target);
const patched = sha256(source);

if (current === patched) {
  console.log('[patch-whatsapp-web] sudah terpasang.');
  process.exit(0);
}

if (version !== VERSION || current !== ORIGINAL_SHA256) {
  console.error(
    `[patch-whatsapp-web] whatsapp-web.js ${version} (sha256 ${current.slice(0, 12)}) bukan ${VERSION} asli. ` +
      'Patch login /login/ tidak dipasang. Periksa apakah versi ini sudah memperbaiki pairing ' +
      '(wwebjs/whatsapp-web.js#201988), lalu hapus atau perbarui patches/whatsapp-web.js.',
  );
  process.exit(1);
}

fs.copyFileSync(source, target);
console.log(`[patch-whatsapp-web] Client.js ${VERSION} dipatch untuk halaman /login/ WhatsApp Web.`);
