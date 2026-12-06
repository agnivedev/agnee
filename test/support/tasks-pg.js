'use strict';

/** Seed Postgres asli untuk tes P4: dua company, anggota, departemen. */
const Database = require('../../src/database.js');

async function seed(t, prefix = 'tasks') {
  const db = new Database({ connectionString: process.env.DATABASE_URL, logger: { info() {}, warn() {}, error() {} } });
  await db.connect();
  const q = (sql, args) => db.pool.query(sql, args);
  const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const company = async (slug) => (await q("INSERT INTO companies (slug, name) VALUES ($1, 'Toko Uji') RETURNING id", [`${prefix}-${slug}-${stamp}`])).rows[0].id;
  const user = async (name, companyId, role = 'agent') => {
    const { rows: [u] } = await q('INSERT INTO users (email, display_name) VALUES ($1, $2) RETURNING id', [`${prefix}-${name.toLowerCase()}-${stamp}@t.test`, name]);
    await q('INSERT INTO company_members (company_id, user_id, role, status) VALUES ($1, $2, $3, $4)', [companyId, u.id, role, 'active']);
    return { id: u.id, userId: u.id, companyId, email: `${prefix}-${name.toLowerCase()}-${stamp}@t.test`, displayName: name, role, status: 'active' };
  };
  const dept = async (companyId, name, members = []) => {
    const { rows: [d] } = await q('INSERT INTO departments (company_id, name) VALUES ($1, $2) RETURNING id', [companyId, name]);
    for (const m of members) await q('INSERT INTO department_members (department_id, user_id, company_id) VALUES ($1, $2, $3)', [d.id, m.id, companyId]);
    return d.id;
  };
  const a = await company('a');
  const b = await company('b');
  const owner = await user('Owner', a, 'owner');
  const finance1 = await user('Finance1', a);
  const finance2 = await user('Finance2', a);
  const outsider = await user('Outsider', a);
  const ownerB = await user('OwnerB', b, 'owner');
  const financeDept = await dept(a, 'Finance', [finance1, finance2]);
  const gudangDept = await dept(a, 'Gudang', [outsider]);
  const deptB = await dept(b, 'Finance', [ownerB]);
  t.after(async () => {
    await q('DELETE FROM companies WHERE id = ANY($1::uuid[])', [[a, b]]);
    await q('DELETE FROM users WHERE id = ANY($1::uuid[])', [[owner, finance1, finance2, outsider, ownerB].map((u) => u.id)]);
    await db.pool.end();
  });
  return { db, q, a, b, owner, finance1, finance2, outsider, ownerB, financeDept, gudangDept, deptB };
}

module.exports = { seed };
