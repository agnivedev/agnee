'use strict';

/*
 * Pembuat antrean harian (scripts/telegram-daily-plan.js) dengan data tenant pustakaopit sungguhan:
 * komposisi satu hari, rotasi tema album, aturan isi; lalu --push ke Agnee lokal (Postgres asli) dan penyapu dry-run.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const plan = require('../knowledge/clients/pustakaopit/telegram/plan.json');
const { templates } = require('../knowledge/clients/pustakaopit/telegram/templates.json');
const daily = require('../scripts/telegram-daily-plan.js');
const schedule = require('../src/telegram-schedule.js');
const html = require('../src/telegram-html.js');

const CSV = `kode,bundle,kategori,seri,judul,subjudul,status,link_mayar
RSK-LOT-01,B1,RSK,LOT,Hitung Lot yang Benar Biar Nggak MC,Aturan risiko 1% dan rumus lot XAUUSD,live,https://contoh.myr.id/catalog/lot
RSK-MRG-01,B1,RSK,MRG,"MC Itu Karena Lot, Bukan Leverage","Margin, leverage, margin call, dan stop out",live,https://contoh.myr.id/catalog/mrg
RSK-RR-01,B1,RSK,RR,"Loss 6 dari 10 Trade, Tetap Profit",Matematika risk-reward 1:2,live,https://contoh.myr.id/catalog/rr
SYS-PLAN-02,,SYS,PLAN,Trading Plan Gold untuk Akun 100 Dollar,Rencana satu halaman,live,https://contoh.myr.id/catalog/plan
SYS-JRN-01,B7,SYS,JRN,Jurnal Trading,Catat tiap posisi,live,https://contoh.myr.id/catalog/jrn
SYS-CHK-01,B7,SYS,CHK,Checklist Entry,Sebelum klik buy,live,https://contoh.myr.id/catalog/chk
SYS-BKT-01,,SYS,BKT,Backtest Manual,Uji aturan sendiri,live,https://contoh.myr.id/catalog/bkt
SYS-X-01,,SYS,X,Belum Terbit,Draft,draft,
TOOL-MT5-01,B8,TOOL,MT5,MT5 untuk Pemula,Pasang dan atur,live,https://contoh.myr.id/catalog/mt5
`;

test('CSV katalog: kutip, koma di dalam kutip', () => {
  const rows = daily.parseCsv(CSV);
  assert.equal(rows.length, 9);
  assert.equal(rows[1].judul, 'MC Itu Karena Lot, Bukan Leverage');
  assert.equal(rows[1].subjudul, 'Margin, leverage, margin call, dan stop out');
});

test('satu hari Pustaka Opit (Jumat): 3 setup draft, 1 album ebook, 1 ajakan IB, 1 EA, 1 rekap', () => {
  const catalog = daily.parseCsv(CSV);
  const posts = daily.buildDay({ plan, templates, catalog, date: '2026-12-11', coverPath: (code) => `/covers/${code}.png` });
  const decided = posts.map((p) => ({ ...p, decision: daily.predict(p, plan, templates) }));
  const summary = decided.map((p) => `${p.time} ${p.templateKey} ${p.decision.status}`);
  assert.deepEqual(summary, [
    '07:30 setup_baru draft', '09:00 album_ebook queued', '12:00 ajakan_ib queued', '14:00 setup_baru draft',
    '16:00 ea_dewa queued', '19:30 setup_baru draft', '22:00 rekap_harian draft',
  ]);
  // Jam WIB -> UTC.
  assert.equal(posts[0].scheduledAt, '2026-12-11T00:30:00.000Z');
  // Setup: nomor dan jam terisi, angka harga TIDAK pernah diisi mesin.
  const setup = posts[0];
  assert.match(setup.body, /bZone Setup #1/);
  assert.match(setup.body, /Jumat, 11 Des 2026 · 07\.30 WIB/);
  assert.match(setup.body, /Entry : <code>\{\{ENTRY\}\}<\/code>/);
  assert.ok(decided[0].decision.problems.some((p) => p.code === 'placeholder'));
  assert.equal(posts[3].vars.NO, '2');
  // Album: tema hari pertama = Akun kecil (B1), 3 judul dari katalog dengan link Mayar asli, cover sesuai kode.
  const album = posts[1];
  assert.equal(album.vars.TEMA, 'Akun kecil & risiko');
  assert.deepEqual(album.covers.map((c) => c.code), ['RSK-LOT-01', 'RSK-MRG-01', 'RSK-RR-01']);
  assert.ok(album.body.includes('https://contoh.myr.id/catalog/lot'));
  assert.ok(album.body.includes('Akun kecil &amp; risiko'), 'nilai di-escape untuk HTML');
  assert.equal(html.checkHtml(album.body), null);
  // Sabtu: slot 16.00 jadi aturan grup, yang tertahan karena {{HARI_TIDAK_AKTIF}} belum diputuskan pemilik.
  const sat = daily.buildDay({ plan, templates, catalog, date: '2026-12-12' });
  const rules = sat.find((p) => p.time === '16:00');
  assert.equal(rules.templateKey, 'aturan_grup');
  assert.deepEqual(daily.predict(rules, plan, templates).problems.map((p) => p.detail), ['HARI_TIDAK_AKTIF']);
});

test('rotasi album: tema berganti tiap hari, buku laku didahulukan, putaran berikutnya judul bergeser; draft katalog tidak dipakai', () => {
  const catalog = daily.parseCsv(CSV);
  const day2 = daily.pickEbooks(catalog, plan.ebook, '2026-12-12');
  assert.equal(day2.theme.label, 'Rencana trading');
  assert.equal(day2.books[0].kode, 'SYS-PLAN-02', 'buku terbukti laku di depan');
  assert.ok(!day2.books.some((b) => b.kode === 'SYS-X-01'));
  const day9 = daily.pickEbooks(catalog, plan.ebook, '2026-12-19'); // putaran kedua tema yang sama
  assert.equal(day9.theme.label, 'Rencana trading');
  assert.notDeepEqual(day9.books.map((b) => b.kode), day2.books.map((b) => b.kode));
  const tool = daily.pickEbooks(catalog, plan.ebook, '2026-12-15');
  assert.deepEqual(tool.books.map((b) => b.kode), ['TOOL-MT5-01'], 'tema dengan satu judul tetap jalan (foto tunggal)');
});

test('templat Pustaka Opit mematuhi aturan isi pemilik', () => {
  const rules = { bannedTerms: plan.settings.postBannedTerms, setupDisclaimer: plan.settings.setupDisclaimer };
  assert.deepEqual(plan.settings.postBannedTerms, ['broker', 'rebate', 'cashback']);
  for (const t of templates) {
    assert.equal(html.checkHtml(t.body), null, `${t.key}: HTML Telegram sah`);
    const problems = schedule.contentProblems({ kind: t.kind, body: t.body, parseMode: 'html' }, rules)
      .filter((p) => p.code !== 'placeholder' && !(t.kind === 'setup' && /^setup_(entry|sl|tp)$/.test(p.code)));
    assert.deepEqual(problems, [], `${t.key}: tanpa kata terlarang/janji hasil`);
    assert.ok(!/broker|rebate|cashback/i.test(t.body), `${t.key}`);
  }
  const setupTpl = templates.find((t) => t.key === 'setup_baru');
  assert.ok(setupTpl.body.includes('Edukasi, bukan saran investasi. Trading berisiko.'));
  assert.match(setupTpl.body, /SL\s+: <code>\{\{SL\}\}<\/code>/);
  const ea = templates.find((t) => t.key === 'ea_dewa');
  assert.ok(ea.body.includes('Strategy Tester, bukan hasil live'));
  for (const t of templates.filter((x) => /ajakan|ea_|aturan|setup/.test(x.key))) assert.ok(t.body.includes('https://ma.valetax-indonesia.com/p/2738429'), t.key);
});

const DB_URL = process.env.DATABASE_URL;
test('--push ke Agnee lokal lalu penyapu dry-run: rutin tercatat terkirim tanpa memanggil Telegram, setup tetap menunggu orang', { skip: !DB_URL && 'DATABASE_URL tidak diset' }, async (t) => {
  const Database = require('../src/database.js');
  const { buildApp } = require('../src/server.js');
  const db = new Database({ connectionString: DB_URL, logger: { info() {}, warn() {}, error() {} } });
  await db.connect();
  await db.pool.query('DELETE FROM telegram_bots WHERE bot_id = 5555555555');
  const { rows: [co] } = await db.pool.query('INSERT INTO companies (name, slug) VALUES ($1, $2) RETURNING id', ['Uji Pustaka', `uji-po-${Date.now()}`]);
  const { rows: [u] } = await db.pool.query('INSERT INTO users (email, display_name) VALUES ($1, $2) RETURNING id', [`po-${co.id}@t.test`, 'Sup']);
  await db.pool.query("INSERT INTO company_members (company_id, user_id, role, status) VALUES ($1, $2, 'owner', 'active')", [co.id, u.id]);
  const user = { id: u.id, userId: u.id, companyId: co.id, email: `po-${co.id}@t.test`, displayName: 'Sup', role: 'owner', status: 'active', isPlatformAdmin: false };
  const database = new Proxy(db, {
    get(target, prop) {
      if (prop === 'authenticateUser') return async (email, pw) => (pw === 'pass-12345' && email === user.email ? user : null);
      if (prop === 'getActiveSessionUser') return async () => user;
      if (prop === 'recordAuditLog') return async () => ({ id: 1 });
      if (prop === 'listCompaniesForUser') return async () => [{ id: co.id }];
      if (prop === 'setPresence' || prop === 'setLastCompany') return async () => {};
      const value = target[prop];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  const telegramCalls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const m = String(url).match(/^https:\/\/api\.telegram\.org\/bot([^/]+)\/(\w+)$/);
    if (!m) return realFetch(url, init);
    m.shift();
    if (m[0].startsWith('5555555555:')) telegramCalls.push(m[1]);
    const result = m[1] === 'getMe' ? { id: 5555555555, username: 'puspa_uji_bot' } : m[1] === 'getChat' ? { type: 'supergroup' } : m[1] === 'getChatMember' ? { status: 'member' } : true;
    return new Response(JSON.stringify({ ok: true, result }), { status: 200 });
  };
  const app = await buildApp({ logger: false, startupEnabled: false, demoMode: false, sessionSecret: 'po-secret', database, llmService: { enabled: false }, llmEnabled: false });
  await app.listen({ port: 0, host: '127.0.0.1' });
  t.after(async () => {
    globalThis.fetch = realFetch;
    await db.pool.query('DELETE FROM companies WHERE id = $1', [co.id]);
    await db.pool.query('DELETE FROM users WHERE id = $1', [u.id]);
    await app.close();
  });
  const url = `http://127.0.0.1:${app.server.address().port}`;
  const cookie = (await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: user.email, password: 'pass-12345' } })).headers['set-cookie'].split(';')[0];
  const api = (method, route, payload) => app.inject({ method, url: route, headers: { cookie }, ...(payload ? { payload } : {}) });
  assert.equal((await api('POST', '/v1/telegram/connect', { botToken: '5555555555:EEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEE', webhook: false })).statusCode, 201);
  assert.equal((await api('PATCH', '/v1/telegram', { postEnabled: true, postChannelId: '-1004440001', ...plan.settings })).statusCode, 200);

  // Templat dimuat lalu disetujui orang (di layar; di sini lewat API yang sama), lalu antrean satu hari didorong.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'po-cover-'));
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
  const coverPath = (code) => { const f = path.join(dir, `${code}.png`); fs.writeFileSync(f, png); return f; };
  const posts = daily.buildDay({ plan, templates, catalog: daily.parseCsv(CSV), date: '2026-12-11', coverPath });
  for (const tpl of templates) await api('PUT', `/v1/telegram/templates/${tpl.key}`, { kind: tpl.kind, title: tpl.title, body: tpl.body });
  for (const key of ['album_ebook', 'ajakan_ib', 'ea_dewa']) assert.equal((await api('POST', `/v1/telegram/templates/${key}/approve`)).statusCode, 200, key);
  assert.equal((await api('POST', '/v1/telegram/templates/aturan_grup/approve')).statusCode, 200, 'placeholder di templat boleh; item yang placeholder-nya tak terisi tetap draft');
  // Lewat CLI supaya jalur --push benar-benar teruji. Harus async: server Agnee jalan di proses tes ini.
  const pushed = await (async () => {
    const mod = require('../scripts/telegram-daily-plan.js');
    const { execFile } = require('node:child_process');
    const spawnPush = (cmd, argv, opts) => new Promise((resolve) => {
      execFile(cmd, argv, opts, (error, stdout, stderr) => resolve({ status: error ? error.code || 1 : 0, stdout, stderr }));
    });
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'po-out-'));
    const csvFile = path.join(out, 'katalog.csv'); fs.writeFileSync(csvFile, CSV);
    const covers = path.join(out, 'covers');
    for (const p of posts) for (const c of p.covers) { fs.mkdirSync(path.join(covers, c.code), { recursive: true }); fs.writeFileSync(path.join(covers, c.code, 'cover-v4.png'), png); }
    const run = await spawnPush(process.execPath, [path.join(__dirname, '..', 'scripts', 'telegram-daily-plan.js'), '--tenant', 'pustakaopit', '--date', '2026-12-11', '--catalog', csvFile, '--covers', covers, '--out', out, '--push'],
      { env: { ...process.env, AGNEE_URL: url, AGNEE_COOKIE: cookie }, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    assert.ok(fs.existsSync(path.join(out, 'preview-2026-12-11.html')));
    return mod;
  })();
  assert.ok(pushed);
  const list = (await api('GET', '/v1/telegram/posts?date=2026-12-11')).json();
  assert.equal(list.postMode, 'dry_run');
  assert.deepEqual(list.items.map((i) => `${i.kind}:${i.status}`), ['setup:draft', 'ebook:queued', 'promo:queued', 'setup:draft', 'promo:queued', 'setup:draft', 'recap:draft']);
  assert.equal(list.items[1].media.length, 3);

  telegramCalls.length = 0;
  const scheduler = app.telegramScheduler();
  for (const hhmm of ['09:01', '12:01', '16:01', '22:01']) await scheduler.tick({ at: schedule.localTimeToDate('2026-12-11', hhmm, 'Asia/Jakarta'), companyId: co.id });
  assert.deepEqual(telegramCalls, [], 'dry-run: Telegram tidak dipanggil');
  const after = (await api('GET', '/v1/telegram/posts?date=2026-12-11')).json().items;
  assert.deepEqual(after.map((i) => `${i.kind}:${i.status}${i.dryRun ? ':uji' : ''}`), ['setup:expired', 'ebook:posted:uji', 'promo:posted:uji', 'setup:expired', 'promo:posted:uji', 'setup:expired', 'recap:draft'], 'setup yang tak pernah disetujui lewat jamnya jadi expired');
});
