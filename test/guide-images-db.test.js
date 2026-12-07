'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('../src/database.js');

const DB_URL = process.env.DATABASE_URL;
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16, 7)]);

/** SQL gambar panduan (migrasi 125) di Postgres asli: simpan, isolasi company, saklar aktif, hapus. */
test('gambar panduan di Postgres', { skip: !DB_URL && 'DATABASE_URL tidak diset' }, async (t) => {
  const db = new Database({ connectionString: DB_URL });
  await db.connect();
  const [mine, other] = (await db.pool.query('SELECT id FROM companies ORDER BY created_at LIMIT 2')).rows.map((r) => r.id);
  const tag = `uji-gambar-${Date.now()}`;
  t.after(async () => {
    await db.pool.query('DELETE FROM guide_images WHERE title LIKE $1', [`${tag}%`]);
    await db.close();
  });

  const before = await db.countGuideImages(mine);
  const image = await db.createGuideImage(mine, { title: `${tag} akun`, whenToUse: 'cari nomor akun', caption: 'menu Akun', mimeType: 'image/png', data: PNG, isActive: true, createdBy: null });
  assert.ok(image.id);
  assert.equal(image.sizeBytes, PNG.length);
  assert.equal(image.data, undefined, 'isi gambar tidak ikut di daftar');
  assert.equal(await db.countGuideImages(mine), before + 1);

  const full = await db.getGuideImage(mine, image.id, { withData: true });
  assert.ok(Buffer.from(full.data).equals(PNG));
  assert.equal((await db.getGuideImage(mine, image.id)).data, undefined);

  if (other && other !== mine) {
    assert.equal(await db.getGuideImage(other, image.id), null, 'company lain tidak bisa membaca');
    assert.equal(await db.updateGuideImage(other, image.id, { isActive: false }), null);
    assert.equal(await db.deleteGuideImage(other, image.id), false);
  }

  const off = await db.updateGuideImage(mine, image.id, { isActive: false, caption: 'baru' });
  assert.equal(off.isActive, false);
  assert.equal(off.caption, 'baru');
  assert.equal((await db.listGuideImages(mine, { activeOnly: true })).some((x) => x.id === image.id), false);
  assert.equal((await db.listGuideImages(mine)).some((x) => x.id === image.id), true);

  assert.equal(await db.deleteGuideImage(mine, image.id), true);
  assert.equal(await db.getGuideImage(mine, image.id), null);
});
