'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('../src/database.js');

const DB_URL = process.env.DATABASE_URL;

const { pickSchedule } = require('../src/follow-up-plan.js');

/**
 * Jadwal mana yang dipakai satu chat: SQL (listDueFollowUps) mengumpulkan
 * jadwal produk chat itu dan jadwal umum, per tahap dan baris lama tanpa
 * tahap; pickSchedule memilih setelah tahap chat diketahui. Hanya bisa
 * dibuktikan di Postgres asli (migrasi 120: indeks unik per tahap).
 */
test('listDueFollowUps mengumpulkan jadwal produk/umum per tahap; pickSchedule memilih',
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
    const chosen = (row, stage) => pickSchedule(row.schedulePlans, { stage, productId: row.productId });

    const first = await due();
    assert.deepEqual(first.schedulePlans, [], 'tanpa jadwal: daftar kosong = perilaku lama');
    assert.equal(chosen(first, 'inquiry'), null);
    assert.equal(first.schedule, undefined, 'kolom schedule lama tidak lagi dikirim');

    const umum = [{ slots: [{ hour: 10, minute: 0, mode: 'ai', goal: 'ingatkan', text: '' }] }];
    await db.saveFollowUpPlan({ productId: null, days: umum }, null, companyId);
    assert.deepEqual(chosen(await due(), 'inquiry'), umum, 'baris lama tanpa tahap tetap dipakai');

    const tahapUmum = [{ slots: [] }, { slots: [{ hour: 11, minute: 0, mode: 'ai', goal: 'manfaat', text: '' }] }];
    await db.saveFollowUpPlan({ productId: null, stage: 'inquiry', days: tahapUmum }, null, companyId);
    assert.deepEqual(chosen(await due(), 'inquiry'), tahapUmum, '(tahap, umum) mengalahkan baris lama');
    assert.deepEqual(chosen(await due(), 'payment'), umum, 'tahap lain jatuh ke baris lama');

    const khusus = [{ slots: [{ hour: 9, minute: 0, mode: 'manual', goal: 'ingatkan', text: 'Halo {nama}' }] }];
    await db.saveFollowUpPlan({ productId, stage: 'inquiry', days: khusus }, null, companyId);
    // Chat belum terhubung ke produk: jadwal produk tidak ikut terkumpul.
    assert.equal((await due()).schedulePlans.some((p) => p.productId === productId), false);
    assert.deepEqual(chosen(await due(), 'inquiry'), tahapUmum);
    await db.setChatProduct({ chatId, productId, source: 'manual' }, null, companyId);
    const row = await due();
    assert.equal(row.productId, productId);
    assert.deepEqual(chosen(row, 'inquiry'), khusus, '(tahap, produk) menang');
    assert.match(row.productName, /Produk uji jadwal/);
    const state = await db.getFollowUpState(chatId, companyId);
    assert.deepEqual(chosen(state, 'inquiry'), khusus);

    // Simpan ulang = timpa, bukan baris kedua; tahap berbeda = baris berbeda.
    await db.saveFollowUpPlan({ productId, stage: 'inquiry', days: umum }, null, companyId);
    await db.saveFollowUpPlan({ productId, stage: 'payment', days: umum }, null, companyId);
    const plans = await db.listFollowUpPlans(companyId);
    assert.equal(plans.length, 4);
    assert.deepEqual(plans.map((p) => p.stage), [null, 'inquiry', 'inquiry', 'payment']);

    // Tahap di luar daftar ditolak oleh CHECK migrasi 120.
    await assert.rejects(db.pool.query(
      "INSERT INTO follow_up_plans (company_id, stage, days) VALUES ($1, 'waiting_internal', '[]')", [companyId],
    ), /follow_up_plans_stage_check/);

    // Jadwal kosong menghapus barisnya sendiri saja.
    await db.saveFollowUpPlan({ productId, stage: 'inquiry', days: [] }, null, companyId);
    assert.deepEqual(chosen(await due(), 'inquiry'), tahapUmum);
    await db.saveFollowUpPlan({ productId, stage: 'payment', days: [] }, null, companyId);
    await db.saveFollowUpPlan({ productId: null, stage: 'inquiry', days: [] }, null, companyId);
    await db.saveFollowUpPlan({ productId: null, days: [] }, null, companyId);
    assert.deepEqual((await due()).schedulePlans, []);
  });
