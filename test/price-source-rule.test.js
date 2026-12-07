'use strict';

/**
 * Aturan sumber harga (Hanny, 7 Des 2026): harga hanya dari Topik playbook atau data integrasi.
 * Unit murni src/price-source.js + pemisahan General/Topik di database (Postgres) + migrasi 123.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const priceGuard = require('../src/price-guard.js');
const { PRICE_SOURCE_GUIDE, normalizePlaybookParts, strictPriceSource } = require('../src/price-source.js');
const Database = require('../src/database.js');

const DB_URL = process.env.DATABASE_URL;
const skip = !DB_URL && 'DATABASE_URL tidak diset';
const MIGRATION = path.join(__dirname, '..', 'db', 'migrations', '123_neutralize_allow_playbook_prices.sql');

test('normalizePlaybookParts: string lama = Umum saja; objek dipakai apa adanya; kosong aman', () => {
  assert.deepEqual(normalizePlaybookParts('teks'), { text: 'teks', topicText: '' });
  assert.deepEqual(normalizePlaybookParts({ text: 'a', topicText: 'b' }), { text: 'a', topicText: 'b' });
  assert.deepEqual(normalizePlaybookParts(null), { text: '', topicText: '' });
  assert.deepEqual(normalizePlaybookParts({}), { text: '', topicText: '' });
});

test('strictPriceSource: harga Umum tidak ikut, harga Topik dan DealPOS ikut', () => {
  const general = '## PLAYBOOK YANG DITULIS PEMILIK BISNIS INI\nPaket Basic Rp 150.000.';
  const topic = '## PLAYBOOK TOPIK: Kursus\nKursus Rp 250.000.';
  const dealpos = '## DAFTAR HARGA (DealPOS)\n- MU 480: Rp 313.000 / sak';
  // Bagian tulisan manusia (Umum) sudah disaring pemanggil; yang diteruskan hanya data terstruktur.
  const source = strictPriceSource({ parts: [dealpos], topicText: topic, rulesText: 'aturan' });
  assert.ok(!source.includes(general));
  const reply = 'Basic Rp 150.000, kursus Rp 250.000, MU 480 Rp 313.000.';
  const invented = priceGuard.findInventedPrices(reply, source).map((x) => x.amount ?? x);
  const flat = JSON.stringify(invented);
  assert.match(flat, /150000|150\.000/, 'harga yang hanya ada di Umum dianggap tanpa sumber');
  assert.doesNotMatch(flat, /250000|250\.000/, 'harga Topik sah');
  assert.doesNotMatch(flat, /313000|313\.000/, 'harga DealPOS sah');
});

test('strictPriceSource tanpa Topik: hanya data terstruktur + aturan', () => {
  assert.equal(strictPriceSource({ parts: ['katalog', '', null], topicText: '', rulesText: 'aturan' }), 'katalog\n\naturan');
});

test('baris panduan: menyebut Topik dan data integrasi, larang angka tanpa sumber', () => {
  assert.match(PRICE_SOURCE_GUIDE, /Topik produk\/service/);
  assert.match(PRICE_SOURCE_GUIDE, /integrasi/);
  assert.match(PRICE_SOURCE_GUIDE, /jangan sebut angka/);
});

test('migrasi 123: tanpa filter per company, tidak men-drop kolom', () => {
  const sql = fs.readFileSync(MIGRATION, 'utf8');
  const code = sql.split('\n').filter((line) => !line.trim().startsWith('--')).join('\n');
  assert.doesNotMatch(code, /slug/i);
  assert.doesNotMatch(code, /\bWHERE\s+(?:id|company_id)\b/i);
  assert.doesNotMatch(code, /DROP\s+COLUMN/i);
});

async function withCompany(t, fn) {
  const db = new Database({ connectionString: DB_URL, logger: { info() {}, warn() {} } });
  await db.connect();
  const { rows } = await db.pool.query(
    'INSERT INTO companies (name, slug) VALUES ($1, $2) RETURNING id',
    ['Uji harga topik', `uji-harga-topik-${Date.now()}`],
  );
  const companyId = rows[0].id;
  t.after(async () => {
    await db.pool.query('DELETE FROM companies WHERE id = $1', [companyId]);
    await db.close();
  });
  await fn(db, companyId);
}

test('getPlaybookContextParts memisahkan Umum dan Topik; getPlaybookContext tetap teks yang sama', { skip }, async (t) => {
  await withCompany(t, async (db, companyId) => {
    const kursus = await db.createPlaybookProduct({ name: 'Kursus' }, null, companyId);
    const lain = await db.createPlaybookProduct({ name: 'Mentoring' }, null, companyId);
    await db.savePlaybookDoc({ kind: 'qna', contentMd: 'Umum: paket Rp 150.000' }, null, companyId);
    await db.savePlaybookDoc({ kind: 'qna', contentMd: 'Kursus Rp 250.000', productId: kursus.id }, null, companyId);
    await db.savePlaybookDoc({ kind: 'qna', contentMd: 'Mentoring Rp 900.000', productId: lain.id }, null, companyId);

    const parts = await db.getPlaybookContextParts(companyId, { productId: kursus.id });
    assert.match(parts.text, /Umum: paket Rp 150\.000/);
    assert.match(parts.text, /Kursus Rp 250\.000/);
    assert.match(parts.topicText, /^## PLAYBOOK TOPIK: Kursus/);
    assert.match(parts.topicText, /Kursus Rp 250\.000/);
    assert.doesNotMatch(parts.topicText, /150\.000/, 'teks Umum tidak masuk teks Topik');
    assert.doesNotMatch(parts.topicText, /Mentoring Rp/, 'topik lain tidak masuk');
    assert.ok(parts.text.includes(parts.topicText));
    assert.equal(await db.getPlaybookContext(companyId, { productId: kursus.id }), parts.text);

    const noTopic = await db.getPlaybookContextParts(companyId, {});
    assert.equal(noTopic.topicText, '');
    assert.match(noTopic.text, /Umum: paket/);

    const all = await db.getPlaybookContextParts(companyId, { allProducts: true });
    assert.match(all.topicText, /Kursus Rp 250\.000/);
    assert.match(all.topicText, /Mentoring Rp 900\.000/);
  });
});

test('migrasi 123 di Postgres: semua company dinetralkan, getCompanyConfig tak lagi membawa allowPlaybookPrices', { skip }, async (t) => {
  await withCompany(t, async (db, companyId) => {
    await db.pool.query('UPDATE companies SET allow_playbook_prices = true WHERE id = $1', [companyId]);
    await db.pool.query(fs.readFileSync(MIGRATION, 'utf8'));
    const { rows } = await db.pool.query('SELECT allow_playbook_prices AS v FROM companies WHERE id = $1', [companyId]);
    assert.equal(rows[0].v, false);
    const { rows: on } = await db.pool.query('SELECT COUNT(*)::int AS n FROM companies WHERE allow_playbook_prices');
    assert.equal(on[0].n, 0);
    const applied = await db.pool.query('SELECT 1 FROM schema_migrations WHERE name = $1', ['123_neutralize_allow_playbook_prices.sql']);
    assert.equal(applied.rowCount, 1, 'migrasi 123 tercatat oleh runner');
    const cfg = await db.getCompanyConfig(companyId);
    assert.ok(!('allowPlaybookPrices' in cfg));
  });
});
