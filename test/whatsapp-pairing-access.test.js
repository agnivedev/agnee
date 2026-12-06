'use strict';

/**
 * Pairing WhatsApp adalah urusan supervisor.
 *
 * Tiga rute ini dulu terbuka untuk agent mana pun di company:
 *
 * - `GET /v1/whatsapp/qr` — siapa pun yang memegang QR-nya bisa memindainya
 *   dengan WhatsApp PRIBADInya; sejak itu nomor pribadi itulah yang terpasang
 *   di Agnee, chat pribadinya masuk ke inbox perusahaan, dan percakapan
 *   perusahaan berhenti.
 * - `POST /v1/whatsapp/qr-refresh` — memaksa QR baru.
 * - `POST /v1/whatsapp/logout` — memutus nomor perusahaan, menghentikan semua
 *   percakapan masuk dan keluar untuk SEMUA orang. Ini yang paling berat, dan
 *   baru terlihat saat memasang pagar untuk QR-nya.
 *
 * `GET /v1/whatsapp/status` sengaja TETAP terbuka: header inbox menampilkan
 * status koneksi, dan itu memang perlu dilihat agent.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildApp } = require('../src/server');

const COMPANY = 'company-1';
const SUPERVISOR = {
  id: 'sup-1', userId: 'sup-1', companyId: COMPANY,
  email: 'sup@pelanggan.test', displayName: 'Supervisor', role: 'owner', status: 'active',
  isPlatformAdmin: false,
};
const AGENT = {
  id: 'agent-1', userId: 'agent-1', companyId: COMPANY,
  email: 'agent@pelanggan.test', displayName: 'Agent', role: 'agent', status: 'active',
  isPlatformAdmin: false,
};

function fakeDatabase() {
  const users = [SUPERVISOR, AGENT];
  return {
    enabled: true, connected: true,
    async connect() {}, async close() {},
    status() { return { driver: 'postgresql', connected: true }; },
    async ping() { return { driver: 'postgresql', connected: true, enabled: true }; },
    async authenticateUser(email, password) {
      const user = users.find((item) => item.email === email);
      return user && password === 'password-123' ? user : null;
    },
    async getActiveSessionUser(userId) { return users.find((item) => item.id === userId) || null; },
    async setPresence() {},
    async getAiSettings() { return { enabled: true, modelChain: [] }; },
    async getCompanyConfig() { return { planStatus: 'active', knowledgeClient: 'bzone' }; },
  };
}

async function masuk(app, user) {
  const login = await app.inject({
    method: 'POST', url: '/v1/auth/login',
    payload: { email: user.email, password: 'password-123' },
  });
  assert.equal(login.statusCode, 200);
  return login.headers['set-cookie'].split(';')[0];
}

const RUTE_PAIRING = [
  ['GET', '/v1/whatsapp/qr'],
  ['POST', '/v1/whatsapp/qr-refresh'],
  ['POST', '/v1/whatsapp/logout'],
  ['GET', '/v1/whatsapp/pairing-code'],
  // Body-nya diisi: skema divalidasi sebelum pemeriksaan peran, dan yang diuji
  // di sini adalah perannya.
  ['POST', '/v1/whatsapp/pairing-code', { phoneNumber: '6281234567890' }],
];

test('agent ditolak di semua rute pairing WhatsApp', async (t) => {
  const app = await buildApp({
    logger: false, startupEnabled: false, demoMode: true,
    database: fakeDatabase(), sessionSecret: 'pairing-1',
  });
  t.after(() => app.close());

  const cookie = await masuk(app, AGENT);
  for (const [method, url, payload] of RUTE_PAIRING) {
    const res = await app.inject({ method, url, headers: { cookie }, payload });
    assert.equal(res.statusCode, 403, `${method} ${url} seharusnya 403 untuk agent`);
  }
});

test('supervisor tidak ditolak di rute yang sama', async (t) => {
  const app = await buildApp({
    logger: false, startupEnabled: false, demoMode: true,
    database: fakeDatabase(), sessionSecret: 'pairing-2',
  });
  t.after(() => app.close());

  const cookie = await masuk(app, SUPERVISOR);
  for (const [method, url, payload] of RUTE_PAIRING) {
    const res = await app.inject({ method, url, headers: { cookie }, payload });
    // Boleh gagal karena mode demo atau client belum siap — yang tidak boleh
    // adalah ditolak karena perannya.
    assert.notEqual(res.statusCode, 403, `${method} ${url} tidak boleh 403 untuk supervisor`);
  }
});

test('status koneksi tetap bisa dilihat agent', async (t) => {
  const app = await buildApp({
    logger: false, startupEnabled: false, demoMode: true,
    database: fakeDatabase(), sessionSecret: 'pairing-3',
  });
  t.after(() => app.close());

  const cookie = await masuk(app, AGENT);
  const res = await app.inject({ method: 'GET', url: '/v1/whatsapp/status', headers: { cookie } });
  assert.equal(res.statusCode, 200);
});

test('status per nomor: connectionId memilih nomornya, nomor company lain 404', async (t) => {
  // Dulu status selalu nomor utama, jadi dialog pairing nomor kedua menampilkan
  // keadaan nomor pertama — dan "Ganti nomor" di sana memutus nomor utama.
  const database = fakeDatabase();
  database.listWhatsappConnections = async (companyId) => (companyId === COMPANY ? [
    { id: 'conn-utama', connectionKey: 'whatsapp-main', isActive: true },
    { id: 'conn-kedua', connectionKey: 'whatsapp-2', isActive: true },
  ] : []);
  const app = await buildApp({
    logger: false, startupEnabled: false, demoMode: true, database, sessionSecret: 'pairing-4',
  });
  t.after(() => app.close());

  const cookie = await masuk(app, SUPERVISOR);
  const utama = await app.inject({ method: 'GET', url: '/v1/whatsapp/status', headers: { cookie } });
  assert.equal(utama.json().connectionId, 'conn-utama');
  const kedua = await app.inject({ method: 'GET', url: '/v1/whatsapp/status?connectionId=conn-kedua', headers: { cookie } });
  assert.equal(kedua.statusCode, 200);
  assert.equal(kedua.json().connectionId, 'conn-kedua');
  const asing = await app.inject({ method: 'GET', url: '/v1/whatsapp/status?connectionId=conn-company-lain', headers: { cookie } });
  assert.equal(asing.statusCode, 404);
});

test('tanpa connectionId: nomor utama yang nonaktif dilewati, nomor aktif dipilih', async (t) => {
  // 26 Nov: dialog pairing Bull Babe tanpa ?connect= menyalakan 'WhatsApp utama'
  // yang sudah dinonaktifkan; QR yang dipindai milik nomor yang salah.
  const database = fakeDatabase();
  let rows = [
    { id: 'conn-utama', connectionKey: 'whatsapp-main', isActive: false },
    { id: 'conn-kedua', connectionKey: 'whatsapp-2', isActive: true },
  ];
  database.listWhatsappConnections = async (companyId) => (companyId === COMPANY ? rows : []);
  const app = await buildApp({
    logger: false, startupEnabled: false, demoMode: true, database, sessionSecret: 'pairing-5',
  });
  t.after(() => app.close());

  const cookie = await masuk(app, SUPERVISOR);
  const aktif = await app.inject({ method: 'GET', url: '/v1/whatsapp/status', headers: { cookie } });
  assert.equal(aktif.json().connectionId, 'conn-kedua');

  // Nomor nonaktif tetap bisa dituju secara eksplisit.
  const eksplisit = await app.inject({ method: 'GET', url: '/v1/whatsapp/status?connectionId=conn-utama', headers: { cookie } });
  assert.equal(eksplisit.json().connectionId, 'conn-utama');

  // Semua nonaktif: tetap nomor utama, seperti sebelumnya.
  rows = rows.map((row) => ({ ...row, isActive: false }));
  const semuaMati = await app.inject({ method: 'GET', url: '/v1/whatsapp/status', headers: { cookie } });
  assert.equal(semuaMati.json().connectionId, 'conn-utama');
});

test('QR belum siap: 404 terstruktur dengan fase, bukan teks mentah; QR yang ada sampai ke dialog (4 Des)', async (t) => {
  const database = fakeDatabase();
  database.listWhatsappConnections = async (companyId) => (companyId === COMPANY ? [
    { id: 'conn-utama', connectionKey: 'whatsapp-main', isActive: true },
    { id: 'conn-xl', connectionKey: 'whatsapp-2', isActive: true },
  ] : []);
  const app = await buildApp({
    logger: false, startupEnabled: false, demoMode: false, database, sessionSecret: 'pairing-qr',
  });
  t.after(() => app.close());
  const manager = app.whatsappManager;
  const entry = manager._getEntry('conn-xl', COMPANY);
  // Client hidup tapi masih menyala ulang setelah WhatsApp mengeluarkan perangkat.
  entry.client = { pupPage: { isClosed: () => true }, destroy: async () => {} };
  entry.state.phase = 'starting';
  entry.state.disconnectReason = 'LOGOUT';

  const cookie = await masuk(app, SUPERVISOR);
  const belum = await app.inject({ method: 'POST', url: '/v1/whatsapp/qr-refresh', headers: { cookie }, payload: { connectionId: 'conn-xl' } });
  assert.equal(belum.statusCode, 404);
  assert.equal(belum.json().code, 'qr_not_ready');
  assert.equal(belum.json().phase, 'starting');
  assert.equal(belum.json().disconnectReason, 'LOGOUT');
  assert.doesNotMatch(belum.json().error, /QR is not available/);

  await manager._setCurrentQr('conn-xl', 'ref-xl', 'event', null);
  const ada = await app.inject({ method: 'POST', url: '/v1/whatsapp/qr-refresh', headers: { cookie }, payload: { connectionId: 'conn-xl' } });
  assert.equal(ada.statusCode, 200);
  assert.match(ada.json().qrDataUrl, /^data:image\/png/);
  const status = await app.inject({ method: 'GET', url: '/v1/whatsapp/status?connectionId=conn-xl', headers: { cookie } });
  assert.equal(status.json().phase, 'waiting_for_qr');
  assert.equal(status.json().hasQr, true);
  assert.equal(status.json().disconnectReason, 'LOGOUT');
});

test('memori server habis: qr-refresh tidak menyalakan Chromium, menjawab 503 low_memory (XL 4 Des)', async (t) => {
  const database = fakeDatabase();
  database.listWhatsappConnections = async (companyId) => (companyId === COMPANY ? [
    { id: 'conn-utama', connectionKey: 'whatsapp-main', isActive: true },
    { id: 'conn-xl', connectionKey: 'whatsapp-2', isActive: true },
  ] : []);
  const app = await buildApp({
    logger: false, startupEnabled: false, demoMode: false, database, sessionSecret: 'pairing-mem',
  });
  t.after(() => app.close());
  const manager = app.whatsappManager;
  manager.memoryProbe = () => ({ availableBytes: 50 * 1024 * 1024, source: 'test' });
  let started = 0;
  manager.startFor = async () => { started += 1; };

  const cookie = await masuk(app, SUPERVISOR);
  const res = await app.inject({ method: 'POST', url: '/v1/whatsapp/qr-refresh', headers: { cookie }, payload: { connectionId: 'conn-xl' } });
  assert.equal(res.statusCode, 503);
  assert.equal(res.json().code, 'low_memory');
  assert.equal(started, 0);
});
