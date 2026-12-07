'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildApp } = require('../src/server');
const Database = require('../src/database.js');

/*
 * P3 follow-up general lewat app sungguhan:
 * - GET /v1/follow-up/settings mengirim availableStages dari fitur company;
 * - PUT /v1/follow-up/plans per tahap dengan batas 3 pesan / satu per hari;
 * - draf follow-up untuk company tanpa order (contoh Bull Babe) memakai brief
 *   tahap umum, lewat konteks balasan yang sama dengan generateAutoReply.
 * Bagian terakhir memakai Postgres asli untuk sinyal fitur (DATABASE_URL).
 */

const DB_URL = process.env.DATABASE_URL;
const NOW = new Date();
const HOUR_WIB = (NOW.getUTCHours() + 7) % 24;
const ago = (hours) => new Date(NOW.getTime() - hours * 3600_000).toISOString();

function owner(companyId) {
  return {
    id: `owner-${companyId}`, userId: `owner-${companyId}`, companyId, email: `owner@${companyId}.test`,
    displayName: 'Owner', role: 'owner', status: 'active', isPlatformAdmin: false,
  };
}

const bullBabeFacts = () => ({
  inbound: [{ body: 'Kak mau tanya soal membership Bull Babe, bedanya paket apa aja?', messageType: 'chat', at: ago(5) }],
  outbound: [{ body: 'Halo Kak, membership kami ada 2 pilihan: Basic dan Pro. Kakak tertarik yang mana?', at: ago(4) }],
  proforma: null, invoice: null, proof: null, pendingQuestion: null,
  paymentMarkers: { accountNumbers: [], paymentLink: '' },
});

async function setup(t, { companyId = 'bullbabe', signals = null, state: stateOver = {}, real = null, facts = bullBabeFacts } = {}) {
  const OWNER = owner(companyId);
  const seen = [];
  const saved = [];
  const llm = {
    enabled: true, model: 'tiruan',
    async generateReply(message, options) {
      seen.push({ message, prompt: options.systemPrompt || '', purpose: options.purpose });
      return { text: 'Kak, soal beda paket membership yang ditanyakan. Mau saya jelaskan yang Pro dulu?', model: 'tiruan', usage: {} };
    },
  };
  const state = {
    companyId, chatId: '628123@c.us', sequenceStartedAt: ago(4), lastSentAt: null,
    sentTotal: 0, sentPerDay: [], stoppedAt: null, stopReason: null, restartCount: 0,
    enabled: true, dayCaps: [1, 1, 1], minGapMinutes: 120, sendFromHour: (HOUR_WIB + 23) % 24, sendToHour: (HOUR_WIB + 2) % 24,
    restartAfterDays: 2, stages: {}, timezone: 'Asia/Jakarta', schedulePlans: [], productId: null, ...stateOver,
  };
  const known = {
    enabled: true, connected: true,
    async connect() {}, async close() {},
    status() { return { driver: 'postgresql', connected: true }; },
    async ping() { return { driver: 'postgresql', connected: true, enabled: true }; },
    async authenticateUser(email, password) { return email === OWNER.email && password === 'password-123' ? OWNER : null; },
    async getActiveSessionUser(userId) { return userId === OWNER.id ? OWNER : null; },
    async setPresence() {},
    async getAiSettings() { return { enabled: true, modelChain: [], identity: 'chatbot' }; },
    async getCompanyConfig() { return { planStatus: 'active', status: 'active', knowledgeClient: 'agnee', aiIdentity: 'chatbot' }; },
    async getPlaybookContext() { return '## Persona\nKamu Rosa dari Bull Babe Capital, komunitas trading. Sapa customer dengan Kakak.'; },
    async incrementAiMessageCount() { return { exceeded: false }; },
    async getFollowUpSettings() { return { enabled: true, dayCaps: [1, 1, 1], minGapMinutes: 120, sendFromHour: 8, sendToHour: 21, restartAfterDays: 2, stages: { inquiry: true, summary: true, proforma: true, payment: true } }; },
    async getFollowUpStats() { return { sent: 0, replied: 0, active: 0 }; },
    async getFollowUpStageSignals(id, opts) { return real ? real.getFollowUpStageSignals(id, opts) : signals; },
    async getFollowUpState() { return { ...state }; },
    async getFollowUpFunnelFacts() { return facts(); },
    async stopFollowUpSequence() { return true; },
    async listOutboundRepliesForChat() { return facts().outbound; },
    async listFollowUpSends() { return []; },
    async countFollowUpSends() { return 0; },
    async getPlaybookDocForChat() { return null; },
    async getContactNamesFor() { return { '628123@c.us': 'Sari' }; },
    async listPlaybookProducts() { return []; },
    async saveFollowUpPlan(p) { saved.push(p); return p; },
  };
  const database = new Proxy(known, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === 'then') return undefined;
      return async () => (String(prop).startsWith('list') ? [] : null);
    },
  });
  const app = await buildApp({ logger: false, startupEnabled: false, demoMode: true, sessionSecret: 'fu-general', database, llmService: llm });
  t.after(() => app.close());
  const login = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: OWNER.email, password: 'password-123' } });
  const cookie = login.headers['set-cookie'].split(';')[0];
  return { app, cookie, seen, saved };
}

