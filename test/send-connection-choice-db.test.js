'use strict';

// Pemilik chat yang belum menempel: nomor yang terakhir menerima pesannya.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('../src/database.js');

const DB_URL = process.env.DATABASE_URL;
const skip = !DB_URL && 'DATABASE_URL tidak diset';

test('lastInboundConnectionId: pesan masuk terakhir, whatsapp_web saja, per company', { skip }, async (t) => {
  const db = new Database({ connectionString: DB_URL, logger: { info() {}, warn() {} } });
  await db.connect();
  const stamp = Date.now();
  const ids = [];
  for (const label of ['a', 'b']) {
    const { rows } = await db.pool.query('INSERT INTO companies (name, slug) VALUES ($1, $2) RETURNING id', [`Uji kirim ${label}`, `uji-kirim-${label}-${stamp}`]);
    ids.push(rows[0].id);
  }
  t.after(async () => { await db.pool.query('DELETE FROM companies WHERE id = ANY($1)', [ids]); await db.close(); });
  const [a, b] = ids;
  const conn = async (company, key) => (await db.pool.query(
    'INSERT INTO whatsapp_connections (company_id, connection_key, client_id) VALUES ($1, $2, $3) RETURNING id',
    [company, key, `c-${key}-${company}`],
  )).rows[0].id;
  const utama = await conn(a, 'whatsapp-main');
  const kedua = await conn(a, 'whatsapp-2');
  const chat = '6281@c.us';
  const masuk = (company, connectionId, provider, ts, id) => db.recordInboundMessage(company, {
    chatId: chat, connectionId, provider, waMessageId: id, body: 'halo', messageType: 'text', timestamp: ts,
  });

  assert.equal(await db.lastInboundConnectionId(a, chat), null);
  await masuk(a, utama, 'whatsapp_web', 100, `m1-${stamp}`);
  await masuk(a, kedua, 'whatsapp_web', 200, `m2-${stamp}`);
  await masuk(a, null, 'whatsapp_web', 300, `m3-${stamp}`);
  assert.equal(await db.lastInboundConnectionId(a, chat), kedua, 'yang terbaru dengan nomor diketahui');
  await masuk(a, utama, 'cloud_api', 400, `m4-${stamp}`);
  assert.equal(await db.lastInboundConnectionId(a, chat), kedua, 'Cloud API diabaikan');
  assert.equal(await db.lastInboundConnectionId(b, chat), null, 'company lain tidak melihatnya');
});
