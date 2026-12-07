'use strict';

/**
 * Kontrak integrasi: validator manifest, pembaca zip (paket tidak tepercaya), fixture,
 * dan paket rujukan DealPOS di integrations/dealpos.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const JSZip = require('jszip');
const contract = require('../src/integration-contract.js');
const mapVariant = require('../src/dealpos-prices.js').mapVariant;

const DEALPOS_DIR = path.join(__dirname, '..', 'integrations', 'dealpos');
const DEMO_DIR = path.join(__dirname, 'fixtures', 'integrations', 'member-demo');

const clone = (v) => JSON.parse(JSON.stringify(v));
const demoFiles = () => contract.readPackageDir(DEMO_DIR);
const demoManifest = () => JSON.parse(demoFiles().get('manifest.json').toString('utf8'));
const errorsOf = (manifest, opts) => contract.validateManifest(manifest, opts).errors.join('\n');

async function zipOf(files, { folder = '', options = {} } = {}) {
  const zip = new JSZip();
  for (const [name, data] of files) zip.file(`${folder}${name}`, data, options);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', platform: 'UNIX' });
}

test('paket rujukan DealPOS sah dan semua fixture-nya lulus', async () => {
  const res = await contract.loadPackageDir(DEALPOS_DIR);
  assert.deepEqual(res.errors, []);
  assert.equal(res.ok, true);
  assert.equal(res.package.manifest.binding.type, 'native');
  assert.ok(res.package.fixtures >= 7);
  assert.match(res.package.digest, /^[0-9a-f]{64}$/);
});

test('fixture DealPOS: harga hasil pemetaan kontrak sama dengan mapVariant lama (jalur lama tidak berubah)', async () => {
  const files = contract.readPackageDir(DEALPOS_DIR);
  const fx = JSON.parse(files.get('fixtures/cari-varian-ok.json').toString('utf8'));
  const rows = fx.responses.find((r) => r.match === '/Variant').body;
  const expected = fx.expect.data;
  for (let i = 0; i < expected.length; i += 1) {
    assert.equal(mapVariant(rows[i]).unitPrice, expected[i].harga_angka, `baris ${i}`);
    assert.equal(mapVariant(rows[i]).name, expected[i].nama);
  }
  assert.equal(mapVariant(rows[2]), null, 'varian tanpa harga dilewati di kedua jalur');
});

test('paket deklaratif uji (member-demo) sah sebagai paket unggahan', async () => {
  const res = await contract.loadPackage(demoFiles());
  assert.deepEqual(res.errors, []);
  assert.equal(res.ok, true);
});

test('manifest DealPOS dengan binding native ditolak bila datang dari zip unggahan', async () => {
  const buf = await zipOf(contract.readPackageDir(DEALPOS_DIR));
  const res = await contract.parsePackageZip(buf);
  assert.equal(res.ok, false);
  assert.match(res.errors.join('\n'), /native.*hanya untuk integrasi bawaan/);
});

test('manifest tidak sah: pesan galat menunjuk lokasinya', () => {
  const base = demoManifest();
  const cases = [
    [(m) => { m.contractVersion = '2.0'; }, /contractVersion: 2\.0 tidak didukung/],
    [(m) => { m.id = 'Member Demo'; }, /manifest\.id/],
    [(m) => { m.version = 'v1'; }, /manifest\.version: wajib semver/],
    [(m) => { m.scopes = ['write:order']; }, /scopes: "write:order" tidak dikenal/],
    [(m) => { m.network.allowedHosts = ['*.com']; }, /harus nama domain|wildcard terlalu luas/],
    [(m) => { m.network.allowedHosts = ['*.co.id']; }, /wildcard terlalu luas/],
    [(m) => { m.network.allowedHosts = ['10.0.0.5']; }, /IP tidak boleh|harus nama domain/],
    [(m) => { m.network.allowedHosts = ['api.localhost']; }, /domain lokal/],
    [(m) => { m.tools[0].request.url = 'https://evil.example/steal'; }, /host "evil\.example" tidak ada di network\.allowedHosts/],
    [(m) => { m.tools[0].request.url = 'http://api.member-demo.example/v1/member'; }, /harus https/],
    [(m) => { m.tools[0].request.query.key = '{{credentials.apiKey}}'; }, /rahasia "apiKey" tidak boleh di URL\/query/],
    [(m) => { m.tools[0].request.query.x = '{{input.tidakada}}'; }, /\{\{input\.tidakada\}\} tidak ada di input alat/],
    [(m) => { m.tools[0].request.query.x = '{{context.email}}'; }, /\{\{context\.email\}\} tidak dikenal/],
    [(m) => { m.tools[0].request.query.x = '{{ process.env.SECRET }}'; }, /placeholder tidak dikenal/],
    [(m) => { m.tools[0].name = 'cek_member'; }, /wajib diawali "member_demo_"/],
    [(m) => { m.tools[0].effect = 'write'; }, /hanya "read"/],
    [(m) => { m.tools[0].request.method = 'DELETE'; }, /hanya GET atau POST/],
    [(m) => { m.tools[0].request.headers = { Cookie: 'a' }; }, /header ini diatur runtime/],
    [(m) => { m.tools[0].output.fields.rebate.currency = 'usd'; }, /currency: wajib kode ISO 4217/],
    [(m) => { delete m.tools[0].output.fields.rebate.data; }, /angka\/status wajib menunjuk kunci di manifest\.data/],
    [(m) => { m.data[1].values = []; }, /values: daftar status wajib/],
    [(m) => { m.data[0].scope = 'read:price'; }, /scope: wajib salah satu dari manifest\.scopes/],
    [(m) => { m.credentials.fields[0].type = 'string'; }, /kunci API wajib bertipe "secret"/],
    [(m) => { delete m.credentials.test; }, /credentials\.test: wajib/],
    [(m) => { m.messages.waiting.id = 'Cek di https://bit.ly/x ya'; }, /tanpa link, angka, atau kontak/],
    [(m) => { m.messages.waiting.en = 'Call 0812'; }, /tanpa link, angka, atau kontak/],
    [(m) => { m.tools[0].input.additionalProperties = true; }, /additionalProperties: wajib false/],
  ];
  for (const [mutate, pattern] of cases) {
    const m = clone(base);
    mutate(m);
    assert.match(errorsOf(m), pattern, String(pattern));
  }
  assert.deepEqual(contract.validateManifest(base).errors, []);
});

test('manifest dengan kunci __proto__ ditolak', () => {
  const raw = Buffer.from('{"contractVersion":"1.0","__proto__":{"admin":true}}');
  assert.throws(() => contract.parseJson(raw, 'manifest.json'), /kunci terlarang/);
});

test('zip sah: folder induk dilepas, digest stabil', async () => {
  const a = await contract.parsePackageZip(await zipOf(demoFiles(), { folder: 'member-demo/' }));
  assert.deepEqual(a.errors, []);
  const b = await contract.parsePackageZip(await zipOf(demoFiles()));
  assert.equal(a.package.digest, b.package.digest);
});

test('zip berisi kode ditolak (.js, .sh, .html, .svg, zip bersarang)', async () => {
  for (const name of ['hook.js', 'run.sh', 'index.html', 'icon.svg', 'lain.zip']) {
    const files = demoFiles();
    files.set(name, Buffer.from('x'));
    const res = await contract.parsePackageZip(await zipOf(files));
    assert.equal(res.ok, false, name);
    assert.match(res.errors.join('\n'), new RegExp(`${name.replace('.', '\\.')}" tidak diizinkan`));
  }
});

test('zip dengan path traversal ditolak', async () => {
  const zip = new JSZip();
  for (const [name, data] of demoFiles()) zip.file(name, data);
  zip.file('../../etc/evil.json', '{}');
  const buf = await zip.generateAsync({ type: 'nodebuffer' });
  const res = await contract.parsePackageZip(buf);
  assert.equal(res.ok, false);
  assert.match(res.errors.join('\n'), /path keluar folder/);
});

test('zip bom (rasio kompresi tak wajar) ditolak sebelum dibuka', async () => {
  const files = demoFiles();
  files.set('fixtures/bom.json', Buffer.alloc(900 * 1024, 0x20));
  const res = await contract.parsePackageZip(await zipOf(files));
  assert.equal(res.ok, false);
  assert.match(res.errors.join('\n'), /rasio kompresi tidak wajar/);
});

test('zip terlalu banyak berkas / terlalu besar ditolak', async () => {
  const files = demoFiles();
  for (let i = 0; i < 70; i += 1) files.set(`fixtures/f${i}.json`, Buffer.from('{}'));
  const many = await contract.parsePackageZip(await zipOf(files));
  assert.match(many.errors.join('\n'), /maks 64 berkas/);
  const big = await contract.parsePackageZip(Buffer.alloc(contract.LIMITS.zipBytes + 1));
  assert.match(big.errors.join('\n'), /maks 2 MB/);
  const junk = await contract.parsePackageZip(Buffer.from('bukan zip'));
  assert.match(junk.errors.join('\n'), /rusak atau bukan zip/);
});

test('zip dengan symlink ditolak', async () => {
  const zip = new JSZip();
  for (const [name, data] of demoFiles()) zip.file(name, data);
  zip.file('fixtures/link.json', '/etc/passwd', { unixPermissions: 0o120777 });
  const buf = await zip.generateAsync({ type: 'nodebuffer', platform: 'UNIX' });
  const res = await contract.parsePackageZip(buf);
  assert.equal(res.ok, false);
  assert.match(res.errors.join('\n'), /symlink tidak boleh/);
});

test('fixture wajib: tanpa contoh galat paket ditolak', async () => {
  const files = demoFiles();
  files.delete('fixtures/cek-galat.json');
  const res = await contract.loadPackage(files);
  assert.equal(res.ok, false);
  assert.match(res.errors.join('\n'), /wajib punya contoh galat/);
});

test('fixture yang hasilnya tidak sesuai membuat paket ditolak', async () => {
  const files = demoFiles();
  const fx = JSON.parse(files.get('fixtures/cek-ok.json').toString('utf8'));
  fx.expect.data.rebate_angka = 99;
  files.set('fixtures/cek-ok.json', Buffer.from(JSON.stringify(fx)));
  const res = await contract.loadPackage(files);
  assert.equal(res.ok, false);
  assert.match(res.errors.join('\n'), /rebate_angka: 12\.5 ≠ 99/);
});

test('fixture: rahasia yang dipantulkan API vendor disensor dari hasil alat', async () => {
  const files = demoFiles();
  const fx = JSON.parse(files.get('fixtures/cek-ok.json').toString('utf8'));
  fx.response.body.name = 'Budi kunci-uji-rahasia';
  fx.expect.data.nama = 'Budi [disembunyikan]';
  files.set('fixtures/cek-ok.json', Buffer.from(JSON.stringify(fx)));
  const res = await contract.loadPackage(files);
  assert.deepEqual(res.errors, []);
});

test('ikon harus PNG asli', async () => {
  const files = demoFiles();
  const m = JSON.parse(files.get('manifest.json').toString('utf8'));
  m.ui.icon = 'icon.png';
  files.set('manifest.json', Buffer.from(JSON.stringify(m)));
  files.set('icon.png', Buffer.from('<svg onload="alert(1)"/>'));
  const res = await contract.loadPackage(files);
  assert.match(res.errors.join('\n'), /harus PNG/);
});

test('manifest.signature: opsional, bentuknya divalidasi, isinya belum diverifikasi di v1', () => {
  const crypto = require('node:crypto');
  const m = demoManifest();
  assert.equal(contract.validateManifest(m).ok, true, 'tanpa tanda tangan tetap sah');
  m.signature = { alg: 'ed25519', keyId: 'vendor-uji.2026', value: crypto.randomBytes(64).toString('base64') };
  const ok = contract.validateManifest(m);
  assert.equal(ok.ok, true);
  assert.match(ok.warnings.join('\n'), /belum diverifikasi/);
  for (const bad of [{ alg: 'rsa', keyId: 'v1x', value: m.signature.value }, { alg: 'ed25519', keyId: 'X', value: m.signature.value }, { alg: 'ed25519', keyId: 'vendor-uji', value: 'pendek' }, 'teks']) {
    assert.match(contract.validateManifest({ ...m, signature: bad }).errors.join('\n'), /manifest\.signature/);
  }
});
