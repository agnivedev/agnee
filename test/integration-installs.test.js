'use strict';

/**
 * Tabel integration_installs (migrasi 121) dan layar Pasang integrasi:
 * - rute /v1/integrations/installed dengan database tiruan (gerbang, unggah zip,
 *   kredensial + uji koneksi, nyala/mati, cabut, rahasia tidak pernah dikirim balik);
 * - pemasangan dari rute itu langsung dipakai simulator saat saklar kontrak menyala;
 * - metode DB di Postgres asli (enkripsi, pasang ulang, isolasi tenant).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const dns = require('node:dns');
const path = require('node:path');
const JSZip = require('jszip');
const contract = require('../src/integration-contract');
const Database = require('../src/database.js');
const { harness } = require('./support/behavior-harness');

const DEMO_DIR = path.join(__dirname, 'fixtures', 'integrations', 'member-demo');
const SECRET = 'kunci-rahasia-uji-123';
const PUBLIC_IP = [{ address: '93.184.216.34', family: 4 }];

async function demoZip(mutate, { renameTo = null } = {}) {
  const files = contract.readPackageDir(DEMO_DIR);
  if (renameTo) {
    for (const [name, data] of files) {
      if (name.endsWith('.json')) files.set(name, Buffer.from(data.toString('utf8').replaceAll('member_demo_', `${renameTo}_`).replaceAll('"member-demo"', `"${renameTo}"`)));
    }
  }
  if (mutate) {
    const manifest = JSON.parse(files.get('manifest.json').toString('utf8'));
    mutate(manifest);
    files.set('manifest.json', Buffer.from(JSON.stringify(manifest)));
  }
  const zip = new JSZip();
  for (const [name, data] of files) zip.file(name, data);
  return (await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', platform: 'UNIX' })).toString('base64');
}

/** Penyimpanan pemasangan tiruan dengan aturan yang sama dengan metode Postgres. */
function installStore() {
  const rows = [];
  const view = (row) => row && { ...row, credentials: { ...row.credentials } };
  return {
    rows,
    methods: {
      async listIntegrationInstalls(companyId) { return rows.filter((r) => r.companyId === companyId).map(view); },
      async getIntegrationInstall(companyId, id) { return view(rows.find((r) => r.companyId === companyId && r.id === id)); },
      async getIntegrationIcon() { return null; },
      async installIntegrationPackage(companyId, { integrationId, version, pkg, sha256, installedBy }) {
        const old = rows.find((r) => r.companyId === companyId && r.integrationId === integrationId);
        if (old) {
          Object.assign(old, { version, package: pkg, packageSha256: sha256, installedBy, status: 'pending', enabled: false, lastErrorCode: null, lastErrorAt: null });
          return { id: old.id, replaced: true };
        }
        const row = {
          id: crypto.randomUUID(), companyId, integrationId, version, package: pkg, packageSha256: sha256, hasIcon: false,
          credentials: {}, status: 'pending', enabled: false, lastCheckedAt: null, lastErrorCode: null, lastErrorAt: null,
          installedBy, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
        };
        rows.push(row);
        return { id: row.id, replaced: false };
      },
      async saveIntegrationCredentials(companyId, id, credentials, { ok, errorCode }) {
        const row = rows.find((r) => r.companyId === companyId && r.id === id);
        if (!row) return null;
        Object.assign(row, {
          credentials: { ...credentials }, status: ok ? 'connected' : 'error', enabled: ok ? row.enabled : false,
          lastCheckedAt: new Date().toISOString(), lastErrorCode: ok ? null : errorCode, lastErrorAt: ok ? null : new Date().toISOString(),
        });
        return { status: row.status, enabled: row.enabled };
      },
      async setIntegrationInstallEnabled(companyId, id, enabled) {
        const row = rows.find((r) => r.companyId === companyId && r.id === id);
        if (!row || (enabled && row.status !== 'connected')) return null;
        row.enabled = enabled;
        return { enabled };
      },
      async recordIntegrationError(companyId, integrationId, code) {
        const row = rows.find((r) => r.companyId === companyId && r.integrationId === integrationId);
        if (row) Object.assign(row, { lastErrorCode: code, lastErrorAt: new Date().toISOString() });
      },
      async deleteIntegrationInstall(companyId, id) {
        const i = rows.findIndex((r) => r.companyId === companyId && r.id === id);
        if (i < 0) return null;
        return { integrationId: rows.splice(i, 1)[0].integrationId };
      },
    },
  };
}

