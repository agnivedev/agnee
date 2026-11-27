'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('../src/database.js');

const DB_URL = process.env.DATABASE_URL;

/**
 * Balasan staf dari HP mengambil alih chat atas nama anggota aktif. Dijaga di
 * Postgres asli karena dua hal yang tidak terlihat oleh database tiruan:
 *  1. CHECK conversation_routing_check menolak mode manusia tanpa penanggung jawab
 *     (dulu 104 error dalam 12 jam di Bull Babe, 27 Nov 2026, dan AI tetap menjawab).
 *  2. Daftar "menunggu dibalas" (dasar SLA) harus menghitung balasan HP, kalau tidak
 *     chat yang sedang ditangani staf dari HP memicu peringatan SLA palsu.
 */
test('ambil alih lewat balasan HP: CHECK database dan daftar menunggu dibalas',
  { skip: !DB_URL && 'DATABASE_URL tidak diset' }, async (t) => {
    const db = new Database({ connectionString: DB_URL, logger: { info() {}, warn() {} } });
    await db.connect();
    const stamp = Date.now();
    const { rows: [company] } = await db.pool.query(
      "INSERT INTO companies (slug, name) VALUES ($1, 'Toko HP') RETURNING id", [`hp-${stamp}`],
    );
    const { rows: [user] } = await db.pool.query(
      'INSERT INTO users (email, display_name) VALUES ($1, $2) RETURNING id', [`owner-${stamp}@t.test`, 'Owner'],
    );
    await db.pool.query('INSERT INTO company_members (company_id, user_id, role) VALUES ($1, $2, $3)', [company.id, user.id, 'owner']);
    t.after(async () => {
      await db.pool.query('DELETE FROM companies WHERE id = $1', [company.id]);
      await db.pool.query('DELETE FROM users WHERE id = $1', [user.id]);
      await db.pool.end();
    });

    const CHAT = '6281234567890@c.us';
    const masuk = (id, at) => db.pool.query(
      `INSERT INTO inbound_messages (company_id, chat_id, provider, wa_message_id, body, timestamp, created_at)
       VALUES ($1, $2, 'whatsapp_web', $3, 'halo kak', 0, $4)`, [company.id, CHAT, id, at]);
    const menunggu = async () => (await db.listTasksAwaitingReply({ maxUmurHari: 30 }))
      .filter((r) => r.companyId === company.id && r.chatId === CHAT);

    await masuk('m1', new Date(Date.now() - 20 * 60e3));

    // 1. Mode manusia tanpa penanggung jawab ditolak database; dengan penanggung jawab diterima.
    await assert.rejects(
      db.saveConversationRouting({ chatId: CHAT, mode: 'human', assigneeUserId: null, autoAssigned: true }, company.id),
      /conversation_routing_check/,
    );
    const routing = await db.saveConversationRouting({ chatId: CHAT, mode: 'human', assigneeUserId: user.id, autoAssigned: true }, company.id);
    assert.equal(routing.mode, 'human');
    assert.equal(routing.assigneeUserId, user.id);

    // 2. Customer menunggu: chat muncul di daftar menunggu dibalas.
    assert.equal((await menunggu()).length, 1, 'customer menunggu, belum ada balasan staf');

    // 3. Staf membalas dari HP: tidak lagi dianggap menunggu.
    assert.equal(await db.recordPhoneReply({ chatId: CHAT, messageId: 'true_hp_1', body: 'Sebentar ya kak', sentAt: new Date() }, company.id), true);
    assert.equal((await menunggu()).length, 0, 'balasan HP dihitung sebagai balasan staf');

    // 4. Customer menulis lagi sesudah balasan HP: kembali menunggu.
    await new Promise((r) => setTimeout(r, 30));
    await masuk('m2', new Date());
    assert.equal((await menunggu()).length, 1, 'pesan customer yang lebih baru dari balasan HP kembali menunggu');
  });
