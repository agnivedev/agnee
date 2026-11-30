'use strict';

/** Reply-only di Postgres sungguhan: definisi "pernah chat", @lid vs @c.us, jejak blokir. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('../src/database.js');

const DB_URL = process.env.DATABASE_URL;
const skip = !DB_URL && 'DATABASE_URL tidak diset';

async function withCompanies(t, fn) {
  const db = new Database({ connectionString: DB_URL, logger: { info() {}, warn() {} } });
  await db.connect();
  const tag = Date.now();
  const mk = async (n) => (await db.pool.query('INSERT INTO companies (name, slug) VALUES ($1, $2) RETURNING id', [`Uji RO ${n}`, `uji-ro-${n}-${tag}`])).rows[0].id;
  const a = await mk('a'); const b = await mk('b');
  t.after(async () => { await db.pool.query('DELETE FROM companies WHERE id = ANY($1)', [[a, b]]); await db.close(); });
  return fn(db, a, b);
}
const inbound = (db, c, chatId, over = {}) => db.recordInboundMessage(c, {
  chatId, provider: 'whatsapp_web', waMessageId: `m-${Math.random()}`, body: 'halo', messageType: 'chat', timestamp: 1, ...over,
});

test('bawaan MATI untuk company baru; PATCH platform menyalakannya', { skip }, (t) => withCompanies(t, async (db, a, b) => {
  assert.equal(await db.getReplyOnly(a), false);
  await db.updatePlatformCompany(a, { replyOnly: true });
  assert.equal(await db.getReplyOnly(a), true);
  assert.equal(await db.getReplyOnly(b), false);
}));

test('pernah chat = ada pesan masuk; belum = false; company lain tak ikut', { skip }, (t) => withCompanies(t, async (db, a, b) => {
  assert.equal(await db.hasContactChatted(a, '6281@c.us'), false);
  await inbound(db, a, '6281@c.us');
  assert.equal(await db.hasContactChatted(a, '6281@c.us'), true);
  assert.equal(await db.hasContactChatted(b, '6281@c.us'), false);
  assert.equal(await db.hasContactChatted(a, '6282@c.us'), false);
}));

test('pesan sistem WhatsApp dan grup tidak dihitung', { skip }, (t) => withCompanies(t, async (db, a) => {
  await inbound(db, a, '6283@c.us', { messageType: 'e2e_notification' });
  await inbound(db, a, '6283@c.us', { messageType: 'notification_template' });
  assert.equal(await db.hasContactChatted(a, '6283@c.us'), false);
  await inbound(db, a, '120363@g.us');
  assert.equal(await db.hasContactChatted(a, '120363@g.us'), false);
}));

test('@lid dan @c.us satu orang: digabung lewat lid_phone_map, dua arah', { skip }, (t) => withCompanies(t, async (db, a) => {
  await inbound(db, a, '9988776655@lid');
  // belum dipetakan: nomor biasa belum dikenal
  assert.equal(await db.hasContactChatted(a, '6285@c.us'), false);
  await db.savePhoneForLid(a, '9988776655@lid', '6285');
  assert.equal(await db.hasContactChatted(a, '6285@c.us'), true);   // c.us -> lid
  await inbound(db, a, '6286@c.us');
  await db.savePhoneForLid(a, '5544332211@lid', '6286');
  assert.equal(await db.hasContactChatted(a, '5544332211@lid'), true); // lid -> c.us
  // lid kedua dari orang yang sama
  await db.savePhoneForLid(a, '1122334455@lid', '6285');
  assert.equal(await db.hasContactChatted(a, '1122334455@lid'), true);
  // orang lain tidak ikut
  await db.savePhoneForLid(a, '7777@lid', '6289');
  assert.equal(await db.hasContactChatted(a, '7777@lid'), false);
}));

test('pesan masuk lewat Cloud API (cloud_messages) juga dihitung; pesan keluar tidak', { skip }, (t) => withCompanies(t, async (db, a) => {
  await db.recordCloudMessage(a, { chatId: '6287@c.us', fromMe: true, body: 'x', timestamp: 1 });
  assert.equal(await db.hasContactChatted(a, '6287@c.us'), false);
  await db.recordCloudMessage(a, { chatId: '6287@c.us', fromMe: false, body: 'x', timestamp: 2 });
  assert.equal(await db.hasContactChatted(a, '6287@c.us'), true);
}));

test('jejak blokir: satu baris per chat, percobaan berikutnya menaikkan attempts, tanpa isi pesan', { skip }, (t) => withCompanies(t, async (db, a) => {
  assert.equal((await db.recordOutboundBlock(a, { chatId: '6288@c.us', source: 'lead_welcome' })).first, true);
  assert.equal((await db.recordOutboundBlock(a, { chatId: '6288@c.us' })).first, false);
  const { rows } = await db.pool.query('SELECT * FROM outbound_blocks WHERE company_id = $1', [a]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].attempts, 2);
  assert.equal(rows[0].reason, 'reply_only_blocked');
  assert.equal(rows[0].source, 'lead_welcome');
  assert.ok(!('body' in rows[0]));
}));
