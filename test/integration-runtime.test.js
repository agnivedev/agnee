'use strict';

/**
 * Runtime HTTP deklaratif: batas host, DNS privat, redirect, ukuran, waktu, sensor rahasia, token.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const contract = require('../src/integration-contract.js');
const runtime = require('../src/integration-runtime.js');

const demo = () => JSON.parse(contract.readPackageDir(path.join(__dirname, 'fixtures', 'integrations', 'member-demo')).get('manifest.json').toString('utf8'));
const dealpos = () => JSON.parse(contract.readPackageDir(path.join(__dirname, '..', 'integrations', 'dealpos')).get('manifest.json').toString('utf8'));
const PUBLIC = async () => [{ address: '93.184.216.34', family: 4 }];
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const creds = { apiKey: 'kunci-rahasia-123' };
const ctx = { phone: '628111222333' };

test('panggilan sukses: header kunci API, nomor chat dari konteks, hasil bertipe', async () => {
  const calls = [];
  const out = await runtime.callTool(demo(), 'member_demo_cek_member', {}, {
    credentials: creds, context: ctx, lookup: PUBLIC,
    fetchImpl: async (url, init) => { calls.push({ url, init }); return json({ name: 'Budi', status: 'aktif', rebate_usd: 3 }); },
  });
  assert.equal(out.status, 'ok');
  assert.equal(out.data.rebate, '$3 (USD)');
  assert.equal(calls[0].url, 'https://api.member-demo.example/v1/member?phone=628111222333');
  assert.equal(calls[0].init.headers['x-api-key'], 'kunci-rahasia-123');
  assert.equal(calls[0].init.redirect, 'manual');
  assert.ok(!calls[0].url.includes('kunci-rahasia'), 'rahasia tidak di URL');
});

test('host kredensial di luar allow-list: tidak ada panggilan jaringan', async () => {
  let called = false;
  const out = await runtime.callTool(dealpos(), 'dealpos_cari_varian', { barang: 'MU 480' }, {
    credentials: { host: 'evil.example.com', clientId: 'a', clientSecret: 'bbbb' }, lookup: PUBLIC,
    fetchImpl: async () => { called = true; return json({}); },
  });
  assert.equal(out.status, 'integration_error');
  assert.equal(out.kode, 'host_blocked');
  assert.equal(called, false);
});

test('host yang di-resolve ke alamat privat diblokir (SSRF lewat DNS)', async () => {
  for (const address of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '::1', '::ffff:192.168.1.1', 'fd00::1']) {
    let called = false;
    const out = await runtime.callTool(demo(), 'member_demo_cek_member', {}, {
      credentials: creds, context: ctx, lookup: async () => [{ address }],
      fetchImpl: async () => { called = true; return json({}); },
    });
    assert.equal(out.kode, 'host_blocked', address);
    assert.equal(called, false, address);
  }
});

test('redirect tidak diikuti, jawaban besar dipotong, bukan JSON = galat', async () => {
  const run = (fetchImpl) => runtime.callTool(demo(), 'member_demo_cek_member', {}, { credentials: creds, context: ctx, lookup: PUBLIC, fetchImpl });
  assert.equal((await run(async () => new Response(null, { status: 302, headers: { location: 'http://10.0.0.1/' } }))).kode, 'redirect');
  assert.equal((await run(async () => new Response('x'.repeat(60_000), { status: 200 }))).kode, 'too_large');
  assert.equal((await run(async () => new Response('<html>', { status: 200 }))).kode, 'bad_response');
  assert.equal((await run(async () => json({}, 429))).kode, 'rate_limited');
  assert.equal((await run(async () => { throw new TypeError('fetch failed'); })).kode, 'network');
});

test('batas waktu: panggilan yang menggantung jadi galat timeout', async () => {
  const m = demo();
  m.network.timeoutMs = 1000;
  const started = Date.now();
  const out = await runtime.callTool(m, 'member_demo_cek_member', {}, {
    credentials: creds, context: ctx, lookup: PUBLIC,
    fetchImpl: (_url, init) => new Promise((_r, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('a'), { name: 'AbortError' })))),
  });
  assert.equal(out.kode, 'timeout');
  assert.ok(Date.now() - started < 3000);
});

test('konteks chat kosong (simulator tanpa nomor): galat no_context, tidak memanggil', async () => {
  let called = false;
  const out = await runtime.callTool(demo(), 'member_demo_cek_member', {}, { credentials: creds, context: {}, lookup: PUBLIC, fetchImpl: async () => { called = true; return json({}); } });
  assert.equal(out.kode, 'no_context');
  assert.equal(called, false);
});

test('galat tidak membawa pesan vendor, URL, atau rahasia', async () => {
  const out = await runtime.callTool(demo(), 'member_demo_cek_member', {}, {
    credentials: creds, context: ctx, lookup: PUBLIC,
    fetchImpl: async () => json({ error: 'kunci-rahasia-123 salah untuk https://api.member-demo.example' }, 401),
  });
  const text = JSON.stringify(out);
  assert.equal(out.kode, 'http_401');
  assert.ok(!text.includes('kunci-rahasia') && !text.includes('https://'), text);
});

test('input dari model divalidasi terhadap skema alat', async () => {
  const out = await runtime.callTool(dealpos(), 'dealpos_cari_varian', { barang: 'x', hapus: true }, { credentials: {}, lookup: PUBLIC, fetchImpl: async () => json([]) });
  assert.equal(out.status, 'input_tidak_sah');
  const long = await runtime.callTool(dealpos(), 'dealpos_cari_varian', { barang: 'x'.repeat(500) }, { credentials: {}, lookup: PUBLIC, fetchImpl: async () => json([]) });
  assert.equal(long.status, 'input_tidak_sah');
});

test('token OAuth2 dipakai ulang per company (DealPOS: satu token, bukan satu per panggilan)', async () => {
  const urls = [];
  const deps = {
    credentials: { host: 'esbeje.dealpos.co.id', clientId: 'id', clientSecret: 'rahasia-1' }, lookup: PUBLIC,
    tokenCache: new Map(), cacheKey: 'co-1',
    fetchImpl: async (url) => { urls.push(url); return url.includes('Token') ? json({ access_token: 't1', expires_in: 3600 }) : json([{ ID: '1', Name: 'MU 480', UnitPrice: 116400 }]); },
  };
  await runtime.callTool(dealpos(), 'dealpos_cari_varian', { barang: 'MU' }, deps);
  await runtime.callTool(dealpos(), 'dealpos_cari_varian', { barang: 'MU' }, deps);
  assert.equal(urls.filter((u) => u.includes('Token')).length, 1);
  assert.match(urls[1], /^https:\/\/esbeje\.dealpos\.co\.id\/api\/v3\/Variant\?PageNumber=1&PageSize=50&Keyword=MU$/);
});

test('uji koneksi: sukses, kunci salah, bentuk jawaban asing', async () => {
  const m = demo();
  const run = (fetchImpl) => runtime.testConnection(m, creds, { lookup: PUBLIC, fetchImpl });
  assert.deepEqual(await run(async () => json({ ok: true })), { ok: true });
  assert.deepEqual(await run(async () => json({}, 403)), { ok: false, kode: 'http_403' });
  assert.deepEqual(await run(async () => json({ ok: 'ya' })), { ok: false, kode: 'unexpected_response' });
});

test('pola host: wildcard satu tingkat ke bawah, IP dan localhost ditolak', () => {
  assert.equal(runtime.hostAllowed('esbeje.dealpos.co.id', ['*.dealpos.co.id']), true);
  assert.equal(runtime.hostAllowed('dealpos.co.id', ['*.dealpos.co.id']), false);
  assert.equal(runtime.hostAllowed('evildealpos.co.id', ['*.dealpos.co.id']), false);
  assert.equal(runtime.hostAllowed('127.0.0.1', ['127.0.0.1']), false);
  assert.equal(runtime.hostAllowed('api.localhost', ['api.localhost']), false);
});