test('settings: company tanpa fitur order hanya mendapat tahap umum', async (t) => {
  const { app, cookie } = await setup(t, { signals: { pricedCatalog: false, paymentAccount: false } });
  const res = await app.inject({ method: 'GET', url: '/v1/follow-up/settings', headers: { cookie } });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.deepEqual(body.availableStages, ['inquiry']);
  assert.deepEqual(body.stageDefaults.inquiry, { offsetsHours: [6, 48] });
  assert.deepEqual(body.stageDefaults.payment, { offsetsHours: [3, 24, 48] });
  // Saklar tersimpan tidak disentuh: tahap tersembunyi tetap menyala.
  assert.deepEqual(body.stages, { inquiry: true, summary: true, proforma: true, payment: true });
});

test('settings: rekening dan pesanan AI DealPOS menyalakan kartunya', async (t) => {
  const { app, cookie } = await setup(t, {
    signals: {
      paymentAccount: true, dealposEnabled: true, aiOrdersEnabled: true,
      orderOutlet: 'Pusat', orderTag: 'AI', orderTaxType: 'exclusive',
    },
  });
  const body = (await app.inject({ method: 'GET', url: '/v1/follow-up/settings', headers: { cookie } })).json();
  assert.deepEqual(body.availableStages, ['inquiry', 'proforma', 'payment']);
});

test('settings: pesanan AI menyala tapi setelan dokumen belum lengkap = tanpa kartu proforma', async (t) => {
  const { app, cookie } = await setup(t, { signals: { dealposEnabled: true, aiOrdersEnabled: true, orderOutlet: 'Pusat' } });
  const body = (await app.inject({ method: 'GET', url: '/v1/follow-up/settings', headers: { cookie } })).json();
  assert.deepEqual(body.availableStages, ['inquiry']);
});

test('settings: sinyal gagal dibaca tidak menjatuhkan halaman', async (t) => {
  const { app, cookie } = await setup(t, { signals: null });
  const res = await app.inject({ method: 'GET', url: '/v1/follow-up/settings', headers: { cookie } });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json().availableStages, ['inquiry']);
});

test('PUT jadwal tahap: tersimpan dengan tahapnya, jam digeser ke 08-20', async (t) => {
  const { app, cookie, saved } = await setup(t);
  const res = await app.inject({
    method: 'PUT', url: '/v1/follow-up/plans', headers: { cookie },
    payload: {
      stage: 'inquiry', productId: null,
      days: [{ slots: [{ hour: 6, mode: 'ai', goal: 'ingatkan' }] }, { slots: [] }, { slots: [{ hour: 22, mode: 'manual', text: 'Halo {nama}' }] }],
    },
  });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(saved[0].stage, 'inquiry');
  assert.deepEqual(saved[0].days.map((d) => d.slots.map((s) => s.hour)), [[8], [], [20]]);
});

