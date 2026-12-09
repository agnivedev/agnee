'use strict';

/*
 * Alur Telegram penuh dengan Postgres asli: sambung bot -> webhook Mayar -> klaim email -> link VIP,
 * DM dibalas lewat generateAutoReply sungguhan (model tiruan), isolasi company, posting terjadwal.
 * Jaringan (api.telegram.org) ditiru lewat globalThis.fetch.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('../src/database.js');
const { buildApp } = require('../src/server.js');
const { createStore } = require('../src/telegram-store.js');

const DB_URL = process.env.DATABASE_URL;
const skip = !DB_URL && 'DATABASE_URL tidak diset';
const TOKEN_A = '1111111111:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const TOKEN_B = '2222222222:BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

async function setup(t) {
  const db = new Database({ connectionString: DB_URL, logger: { info() {}, warn() {}, error() {} } });
  await db.connect();
  // Sisa uji yang gagal sebelumnya (bot_id unik) tidak boleh menghalangi.
  await db.pool.query('DELETE FROM telegram_bots WHERE bot_id IN (1111111111, 2222222222)');
  await db.pool.query('DELETE FROM telegram_chats WHERE bot_id IN (1111111111, 2222222222)');
  const stamp = Date.now();
  const co = [];
  for (const label of ['a', 'b']) {
    const { rows } = await db.pool.query('INSERT INTO companies (name, slug) VALUES ($1, $2) RETURNING id', [`Uji TG ${label}`, `uji-tg-${label}-${stamp}`]);
    co.push(rows[0].id);
  }
  const [A, B] = co;
  // Supervisor nyata: chat 'human' wajib punya penanggung jawab (FK ke users).
  const supIds = [];
  for (const companyId of co) {
    const { rows: [u] } = await db.pool.query('INSERT INTO users (email, display_name) VALUES ($1, $2) RETURNING id', [`sup-${companyId}@t.test`, 'Sup']);
    await db.pool.query("INSERT INTO company_members (company_id, user_id, role, status) VALUES ($1, $2, 'owner', 'active')", [companyId, u.id]);
    supIds.push(u.id);
  }
  const sup = (companyId) => ({ id: supIds[co.indexOf(companyId)], userId: supIds[co.indexOf(companyId)], companyId, email: `sup-${companyId}@t.test`, displayName: 'Sup', role: 'owner', status: 'active', isPlatformAdmin: false });
  const users = [sup(A), sup(B)];
  const database = new Proxy(db, {
    get(target, prop) {
      if (prop === 'authenticateUser') return async (email, pw) => (pw === 'pass-12345' ? users.find((u) => u.email === email) || null : null);
      if (prop === 'getActiveSessionUser') return async (id) => users.find((u) => u.id === id) || null;
      if (prop === 'recordAuditLog') return async () => ({ id: 1 });
      if (prop === 'listCompaniesForUser') return async () => [{ id: A }, { id: B }];
      if (prop === 'setPresence' || prop === 'setLastCompany') return async () => {};
      const value = target[prop];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });

  // Telegram tiruan: bot token -> id, daftar panggilan.
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const m = String(url).match(/^https:\/\/api\.telegram\.org\/bot([^/]+)\/(\w+)$/);
    if (!m) return realFetch(url, init);
    const [, token, method] = m; const body = JSON.parse(init.body);
    calls.push({ token, method, body });
    const bot = token === TOKEN_A ? { id: 1111111111, username: 'fera_bot' } : { id: 2222222222, username: 'toko_bot' };
    const ok = (result) => new Response(JSON.stringify({ ok: true, result }), { status: 200 });
    if (method === 'getMe') return ok(bot);
    if (method === 'getChatMember') return ok({ status: 'administrator', can_invite_users: true, can_post_messages: true });
    if (method === 'createChatInviteLink') return ok({ invite_link: `https://t.me/+${token.slice(0, 4)}ONCE` });
    if (method === 'sendMessage' || method === 'sendPhoto') return ok({ message_id: calls.length });
    return ok(true);
  };

  const prompts = [];
  const llm = {
    enabled: true, model: 'tiruan',
    async generateReply(message, options) { prompts.push({ message, options }); return { text: 'Aku asisten AI, ebooknya soal keintiman pasutri ya.', model: 'tiruan', usage: {} }; },
  };
  const app = await buildApp({ logger: false, startupEnabled: false, demoMode: false, sessionSecret: 'tg-secret', database, llmService: llm, llmEnabled: true, openrouterApiKey: 'kunci-uji' });
  t.after(async () => {
    globalThis.fetch = realFetch;
    await db.pool.query('DELETE FROM companies WHERE id = ANY($1)', [co]);
    await db.pool.query('DELETE FROM users WHERE id = ANY($1)', [supIds]);
    await app.close(); // menutup pool database juga
  });
  const login = async (u) => (await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: u.email, password: 'pass-12345' } })).headers['set-cookie'].split(';')[0];
  const api = async (user, method, url, payload) => app.inject({ method, url, headers: { cookie: await login(user) }, ...(payload ? { payload } : {}) });
  return { app, db, A, B, users, api, calls, prompts, store: createStore(db.pool, db.credentialsEncryptionKey) };
}

const tgUpdate = (id, text, from = 42) => ({ update_id: id, message: { message_id: id, date: 1, text, chat: { id: from, type: 'private' }, from: { id: from, first_name: 'Budi' } } });
const hook = (app, key, secret, body) => app.inject({ method: 'POST', url: `/webhook/telegram/${key}`, headers: { 'x-telegram-bot-api-secret-token': secret }, payload: body });
const settle = () => new Promise((r) => setTimeout(r, 400));

test('alur penuh: sambung bot, bayar Mayar, klaim email, link VIP; token terenkripsi; isolasi company', { skip }, async (t) => {
  const { app, A, B, users, api, calls, store, db } = await setup(t);

  // Hanya supervisor; token jelek ditolak.
  assert.equal((await app.inject({ method: 'GET', url: '/v1/telegram' })).statusCode, 401);
  assert.equal((await api(users[0], 'POST', '/v1/telegram/connect', { botToken: 'bukan-token' })).statusCode, 400);

  const conn = await api(users[0], 'POST', '/v1/telegram/connect', { botToken: TOKEN_A });
  assert.equal(conn.statusCode, 201);
  assert.equal(conn.json().botUsername, 'fera_bot');
  assert.ok(!JSON.stringify(conn.json()).includes(TOKEN_A), 'token tidak pernah dikembalikan');
  const wh = calls.find((c) => c.method === 'setWebhook');
  assert.equal(wh.token, TOKEN_A);
  assert.match(wh.body.url, /\/webhook\/telegram\/[0-9a-f]{48}$/);
  const raw = await db.pool.query('SELECT bot_token_enc FROM telegram_bots WHERE company_id = $1', [A]);
  assert.ok(!raw.rows[0].bot_token_enc.toString('latin1').includes(TOKEN_A), 'token tersimpan terenkripsi');

  const bot = await store.getBot(A);
  const patched = await api(users[0], 'PATCH', '/v1/telegram', { vipChannelId: '-1001234567890', mayarProductMatch: ['Tahan Lama'] });
  assert.equal(patched.statusCode, 200, patched.body);
  assert.deepEqual(patched.json().mayarProductMatch, ['tahan lama']);

  // Webhook Telegram: rahasia salah / kunci salah ditolak.
  assert.equal((await hook(app, bot.webhookKey, 'salah', tgUpdate(1, 'halo'))).statusCode, 403);
  assert.equal((await hook(app, 'kunci-ngawur', bot.webhookSecret, tgUpdate(1, 'halo'))).statusCode, 403);

  // Channel terdeteksi: bot dijadikan admin -> muncul di GET company itu saja.
  assert.deepEqual(wh.body.allowed_updates, ['message', 'my_chat_member']);
  const promoted = { update_id: 900, my_chat_member: { chat: { id: -1005550001, type: 'channel', title: 'Channel Fera', username: 'channelfera' },
    new_chat_member: { status: 'administrator', user: { id: 1111111111, is_bot: true }, can_post_messages: true, can_invite_users: true } } };
  assert.equal((await hook(app, bot.webhookKey, bot.webhookSecret, promoted)).statusCode, 200);
  const listed = (await api(users[0], 'GET', '/v1/telegram')).json().chats;
  assert.deepEqual(listed, [{ id: '-1005550001', type: 'channel', title: 'Channel Fera', username: 'channelfera', canPost: true, canInvite: true }]);
  assert.deepEqual((await api(users[0], 'GET', '/v1/telegram/chats')).json().chats, listed);

  // Mayar: kunci salah ditolak; belum lunas dan produk lain diabaikan; lunas dicatat sekali.
  const mayar = (key, body) => app.inject({ method: 'POST', url: `/webhook/telegram-mayar/${key}`, payload: body });
  assert.equal((await mayar('ngawur', {})).statusCode, 403);
  const paid = { event: 'payment.received', data: { id: 'tx-9', status: 'SUCCESS', customerEmail: 'budi@contoh.com', productName: 'Ebook TAHAN LAMA' } };
  assert.equal((await mayar(bot.mayarWebhookKey, { ...paid, data: { ...paid.data, status: 'pending' } })).json().ignored, 'belum_lunas');
  assert.equal((await mayar(bot.mayarWebhookKey, { ...paid, data: { ...paid.data, productName: 'Webinar' } })).json().ignored, 'bukan_produk_ini');
  assert.equal((await mayar(bot.mayarWebhookKey, paid)).json().recorded, true);
  assert.equal((await mayar(bot.mayarWebhookKey, paid)).json().recorded, false, 'transaksi sama tidak dicatat dua kali');

  // Company B dengan bot sendiri tidak bisa mengklaim pembeli A.
  assert.equal((await api(users[1], 'POST', '/v1/telegram/connect', { botToken: TOKEN_B })).statusCode, 201);
  assert.deepEqual((await api(users[1], 'GET', '/v1/telegram')).json().chats, [], 'channel A tidak terlihat oleh B');
  const botB = await store.getBot(B);
  await api(users[1], 'PATCH', '/v1/telegram', { vipChannelId: '-1009999999999' });
  calls.length = 0;
  await hook(app, botB.webhookKey, botB.webhookSecret, tgUpdate(10, 'budi@contoh.com', 77));
  await settle();
  assert.ok(!calls.some((c) => c.method === 'createChatInviteLink'), 'company B tidak mendapat link untuk pembeli company A');

  // Pembeli A mengklaim: link sekali pakai 24 jam dari channel A.
  calls.length = 0;
  await hook(app, bot.webhookKey, bot.webhookSecret, tgUpdate(11, 'email saya budi@contoh.com'));
  await settle();
  const invite = calls.find((c) => c.method === 'createChatInviteLink');
  assert.equal(invite.token, TOKEN_A);
  assert.equal(invite.body.chat_id, '-1001234567890');
  assert.equal(invite.body.member_limit, 1);
  assert.ok(Math.abs(invite.body.expire_date - (Date.now() / 1000 + 86400)) < 60);
  assert.match(calls.filter((c) => c.method === 'sendMessage').at(-1).body.text, /t\.me\/\+/);

  // Akun Telegram lain dengan email yang sama ditolak.
  calls.length = 0;
  await hook(app, bot.webhookKey, bot.webhookSecret, tgUpdate(12, 'budi@contoh.com', 55));
  await settle();
  assert.ok(!calls.some((c) => c.method === 'createChatInviteLink'));
  assert.match(calls.find((c) => c.method === 'sendMessage').body.text, /akun Telegram lain/);

  // Pembayaran tercatat tanpa menyentuh company B.
  const { rows } = await db.pool.query('SELECT company_id, claimed_by_tg_user_id::text AS c FROM telegram_buyers');
  assert.equal(rows.filter((r) => r.company_id === B).length, 0);
  assert.equal(rows.find((r) => r.company_id === A).c, '42');
});

test('DM biasa dibalas lewat generateAutoReply sungguhan: persona/aturan kanal ada di prompt, riwayat tercatat dengan provider telegram', { skip }, async (t) => {
  const { app, A, users, api, calls, prompts, store, db } = await setup(t);
  await api(users[0], 'POST', '/v1/telegram/connect', { botToken: TOKEN_A });
  const bot = await store.getBot(A);
  calls.length = 0;
  await hook(app, bot.webhookKey, bot.webhookSecret, tgUpdate(21, 'Ebooknya isinya apa saja?'));
  await settle();
  assert.equal(prompts.length, 1, 'model dipanggil sekali lewat jalur balasan Agnee');
  assert.match(prompts[0].options.systemPrompt, /Kamu membalas lewat Telegram/);
  assert.match(prompts[0].options.systemPrompt, /asisten AI/);
  assert.equal(prompts[0].options.purpose, 'auto_reply');
  assert.equal(prompts[0].options.companyId, A);
  assert.equal(calls.find((c) => c.method === 'sendMessage').body.text, 'Aku asisten AI, ebooknya soal keintiman pasutri ya.');
  const inbound = await db.pool.query("SELECT provider, chat_id FROM inbound_messages WHERE company_id = $1", [A]);
  assert.deepEqual(inbound.rows, [{ provider: 'telegram', chat_id: 'tg:42' }]);
  const out = await db.pool.query('SELECT chat_id, author FROM outbound_replies WHERE company_id = $1', [A]);
  assert.deepEqual(out.rows, [{ chat_id: 'tg:42', author: 'ai' }]);
  // Update yang sama dikirim ulang Telegram: tidak dibalas dua kali.
  await hook(app, bot.webhookKey, bot.webhookSecret, tgUpdate(21, 'Ebooknya isinya apa saja?'));
  await settle();
  assert.equal(prompts.length, 1);
  // Pesan kedua membawa riwayat percakapan (DM yang sama).
  await hook(app, bot.webhookKey, bot.webhookSecret, tgUpdate(22, 'Harganya berapa?'));
  await settle();
  assert.equal(prompts.length, 2);
  assert.ok(JSON.stringify(prompts[1].options.systemPrompt + JSON.stringify(prompts[1].options.history)).includes('Ebooknya isinya apa saja?'));
});

test('eskalasi lewat jalur serah-terima: chat jadi human, AI berhenti membalas', { skip }, async (t) => {
  const { app, A, users, api, calls, prompts, store, db } = await setup(t);
  await api(users[0], 'POST', '/v1/telegram/connect', { botToken: TOKEN_A });
  const bot = await store.getBot(A);
  await hook(app, bot.webhookKey, bot.webhookSecret, tgUpdate(31, 'Saya mau refund, pembayarannya gagal'));
  await settle();
  const autoReplies = () => prompts.filter((p) => p.options.purpose === 'auto_reply').length; // kartu serah-terima ikut memakai model, itu bukan balasan ke customer
  assert.equal(autoReplies(), 0);
  const routing = await db.pool.query("SELECT handling_mode AS mode FROM conversation_routing WHERE company_id = $1 AND chat_id = 'tg:42'", [A]);
  assert.equal(routing.rows[0]?.mode, 'human');
  calls.length = 0;
  await hook(app, bot.webhookKey, bot.webhookSecret, tgUpdate(32, 'halo masih ada orang?'));
  await settle();
  assert.equal(autoReplies(), 0, 'chat yang dipegang manusia tidak dijawab AI');
  assert.ok(!calls.some((c) => c.method === 'sendMessage'));
});

test('antrean + posting terjadwal di Postgres: item keluar sekali, urutan lama ke baru, affiliate berlabel', { skip }, async (t) => {
  const { app, A, B, users, api, calls, store } = await setup(t);
  await api(users[0], 'POST', '/v1/telegram/connect', { botToken: TOKEN_A });
  await api(users[1], 'POST', '/v1/telegram/connect', { botToken: TOKEN_B });
  const bad = await api(users[0], 'POST', '/v1/telegram/queue', { items: [{ kind: 'affiliate', body: 'Piyama satin nyaman' }] });
  assert.equal(bad.statusCode, 422);
  const ok = await api(users[0], 'POST', '/v1/telegram/queue', { items: [
    { kind: 'tips', body: 'Tips pertama untuk suami.', linkUrl: 'https://www.instagram.com/p/abc/' },
    { kind: 'affiliate', body: 'Piyama satin nyaman.', linkUrl: 'https://shope.ee/xyz' },
  ] });
  assert.equal(ok.statusCode, 201);
  assert.equal((await api(users[1], 'GET', '/v1/telegram/queue')).json().items.length, 0, 'antrean company B kosong');
  assert.equal((await api(users[0], 'PATCH', '/v1/telegram', { postEnabled: true })).statusCode, 422, 'butuh channel posting');
  const set = await api(users[0], 'PATCH', '/v1/telegram', { postEnabled: true, postChannelId: '-100777', postHours: Array.from({ length: 24 }, (_, h) => h), mix: { tips: 50, ebook: 0, affiliate: 50 } });
  assert.equal(set.statusCode, 200, set.body);
  assert.equal((await api(users[0], 'PATCH', '/v1/telegram', { mix: { tips: 50, ebook: 30, affiliate: 30 } })).statusCode, 422);

  const channel = require('../src/telegram-routes.js'); // memastikan modul termuat
  assert.ok(channel.registerTelegram);
  const { createChannel } = require('../src/telegram-channel.js');
  const { createClient } = require('../src/telegram-api.js');
  const ch = createChannel({ store, clientFor: (b) => createClient(b.token), generateAutoReply: async () => null, recordInbound: async () => true, recordOutbound: async () => {}, escalate: async () => {}, log: { warn() {} } });
  calls.length = 0;
  const r1 = await ch.postingTick({ at: new Date('2026-12-09T02:00:00Z') });
  const mine = r1.filter((r) => r.companyId === A);
  assert.equal(mine[0].status, 'posted');
  assert.ok(!r1.some((r) => r.companyId === B), 'company B tidak memposting konten A');
  await ch.postingTick({ at: new Date('2026-12-09T03:00:00Z') });
  await ch.postingTick({ at: new Date('2026-12-09T04:00:00Z') });
  const posts = calls.filter((c) => c.method === 'sendMessage' && c.body.chat_id === '-100777');
  assert.equal(posts.length, 2, 'dua item, masing-masing keluar sekali');
  assert.ok(posts.some((p) => /link affiliate/i.test(p.body.text) && p.body.text.includes('https://shope.ee/xyz')));
  assert.ok(posts.some((p) => p.body.text.includes('instagram.com/p/abc')));
  const queue = (await api(users[0], 'GET', '/v1/telegram/queue')).json().items;
  assert.deepEqual(queue.map((q) => q.status), ['posted', 'posted']);
});

test('store: klaim atomik di bawah balapan, dan satu akun maksimal tiga email', { skip }, async (t) => {
  const { A, store } = await setup(t);
  await store.recordBuyer(A, { email: 'x@y.co' });
  const results = await Promise.all([1, 2, 3, 4, 5].map((id) => store.claimBuyer(A, 'x@y.co', id, `tg:${id}`)));
  assert.equal(results.filter((r) => r.status === 'claimed').length, 1, 'tepat satu akun yang menang');
  assert.equal(results.filter((r) => r.status === 'taken').length, 4);
  for (const e of ['a@y.co', 'b@y.co', 'c@y.co', 'd@y.co']) await store.recordBuyer(A, { email: e });
  const sequence = [];
  for (const e of ['a@y.co', 'b@y.co', 'c@y.co', 'd@y.co']) sequence.push((await store.claimBuyer(A, e, 900, 'tg:900')).status);
  assert.deepEqual(sequence, ['claimed', 'claimed', 'claimed', 'limit']);
});
