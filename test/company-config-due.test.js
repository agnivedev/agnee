'use strict';

// getCompanyConfig dibaca ±3x per pesan masuk. Jalur biasa harus satu SELECT;
// trial/kredit yang jatuh tempo tetap dihanguskan saat dibaca (audit 4 Des 2026).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('../src/database.js');

const DB_URL = process.env.DATABASE_URL;
const skip = !DB_URL && 'DATABASE_URL tidak diset';

async function withCompany(t, fn) {
  const db = new Database({ connectionString: DB_URL, logger: { info() {}, warn() {} } });
  await db.connect();
  const { rows } = await db.pool.query('INSERT INTO companies (name, slug) VALUES ($1, $2) RETURNING id', ['Uji config', `uji-config-${Date.now()}`]);
  const id = rows[0].id;
  t.after(async () => { await db.pool.query('DELETE FROM credit_ledger WHERE company_id = $1', [id]).catch(() => {}); await db.pool.query('DELETE FROM companies WHERE id = $1', [id]); await db.close(); });
  await fn(db, id);
}

function countQueries(db) {
  const seen = [];
  const original = db.pool.query.bind(db.pool);
  db.pool.query = (sql, ...rest) => { seen.push(String(sql).trim().split(/\s+/)[0].toUpperCase()); return original(sql, ...rest); };
  // pg Pool.query memakai connect() sendiri, jadi transaksi kredit dihitung lewat metodenya.
  const originalExpire = db.expireCreditIfDue.bind(db);
  db.expireCreditIfDue = (...args) => { seen.push('EXPIRE_TX'); return originalExpire(...args); };
  return seen;
}

test('company sehat: satu SELECT, tanpa UPDATE dan tanpa transaksi kredit', { skip }, async (t) => {
  await withCompany(t, async (db, id) => {
    const seen = countQueries(db);
    const cfg = await db.getCompanyConfig(id);
    assert.equal(cfg.name, 'Uji config');
    assert.equal('trialExpiredDue' in cfg, false, 'penanda internal tidak bocor ke pemanggil');
    assert.equal('creditExpiryDue' in cfg, false);
    assert.deepEqual(seen, ['SELECT']);
  });
});

test('trial lewat: tetap dibalik ke suspended saat dibaca', { skip }, async (t) => {
  await withCompany(t, async (db, id) => {
    await db.pool.query("UPDATE companies SET plan_status = 'trial', trial_ends_at = NOW() - interval '1 hour' WHERE id = $1", [id]);
    const cfg = await db.getCompanyConfig(id);
    assert.equal(cfg.planStatus, 'suspended');
  });
});

test('kredit paket lewat masa tenggang: dihanguskan saat dibaca', { skip }, async (t) => {
  await withCompany(t, async (db, id) => {
    await db.pool.query(`UPDATE companies SET credit_mode = TRUE, credit_plan_balance = 5000, credit_topup_balance = 700,
      credit_period_end = NOW() - interval '10 days' WHERE id = $1`, [id]);
    const cfg = await db.getCompanyConfig(id);
    assert.equal(cfg.creditTotal, 700);
    const ledger = await db.pool.query("SELECT kind FROM credit_ledger WHERE company_id = $1", [id]);
    assert.deepEqual(ledger.rows.map((r) => r.kind), ['expire']);
  });
});
