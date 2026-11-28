'use strict';

/**
 * Usulan Connect di Postgres sungguhan: satu usulan aktif per chat, data mentah dihapus
 * saat selesai, hitungan batas, dan alur preview -> submit lewat server member palsu.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('../src/database.js');
const mc = require('../src/member-connect.js');
const { createStore } = require('../src/member-connect-store.js');

const DB_URL = process.env.DATABASE_URL;
const skip = !DB_URL && 'DATABASE_URL tidak diset';

async function withCompany(t, fn) {
  const db = new Database({ connectionString: DB_URL, logger: { info() {}, warn() {} } });
  await db.connect();
  const { rows } = await db.pool.query('INSERT INTO companies (name, slug) VALUES ($1, $2) RETURNING id', ['Uji connect', `uji-connect-${Date.now()}`]);
  t.after(async () => { await db.pool.query('DELETE FROM companies WHERE id = $1', [rows[0].id]); await db.close(); });
  return fn(db, rows[0].id);
}

test('alur preview -> submit di Postgres: payload dihapus, hitungan dan penggantian usulan', { skip }, (t) => withCompany(t, async (db, companyId) => {
  const store = createStore(db.pool);
  const chatId = '6281234567890@c.us';
  const ctx = { companyId, chatId, phone: '6281234567890' };
  const calls = [];
  const fetchImpl = async (url, opts) => {
    const body = JSON.parse(opts.body); calls.push(body);
    return { status: 200, json: async () => (body.mode === 'preview'
      ? { ok: true, status: 'preview', proposal_token: 'tok', needs_email_confirm: true, summary: { broker: 'Exness', identity: 'ab•••@x.com', number: '••••5678' } }
      : { ok: true, status: 'submitted', needs_email_confirm: true }) };
  };
  const cfg = { enabled: true, url: 'https://member.test/x', secret: 's', company: 'x' };
  const deps = { cfg, store, fetchImpl };
  const data = { mode: 'preview', broker: 'Exness', identity: 'ab@x.com', trading_number: '12345678' };

  const first = await mc.run(deps, { ...ctx, text: 'data pertama' }, data);
  assert.equal(first.status, 'siap_konfirmasi');
  const second = await mc.run(deps, { ...ctx, text: 'data kedua' }, data);
  const { rows } = await db.pool.query('SELECT id, status, payload FROM member_connect_requests WHERE company_id = $1 ORDER BY created_at', [companyId]);
  assert.deepEqual(rows.map((r) => r.status), ['superseded', 'previewed']);
  assert.equal(rows[0].payload, null);
  assert.equal(rows[1].payload.identity, 'ab@x.com');

  assert.equal((await mc.run(deps, { ...ctx, text: 'ya' }, { mode: 'submit', proposal_id: first.proposal_id })).status, 'usulan_tidak_ada');
  const done = await mc.run(deps, { ...ctx, text: 'Ya' }, { mode: 'submit', proposal_id: second.proposal_id });
  assert.equal(done.status, 'diajukan_perlu_email');
  const after = (await db.pool.query('SELECT status, payload, proposal_token, result, submitted_at, attempts, idempotency_key FROM member_connect_requests WHERE id = $1', [second.proposal_id])).rows[0];
  assert.equal(after.status, 'submitted');
  assert.equal(after.payload, null);
  assert.equal(after.proposal_token, null);
  assert.ok(after.submitted_at);
  assert.equal(after.attempts, 1);
  assert.match(after.idempotency_key, /^bbc-/);
  assert.equal(after.result.needs_email_confirm, true);
  assert.equal(await store.countSince(companyId, chatId, 'preview', Date.now() - 3600000), 2);
  assert.equal(await store.countSince(companyId, chatId, 'submit', Date.now() - 86400000), 1);
  assert.equal(await store.getProposal(companyId, chatId, 'bukan-uuid'), null);
  assert.equal(await store.getProposal('00000000-0000-4000-8000-000000000000', chatId, second.proposal_id), null);
  const summary = (await db.pool.query('SELECT summary FROM member_connect_requests WHERE id = $1', [second.proposal_id])).rows[0].summary;
  assert.doesNotMatch(JSON.stringify(summary), /ab@x\.com|12345678/);
}));
