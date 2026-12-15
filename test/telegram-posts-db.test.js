'use strict';

/*
 * Posting Telegram terjadwal dengan Postgres asli (migrasi 127) dan Telegram tiruan (globalThis.fetch):
 * bot khusus posting (tanpa webhook), templat disetujui sekali, setup wajib persetujuan orang, dry-run,
 * album unggahan + file_id dipakai ulang, batas laju, kedaluwarsa, 429, isolasi company.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('../src/database.js');
const { buildApp } = require('../src/server.js');

const DB_URL = process.env.DATABASE_URL;
const skip = !DB_URL && 'DATABASE_URL tidak diset';
const TOKEN_A = '3333333333:CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC';
const TOKEN_B = '4444444444:DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD';
// PNG 1x1 sungguhan (validator gambar memeriksa tanda tangan berkas).
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const PNG2 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function setup(t) {
  const db = new Database({ connectionString: DB_URL, logger: { info() {}, warn() {}, error() {} } });
  await db.connect();
  await db.pool.query('DELETE FROM telegram_bots WHERE bot_id IN (3333333333, 4444444444)');
  const stamp = Date.now();
  const co = [];
  for (const label of ['a', 'b']) {
    const { rows } = await db.pool.query('INSERT INTO companies (name, slug) VALUES ($1, $2) RETURNING id', [`Uji TG post ${label}`, `uji-tgp-${label}-${stamp}`]);
    co.push(rows[0].id);
  }
  const [A, B] = co;
  const supIds = [];
  for (const companyId of co) {
    const { rows: [u] } = await db.pool.query('INSERT INTO users (email, display_name) VALUES ($1, $2) RETURNING id', [`supp-${companyId}@t.test`, 'Sup']);
    await db.pool.query("INSERT INTO company_members (company_id, user_id, role, status) VALUES ($1, $2, 'owner', 'active')", [companyId, u.id]);
    supIds.push(u.id);
  }
  const sup = (companyId) => ({ id: supIds[co.indexOf(companyId)], userId: supIds[co.indexOf(companyId)], companyId, email: `supp-${companyId}@t.test`, displayName: 'Sup', role: 'owner', status: 'active', isPlatformAdmin: false });
  const users = [sup(A), sup(B)];
  const audits = [];
  const database = new Proxy(db, {
    get(target, prop) {
      if (prop === 'authenticateUser') return async (email, pw) => (pw === 'pass-12345' ? users.find((u) => u.email === email) || null : null);
      if (prop === 'getActiveSessionUser') return async (id) => users.find((u) => u.id === id) || null;
      if (prop === 'recordAuditLog') return async (row) => { audits.push(row); return { id: audits.length }; };
      if (prop === 'listCompaniesForUser') return async () => [{ id: A }, { id: B }];
      if (prop === 'setPresence' || prop === 'setLastCompany') return async () => {};
      const value = target[prop];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });

  const calls = [];
  const tg = { respond: null };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const m = String(url).match(/^https:\/\/api\.telegram\.org\/bot([^/]+)\/(\w+)$/);
    if (!m) return realFetch(url, init);
    const [, token, method] = m;
    let body; const files = {};
    if (init.body instanceof FormData) {
      body = {};
      for (const [key, value] of init.body.entries()) {
        if (value instanceof Blob) files[key] = value.size;
        else body[key] = key === 'media' ? JSON.parse(value) : value;
      }
    } else body = JSON.parse(init.body);
    // Bot dari berkas tes lain (proses paralel, DB sama) tidak dicatat.
    if (token === TOKEN_A || token === TOKEN_B) calls.push({ token, method, body, files });
    const ok = (result) => new Response(JSON.stringify({ ok: true, result }), { status: 200 });
    const custom = tg.respond?.(method, body);
    if (custom) return new Response(JSON.stringify(custom.payload), { status: custom.status });
    if (method === 'getMe') return ok(token === TOKEN_A ? { id: 3333333333, username: 'puspa_uji_bot' } : { id: 4444444444, username: 'lain_bot' });
    // Bot jadi anggota biasa di grup (bukan admin): boleh memposting di grup.
    if (method === 'getChatMember') return ok({ status: 'member', user: { id: 3333333333 } });
    if (method === 'getChat') return ok({ id: Number(body.chat_id), type: 'supergroup', title: 'Grup Uji' });
    if (method === 'sendMediaGroup') return ok(body.media.map((_, i) => ({ message_id: 100 + i, photo: [{ file_id: `small-${i}` }, { file_id: `FILE-${calls.length}-${i}` }] })));
    if (method === 'sendMessage' || method === 'sendPhoto') return ok({ message_id: calls.length });
    return ok(true);
  };

  const app = await buildApp({ logger: false, startupEnabled: false, demoMode: false, sessionSecret: 'tgp-secret', database, llmService: { enabled: false }, llmEnabled: false });
  t.after(async () => {
    globalThis.fetch = realFetch;
    await db.pool.query('DELETE FROM companies WHERE id = ANY($1)', [co]);
    await db.pool.query('DELETE FROM users WHERE id = ANY($1)', [supIds]);
    await app.close();
  });
  const cookies = new Map();
  const login = async (u) => {
    if (!cookies.has(u.email)) cookies.set(u.email, (await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: u.email, password: 'pass-12345' } })).headers['set-cookie'].split(';')[0]);
    return cookies.get(u.email);
  };
  const api = async (user, method, url, payload) => app.inject({ method, url, headers: { cookie: await login(user) }, ...(payload ? { payload } : {}) });
  return { app, db, A, B, users, api, calls, tg, audits, supIds };
}

const SETUP_TEMPLATE = `🟡 <b>bZone Setup #{{NO}} · XAUUSD</b>
{{ARAH_EMOJI}} <b>{{ARAH}}</b> {{TIPE_ORDER}}

Entry : <code>{{ENTRY}}</code>
SL    : <code>{{SL}}</code>
TP1   : <code>{{TP1}}</code>

📌 Setup ini dibuat di BK Valetax 👉 https://ma.valetax-indonesia.com/p/2738429
<i>Edukasi, bukan saran investasi. Trading berisiko.</i>`;

async function connectA(ctx) {
  const { api, users, calls } = ctx;
  const conn = await api(users[0], 'POST', '/v1/telegram/connect', { botToken: TOKEN_A, webhook: false });
  assert.equal(conn.statusCode, 201, conn.body);
  assert.equal(conn.json().webhookEnabled, false);
  assert.equal(conn.json().postMode, 'dry_run', 'bot baru mulai di dry-run');
  assert.ok(!calls.some((c) => c.method === 'setWebhook'), 'bot khusus posting tidak memasang webhook');
  const patched = await api(users[0], 'PATCH', '/v1/telegram', {
    postEnabled: true, postChannelId: '-1009990001', postBannedTerms: ['Broker', 'rebate', 'cashback'], setupDisclaimer: 'Edukasi, bukan saran investasi. Trading berisiko.',
  });
  assert.equal(patched.statusCode, 200, patched.body);
  assert.deepEqual(patched.json().postBannedTerms, ['broker', 'rebate', 'cashback']);
}

const at = (iso) => new Date(iso);

test('alur persetujuan: templat rutin jalan otomatis, setup wajib disetujui orang, dry-run tidak mengirim apa pun', { skip }, async (t) => {
  const ctx = await setup(t);
  const { api, users, calls, app, db, A, audits } = ctx;
  await connectA(ctx);

  // Templat: ajakan IB disetujui sekali; templat setup tidak bisa "disetujui" untuk jalan sendiri.
  assert.equal((await api(users[0], 'PUT', '/v1/telegram/templates/ajakan_ib', { kind: 'promo', title: 'Ajakan IB', body: '📌 <b>Belum daftar BK lewat link tim?</b>\n👉 {{LINK}}' })).statusCode, 200);
  assert.equal((await api(users[0], 'PUT', '/v1/telegram/templates/setup_baru', { kind: 'setup', title: 'Setup', body: SETUP_TEMPLATE })).statusCode, 200);
  assert.equal((await api(users[0], 'PUT', '/v1/telegram/templates/rusak', { kind: 'info', body: '<div>x</div>' })).statusCode, 422);
  assert.equal((await api(users[0], 'PUT', '/v1/telegram/templates/broker_x', { kind: 'promo', body: 'Daftar di broker kami {{LINK}}' })).statusCode, 200);
  assert.equal((await api(users[0], 'POST', '/v1/telegram/templates/broker_x/approve')).json().code, 'template_content', 'kata terlarang menahan persetujuan templat');
  assert.equal((await api(users[0], 'POST', '/v1/telegram/templates/setup_baru/approve')).json().code, 'template_setup');
  const approvedTpl = await api(users[0], 'POST', '/v1/telegram/templates/ajakan_ib/approve');
  assert.equal(approvedTpl.json().template.approved, true);
  assert.ok(audits.some((a) => JSON.stringify(a).includes('telegram.template_approved')));

  const day = '2026-12-11';
  const wib = (hhmm) => `${day}T${hhmm}:00+07:00`;
  const created = await api(users[0], 'POST', '/v1/telegram/posts', { posts: [
    { templateKey: 'setup_baru', vars: { NO: '1', ARAH_EMOJI: '🟢', ARAH: 'BUY', TIPE_ORDER: 'LIMIT', ENTRY: '____', SL: '____', TP1: '____' }, scheduledAt: wib('07:30') },
    { templateKey: 'ajakan_ib', vars: { LINK: 'https://ma.valetax-indonesia.com/p/2738429' }, scheduledAt: wib('12:00') },
    { kind: 'promo', body: 'Daftar lewat <b>broker</b> kami', scheduledAt: wib('12:30') },
  ] });
  assert.equal(created.statusCode, 201, created.body);
  const [setupPost, ibPost, brokerPost] = created.json().items;
  assert.equal(setupPost.status, 'draft');
  assert.ok(setupPost.problems.some((p) => p.code === 'placeholder'));
  assert.equal(ibPost.status, 'queued');
  assert.equal(ibPost.approvalSource, 'template');
  assert.equal(brokerPost.status, 'draft');
  assert.deepEqual(brokerPost.problems.map((p) => p.detail), ['broker']);
  assert.match(setupPost.preview, /<code>____<\/code>/);

  // HTML rusak ditolak di depan; templat tak dikenal ditolak.
  assert.equal((await api(users[0], 'POST', '/v1/telegram/posts', { posts: [{ kind: 'info', body: '<b>x', scheduledAt: wib('13:00') }] })).json().details[0].code, 'html_unclosed');
  assert.equal((await api(users[0], 'POST', '/v1/telegram/posts', { posts: [{ templateKey: 'tidak_ada', scheduledAt: wib('13:00') }] })).json().details[0].code, 'template_missing');

  // Setup dengan isian kosong tidak bisa disetujui. Pagar DB: setup tidak bisa antre tanpa persetujuan orang.
  const blocked = await api(users[0], 'POST', `/v1/telegram/posts/${setupPost.id}/approve`);
  assert.equal(blocked.statusCode, 422);
  assert.equal(blocked.json().code, 'approve_content');
  await assert.rejects(db.pool.query("UPDATE telegram_content_queue SET status = 'queued' WHERE id = $1", [setupPost.id]), /telegram_queue_setup_manual/);

  // Orang mengisi angka lalu menyetujui.
  const filled = setupPost.body.replace('<code>____</code>', '<code>4210.50</code>').replace('<code>____</code>', '<code>4205.00</code>').replace('<code>____</code>', '<code>4216.00</code>');
  const edited = await api(users[0], 'PATCH', `/v1/telegram/posts/${setupPost.id}`, { body: filled });
  assert.equal(edited.statusCode, 200, edited.body);
  assert.deepEqual(edited.json().item.problems, []);
  assert.equal(edited.json().item.status, 'draft');
  const approved = await api(users[0], 'POST', `/v1/telegram/posts/${setupPost.id}/approve`);
  assert.equal(approved.statusCode, 200, approved.body);
  assert.equal(approved.json().item.status, 'queued');
  assert.equal(approved.json().item.approvedBy, ctx.supIds[0]);
  // Diubah lagi setelah disetujui -> persetujuan gugur.
  const reedit = await api(users[0], 'PATCH', `/v1/telegram/posts/${setupPost.id}`, { body: filled.replace('4216.00', '4217.00') });
  assert.equal(reedit.json().item.status, 'draft');
  assert.equal(reedit.json().item.approvedBy, null);
  assert.equal((await api(users[0], 'POST', `/v1/telegram/posts/${setupPost.id}/approve`)).statusCode, 200);

  // Penyapu dry-run setelah semua jam lewat: setup + IB tercatat, draft broker tidak; Telegram tidak dipanggil.
  calls.length = 0;
  const scheduler = app.telegramScheduler();
  const results = [
    ...await scheduler.tick({ companyId: A, at: at(`${day}T00:31:00Z`) }), // 07.31 WIB
    ...await scheduler.tick({ companyId: A, at: at(`${day}T05:45:00Z`) }), // 12.45 WIB
  ];
  assert.deepEqual(results.filter((r) => r.companyId === A).map((r) => r.status).sort(), ['dry_run', 'dry_run']);
  assert.ok(!calls.some((c) => c.method.startsWith('send')), 'dry-run tidak mengirim ke Telegram');
  const list = (await api(users[0], 'GET', `/v1/telegram/posts?date=${day}`)).json();
  assert.equal(list.timezone, 'Asia/Jakarta');
  assert.deepEqual(list.items.map((i) => [i.status, i.dryRun]), [['posted', true], ['posted', true], ['draft', false]]);
  // Dibatalkan.
  assert.equal((await api(users[0], 'POST', `/v1/telegram/posts/${brokerPost.id}/cancel`)).json().item.status, 'cancelled');
  assert.equal((await api(users[0], 'POST', `/v1/telegram/posts/${ibPost.id}/cancel`)).statusCode, 409, 'yang sudah terkirim tidak bisa dibatalkan');
});

test('live: album unggahan lalu file_id dipakai ulang, batas laju per menit, kedaluwarsa, 429 diulang, isolasi company', { skip }, async (t) => {
  const ctx = await setup(t);
  const { api, users, calls, app, A, tg, db, audits } = ctx;
  await connectA(ctx);
  assert.equal((await api(users[1], 'POST', '/v1/telegram/connect', { botToken: TOKEN_B, webhook: false })).statusCode, 201);

  const media = [];
  for (const data of [PNG, PNG2, PNG]) {
    const res = await api(users[0], 'POST', '/v1/telegram/media', { title: 'cover', mimeType: 'image/png', data });
    assert.equal(res.statusCode, 201, res.body);
    media.push(res.json().media.id);
  }
  assert.equal(media[0], media[2], 'gambar yang sama tidak disimpan dua kali');
  assert.equal((await api(users[0], 'POST', '/v1/telegram/media', { mimeType: 'image/png', data: Buffer.from('bukan gambar').toString('base64') })).statusCode, 422);
  const file = await api(users[0], 'GET', `/v1/telegram/media/${media[0]}/file`);
  assert.equal(file.headers['content-type'], 'image/png');
  assert.equal((await api(users[1], 'GET', `/v1/telegram/media/${media[0]}/file`)).statusCode, 404, 'gambar company A tidak terbaca B');
  // Company B tidak bisa memakai gambar A di posting-nya.
  assert.equal((await api(users[1], 'POST', '/v1/telegram/posts', { posts: [{ kind: 'ebook', body: 'Album ebook', media: [{ mediaId: media[0] }], scheduledAt: '2026-12-11T02:00:00Z' }] })).json().details[0].code, 'media_missing');

  const album = { kind: 'ebook', body: '📚 <b>Akun kecil: 2 ebook</b>\n1️⃣ Hitung Lot\n👉 https://beweidigital.myr.id/catalog/a', media: [{ mediaId: media[0] }, { mediaId: media[1] }] };
  const made = await api(users[0], 'POST', '/v1/telegram/posts', { posts: [
    { ...album, scheduledAt: '2026-12-11T02:00:00Z' },
    { ...album, scheduledAt: '2026-12-12T02:00:00Z' },
  ] });
  assert.equal(made.statusCode, 201, made.body);
  const [day1, day2] = made.json().items;
  assert.equal(day1.status, 'draft', 'tanpa templat -> butuh persetujuan');
  assert.equal(day1.messageCount, 2);
  for (const p of [day1, day2]) assert.equal((await api(users[0], 'POST', `/v1/telegram/posts/${p.id}/approve`)).statusCode, 200);

  // B tidak melihat/menyetujui posting A.
  assert.equal((await api(users[1], 'GET', '/v1/telegram/posts')).json().items.length, 0);
  assert.equal((await api(users[1], 'POST', `/v1/telegram/posts/${day1.id}/approve`)).statusCode, 404);

  // Live dicatat di jejak audit.
  assert.equal((await api(users[0], 'PATCH', '/v1/telegram', { postMode: 'live' })).statusCode, 200);
  assert.ok(audits.some((a) => JSON.stringify(a).includes('telegram.post_mode')));

  const scheduler = app.telegramScheduler();
  calls.length = 0;
  await scheduler.tick({ companyId: A, at: at('2026-12-11T02:00:30Z') });
  const first = calls.find((c) => c.method === 'sendMediaGroup');
  assert.equal(first.body.chat_id, '-1009990001');
  assert.deepEqual(first.body.media.map((m) => m.media), ['attach://p0', 'attach://p1']);
  assert.equal(first.body.media[0].parse_mode, 'HTML');
  assert.ok(first.files.p0 > 0 && first.files.p1 > 0);
  await scheduler.tick({ companyId: A, at: at('2026-12-12T02:00:30Z') });
  const second = calls.filter((c) => c.method === 'sendMediaGroup')[1];
  assert.ok(second.body.media.every((m) => /^FILE-/.test(m.media)), 'album kedua memakai file_id, tidak mengunggah ulang');
  assert.deepEqual(second.files, {});

  // Batas laju: 8 posting jatuh tempo bersamaan, laju 5/menit -> 5 keluar sekarang, 3 menit berikutnya.
  await api(users[0], 'PATCH', '/v1/telegram', { postRatePerMinute: 5 });
  const tpl = await api(users[0], 'PUT', '/v1/telegram/templates/aturan', { kind: 'info', body: '📌 <b>Aturan grup</b> nomor {{N}}' });
  assert.equal(tpl.statusCode, 200);
  await api(users[0], 'POST', '/v1/telegram/templates/aturan/approve');
  const burst = await api(users[0], 'POST', '/v1/telegram/posts', { posts: Array.from({ length: 8 }, (_, i) => ({ templateKey: 'aturan', vars: { N: String(i + 1) }, scheduledAt: '2026-12-13T01:00:00Z' })) });
  assert.ok(burst.json().items.every((i) => i.status === 'queued'));
  calls.length = 0;
  const now = new Date();
  // Item jatuh tempo diukur terhadap jam tick; laju dihitung dari posted_at (jam DB), jadi tick memakai jam sekarang.
  await db.pool.query("UPDATE telegram_content_queue SET scheduled_at = $2 WHERE company_id = $1 AND template_key = 'aturan'", [A, new Date(now.getTime() - 60_000)]);
  // Album tadi tercatat terkirim barusan (jam DB); geser ke masa lalu supaya anggaran menit ini penuh.
  await db.pool.query("UPDATE telegram_content_queue SET posted_at = NOW() - INTERVAL '1 hour' WHERE company_id = $1 AND status = 'posted'", [A]);
  await scheduler.tick({ companyId: A, at: now });
  assert.equal(calls.filter((c) => c.method === 'sendMessage').length, 5);
  await scheduler.tick({ companyId: A, at: now });
  assert.equal(calls.filter((c) => c.method === 'sendMessage').length, 5, 'anggaran menit ini habis');
  await scheduler.tick({ companyId: A, at: new Date(now.getTime() + 61_000) });
  assert.equal(calls.filter((c) => c.method === 'sendMessage').length, 8, 'menit berikutnya sisa 3 keluar');

  // Kedaluwarsa: setup disetujui tapi penyapu baru jalan 3 jam kemudian -> expired, tidak dikirim.
  const setupBody = SETUP_TEMPLATE.replace('{{NO}}', '9').replace('{{ARAH_EMOJI}}', '🔴').replace('{{ARAH}}', 'SELL').replace('{{TIPE_ORDER}}', 'NOW')
    .replace('{{ENTRY}}', '4210.50').replace('{{SL}}', '4216.00').replace('{{TP1}}', '4200.00');
  const late = (await api(users[0], 'POST', '/v1/telegram/posts', { posts: [{ kind: 'setup', body: setupBody, scheduledAt: '2026-12-14T00:30:00Z' }] })).json().items[0];
  assert.equal(late.status, 'draft');
  assert.equal((await api(users[0], 'POST', `/v1/telegram/posts/${late.id}/approve`)).statusCode, 200);
  calls.length = 0;
  await scheduler.tick({ companyId: A, at: at('2026-12-14T03:31:00Z') });
  assert.ok(!calls.some((c) => c.method === 'sendMessage'));
  assert.equal((await api(users[0], 'GET', '/v1/telegram/posts?date=2026-12-14')).json().items[0].status, 'expired');

  // Jam tick di bawah memakai tanggal tetap, sedangkan posted_at memakai jam DB sungguhan. Begitu jam asli melewati
  // tanggal itu, posting yang baru terkirim terhitung "semenit terakhir" dan anggaran laju penuh. Geser ke masa lalu.
  const clearRateWindow = () => db.pool.query("UPDATE telegram_content_queue SET posted_at = NOW() - INTERVAL '1 year' WHERE company_id = $1 AND status = 'posted'", [A]);
  await clearRateWindow();

  // 429: dicoba lagi setelah retry_after, tidak langsung gagal.
  const retry = (await api(users[0], 'POST', '/v1/telegram/posts', { posts: [{ templateKey: 'aturan', vars: { N: '99' }, scheduledAt: '2026-12-15T01:00:00Z' }] })).json().items[0];
  tg.respond = (method) => (method === 'sendMessage' ? { status: 429, payload: { ok: false, error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 20 } } } : null);
  await scheduler.tick({ companyId: A, at: at('2026-12-15T01:00:10Z') });
  let row = (await db.pool.query('SELECT status, next_attempt_at FROM telegram_content_queue WHERE id = $1', [retry.id])).rows[0];
  assert.equal(row.status, 'queued');
  assert.equal(new Date(row.next_attempt_at).toISOString(), '2026-12-15T01:00:31.000Z');
  tg.respond = null;
  await scheduler.tick({ companyId: A, at: at('2026-12-15T01:00:20Z') });
  row = (await db.pool.query('SELECT status FROM telegram_content_queue WHERE id = $1', [retry.id])).rows[0];
  assert.equal(row.status, 'queued', 'belum waktunya dicoba lagi');
  await scheduler.tick({ companyId: A, at: at('2026-12-15T01:00:40Z') });
  row = (await db.pool.query('SELECT status, tg_message_id FROM telegram_content_queue WHERE id = $1', [retry.id])).rows[0];
  assert.equal(row.status, 'posted');

  // 400 (isi ditolak Telegram) tidak diulang.
  const bad = (await api(users[0], 'POST', '/v1/telegram/posts', { posts: [{ templateKey: 'aturan', vars: { N: '100' }, scheduledAt: '2026-12-16T01:00:00Z' }] })).json().items[0];
  tg.respond = (method) => (method === 'sendMessage' ? { status: 400, payload: { ok: false, error_code: 400, description: "Bad Request: can't parse entities" } } : null);
  await scheduler.tick({ companyId: A, at: at('2026-12-16T01:00:10Z') });
  tg.respond = null;
  assert.equal((await db.pool.query('SELECT status FROM telegram_content_queue WHERE id = $1', [bad.id])).rows[0].status, 'failed');

  // Antrean bauran lama tidak tercampur posting berjadwal.
  assert.deepEqual((await api(users[0], 'GET', '/v1/telegram/queue')).json().items, []);
  assert.deepEqual((await api(users[0], 'GET', '/v1/telegram')).json().queue, {});
});
