'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('../src/database.js');

const DB_URL = process.env.DATABASE_URL;

/**
 * Jadwal mana yang dipakai satu chat ditentukan di SQL (listDueFollowUps):
 * jadwal produk chat itu, kalau tidak ada jadwal umum, kalau tidak ada null
 * (perilaku lama). Ini hanya bisa dibuktikan di Postgres asli.
 */
test('listDueFollowUps memilih jadwal produk, lalu umum, lalu tidak ada',
  { skip: !DB_URL && 'DATABASE_URL tidak diset' }, async (t) => {
    const db = new Database({ connectionString: DB_URL, logger: { info() {}, warn() {} } });
    await db.connect();
    // Company sendiri: jadwal Umum yang dipasang di sini berlaku untuk SEMUA
    // chat company itu, jadi tidak boleh menumpang company tes DB lain yang
    // berjalan paralel.
    const stamp = Date.now();
    const { rows: [company] } = await db.pool.query(
      'INSERT INTO companies (name, slug) VALUES ($1, $2) RETURNING id', [`Uji jadwal ${stamp}`, `uji-jadwal-${stamp}`],
    );
    const companyId = company.id;
    const chatId = `fu-plan-${stamp}@c.us`;
    const product = await db.pool.query(
      "INSERT INTO playbook_products (company_id, name) VALUES ($1, $2) RETURNING id",
      [companyId, `Produk uji jadwal ${Date.now()}`],
    );
    const productId = product.rows[0].id;

    t.after(async () => {
      await db.pool.query('DELETE FROM follow_up_state WHERE company_id = $1', [companyId]);
      await db.pool.query('DELETE FROM companies WHERE id = $1', [companyId]);
      await db.close();
    });

    await db.saveFollowUpSettings({ enabled: true }, null, companyId);
    await db.startFollowUpSequence(chatId, companyId);
    const due = async () => (await db.listDueFollowUps(500)).find((r) => r.chatId === chatId);

    assert.equal((await due()).schedule, null, 'tanpa jadwal: perilaku lama');

    const umum = [{ slots: [{ hour: 10, minute: 0, mode: 'ai', goal: 'ingatkan', text: '' }] }];
    await db.saveFollowUpPlan({ productId: null, days: umum }, null, companyId);
    assert.deepEqual((await due()).schedule, umum);

    const khusus = [{ slots: [{ hour: 9, minute: 0, mode: 'manual', goal: 'ingatkan', text: 'Halo {nama}' }] }];
    await db.saveFollowUpPlan({ productId, days: khusus }, null, companyId);
    // Chat belum terhubung ke produk: masih jadwal umum.
    assert.deepEqual((await due()).schedule, umum);
    await db.setChatProduct({ chatId, productId, source: 'manual' }, null, companyId);
    const row = await due();
    assert.deepEqual(row.schedule, khusus);
    assert.match(row.productName, /Produk uji jadwal/);
    assert.deepEqual((await db.getFollowUpState(chatId, companyId)).schedule, khusus);

    // Simpan ulang = timpa, bukan baris kedua.
    await db.saveFollowUpPlan({ productId, days: umum }, null, companyId);
    assert.equal((await db.listFollowUpPlans(companyId)).length, 2);

    // Jadwal kosong menghapus baris: kembali ke umum.
    await db.saveFollowUpPlan({ productId, days: [] }, null, companyId);
    await db.saveFollowUpPlan({ productId: null, days: [] }, null, companyId);
    assert.equal((await due()).schedule, null);
  });