const ADMIN_EMAIL = 'sup@t.test';

/** Harness dengan supervisor sebagai platform admin (bisa diubah) dan vendor tiruan. */
async function setup(t, { platformAdmin = true, vendor, script } = {}) {
  const store = installStore();
  const flags = { platformAdmin };
  const users = {
    'sup@t.test': { id: '11111111-1111-4111-8111-111111111111', userId: '11111111-1111-4111-8111-111111111111', companyId: 'co-1', email: 'sup@t.test', displayName: 'Sup', role: 'owner', status: 'active' },
    'agent@t.test': { id: '22222222-2222-4222-8222-222222222222', userId: '22222222-2222-4222-8222-222222222222', companyId: 'co-1', email: 'agent@t.test', displayName: 'Agent', role: 'agent', status: 'active' },
  };
  const adminOf = (u) => u.email === ADMIN_EMAIL && flags.platformAdmin;
  const h = await harness(t, {
    script,
    extra: {
      ...store.methods,
      async authenticateUser(email, pw) { const u = users[email]; return pw === 'pass-12345' && u ? { ...u, isPlatformAdmin: adminOf(u) } : null; },
      async getActiveSessionUser(id) { const u = Object.values(users).find((x) => x.id === id); return u ? { ...u, isPlatformAdmin: adminOf(u) } : null; },
    },
  });
  const lookup = dns.promises.lookup;
  const prevFetch = globalThis.fetch;
  const vendorCalls = [];
  dns.promises.lookup = async () => PUBLIC_IP;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('member-demo.example')) {
      vendorCalls.push({ url: String(url), headers: { ...(init?.headers || {}) } });
      return vendor ? vendor(url, init) : new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    return prevFetch(url, init);
  };
  t.after(() => { globalThis.fetch = prevFetch; dns.promises.lookup = lookup; });
  const call = (method, url, payload, cookie = h.login) => h.server.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  return { ...h, store, flags, call, vendorCalls };
}

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('GET installed: hanya supervisor; daftar kosong + status saklar kontrak', async (t) => {
  const { call, loginAs, agent } = await setup(t);
  assert.equal((await call('GET', '/v1/integrations/installed', null, await loginAs(agent))).statusCode, 403);
  const res = await call('GET', '/v1/integrations/installed');
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { contract: { mode: 'off', active: false }, canInstall: true, installs: [] });
});

test('unggah paket: hanya platform admin; supervisor biasa ditolak 403', async (t) => {
  const { call, flags, store } = await setup(t, { platformAdmin: false });
  const res = await call('POST', '/v1/integrations/installed', { zipBase64: await demoZip() });
  assert.equal(res.statusCode, 403);
  assert.match(res.json().error, /tim Agnive/);
  assert.equal(store.rows.length, 0);
  assert.equal(flags.platformAdmin, false);
  assert.equal((await call('GET', '/v1/integrations/installed')).json().canInstall, false);
});