test('PUT jadwal tahap: lebih dari 3 pesan atau dua pesan sehari ditolak', async (t) => {
  const { app, cookie, saved } = await setup(t);
  const one = { slots: [{ hour: 10, mode: 'ai', goal: 'ingatkan' }] };
  const four = await app.inject({ method: 'PUT', url: '/v1/follow-up/plans', headers: { cookie }, payload: { stage: 'payment', days: [one, one, one, one] } });
  assert.equal(four.statusCode, 400);
  assert.match(four.json().error, /3 pesan/);
  const twice = await app.inject({
    method: 'PUT', url: '/v1/follow-up/plans', headers: { cookie },
    payload: { stage: 'payment', days: [{ slots: [{ hour: 10, mode: 'ai' }, { hour: 15, mode: 'ai' }] }] },
  });
  assert.equal(twice.statusCode, 400);
  const bogus = await app.inject({ method: 'PUT', url: '/v1/follow-up/plans', headers: { cookie }, payload: { stage: 'waiting_internal', days: [one] } });
  assert.equal(bogus.statusCode, 400);
  assert.equal(saved.length, 0);
  // Tanpa tahap = jadwal lama (boleh 3 pesan sehari), tetap bisa disimpan/dihapus.
  const legacy = await app.inject({ method: 'PUT', url: '/v1/follow-up/plans', headers: { cookie }, payload: { days: [] } });
  assert.equal(legacy.statusCode, 200);
  assert.equal(saved[0].stage, null);
});

