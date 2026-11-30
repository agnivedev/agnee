'use strict';

/**
 * Nomor WhatsApp promosi per bahasa: validasi, PATCH /v1/superhuman/companies/:id
 * (dengan jejak audit), dan endpoint publik yang dibaca situs.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildApp } = require('../src/server');
const { normalizePromoNumbers, normalizePhoneDigits, publicPromoNumbers } = require('../src/promo-numbers');

test('normalizePhoneDigits: hanya internasional 8-15 angka tanpa 0 di depan', () => {
  assert.equal(normalizePhoneDigits('+63 955 822 4733'), '639558224733');
  assert.equal(normalizePhoneDigits('6287780728233'), '6287780728233');
  assert.equal(normalizePhoneDigits('(62) 877-8072-8233'), '6287780728233');
  assert.equal(normalizePhoneDigits('087780728233'), null);   // format lokal
  assert.equal(normalizePhoneDigits('1234567'), null);        // terlalu pendek
  assert.equal(normalizePhoneDigits('1234567890123456'), null); // terlalu panjang
  assert.equal(normalizePhoneDigits('62abc7780728233'), null);
  assert.equal(normalizePhoneDigits('https://wa.me/6287'), null);
  assert.equal(normalizePhoneDigits(''), null);
  assert.equal(normalizePhoneDigits(null), null);
});

test('normalizePromoNumbers: urutan terjaga, bahasa kosong dilepas, kode bahasa dinormalkan', () => {
  const { value } = normalizePromoNumbers({
    ID: [{ number: '+62 877-8072-8233', label: ' XL ' }, '639558224733'],
    en: [{ number: '639558224733' }],
    default: [],
  });
  assert.deepEqual(value, {
    id: [{ number: '6287780728233', label: 'XL', active: true }, { number: '639558224733', label: '', active: true }],
    en: [{ number: '639558224733', label: '', active: true }],
  });
  assert.deepEqual(normalizePromoNumbers({}).value, {});
});

test('normalizePromoNumbers: active true/false/absen, nonaktif tetap tersimpan', () => {
  const { value } = normalizePromoNumbers({
    id: [
      { number: '6287780728233', label: 'XL', active: true },
      { number: '639558224733', label: 'Rosa cadangan', active: false },
      { number: '6281234567890', label: 'tanpa field' },
      { number: '6281234567891', active: null },
    ],
  });
  assert.deepEqual(value.id.map((row) => row.active), [true, false, true, true]);
  // Bahasa yang semua nomornya nonaktif tetap tersimpan (konsol masih menampilkannya).
  assert.deepEqual(normalizePromoNumbers({ en: [{ number: '639558224733', active: false }] }).value,
    { en: [{ number: '639558224733', label: '', active: false }] });
});

test('normalizePromoNumbers: menolak masukan buruk', () => {
  const bad = (input, pattern) => assert.match(normalizePromoNumbers(input).error || '', pattern);
  bad(null, /objek/);
  bad([], /objek/);
  bad({ indonesia: [] }, /Kode bahasa/);
  bad({ id: '6287780728233' }, /daftar/);
  bad({ id: ['0877'] }, /tidak valid/);
  bad({ id: ['6287780728233', '+62 8778 0728 233'] }, /dua kali/);
  bad({ id: Array.from({ length: 6 }, (_, n) => `62877807282${30 + n}`) }, /maksimal 5/);
  bad({ ID: ['6287780728233'], id: ['6287780728233'] }, /dua kali/);
  bad({ id: [{ number: '6287780728233', label: 'x'.repeat(41) }] }, /Label/);
  bad({ id: [{ number: '6287780728233', active: 'false' }] }, /true atau false/);
  bad({ id: [{ number: '6287780728233', active: 0 }] }, /true atau false/);
  const many = {};
  for (let n = 0; n < 13; n += 1) many[`a${String.fromCharCode(97 + n)}`] = ['6287780728233'];
  bad(many, /Maksimal 12/);
});

test('publicPromoNumbers: hanya angka, label tidak bocor', () => {
  assert.deepEqual(
    publicPromoNumbers({ id: [{ number: '628111', label: 'rahasia' }], en: [] }),
    { id: ['628111'] },
  );
  assert.deepEqual(publicPromoNumbers(null), {});
});

test('publicPromoNumbers: hanya nomor aktif, data lama tanpa active dianggap aktif', () => {
  assert.deepEqual(publicPromoNumbers({
    id: [
      { number: '639558224733', label: 'Rosa', active: false },
      { number: '6287780728233', label: 'XL', active: true },
      { number: '6281234567890', label: 'lama' },
    ],
  }), { id: ['6287780728233', '6281234567890'] });
});

test('publicPromoNumbers: bahasa tanpa nomor aktif hilang supaya situs jatuh ke default', () => {
  const out = publicPromoNumbers({
    id: [{ number: '6287780728233', label: 'XL', active: false }],
    en: [{ number: '639558224733', label: 'Rosa', active: true }],
    default: [{ number: '639558224733', label: 'Rosa', active: true }],
  });
  assert.deepEqual(out, { en: ['639558224733'], default: ['639558224733'] });
  assert.equal('id' in out, false);
  // Semua nonaktif = objek kosong, situs memakai bawaan kodenya.
  assert.deepEqual(publicPromoNumbers({ id: [{ number: '628111', active: false }] }), {});
});

const COMPANY_ID = '11111111-2222-3333-4444-555555555555';
const STAFF = {
  id: 'staff-1', userId: 'staff-1', companyId: 'company-1',
  email: 'staf@agnive.co', displayName: 'Staf Agnive', role: 'owner', status: 'active',
  isPlatformAdmin: true,
};

function fakeDatabase() {
  const audits = [];
  const company = {
    id: COMPANY_ID, slug: 'bull-babe', name: 'Bull Babe', plan: 'company', status: 'active', planStatus: 'active',
    trialEndsAt: null, createdAt: new Date().toISOString(), aiMessageCount: 0, aiMessageLimit: 500,
    aiCountResetAt: null, maxUsers: 3, maxPlaybooks: 1, maxWhatsapp: 2, activeUsers: 1, whatsappNumbers: 0,
    lastInboundAt: null, costUsd30d: 0, timezone: 'Asia/Jakarta', knowledgeClient: 'agnee', inbound30d: 0,
    promoNumbers: {},
  };
  const detail = () => ({ company: { ...company }, members: [], connections: [], usage: [] });
  return {
    audits, company,
    enabled: true, connected: true,
    async connect() {}, async close() {},
    status() { return { driver: 'postgresql', connected: true }; },
    async authenticateUser(email, password) { return email === STAFF.email && password === 'password-123' ? STAFF : null; },
    async getActiveSessionUser() { return STAFF; },
    async setPresence() {},
    async listTeamMembers() { return [STAFF]; },
    async resolveCompanyId() { return COMPANY_ID; },
    async getPlatformCompany(id) { return id === COMPANY_ID ? detail() : null; },
    async updatePlatformCompany(id, patch) {
      if (id !== COMPANY_ID) return null;
      Object.assign(company, patch);
      return detail();
    },
    async getPromoNumbersBySlug(slug) {
      return slug.toLowerCase() === company.slug
        ? { slug: company.slug, promoNumbers: company.promoNumbers, updatedAt: '2026-11-28T00:00:00Z' } : null;
    },
    async recordAuditLog(entry, companyId) { audits.push({ ...entry, companyId }); return entry; },
  };
}

async function setup(t) {
  const database = fakeDatabase();
  const app = await buildApp({ logger: false, startupEnabled: false, demoMode: true, database, sessionSecret: 'promo-numbers' });
  t.after(() => app.close());
  const login = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: STAFF.email, password: 'password-123' } });
  const cookie = login.headers['set-cookie'].split(';')[0];
  const patch = (payload) => app.inject({
    method: 'PATCH', url: `/v1/superhuman/companies/${COMPANY_ID}`, headers: { cookie }, payload,
  });
  return { app, database, patch };
}

test('PATCH promoNumbers: tersimpan ternormalisasi, tampil di detail, dan tercatat di audit', async (t) => {
  const { database, patch } = await setup(t);
  const res = await patch({ promoNumbers: { default: [{ number: '+63 955 822 4733', label: 'Rosa Filipina' }] } });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json().company.promoNumbers, { default: [{ number: '639558224733', label: 'Rosa Filipina', active: true }] });
  assert.equal(database.audits.length, 1);
  assert.equal(database.audits[0].action, 'platform.company.updated');
  assert.deepEqual(database.audits[0].metadata.changes.promoNumbers.dari, {});
  assert.equal(database.audits[0].metadata.changes.promoNumbers.ke.default[0].number, '639558224733');

  // Menyimpan nilai yang sama tidak menambah jejak.
  const again = await patch({ promoNumbers: { default: [{ number: '639558224733', label: 'Rosa Filipina' }] } });
  assert.equal(again.statusCode, 200);
  assert.equal(database.audits.length, 1);

  // Menonaktifkan nomor adalah perubahan nyata: tersimpan dan tercatat.
  const off = await patch({ promoNumbers: { default: [{ number: '639558224733', label: 'Rosa Filipina', active: false }] } });
  assert.equal(off.statusCode, 200);
  assert.equal(off.json().company.promoNumbers.default[0].active, false);
  assert.equal(database.audits.length, 2);
  assert.equal(database.audits[1].metadata.changes.promoNumbers.ke.default[0].active, false);
});

test('PATCH promoNumbers: active bukan boolean ditolak 400', async (t) => {
  const { database, patch } = await setup(t);
  const res = await patch({ promoNumbers: { id: [{ number: '6287780728233', active: 'ya' }] } });
  assert.equal(res.statusCode, 400);
  assert.match(res.json().error, /true atau false/);
  assert.deepEqual(database.company.promoNumbers, {});
});

test('PATCH promoNumbers: nomor tak valid ditolak 400 dan tidak menyimpan apa pun', async (t) => {
  const { database, patch } = await setup(t);
  const res = await patch({ promoNumbers: { id: ['087780728233'] } });
  assert.equal(res.statusCode, 400);
  assert.match(res.json().error, /tidak valid/);
  assert.deepEqual(database.company.promoNumbers, {});
  assert.equal(database.audits.length, 0);
});

test('PATCH promoNumbers: hanya platform admin', async (t) => {
  const { app } = await setup(t);
  const res = await app.inject({ method: 'PATCH', url: `/v1/superhuman/companies/${COMPANY_ID}`, payload: { promoNumbers: {} } });
  assert.equal(res.statusCode, 401);
});

test('GET /v1/public/promo-numbers/:slug: publik, hanya angka, 404 untuk slug tak dikenal', async (t) => {
  const { app, patch } = await setup(t);
  await patch({ promoNumbers: {
    id: [{ number: '6287780728233', label: 'XL (internal)' }, { number: '639558224733', label: 'Rosa' }],
    en: [{ number: '639558224733', label: 'Rosa' }],
  } });
  const res = await app.inject({ method: 'GET', url: '/v1/public/promo-numbers/Bull-Babe' }); // tanpa cookie
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['cache-control'], 'public, max-age=60');
  assert.deepEqual(res.json().numbers, { id: ['6287780728233', '639558224733'], en: ['639558224733'] });
  assert.doesNotMatch(res.body, /internal|Rosa/);

  assert.equal((await app.inject({ method: 'GET', url: '/v1/public/promo-numbers/tidak-ada' })).statusCode, 404);
  assert.equal((await app.inject({ method: 'GET', url: '/v1/public/promo-numbers/a%20b' })).statusCode, 400);
});

test('GET /v1/public/promo-numbers/:slug: nomor nonaktif tidak keluar, bahasa kosong jatuh ke default', async (t) => {
  const { app, patch } = await setup(t);
  await patch({ promoNumbers: {
    id: [{ number: '6287780728233', label: 'XL (internal)', active: false }],
    en: [
      { number: '6281234567890', label: 'Cadangan EN', active: false },
      { number: '639558224733', label: 'Rosa', active: true },
    ],
    default: [{ number: '639558224733', label: 'Rosa' }],
  } });
  const res = await app.inject({ method: 'GET', url: '/v1/public/promo-numbers/bull-babe' });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json().numbers, { en: ['639558224733'], default: ['639558224733'] });
  // Bentuk tetap { lang: [digit...] } yang dibaca plugin WordPress; label dan status tidak bocor.
  assert.doesNotMatch(res.body, /internal|Rosa|Cadangan|active|6287780728233|6281234567890/);
});