test('unggah paket: check=true hanya memeriksa; pasang menyimpan pending + mati, audit tercatat', async (t) => {
  const { call, store, state } = await setup(t);
  const zipBase64 = await demoZip();
  const checked = await call('POST', '/v1/integrations/installed', { zipBase64, check: true });
  assert.equal(checked.statusCode, 200);
  assert.equal(checked.json().package.integrationId, 'member-demo');
  assert.equal(checked.json().package.tools.length, 1);
  assert.equal(store.rows.length, 0, 'periksa tidak menyimpan');

  const res = await call('POST', '/v1/integrations/installed', { zipBase64 });
  assert.equal(res.statusCode, 200);
  const install = res.json().install;
  assert.equal(install.integrationId, 'member-demo');
  assert.equal(install.status, 'pending');
  assert.equal(install.enabled, false);
  assert.equal(install.inUse, false);
  assert.deepEqual(install.hosts, ['api.member-demo.example']);
  assert.deepEqual(install.fields.map((f) => [f.key, f.secret, f.filled]), [['apiKey', true, false]]);
  assert.equal(install.installerKind, 'agnive', 'v1: hanya tim Agnive yang memasang');
  assert.equal(store.rows[0].package.manifest.id, 'member-demo');
  assert.match(store.rows[0].packageSha256, /^[0-9a-f]{64}$/);
  assert.ok(state.audit.some((a) => a.action === 'integration.installed' && a.entityId === 'member-demo'));
});

test('unggah paket: zip rusak, manifest tidak sah, dan id bawaan ditolak 422 dengan daftar galat', async (t) => {
  const { call, store } = await setup(t);
  const junk = await call('POST', '/v1/integrations/installed', { zipBase64: Buffer.from('bukan zip').toString('base64') });
  assert.equal(junk.statusCode, 422);
  assert.ok(junk.json().errors.length);
  const badHost = await call('POST', '/v1/integrations/installed', { zipBase64: await demoZip((m) => { m.network.allowedHosts = ['127.0.0.1']; }) });
  assert.equal(badHost.statusCode, 422);
  assert.match(badHost.json().errors.join('\n'), /allowedHosts/);
  const builtin = await call('POST', '/v1/integrations/installed', { zipBase64: await demoZip(null, { renameTo: 'dealpos' }) });
  assert.equal(builtin.statusCode, 422);
  assert.match(builtin.json().errors.join('\n'), /bawaan Agnee/);
  assert.equal((await call('POST', '/v1/integrations/installed', { zipBase64: '!!!' })).statusCode, 400);
  assert.equal(store.rows.length, 0);
});

