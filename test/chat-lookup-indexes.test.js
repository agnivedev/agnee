'use strict';

// Migrasi 117: bacaan riwayat per chat memakai indeks, bukan seq scan semua
// balasan keluar company (audit 4 Des 2026).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('../src/database.js');

const DB_URL = process.env.DATABASE_URL;
const skip = !DB_URL && 'DATABASE_URL tidak diset';

test('indeks per chat ada dan dipakai untuk riwayat satu chat', { skip }, async (t) => {
  const db = new Database({ connectionString: DB_URL, logger: { info() {}, warn() {} } });
  await db.connect();
  t.after(() => db.close());
  const { rows: idx } = await db.pool.query(`SELECT indexname FROM pg_indexes
    WHERE indexname IN ('outbound_replies_chat_idx', 'inbound_messages_created_idx') ORDER BY 1`);
  assert.deepEqual(idx.map((r) => r.indexname), ['inbound_messages_created_idx', 'outbound_replies_chat_idx']);

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL enable_seqscan = off');
    const plan = (await client.query(`EXPLAIN SELECT body FROM outbound_replies
      WHERE company_id = gen_random_uuid() AND chat_id = '62811@c.us' ORDER BY created_at DESC LIMIT 150`)).rows
      .map((r) => r['QUERY PLAN']).join('\n');
    assert.match(plan, /outbound_replies_chat_idx/);
  } finally {
    await client.query('ROLLBACK').catch(() => {});
    client.release();
  }
});
