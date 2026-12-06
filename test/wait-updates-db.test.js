'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('../src/database.js');

const DB_URL = process.env.DATABASE_URL;
const wib = (day, hh, mm) => Date.parse(`2026-12-${String(day).padStart(2, '0')}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+07:00`);

async function setup(t) {
  const db = new Database({ connectionString: DB_URL, logger: { info() {}, warn() {} } });
  await db.connect();
  const stamp = Date.now() + Math.floor(Math.random() * 1000);
  const mk = async (slug) => (await db.pool.query("INSERT INTO companies (slug, name) VALUES ($1, 'Toko Uji') RETURNING id", [`${slug}-${stamp}`])).rows[0].id;
  const ids = [];
  const users = [];
  t.after(async () => {
    await db.pool.query('DELETE FROM companies WHERE id = ANY($1::uuid[])', [ids]);
    if (users.length) await db.pool.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [users]);
    await db.pool.end();
  });
  return { db, stamp, users, mk: async (slug) => { const id = await mk(slug); ids.push(id); return id; } };
}

/** Migrasi 118 + claimDueCustomerWaitUpdates di Postgres asli. */
test('kabar tunggu: klaim atomik per pertanyaan open, jam buka, saklar per company', { skip: !DB_URL && 'DATABASE_URL tidak diset' }, async (t) => {
  const { db, mk } = await setup(t);
  const on = await mk('wait-on');
  const off = await mk('wait-off');
  await db.setAiBehavior(on, { waitUpdates: [5, 60] });
  const ask = (company, chat, createdAt, extra = '') => db.pool.query(
    `INSERT INTO department_questions (company_id, chat_id, customer_text, question, created_at) VALUES ($1, $2, 'harga MU 480?', 'q', $3) RETURNING id ${extra}`,
    [company, chat, new Date(createdAt)]).then((r) => r.rows[0].id);

  // Senin 10.00 dibuat; 10.10 sudah > 5 menit jam kerja.
  const id = await ask(on, '628111@c.us', wib(7, 10, 0));
  await ask(on, '120363000000000001@g.us', wib(7, 10, 0));
  await ask(off, '628222@c.us', wib(7, 10, 0));
  const first = await db.claimDueCustomerWaitUpdates(wib(7, 10, 10));
  assert.equal(first.length, 1);
  assert.equal(first[0].id, id);
  assert.equal(first[0].index, 0);
  assert.equal(first[0].last, false);
  assert.equal(first[0].customerText, 'harga MU 480?');
  assert.equal((await db.claimDueCustomerWaitUpdates(wib(7, 10, 11))).length, 0, 'klaim kedua langsung: kosong');
  const second = await db.claimDueCustomerWaitUpdates(wib(7, 11, 5));
  assert.deepEqual([second.length, second[0].index, second[0].last], [1, 1, true]);
  assert.equal((await db.claimDueCustomerWaitUpdates(wib(7, 15, 0))).length, 0, 'tidak ada kabar ke-3 pada [5,60]');

  // Pertanyaan yang sudah dijawab tidak dikabari.
  const answered = await ask(on, '628333@c.us', wib(7, 12, 0));
  await db.pool.query("UPDATE department_questions SET status = 'answered' WHERE id = $1", [answered]);
  assert.equal((await db.claimDueCustomerWaitUpdates(wib(7, 12, 30))).length, 0);

  // Di luar jam kerja tidak dikirim; baru terkirim saat jam buka berikutnya.
  const night = await ask(on, '628444@c.us', wib(7, 20, 0));
  assert.equal((await db.claimDueCustomerWaitUpdates(wib(7, 21, 0))).length, 0);
  assert.equal((await db.claimDueCustomerWaitUpdates(wib(8, 9, 4))).length, 0);
  const morning = await db.claimDueCustomerWaitUpdates(wib(8, 9, 5));
  assert.deepEqual(morning.map((r) => r.id), [night]);

  // Company tanpa saklar: tidak pernah.
  assert.equal((await db.claimDueCustomerWaitUpdates(wib(7, 16, 0))).filter((r) => r.companyId === off).length, 0);
});

/** claimSilentHumanChats di Postgres asli. */
test('kabar staf diam: klaim satu kabar per pesan customer terakhir', { skip: !DB_URL && 'DATABASE_URL tidak diset' }, async (t) => {
  const { db, stamp, users, mk } = await setup(t);
  const co = await mk('silent-on');
  const none = await mk('silent-off');
  await db.setAiBehavior(co, { humanSilenceMinutes: 30 });
  const user = (await db.pool.query("INSERT INTO users (email, password_hash, display_name) VALUES ($1, 'x', 'Staf') RETURNING id", [`silent-${stamp}@x.test`])).rows[0].id;
  users.push(user);
  const route = (company, chat, auto = false) => db.pool.query(
    "INSERT INTO conversation_routing (company_id, chat_id, handling_mode, assignee_user_id, auto_assigned) VALUES ($1, $2, 'human', $3, $4)",
    [company, chat, user, auto]);
  let n = 0;
  const inbound = (company, chat, at) => db.pool.query(
    `INSERT INTO inbound_messages (company_id, chat_id, provider, wa_message_id, body, message_type, timestamp, created_at)
     VALUES ($1, $2, 'whatsapp_web', $3, 'halo kak', 'chat', 0, $4)`, [company, chat, `m-${stamp}-${n++}`, new Date(at)]);

  await route(co, '1@c.us'); await inbound(co, '1@c.us', wib(7, 10, 0));
  await route(co, '2@c.us', true); await inbound(co, '2@c.us', wib(7, 10, 0));
  await route(co, '3@c.us'); await inbound(co, '3@c.us', wib(7, 10, 0));
  await db.pool.query("INSERT INTO outbound_replies (company_id, chat_id, author, body, created_at) VALUES ($1, '3@c.us', 'human', 'ok', $2)", [co, new Date(wib(7, 10, 5))]);
  await route(none, '4@c.us'); await inbound(none, '4@c.us', wib(7, 10, 0));

  const now = wib(7, 10, 40); // 40 menit sesudah pesan customer
  const first = await db.claimSilentHumanChats({ nowMs: now });
  assert.deepEqual(first.map((r) => r.chatId), ['1@c.us'], 'hanya chat human non-auto tanpa balasan di company bersaklar');
  assert.equal(first[0].assigneeUserId, user);
  assert.equal(first[0].body, 'halo kak');
  assert.equal((await db.claimSilentHumanChats({ nowMs: now })).length, 0, 'klaim ulang: tidak ada');

  // Customer menulis lagi dan lagi diam > 30 menit: kabar baru.
  await inbound(co, '1@c.us', wib(7, 11, 0));
  assert.equal((await db.claimSilentHumanChats({ nowMs: wib(7, 11, 20) })).length, 0, 'belum 30 menit');
  assert.equal((await db.claimSilentHumanChats({ nowMs: wib(7, 11, 40) })).length, 1);

  // Di luar jam buka: tidak dikabari.
  await inbound(co, '1@c.us', wib(7, 17, 50));
  assert.equal((await db.claimSilentHumanChats({ nowMs: wib(7, 19, 0) })).length, 0, 'luar jam kerja');
});