test('draf follow-up Bull Babe (tanpa order): brief tahap umum, persona company, tanpa frasa toko bangunan', async (t) => {
  const { app, cookie, seen } = await setup(t);
  const res = await app.inject({ method: 'POST', url: '/v1/follow-up/draft', headers: { cookie }, payload: { chatId: '628123@c.us' } });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(res.json().stage, 'inquiry');
  assert.match(res.json().text, /membership/);
  const call = seen.at(-1);
  assert.equal(call.purpose, 'follow_up');
  assert.match(call.prompt, /ATURAN PERCAKAPAN \(bawaan Agnee/);
  assert.match(call.prompt, /Rosa dari Bull Babe Capital/);
  assert.match(call.message, /POSISI CUSTOMER: customer berhenti membalas/);
  assert.match(call.message, /terakhir dibahas/);
  assert.match(call.message, /membership Bull Babe/);
  for (const banned of [/jumlah yang dibutuhkan/i, /lokasi kirim/i, /stok/i, /pilihan ukuran/i, /waktu kirim/i]) {
    assert.doesNotMatch(call.message, banned);
  }
});

test('draf follow-up dengan jadwal tahap umum tersimpan: pesan tulis-sendiri, tanpa model', async (t) => {
  const { app, cookie, seen } = await setup(t, {
    state: {
      schedulePlans: [{
        stage: 'inquiry', productId: null,
        days: [{ slots: [{ hour: 10, minute: 0, mode: 'manual', goal: 'ingatkan', text: 'Halo {nama}, masih penasaran soal membershipnya?' }] }],
      }],
    },
  });
  const before = seen.length;
  const res = await app.inject({ method: 'POST', url: '/v1/follow-up/draft', headers: { cookie }, payload: { chatId: '628123@c.us' } });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(res.json().text, 'Halo Sari, masih penasaran soal membershipnya?');
  assert.equal(res.json().dayCap, 1);
  assert.equal(seen.length, before);
});

test('settings + Postgres: sinyal fitur dibaca dari tabel asli', { skip: !DB_URL && 'DATABASE_URL tidak diset' }, async (t) => {
  const real = new Database({ connectionString: DB_URL, credentialsEncryptionKey: process.env.CREDENTIALS_ENCRYPTION_KEY, logger: { info() {}, warn() {} } });
  await real.connect();
  const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const { rows: [company] } = await real.pool.query(
    "INSERT INTO companies (slug, name) VALUES ($1, 'Uji P3') RETURNING id", [`p3-${stamp}`],
  );
  const companyId = company.id;
  t.after(async () => {
    await real.pool.query('DELETE FROM companies WHERE id = $1', [companyId]);
    await real.close();
  });
  const { app, cookie } = await setup(t, { companyId, real });
  const stagesNow = async () => (await app.inject({ method: 'GET', url: '/v1/follow-up/settings', headers: { cookie } })).json().availableStages;

  assert.deepEqual(await stagesNow(), ['inquiry'], 'company kosong (seperti Bull Babe)');

  // Katalog tanpa harga bukan katalog berharga; dengan harga baru dihitung.
  await real.pool.query("INSERT INTO catalog_items (company_id, name, price) VALUES ($1, 'Kelas tanpa harga', NULL)", [companyId]);
  assert.deepEqual(await stagesNow(), ['inquiry']);
  await real.pool.query("INSERT INTO catalog_items (company_id, name, price, active) VALUES ($1, 'Paket nonaktif', 100000, FALSE)", [companyId]);
  assert.deepEqual(await stagesNow(), ['inquiry']);
  await real.pool.query("INSERT INTO catalog_items (company_id, name, price) VALUES ($1, 'Paket Pro', 250000)", [companyId]);
  assert.deepEqual(await stagesNow(), ['inquiry', 'summary']);
  await real.pool.query('DELETE FROM catalog_items WHERE company_id = $1', [companyId]);

  // Rincian GRAND TOTAL terkirim: 40 hari lalu tidak dihitung, 2 hari lalu dihitung.
  await real.pool.query(
    "INSERT INTO outbound_replies (company_id, chat_id, author, body, created_at) VALUES ($1, 'x@c.us', 'ai', $2, NOW() - INTERVAL '40 days')",
    [companyId, 'Rincian\nGRAND TOTAL: Rp 100.000'],
  );
  assert.deepEqual(await stagesNow(), ['inquiry']);
  await real.pool.query(
    "INSERT INTO outbound_replies (company_id, chat_id, author, body, created_at) VALUES ($1, 'x@c.us', 'ai', $2, NOW() - INTERVAL '2 days')",
    [companyId, 'Rincian\ngrand   total: Rp 100.000'],
  );
  assert.deepEqual(await stagesNow(), ['inquiry', 'summary']);

  await real.pool.query(
    "INSERT INTO ai_sales_documents (company_id, chat_id, kind, number, total, payload) VALUES ($1, 'x@c.us', 'proforma', 'PF-1', 100000, '{}')",
    [companyId],
  );
  assert.deepEqual(await stagesNow(), ['inquiry', 'summary', 'proforma']);

  // Rekening pensiun tidak dihitung; rekening aktif dihitung.
  await real.pool.query("INSERT INTO payment_accounts (company_id, bank_name, account_number, status) VALUES ($1, 'BCA', '1234567890', 'retired')", [companyId]);
  assert.deepEqual(await stagesNow(), ['inquiry', 'summary', 'proforma']);
  await real.pool.query("UPDATE payment_accounts SET status = 'active' WHERE company_id = $1", [companyId]);
  assert.deepEqual(await stagesNow(), ['inquiry', 'summary', 'proforma', 'payment']);

  // Isian lama di companies juga dihitung.
  await real.pool.query('DELETE FROM payment_accounts WHERE company_id = $1', [companyId]);
  await real.pool.query("UPDATE companies SET payment_link = 'https://pay.example/p3' WHERE id = $1", [companyId]);
  assert.ok((await stagesNow()).includes('payment'));
});
