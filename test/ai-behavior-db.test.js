'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('../src/database.js');

const DB_URL = process.env.DATABASE_URL;

/** Migrasi 118 di Postgres asli: setelan perilaku AI (mati bawaan) dan jejak deflection. */
test('perilaku AI: setelan mati bawaan, patch parsial, jejak, isolasi tenant', { skip: !DB_URL && 'DATABASE_URL tidak diset' }, async (t) => {
  const db = new Database({ connectionString: DB_URL, logger: { info() {}, warn() {} } });
  await db.connect();
  const stamp = Date.now();
  const mk = async (slug) => (await db.pool.query("INSERT INTO companies (slug, name) VALUES ($1, 'Toko Uji') RETURNING id", [`behav-${slug}-${stamp}`])).rows[0].id;
  const a = await mk('a');
  const b = await mk('b');
  t.after(async () => {
    await db.pool.query('DELETE FROM companies WHERE id = ANY($1::uuid[])', [[a, b]]);
    await db.pool.end();
  });

  assert.deepEqual(await db.getAiBehavior(a), { searchFirst: false, webGeneral: false, promiseGuard: false, waitUpdates: null, humanSilenceMinutes: null });
  let got = await db.setAiBehavior(a, { waitUpdates: [15, 60] });
  assert.deepEqual(got.waitUpdates, [15, 60]);
  assert.equal(got.searchFirst, false, 'kunci lain tetap');
  got = await db.setAiBehavior(a, { searchFirst: true, humanSilenceMinutes: 30 });
  assert.deepEqual([got.searchFirst, got.humanSilenceMinutes, got.waitUpdates], [true, 30, [15, 60]]);
  got = await db.setAiBehavior(a, { waitUpdates: null });
  assert.equal(got.waitUpdates, null);
  assert.equal((await db.getAiBehavior(b)).searchFirst, false, 'per company');

  await db.recordAiBehaviorEvent({ chatId: '628@c.us', kind: 'deflect', customerText: 'jam buka?', replyText: 'saya tanya tim dulu' }, a);
  await db.recordAiBehaviorEvent({ chatId: '628@c.us', kind: 'deflect' }, a);
  await db.recordAiBehaviorEvent({ chatId: '628@c.us', kind: 'search_found', detail: { sources: ['playbook'] } }, a);
  await db.recordAiBehaviorEvent({ chatId: '629@c.us', kind: 'deflect' }, b);
  await db.recordOutboundReply({ chatId: '628@c.us', messageId: `m-${stamp}`, author: 'ai', body: 'halo' }, a);
  const stats = await db.aiBehaviorStats(a, { days: 30 });
  assert.equal(stats.deflect, 2);
  assert.equal(stats.searchFound, 1);
  assert.equal(stats.aiReplies, 1);
  assert.equal((await db.aiBehaviorStats(b)).deflect, 1, 'company lain tidak ikut terhitung');
});
