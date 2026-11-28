'use strict';

/**
 * Funnel member di Postgres sungguhan: tahap hanya maju, kabar terakhir selalu
 * dicatat, pipeline maju tanpa menimpa pilihan orang atau lost/on_hold.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('../src/database.js');

const DB_URL = process.env.DATABASE_URL;
const skip = !DB_URL && 'DATABASE_URL tidak diset';

async function withCompany(t, fn) {
  const db = new Database({ connectionString: DB_URL, logger: { info() {}, warn() {} } });
  await db.connect();
  const { rows } = await db.pool.query('INSERT INTO companies (name, slug) VALUES ($1, $2) RETURNING id', ['Uji funnel', `uji-funnel-${Date.now()}`]);
  t.after(async () => { await db.pool.query('DELETE FROM companies WHERE id = $1', [rows[0].id]); await db.close(); });
  return fn(db, rows[0].id);
}

test('tahap hanya maju; event terakhir selalu dicatat', { skip }, (t) => withCompany(t, async (db, c) => {
  const chat = '6281111111111@c.us';
  let r = await db.recordMemberStage(c, chat, { stage: 'signup', event: 'lead' });
  assert.equal(r.stage, 'signup'); assert.equal(r.advanced, true);
  r = await db.recordMemberStage(c, chat, { stage: 'signup', event: 'lead' });
  assert.equal(r.advanced, false);
  r = await db.recordMemberStage(c, chat, { stage: 'connected', event: 'account_linked' });
  assert.equal(r.stage, 'connected'); assert.equal(r.advanced, true);
  r = await db.recordMemberStage(c, chat, { stage: 'processing', event: 'generic' });
  assert.equal(r.stage, 'connected'); assert.equal(r.advanced, false); assert.equal(r.lastEvent, 'generic');
  r = await db.recordMemberStage(c, chat, { event: 'login_new_device' });
  assert.equal(r.stage, 'connected'); assert.equal(r.lastEvent, 'login_new_device');
  const got = await db.getMemberStage(c, chat);
  assert.equal(got.stage, 'connected');
  assert.equal(await db.getMemberStage(c, '6289999999999@c.us'), null);
  // event pertama tanpa tahap: baris baru di signup
  r = await db.recordMemberStage(c, '6282222222222@c.us', { event: 'generic' });
  assert.equal(r.stage, 'signup');
}));

test('pipeline dari member: maju saja, hormati pilihan orang, lost/on_hold tidak disentuh', { skip }, (t) => withCompany(t, async (db, c) => {
  const chat = '6283333333333@c.us';
  let r = await db.advancePipelineFromMember(c, chat, 'warm');
  assert.equal(r.pipelineStage, 'warm');
  r = await db.advancePipelineFromMember(c, chat, 'hot');
  assert.equal(r.pipelineStage, 'hot');
  assert.equal(await db.advancePipelineFromMember(c, chat, 'warm'), null, 'tidak mundur');
  // Orang memindahkan ke lost: event member tidak menimpanya
  await db.setPipelineStage(chat, 'lost', 'user-1', c);
  assert.equal(await db.advancePipelineFromMember(c, chat, 'closing'), null);
  // Orang memilih warm: tetap pilihan orang
  await db.setPipelineStage(chat, 'warm', 'user-1', c);
  assert.equal(await db.advancePipelineFromMember(c, chat, 'closing'), null);
  // Pilihan AI boleh dimajukan
  const chat2 = '6284444444444@c.us';
  await db.setPipelineStage(chat2, 'warm', 'ai', c);
  assert.equal((await db.advancePipelineFromMember(c, chat2, 'closing')).pipelineStage, 'closing');
  const { rows } = await db.pool.query('SELECT pipeline_stage_updated_by AS by FROM lead_states WHERE company_id = $1 AND chat_id = $2', [c, chat2]);
  assert.equal(rows[0].by, 'member-event');
  // AI boleh menimpa tahap dari member-event (seperti website-lead)
  const auto = await db.autoPipelineStage(chat2, 'hot', 'uji', 0, c);
  assert.equal(auto?.pipelineStage, 'hot');
}));

test('sambutan per langkah: klaim atomik, tidak mundur, penjelasan hanya di pesan pertama, klaim bisa dilepas', { skip }, (t) => withCompany(t, async (db, c) => {
  const chat = '6283333333333@c.us';
  const STEPS = ['otp', 'password', 'broker', 'connect', 'processing', 'connected'];
  assert.deepEqual(await db.claimMemberWelcome(c, chat, 'password', STEPS), { claimed: true, first: true });
  // langkah yang sama dan yang lebih awal ditolak
  assert.equal((await db.claimMemberWelcome(c, chat, 'password', STEPS)).claimed, false);
  assert.equal((await db.claimMemberWelcome(c, chat, 'otp', STEPS)).claimed, false);
  // langkah lebih lanjut lolos, bukan yang pertama lagi
  assert.deepEqual(await db.claimMemberWelcome(c, chat, 'connect', STEPS), { claimed: true, first: false });
  // serentak: hanya satu yang menang
  const both = await Promise.all([db.claimMemberWelcome(c, chat, 'connected', STEPS), db.claimMemberWelcome(c, chat, 'connected', STEPS)]);
  assert.equal(both.filter((x) => x.claimed).length, 1);
  // dilepas: bisa diklaim lagi
  await db.releaseMemberWelcome(c, chat, 'connected');
  assert.equal((await db.claimMemberWelcome(c, chat, 'connected', STEPS)).claimed, true);
  // member lain tidak terpengaruh
  assert.deepEqual(await db.claimMemberWelcome(c, '6284444444444@c.us', 'otp', STEPS), { claimed: true, first: true });
}));
