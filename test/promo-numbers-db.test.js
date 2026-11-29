'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('../src/database.js');

const DB_URL = process.env.DATABASE_URL;

/**
 * Postgres asli: kolom JSONB promo_numbers, updatePlatformCompany (cast ::jsonb),
 * pembacaan detail konsol, dan pencarian publik menurut slug (tanpa membedakan
 * huruf besar/kecil, hanya company aktif).
 */
test('promo_numbers: simpan, baca di detail konsol, cari menurut slug',
  { skip: !DB_URL && 'DATABASE_URL tidak diset' }, async (t) => {
    const db = new Database({ connectionString: DB_URL, logger: { info() {}, warn() {} } });
    await db.connect();
    const slug = `promo-${Date.now()}`;
    const { rows } = await db.pool.query(
      "INSERT INTO companies (slug, name, plan) VALUES ($1, $1, 'company') RETURNING id", [slug],
    );
    const id = rows[0].id;
    t.after(async () => {
      await db.pool.query('DELETE FROM companies WHERE id = $1', [id]);
      await db.close();
    });

    // Bawaan: objek kosong, bukan null.
    assert.deepEqual((await db.getPlatformCompany(id)).company.promoNumbers, {});
    assert.deepEqual((await db.getPromoNumbersBySlug(slug)).promoNumbers, {});

    const value = {
      id: [{ number: '6287780728233', label: 'XL' }, { number: '639558224733', label: 'Rosa' }],
      default: [{ number: '639558224733', label: '' }],
    };
    const detail = await db.updatePlatformCompany(id, { promoNumbers: value });
    assert.deepEqual(detail.company.promoNumbers, value);          // urutan array terjaga
    assert.deepEqual((await db.getPromoNumbersBySlug(slug.toUpperCase())).promoNumbers, value);

    // Patch kolom lain tidak menyentuh nomor promosi.
    await db.updatePlatformCompany(id, { maxWhatsapp: 3 });
    assert.deepEqual((await db.getPlatformCompany(id)).company.promoNumbers, value);

    // Mengosongkan = {}.
    await db.updatePlatformCompany(id, { promoNumbers: {} });
    assert.deepEqual((await db.getPlatformCompany(id)).company.promoNumbers, {});

    // Company tidak aktif tidak dilayani endpoint publik; slug asing = null.
    await db.pool.query("UPDATE companies SET status = 'suspended' WHERE id = $1", [id]);
    assert.equal(await db.getPromoNumbersBySlug(slug), null);
    assert.equal(await db.getPromoNumbersBySlug('tidak-ada-slug-ini'), null);
  });