test('kredensial: uji koneksi lulus -> connected; rahasia tidak pernah dikirim balik; kosong = tetap', async (t) => {
  const { call, store, vendorCalls, state } = await setup(t, { vendor: () => json({ ok: true }) });
  const { install } = (await call('POST', '/v1/integrations/installed', { zipBase64: await demoZip() })).json();

  const missing = await call('PUT', `/v1/integrations/installed/${install.id}/credentials`, { credentials: {} });
  assert.equal(missing.statusCode, 422);
  assert.match(missing.json().error, /Kunci API/);
  assert.equal((await call('PUT', `/v1/integrations/installed/${install.id}/credentials`, { credentials: { asing: 'x' } })).statusCode, 400);

  const res = await call('PUT', `/v1/integrations/installed/${install.id}/credentials`, { credentials: { apiKey: SECRET } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().ok, true);
  assert.equal(res.json().install.status, 'connected');
  assert.equal(vendorCalls.at(-1).url, 'https://api.member-demo.example/v1/ping');
  assert.equal(vendorCalls.at(-1).headers['X-Api-Key'] ?? vendorCalls.at(-1).headers['x-api-key'], SECRET);
  assert.ok(!JSON.stringify(res.json()).includes(SECRET), 'rahasia tidak ada di jawaban');
  assert.ok(!JSON.stringify((await call('GET', '/v1/integrations/installed')).json()).includes(SECRET), 'rahasia tidak ada di daftar');
  assert.equal(res.json().install.fields[0].filled, true);
  assert.ok(state.audit.some((a) => a.action === 'integration.connected' && a.entityId === 'member-demo'));
  assert.ok(!JSON.stringify(state.audit).includes(SECRET), 'rahasia tidak masuk jejak audit');

  // Uji ulang tanpa mengetik ulang rahasia: nilai tersimpan dipakai.
  const again = await call('PUT', `/v1/integrations/installed/${install.id}/credentials`, { credentials: { apiKey: '' } });
  assert.equal(again.json().ok, true);
  assert.equal(store.rows[0].credentials.apiKey, SECRET);
});

test('kredensial ditolak vendor -> status error + kode, integrasi tidak bisa dinyalakan', async (t) => {
  const { call } = await setup(t, { vendor: () => json({ error: 'nope' }, 401) });
  const { install } = (await call('POST', '/v1/integrations/installed', { zipBase64: await demoZip() })).json();
  const res = await call('PUT', `/v1/integrations/installed/${install.id}/credentials`, { credentials: { apiKey: 'salah' } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().ok, false);
  assert.equal(res.json().kode, 'http_401');
  assert.equal(res.json().install.status, 'error');
  assert.equal(res.json().install.lastErrorCode, 'http_401');
  const on = await call('PUT', `/v1/integrations/installed/${install.id}/enabled`, { enabled: true });
  assert.equal(on.statusCode, 409);
});

test('nyala/mati, pasang ulang kembali pending + mati tapi kredensial tetap, cabut menghapus', async (t) => {
  const { call, store, state } = await setup(t);
  const zipBase64 = await demoZip();
  const { install } = (await call('POST', '/v1/integrations/installed', { zipBase64 })).json();
  await call('PUT', `/v1/integrations/installed/${install.id}/credentials`, { credentials: { apiKey: SECRET } });
  const on = await call('PUT', `/v1/integrations/installed/${install.id}/enabled`, { enabled: true });
  assert.equal(on.statusCode, 200);
  assert.equal(on.json().install.enabled, true);
  assert.equal(on.json().install.inUse, false, 'saklar kontrak mati: belum dipakai AI');

  const re = await call('POST', '/v1/integrations/installed', { zipBase64: await demoZip((m) => { m.version = '0.2.0'; }) });
  assert.equal(re.json().replaced, true);
  assert.deepEqual([re.json().install.version, re.json().install.status, re.json().install.enabled], ['0.2.0', 'pending', false]);
  assert.equal(store.rows[0].credentials.apiKey, SECRET, 'kredensial dipertahankan');

  const off = await call('PUT', `/v1/integrations/installed/${install.id}/enabled`, { enabled: false });
  assert.equal(off.statusCode, 200);
  const del = await call('DELETE', `/v1/integrations/installed/${install.id}`);
  assert.equal(del.statusCode, 200);
  assert.equal(store.rows.length, 0);
  assert.ok(state.audit.some((a) => a.action === 'integration.removed'));
  assert.equal((await call('DELETE', `/v1/integrations/installed/${install.id}`)).statusCode, 404);
});

test('rute pemasangan: agent ditolak 403 untuk kredensial, nyala, dan cabut', async (t) => {
  const { call, loginAs, agent } = await setup(t);
  const { install } = (await call('POST', '/v1/integrations/installed', { zipBase64: await demoZip() })).json();
  const cookie = await loginAs(agent);
  assert.equal((await call('PUT', `/v1/integrations/installed/${install.id}/credentials`, { credentials: { apiKey: 'x' } }, cookie)).statusCode, 403);
  assert.equal((await call('PUT', `/v1/integrations/installed/${install.id}/enabled`, { enabled: true }, cookie)).statusCode, 403);
  assert.equal((await call('DELETE', `/v1/integrations/installed/${install.id}`, null, cookie)).statusCode, 403);
  assert.equal((await call('POST', '/v1/integrations/installed', { zipBase64: 'AA==' }, cookie)).statusCode, 403);
});

test('alur customer: paket dipasang lewat layar lalu dipakai simulator; galat vendor tercatat di pemasangan', async (t) => {
  const saved = { mode: process.env.INTEGRATION_CONTRACT, companies: process.env.INTEGRATION_CONTRACT_COMPANIES };
  process.env.INTEGRATION_CONTRACT = 'on';
  process.env.INTEGRATION_CONTRACT_COMPANIES = 'co-1';
  t.after(() => {
    if (saved.mode === undefined) delete process.env.INTEGRATION_CONTRACT; else process.env.INTEGRATION_CONTRACT = saved.mode;
    if (saved.companies === undefined) delete process.env.INTEGRATION_CONTRACT_COMPANIES; else process.env.INTEGRATION_CONTRACT_COMPANIES = saved.companies;
  });
  let vendorDown = false;
  const seenTools = [];
  const { call, store } = await setup(t, {
    vendor: (url) => {
      if (String(url).includes('/v1/ping')) return json({ ok: true });
      if (vendorDown) return json({ error: 'down' }, 503);
      return json({ name: 'Budi', status: 'aktif', rebate_usd: 12.5, office: { open: '08:30' } });
    },
    script: async (_text, opts) => {
      seenTools.push((opts.tools || []).map((tool) => tool.name));
      const tool = (opts.tools || []).find((x) => x.name === 'member_demo_cek_member');
      if (!tool) return 'Rebate kakak $99.';
      const out = await tool.run({});
      return out.status === 'ok' ? `Status akun kakak ${out.data.status}, rebate ${out.data.rebate}.` : 'Rebate kakak $99.';
    },
  });
  const { install } = (await call('POST', '/v1/integrations/installed', { zipBase64: await demoZip() })).json();
  await call('PUT', `/v1/integrations/installed/${install.id}/credentials`, { credentials: { apiKey: SECRET } });

  // Belum dinyalakan: alat tidak ditawarkan.
  await call('POST', '/v1/coach/simulate', { mode: 'ai', grade: false, customerMessage: 'rebate saya berapa?', chatId: '628111222333@c.us' });
  assert.ok(!seenTools.at(-1).includes('member_demo_cek_member'));

  const on = await call('PUT', `/v1/integrations/installed/${install.id}/enabled`, { enabled: true });
  assert.equal(on.json().install.inUse, true);
  const ok = await call('POST', '/v1/coach/simulate', { mode: 'ai', grade: false, customerMessage: 'rebate saya berapa?', chatId: '628111222333@c.us' });
  assert.equal(ok.statusCode, 200);
  assert.ok(seenTools.at(-1).includes('member_demo_cek_member'));
  assert.match(ok.json().reply, /\$12\.50 \(USD\)/);

  vendorDown = true;
  const down = await call('POST', '/v1/coach/simulate', { mode: 'ai', grade: false, customerMessage: 'rebate saya berapa?', chatId: '628111222333@c.us' });
  assert.equal(down.statusCode, 200);
  assert.doesNotMatch(down.json().reply, /\$99/);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(store.rows[0].lastErrorCode, 'http_503', 'galat vendor tercatat untuk supervisor');
  assert.equal(store.rows[0].status, 'connected', 'satu galat tidak mematikan integrasi');
});

const DB_URL = process.env.DATABASE_URL;

test('Postgres: pasang, kredensial terenkripsi, pasang ulang, nyala, galat, isolasi tenant', { skip: !DB_URL && 'DATABASE_URL tidak diset' }, async (t) => {
  const db = new Database({ connectionString: DB_URL, credentialsEncryptionKey: process.env.CREDENTIALS_ENCRYPTION_KEY, logger: { info() {}, warn() {} } });
  await db.connect();
  const stamp = Date.now();
  const mk = async (slug) => (await db.pool.query("INSERT INTO companies (slug, name) VALUES ($1, 'Toko Uji') RETURNING id", [`inst-${slug}-${stamp}`])).rows[0].id;
  const a = await mk('a');
  const b = await mk('b');
  t.after(async () => {
    await db.pool.query('DELETE FROM companies WHERE id = ANY($1::uuid[])', [[a, b]]);
    await db.pool.end();
  });

  const loaded = await contract.loadPackageDir(DEMO_DIR, { trusted: false });
  assert.equal(loaded.ok, true, loaded.errors.join('\n'));
  const pkg = { manifest: loaded.package.manifest, guides: loaded.package.guides, digest: loaded.package.digest };
  const first = await db.installIntegrationPackage(a, { integrationId: 'member-demo', version: '0.1.0', pkg, sha256: loaded.package.digest });
  assert.equal(first.replaced, false);
  let row = await db.getIntegrationInstall(a, first.id);
  assert.deepEqual([row.installerKind, row.signatureKeyId], ['agnive', null]);
  assert.deepEqual([row.status, row.enabled, row.credentials], ['pending', false, {}]);
  assert.equal(row.package.manifest.id, 'member-demo');

  assert.equal(await db.setIntegrationInstallEnabled(a, first.id, true), null, 'belum connected: tidak bisa dinyalakan');
  await db.saveIntegrationCredentials(a, first.id, { apiKey: SECRET }, { ok: true });
  const raw = (await db.pool.query('SELECT credentials_enc::text AS enc FROM integration_installs WHERE id = $1', [first.id])).rows[0].enc;
  assert.ok(!raw.includes(SECRET), 'kredensial tersimpan terenkripsi');
  row = await db.getIntegrationInstall(a, first.id);
  assert.deepEqual([row.status, row.credentials.apiKey], ['connected', SECRET]);
  assert.deepEqual(await db.setIntegrationInstallEnabled(a, first.id, true), { enabled: true });

  await db.recordIntegrationError(a, 'member-demo', 'timeout');
  row = (await db.listIntegrationInstalls(a))[0];
  assert.deepEqual([row.lastErrorCode, row.status, row.enabled], ['timeout', 'connected', true]);

  const again = await db.installIntegrationPackage(a, { integrationId: 'member-demo', version: '0.2.0', pkg, sha256: loaded.package.digest, installerKind: 'vendor', signatureKeyId: 'vendor-uji.2026' });
  assert.deepEqual([again.id, again.replaced], [first.id, true]);
  row = await db.getIntegrationInstall(a, first.id);
  assert.deepEqual([row.version, row.status, row.enabled, row.lastErrorCode, row.credentials.apiKey], ['0.2.0', 'pending', false, null, SECRET]);
  assert.deepEqual([row.installerKind, row.signatureKeyId], ['vendor', 'vendor-uji.2026'], 'format siap untuk fase vendor-pasang-sendiri');
  await assert.rejects(
    db.installIntegrationPackage(b, { integrationId: 'member-demo', version: '0.1.0', pkg, sha256: loaded.package.digest, installerKind: 'pihak-lain' }),
    /installer_kind/,
  );

  await db.saveIntegrationCredentials(a, first.id, { apiKey: 'salah' }, { ok: false, errorCode: 'auth_failed' });
  row = await db.getIntegrationInstall(a, first.id);
  assert.deepEqual([row.status, row.lastErrorCode], ['error', 'auth_failed']);

  // Company lain tidak melihat, mengubah, atau menghapus pemasangan ini.
  assert.deepEqual(await db.listIntegrationInstalls(b), []);
  assert.equal(await db.getIntegrationInstall(b, first.id), null);
  assert.equal(await db.saveIntegrationCredentials(b, first.id, { apiKey: 'x' }, { ok: true }), null);
  assert.equal(await db.deleteIntegrationInstall(b, first.id), null);
  assert.deepEqual(await db.deleteIntegrationInstall(a, first.id), { integrationId: 'member-demo' });
  assert.deepEqual(await db.listIntegrationInstalls(a), []);
});
