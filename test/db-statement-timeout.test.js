'use strict';

// Query yang macet tidak boleh menahan koneksi pool selamanya (audit 4 Des 2026).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('../src/database.js');

const DB_URL = process.env.DATABASE_URL;
const skip = !DB_URL && 'DATABASE_URL tidak diset';

test('pool memakai statement_timeout 60 dtk bawaan', { skip }, async (t) => {
  const db = new Database({ connectionString: DB_URL, logger: { info() {}, warn() {} } });
  await db.connect();
  t.after(() => db.close());
  const { rows } = await db.pool.query('SHOW statement_timeout');
  assert.equal(rows[0].statement_timeout, '1min');
});

test('query melewati batas dibatalkan, koneksi kembali ke pool', { skip }, async (t) => {
  const before = process.env.DATABASE_STATEMENT_TIMEOUT_MS;
  process.env.DATABASE_STATEMENT_TIMEOUT_MS = '200';
  const db = new Database({ connectionString: DB_URL, logger: { info() {}, warn() {} } });
  if (before === undefined) delete process.env.DATABASE_STATEMENT_TIMEOUT_MS; else process.env.DATABASE_STATEMENT_TIMEOUT_MS = before;
  await db.connect(); // migrasi tetap jalan: koneksinya melepas batas
  t.after(() => db.close());
  await assert.rejects(db.pool.query('SELECT pg_sleep(2)'), /statement timeout/);
  const { rows } = await db.pool.query('SELECT 1 AS ok');
  assert.equal(rows[0].ok, 1);
});
