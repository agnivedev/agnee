'use strict';

/**
 * Funnel WA Bull Babe di Postgres sungguhan (migrasi 115): state per chat, daftar_member
 * dengan server member palsu, kandidat tindak lanjut + klaim 3 per tahap, dan sambutan step
 * baru (first_trade/first_rebate/share_invite urut, idle_14 berdiri sendiri).
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('../src/database.js');
const mf = require('../src/member-funnel.js');
const mcr = require('../src/member-create.js');
const fu = require('../src/member-follow-up.js');
const { createStore } = require('../src/member-wa-funnel-store.js');

const DB_URL = process.env.DATABASE_URL;
const skip = !DB_URL && 'DATABASE_URL tidak diset';

async function withCompany(t, fn) {
  const db = new Database({ connectionString: DB_URL, logger: { info() {}, warn() {} } });
  await db.connect();
  const { rows } = await db.pool.query('INSERT INTO companies (name, slug) VALUES ($1, $2) RETURNING id', ['Uji funnel WA', `uji-funnel-wa-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`]);
  t.after(async () => { await db.pool.query('DELETE FROM companies WHERE id = $1', [rows[0].id]); await db.close(); });
  return fn(db, rows[0].id);
}

test('state per chat: ensure sekali, patch JSON, daftar_member membuang email mentah', { skip }, (t) => withCompany(t, async (db, companyId) => {
  const store = createStore(db.pool);
  const chatId = '6281234567890@c.us';
  const a = await store.ensure(companyId, chatId, { lang: 'en', broker: 'exness', prefill: true, prefillBrokerText: 'Exness' });
  assert.equal(a.created, true);
  assert.equal(a.row.lang, 'en');
  assert.equal((await store.ensure(companyId, chatId, { lang: 'id' })).created, false);
  const p = await store.patch(companyId, chatId, { answers: { paham_rebate: 'sudah' }, lastInboundAt: new Date() });
  assert.deepEqual(p.answers, { paham_rebate: 'sudah' });

  const fetchImpl = async () => ({ status: 200, json: async () => ({ ok: true, status: 'created', first_name: 'Budi' }) });
  const deps = { cfg: { createUrl: 'https://bb.test/x', secret: 's' }, store, fetchImpl };
  const ctx = { companyId, chatId, phone: '6281234567890', lang: 'en' };
  assert.equal((await mcr.run(deps, { ...ctx, text: 'budi@gmail.com' }, { mode: 'preview', name: 'Budi Santoso', email: 'budi@gmail.com' })).status, 'siap_konfirmasi');
  assert.equal((await mcr.run(deps, { ...ctx, text: 'yes' }, { mode: 'submit' })).status, 'dibuat');
  const { rows } = await db.pool.query('SELECT member_status, pending_create, create_result::text AS r FROM member_chat_funnel WHERE company_id = $1', [companyId]);
  assert.equal(rows[0].member_status, 'created');
  assert.equal(rows[0].pending_create, null);
  assert.doesNotMatch(rows[0].r, /budi@gmail\.com/);
}));

test('tindak lanjut: kandidat dengan tahap member + sambutan; klaim maks 3 dan tidak bisa dobel', { skip }, (t) => withCompany(t, async (db, companyId) => {
  const store = createStore(db.pool);
  const chatId = '6289999@c.us';
  await store.ensure(companyId, chatId, { broker: 'valetax' });
  await store.patch(companyId, chatId, { lastInboundAt: new Date(Date.now() - 100 * 3600 * 1000), memberStatus: 'created' });
  await db.recordMemberStage(companyId, chatId, { stage: 'connected', event: 'account_linked' });
  await db.claimMemberWelcome(companyId, chatId, 'first_trade', mf.stepChain('first_trade'));
  const [row] = await store.listFollowUpCandidates(companyId);
  assert.equal(row.memberStage, 'connected');
  assert.deepEqual(row.welcomes, ['first_trade']);
  assert.equal(fu.resolveStage(row), null, 'sudah trading: tidak ditagih deposit');

  assert.equal(await store.claimFollowUp(companyId, chatId, 'connected_no_deposit', 0), true);
  assert.equal(await store.claimFollowUp(companyId, chatId, 'connected_no_deposit', 0), false, 'tick serentak kedua kalah');
  assert.equal(await store.claimFollowUp(companyId, chatId, 'connected_no_deposit', 1), true);
  assert.equal(await store.claimFollowUp(companyId, chatId, 'connected_no_deposit', 2), true);
  assert.equal(await store.claimFollowUp(companyId, chatId, 'connected_no_deposit', 3), false, 'maks 3');
  const [again] = await store.listFollowUpCandidates(companyId);
  assert.equal(again.followUps.connected_no_deposit.count, 3);
}));

test('sambutan step baru di Postgres: urut tidak mundur, idle_14 berdiri sendiri dan sekali', { skip }, (t) => withCompany(t, async (db, companyId) => {
  const chatId = '6287777@c.us';
  const claim = (step) => db.claimMemberWelcome(companyId, chatId, step, mf.stepChain(step));
  assert.equal((await claim('connected')).claimed, true);
  assert.equal((await claim('first_rebate')).claimed, true);
  assert.equal((await claim('first_trade')).claimed, false, 'tidak mundur');
  assert.equal((await claim('idle_14')).claimed, true, 'idle_14 tidak terhalang langkah urut');
  assert.equal((await claim('share_invite')).claimed, true, 'langkah urut tidak terhalang idle_14');
  assert.equal((await claim('idle_14')).claimed, false, 'idle_14 sekali');
  await assert.rejects(db.pool.query("INSERT INTO member_welcomes (company_id, chat_id, step) VALUES ($1, 'x', 'aneh')", [companyId]));
}));
