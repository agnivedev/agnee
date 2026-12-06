'use strict';

// Chat tersimpan untuk nomor yang tidak tersambung, di Postgres sungguhan.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('../src/database.js');

const DB_URL = process.env.DATABASE_URL;

test('listStoredChats dan storedChatMessages per nomor', { skip: !DB_URL && 'DATABASE_URL tidak diset' }, async (t) => {
  const db = new Database({ connectionString: DB_URL, logger: { info() {}, warn() {} } });
  await db.connect();
  const q = (sql, params) => db.pool.query(sql, params);
  const stamp = Date.now();
  const { rows: [co] } = await q("INSERT INTO companies (slug, name) VALUES ($1, 'Toko Simpan') RETURNING id", [`simpan-${stamp}`]);
  const { rows: [other] } = await q("INSERT INTO companies (slug, name) VALUES ($1, 'Lain') RETURNING id", [`simpan2-${stamp}`]);
  t.after(async () => {
    await q('DELETE FROM companies WHERE id = ANY($1::uuid[])', [[co.id, other.id]]);
    await db.pool.end();
  });
  const conn = async (company, key) => (await q(
    'INSERT INTO whatsapp_connections (company_id, connection_key, client_id) VALUES ($1, $2, $3) RETURNING id',
    [company, key, `c-${key}-${company}`],
  )).rows[0].id;
  const utama = await conn(co.id, 'whatsapp-main');
  const xl = await conn(co.id, 'whatsapp-2');
  const asing = await conn(other.id, 'whatsapp-main');
  const masuk = (company, chatId, connectionId, body, ts) => db.recordInboundMessage(company, {
    chatId, connectionId, provider: 'whatsapp_web', body, messageType: 'chat', timestamp: ts,
  });

  await masuk(co.id, 'a@c.us', xl, 'halo kak', 100);
  await masuk(co.id, 'a@c.us', xl, 'masih ada?', 200);
  await masuk(co.id, 'b@c.us', utama, 'nomor utama', 300);
  // Chat yang masuk lewat nomor utama tapi menempel ke XL: ikut XL.
  await masuk(co.id, 'c@c.us', utama, 'pindah nomor', 150);
  await q('INSERT INTO whatsapp_chat_numbers (company_id, chat_id, connection_id) VALUES ($1, $2, $3)', [co.id, 'c@c.us', xl]);
  await masuk(co.id, 'grup@g.us', xl, 'grup', 400);
  await masuk(other.id, 'a@c.us', asing, 'company lain', 500);

  const chats = await db.listStoredChats(co.id, [xl]);
  assert.deepEqual(chats.map((c) => [c.id, c.preview, c.timestamp, c.connectionId]), [
    ['a@c.us', 'masih ada?', 200, xl],
    ['c@c.us', 'pindah nomor', 150, xl],
  ]);
  assert.ok(chats.every((c) => c.stored && c.unreadCount === 0));
  assert.deepEqual(await db.listStoredChats(co.id, []), []);

  await q("INSERT INTO outbound_replies (company_id, chat_id, message_id, author, body) VALUES ($1, 'a@c.us', 'm1', 'ai', 'ada kak')", [co.id]);
  await q("UPDATE outbound_replies SET created_at = to_timestamp(250) WHERE company_id = $1 AND message_id = 'm1'", [co.id]);
  await q("INSERT INTO phone_replies (company_id, chat_id, message_id, body, created_at) VALUES ($1, 'a@c.us', 'p1', 'dari HP', to_timestamp(300))", [co.id]);

  const all = await db.storedChatMessages(co.id, 'a@c.us', 30);
  assert.equal(all.hasMore, false);
  assert.deepEqual(all.messages.map((m) => [m.body, m.fromMe, m.authorKind ?? null]), [
    ['halo kak', false, null],
    ['masih ada?', false, null],
    ['ada kak', true, 'ai'],
    ['dari HP', true, 'human'],
  ]);
  const last2 = await db.storedChatMessages(co.id, 'a@c.us', 2);
  assert.equal(last2.hasMore, true);
  assert.deepEqual(last2.messages.map((m) => m.body), ['ada kak', 'dari HP']);
  assert.ok(!(await db.storedChatMessages(co.id, 'a@c.us', 30)).messages.some((m) => m.body === 'company lain'));
});
