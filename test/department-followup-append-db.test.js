'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('../src/database.js');

const DB_URL = process.env.DATABASE_URL;

// ESBEJE 16 Nov: "Diameter full?" menyusul pertanyaan stok besi 8 mm yang masih terbuka dan tak pernah sampai ke grup.
test('detail susulan customer ditambahkan ke pertanyaan terbuka: sekali per teks, maks 3, per company', { skip: !DB_URL && 'DATABASE_URL tidak diset' }, async (t) => {
  const db = new Database({ connectionString: DB_URL, logger: { info() {}, warn() {} } });
  await db.connect();
  const stamp = Date.now();
  const mk = async (slug) => (await db.pool.query("INSERT INTO companies (slug, name) VALUES ($1, 'Toko Uji') RETURNING id", [`${slug}-${stamp}`])).rows[0].id;
  const a = await mk('fa-a');
  const b = await mk('fa-b');
  t.after(async () => {
    await db.pool.query('DELETE FROM companies WHERE id = ANY($1::uuid[])', [[a, b]]);
    await db.pool.end();
  });
  const dept = (await db.pool.query("INSERT INTO departments (company_id, name) VALUES ($1, 'Management') RETURNING id", [a])).rows[0].id;
  const q = await db.createDepartmentQuestion({ departmentId: dept, chatId: 'c1@c.us', customerText: 'Ada besi 8 full?', question: 'Stok Besi Beton Polos 8MMX12MTR varian biru dan merah?' }, a);

  const first = await db.appendDepartmentQuestionFollowup(q.id, a, 'Diameter besi 8 mm full? (pesan customer: "Diameter full?")');
  assert.equal(first.id, q.id);
  assert.match(first.question, /\nTambahan customer: Diameter besi 8 mm full\?/);
  assert.equal(await db.appendDepartmentQuestionFollowup(q.id, a, 'Diameter besi 8 mm full? (pesan customer: "Diameter full?")'), null, 'teks sama tidak ditambah dua kali');
  assert.equal(await db.appendDepartmentQuestionFollowup(q.id, b, 'lain'), null, 'tidak lintas company');
  await db.appendDepartmentQuestionFollowup(q.id, a, 'tambahan 2');
  await db.appendDepartmentQuestionFollowup(q.id, a, 'tambahan 3');
  assert.equal(await db.appendDepartmentQuestionFollowup(q.id, a, 'tambahan 4'), null, 'maksimal 3 tambahan');

  await db.answerDepartmentQuestion(q.id, { answer: 'Ada yang merah, diameter 7,6', userId: null }, a);
  assert.equal(await db.appendDepartmentQuestionFollowup(q.id, a, 'tambahan sesudah dijawab'), null, 'hanya pertanyaan terbuka');
});
