'use strict';

/**
 * Saran balasan "/" di inbox: modul murni + rute /v1/chats/:chatId/reply-suggestions.
 * LLM dan database ditiru; tidak ada jaringan dan tidak ada yang dikirim.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const rs = require('../src/reply-suggestions');
const { buildApp } = require('../src/server');

test('anchor: deretan pesan customer terakhir digabung, sisanya jadi riwayat', () => {
  const a = rs.anchorFromTurns([
    { from: 'customer', body: 'Halo' },
    { from: 'ai', body: 'Halo kak, ada yang bisa dibantu?' },
    { from: 'customer', body: 'Mau tanya harga' },
    { from: 'customer', body: 'MU 301 ya' },
  ]);
  assert.equal(a.customerText, 'Mau tanya harga\nMU 301 ya');
  assert.equal(a.before.length, 2);
  assert.deepEqual(a.after, []);
});

test('anchor: staf sudah membalas, balasan itu masuk `after`', () => {
  const a = rs.anchorFromTurns([
    { from: 'customer', body: 'Mau tau dlu' },
    { from: 'staf', body: 'Malam Kak, sudah pernah sign up?' },
  ]);
  assert.equal(a.customerText, 'Mau tau dlu');
  assert.equal(a.after.length, 1);
  assert.match(rs.afterNote(a.after), /Malam Kak, sudah pernah sign up\?/);
});

test('anchor: chat tanpa pesan customer menghasilkan null', () => {
  assert.equal(rs.anchorFromTurns([{ from: 'staf', body: 'Halo' }]), null);
  assert.equal(rs.anchorFromTurns([]), null);
});

test('transkrip funnel: peran disamakan dengan simulator', () => {
  assert.deepEqual(rs.toTranscript([
    { from: 'customer', body: 'a' }, { from: 'ai', body: 'b' }, { from: 'staf', body: 'c' },
  ]).map((t) => t.role), ['customer', 'agent', 'staff']);
});

test('parseVariants: JSON di dalam blok kode tetap terbaca, sampah diabaikan', () => {
  const v = rs.parseVariants('```json\n{"singkat": "Siap kak.", "alternatif": "Boleh kak, mau saya bantu pilih?"}\n```');
  assert.deepEqual(v, [{ kind: 'short', text: 'Siap kak.' }, { kind: 'alt', text: 'Boleh kak, mau saya bantu pilih?' }]);
  assert.deepEqual(rs.parseVariants('bukan json'), []);
  assert.deepEqual(rs.parseVariants('{"singkat": 5}'), []);
});

test('versi tulis ulang dengan harga atau link baru dibuang', () => {
  const primary = 'Harga MU 301 Rp 116.400 per sak kak. Detail: https://toko.test/mu301';
  assert.deepEqual(rs.unsupportedFacts('MU 301 harganya 116,400 kak https://toko.test/mu301', primary), []);
  assert.deepEqual(rs.unsupportedFacts('MU 301 cuma Rp 75.000 kak', primary), ['75000']);
  assert.deepEqual(rs.unsupportedFacts('Cek di https://lain.test', primary), ['https://lain.test']);

  const picked = rs.pickSuggestions(primary, [
    { kind: 'short', text: 'MU 301 Rp 116.400/sak kak.' },
    { kind: 'alt', text: 'MU 301 diskon jadi Rp 99.000 kak!' },
  ]);
  assert.deepEqual(picked.map((s) => s.kind), ['recommended', 'short']);
});

test('pickSuggestions: maksimal tiga, tanpa duplikat, utama selalu pertama', () => {
  const picked = rs.pickSuggestions('Baik kak, saya bantu.', [
    { kind: 'short', text: 'baik kak saya bantu' },
    { kind: 'short', text: 'Siap kak.' },
    { kind: 'alt', text: 'Boleh kak, mau mulai dari mana?' },
    { kind: 'alt', text: 'Satu lagi' },
  ]);
  assert.equal(picked.length, 3);
  assert.equal(picked[0].kind, 'recommended');
  assert.deepEqual(rs.pickSuggestions('', [{ kind: 'short', text: 'x' }]), []);
});

// ── Rute ───────────────────────────────────────────────────────────────────

const SUP = {
  id: 'sup-1', userId: 'sup-1', companyId: 'company-1', email: 'sup@toko.test',
  displayName: 'Supervisor', role: 'supervisor', status: 'active', isPlatformAdmin: false,
};
const AGENT = { ...SUP, id: 'agent-1', userId: 'agent-1', email: 'agent@toko.test', role: 'agent' };

function fakeDatabase(conversation, calls, { aiSettings = {}, companyConfig = {} } = {}) {
  const known = {
    enabled: true, connected: true,
    async connect() {}, async close() {},
    status() { return { driver: 'postgresql', connected: true }; },
    async ping() { return { driver: 'postgresql', connected: true, enabled: true }; },
    async authenticateUser(email, password) { return [SUP, AGENT].find((u) => u.email === email && password === 'password-123') || null; },
    async getActiveSessionUser(userId) { return [SUP, AGENT].find((u) => u.id === userId) || null; },
    async setPresence() {},
    async getAiSettings() { return { enabled: true, modelChain: [], identity: 'team_member', ...aiSettings }; },
    async getCompanyConfig() { return { planStatus: 'active', status: 'active', knowledgeClient: 'agnee', aiIdentity: 'team_member', ...companyConfig }; },
    async getWhatsappConnection(companyId) { return { id: 'conn-1', clientId: `agnee-${companyId}`, connectionKey: 'whatsapp-main', isActive: true }; },
    async fullConversation(companyId, chatId) { calls.push(['fullConversation', companyId, chatId]); return conversation; },
  };
  return new Proxy(known, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === 'then') return undefined;
      return async (...args) => { calls.push([String(prop), ...args]); return String(prop).startsWith('list') ? [] : null; };
    },
  });
}

async function setup(t, { conversation, reply = 'Boleh kak, Bull Babe itu komunitas trading. Mau saya jelaskan cara daftarnya?', variants, aiSettings, companyConfig, llmEnabled = true } = {}) {
  const seen = [];
  const calls = [];
  const llm = {
    enabled: llmEnabled, model: 'tiruan',
    async generateReply(message, options) {
      seen.push({ message, options });
      if (options.systemPrompt === rs.VARIANT_SYSTEM) {
        return { text: variants ?? JSON.stringify({ singkat: 'Boleh kak, mau saya jelaskan cara daftarnya?', alternatif: 'Siap kak! Bull Babe komunitas trading, enaknya mulai dari mana nih?' }), model: 'tiruan', usage: {} };
      }
      return { text: reply, model: 'tiruan', usage: {} };
    },
  };
  const app = await buildApp({ logger: false, startupEnabled: false, demoMode: true, sessionSecret: 'reply-suggest', database: fakeDatabase(conversation, calls, { aiSettings, companyConfig }), llmService: llm });
  t.after(() => app.close());
  const login = async (user) => {
    const res = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: user.email, password: 'password-123' } });
    return res.headers['set-cookie'].split(';')[0];
  };
  const suggest = (cookie, chatId = '6281224188661@c.us') => app.inject({
    method: 'POST', url: `/v1/chats/${encodeURIComponent(chatId)}/reply-suggestions`, headers: { cookie },
  });
  return { seen, calls, suggest, agentCookie: await login(AGENT) };
}

const CHAT = [
  { from: 'customer', body: 'Halo Bull Babe, saya mau pakai Dupoin buat rebate' },
  { from: 'staf', body: 'Malam Kak, ini Rosa dari Bull Babe Capital. Kakak sudah pernah Sign up di Bull Babe, atau baru mau tahu dulu?' },
  { from: 'customer', body: 'Mau tau dlu' },
];

test('rute: agent (bukan supervisor) dapat tiga saran, model menerima pesan dan riwayat chat asli', async (t) => {
  const { seen, calls, suggest, agentCookie } = await setup(t, { conversation: CHAT });
  const res = await suggest(agentCookie);
  assert.equal(res.statusCode, 200, res.body);
  const body = res.json();
  assert.deepEqual(body.suggestions.map((s) => s.kind), ['recommended', 'short', 'alt']);
  assert.equal(body.customerMessage, 'Mau tau dlu');
  assert.equal(JSON.stringify(body).includes('tiruan'), false, 'nama model tidak boleh bocor');

  const main = seen.find((s) => s.options.purpose === 'reply_suggest' && s.options.systemPrompt !== rs.VARIANT_SYSTEM);
  assert.equal(main.message, 'Mau tau dlu');
  assert.equal(main.options.history.length, 2);
  assert.equal(main.options.history[0].role, 'user');
  assert.ok(calls.some((c) => c[0] === 'fullConversation' && c[1] === 'company-1'));
});

test('rute: tidak ada yang dikirim, dicatat, atau diserahkan', async (t) => {
  const { calls, suggest, agentCookie } = await setup(t, { conversation: CHAT });
  const before = calls.length;
  await suggest(agentCookie);
  const writes = calls.slice(before).map((c) => c[0]).filter((name) => /^(record|save|insert|create|send|upsert|increment|update|stop|claim)/i.test(name));
  assert.deepEqual(writes, []);
});

test('rute: alat berefek samping tidak diberikan ke model', async (t) => {
  const { seen, suggest, agentCookie } = await setup(t, { conversation: CHAT });
  await suggest(agentCookie);
  const main = seen.find((s) => s.options.purpose === 'reply_suggest' && s.options.systemPrompt !== rs.VARIANT_SYSTEM);
  const names = (main.options.tools || []).map((tool) => tool.name);
  assert.equal(names.some((n) => /ask_|order|kurir|ajukan_connect|daftar_member|catat_funnel|handoff/i.test(n)), false, names.join(','));
});

test('rute: versi dengan harga karangan dibuang, saran utama tetap', async (t) => {
  const { suggest, agentCookie } = await setup(t, {
    conversation: CHAT,
    variants: JSON.stringify({ singkat: 'Daftar cuma Rp 50.000 kak', alternatif: 'Boleh kak, mau saya jelaskan cara daftarnya?' }),
  });
  const body = (await suggest(agentCookie)).json();
  assert.deepEqual(body.suggestions.map((s) => s.kind), ['recommended', 'alt']);
  assert.equal(body.suggestions.some((s) => s.text.includes('50.000')), false);
});

test('rute: model gagal membuat versi lain, saran utama tetap keluar', async (t) => {
  const { suggest, agentCookie } = await setup(t, { conversation: CHAT, variants: 'maaf' });
  const body = (await suggest(agentCookie)).json();
  assert.equal(body.suggestions.length, 1);
});

test('rute: chat tanpa pesan customer dapat saran follow-up, bukan galat', async (t) => {
  const { seen, suggest, agentCookie } = await setup(t, {
    conversation: [{ from: 'staf', body: 'Halo Kak, Bull Babe kasih rebate 90% dari komisi IB. Sudah punya akun broker?', ts: 100 }],
  });
  const res = await suggest(agentCookie);
  assert.equal(res.statusCode, 200, res.body);
  const body = res.json();
  assert.equal(body.followUp, true);
  assert.equal(body.customerMessage, '');
  assert.ok(body.suggestions.length >= 1);
  const main = seen.find((s) => s.options.purpose === 'reply_suggest' && s.options.systemPrompt !== rs.VARIANT_SYSTEM);
  assert.equal(main.message, rs.FOLLOW_UP_INSTRUCTION);
  assert.equal(main.options.history.length, 1);
  assert.equal(main.options.history[0].role, 'assistant');
});

test('rute: staf sudah membalas pesan customer terakhir, saran ditandai follow-up', async (t) => {
  const { seen, suggest, agentCookie } = await setup(t, {
    conversation: [...CHAT, { from: 'staf', body: 'Singkatnya Bull Babe kasih rebate 90% dari komisi IB kak.' }],
  });
  const body = (await suggest(agentCookie)).json();
  assert.equal(body.followUp, true);
  assert.equal(body.customerMessage, 'Mau tau dlu');
  const main = seen.find((s) => s.options.purpose === 'reply_suggest' && s.options.systemPrompt !== rs.VARIANT_SYSTEM);
  assert.match(main.options.systemPrompt, /customer belum membalas/i);
});

test('rute: chat tanpa pesan sama sekali ditolak 409 suggest.empty, grup ditolak 400', async (t) => {
  const { suggest, agentCookie } = await setup(t, { conversation: [] });
  const none = await suggest(agentCookie);
  assert.equal(none.statusCode, 409);
  assert.equal(none.json().reasonKey, 'suggest.empty');
  const group = await suggest(agentCookie, '12345@g.us');
  assert.equal(group.statusCode, 400);
});

test('turnsFromWhatsapp: peran dari fromMe/authorKind, notifikasi sistem dibuang, berkas diberi penanda', () => {
  const turns = rs.turnsFromWhatsapp([
    { type: 'e2e_notification', body: '', fromMe: false, timestamp: 1 },
    { type: 'chat', body: 'Mau tau dlu', fromMe: false, timestamp: 2 },
    { type: 'image', body: '', fromMe: false, timestamp: 3 },
    { type: 'chat', body: 'Halo Kak', fromMe: true, authorKind: 'human', timestamp: 4 },
    { type: 'chat', body: 'Ini AI', fromMe: true, authorKind: 'ai', timestamp: 5 },
    { type: 'revoked', body: '', fromMe: false, timestamp: 6 },
  ], (m) => (m.type === 'image' ? '[Customer mengirim foto]' : null));
  assert.deepEqual(turns.map((x) => `${x.from}:${x.body}:${x.ts}`), [
    'customer:Mau tau dlu:2', 'customer:[Customer mengirim foto]:3', 'staf:Halo Kak:4', 'ai:Ini AI:5',
  ]);
});

test('mergeTurns: pesan customer yang hanya ada di WhatsApp masuk di urutan waktunya, duplikat dihitung sekali', () => {
  // Bull Babe 4 Des: DB hanya punya balasan staf 03 Des; "Mau tau dlu" 01 Des hanya di WhatsApp.
  const db = [{ from: 'staf', body: 'Halo Kak, maaf baru sempat balas.', ts: 1000 }];
  const wa = [
    { from: 'customer', body: 'Mau tau dlu', ts: 500 },
    { from: 'staf', body: 'Halo Kak,  maaf baru sempat balas.', ts: 1003 },
  ];
  const merged = rs.mergeTurns(db, wa);
  assert.deepEqual(merged.map((x) => `${x.from}:${x.body}`), ['customer:Mau tau dlu', 'staf:Halo Kak, maaf baru sempat balas.']);
  const anchor = rs.anchorFromTurns(merged);
  assert.equal(anchor.customerText, 'Mau tau dlu');
  assert.equal(anchor.after.length, 1);
});

test('mergeTurns: isi sama tapi waktu berjauhan tetap dua pesan; sisi berbeda tidak dianggap duplikat', () => {
  const merged = rs.mergeTurns(
    [{ from: 'customer', body: 'ok', ts: 100 }],
    [{ from: 'customer', body: 'ok', ts: 5000 }, { from: 'ai', body: 'ok', ts: 101 }],
  );
  assert.equal(merged.length, 3);
  assert.deepEqual(rs.mergeTurns([], []), []);
});

test('rute: saklar AI company mati, saran untuk staf tetap jalan dan tidak ada balasan otomatis', async (t) => {
  const { seen, suggest, agentCookie } = await setup(t, { conversation: CHAT, aiSettings: { enabled: false } });
  const res = await suggest(agentCookie);
  assert.equal(res.statusCode, 200, res.body);
  assert.deepEqual(res.json().suggestions.map((s) => s.kind), ['recommended', 'short', 'alt']);
  assert.ok(seen.every((call) => call.options.purpose === 'reply_suggest'), 'hanya panggilan saran, tidak ada auto_reply');
});

test('rute: paket berhenti tetap menutup saran walau saklar AI company hidup', async (t) => {
  for (const companyConfig of [{ planStatus: 'suspended' }, { status: 'closed' }]) {
    const { seen, suggest, agentCookie } = await setup(t, { conversation: CHAT, companyConfig });
    const res = await suggest(agentCookie);
    assert.equal(res.statusCode, 503, JSON.stringify(companyConfig));
    assert.match(res.json().error, /Paket perusahaan ini sedang berhenti/);
    assert.deepEqual(seen, [], 'model tidak dipanggil');
  }
});

test('rute: paket berhenti menutup saran juga saat saklar AI company mati', async (t) => {
  const { seen, suggest, agentCookie } = await setup(t, { conversation: CHAT, aiSettings: { enabled: false }, companyConfig: { planStatus: 'suspended' } });
  const res = await suggest(agentCookie);
  assert.equal(res.statusCode, 503);
  assert.deepEqual(seen, []);
});

test('rute: credit habis tetap menutup saran, termasuk saat saklar AI company mati', async (t) => {
  for (const aiSettings of [{}, { enabled: false }]) {
    const { seen, suggest, agentCookie } = await setup(t, { conversation: CHAT, aiSettings, companyConfig: { creditMode: true, creditTotal: 0 } });
    const res = await suggest(agentCookie);
    assert.equal(res.statusCode, 503);
    assert.match(res.json().error, /Credit AI perusahaan ini habis/);
    assert.deepEqual(seen, []);
  }
});

test('rute: AI mati di tingkat platform (tanpa model) tetap ditolak 503', async (t) => {
  const { seen, suggest, agentCookie } = await setup(t, { conversation: CHAT, aiSettings: { enabled: false }, llmEnabled: false });
  const res = await suggest(agentCookie);
  assert.equal(res.statusCode, 503);
  assert.deepEqual(seen, []);
});

test('rute: tanpa login ditolak', async (t) => {
  const { suggest } = await setup(t, { conversation: CHAT });
  const res = await suggest('');
  assert.equal(res.statusCode, 401);
});

// ── Riwayat tersimpan untuk panel percakapan ───────────────────────────────

const { storedMessagesForUi } = require('../src/server');

test('storedMessagesForUi: bentuk pesan UI, ditandai stored, penulis dari peran', () => {
  const out = storedMessagesForUi([
    { from: 'customer', body: 'Mau tau dlu', ts: 100, type: 'chat' },
    { from: 'customer', body: '', ts: 101, type: 'album' },
    { from: 'ai', body: 'Halo kak', ts: 102 },
    { from: 'staf', body: 'Singkatnya...', ts: 103 },
  ]);
  assert.deepEqual(out.map((m) => [m.fromMe, m.type, m.authorKind || null, m.timestamp, m.stored]), [
    [false, 'chat', null, 100, true], [false, 'image', null, 101, true], [true, 'chat', 'ai', 102, true], [true, 'chat', 'human', 103, true],
  ]);
  assert.equal(new Set(out.map((m) => m.id)).size, 4);
  assert.ok(out.every((m) => m.id.startsWith('stored:')));
});

test('rute stored-messages: riwayat DB company sendiri, agent boleh membaca', async (t) => {
  const calls = [];
  const app = await buildApp({ logger: false, startupEnabled: false, demoMode: false, sessionSecret: 'stored-msg', database: fakeDatabase(CHAT.map((c, i) => ({ ...c, ts: 100 + i })), calls), llmService: { enabled: false } });
  t.after(() => app.close());
  const login = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: AGENT.email, password: 'password-123' } });
  const cookie = login.headers['set-cookie'].split(';')[0];
  const res = await app.inject({ method: 'GET', url: `/v1/chats/${encodeURIComponent('17953063989287@lid')}/stored-messages?limit=20`, headers: { cookie } });
  assert.equal(res.statusCode, 200, res.body);
  const body = res.json();
  assert.equal(body.messages.length, 3);
  assert.equal(body.messages[2].body, 'Mau tau dlu');
  assert.ok(calls.some((c) => c[0] === 'fullConversation' && c[1] === 'company-1' && c[2] === '17953063989287@lid'));
  const anon = await app.inject({ method: 'GET', url: `/v1/chats/${encodeURIComponent('17953063989287@lid')}/stored-messages` });
  assert.equal(anon.statusCode, 401);
});

// ── Sejalur dengan balasan otomatis ────────────────────────────────────────

test('rute: customer cuma "oke" dijawab instruksi balasan pendek yang sama dengan balasan otomatis, bukan pertanyaan balik', async (t) => {
  const { seen, suggest, agentCookie } = await setup(t, {
    conversation: [
      { from: 'customer', body: 'Bisa call besok?' },
      { from: 'staf', body: 'Bisa kak, jadwal call besok jam 10 pagi ya.' },
      { from: 'customer', body: 'oke' },
    ],
    reply: 'Siap kak, terima kasih ya. Sampai ketemu besok.',
  });
  const res = await suggest(agentCookie);
  assert.equal(res.statusCode, 200, res.body);
  const main = seen.find((s) => s.options.purpose === 'reply_suggest' && s.options.systemPrompt !== rs.VARIANT_SYSTEM);
  // Penggolongnya sama dengan balasan otomatis: di sini "oke" tanpa rujukan pertanyaan = ambigu.
  assert.match(main.message, /JANGAN menanyakan apa maksudnya/, 'memakai instruksi balasan pendek yang sama dengan balasan otomatis');
  assert.match(main.message, /Customer membalas "oke"/);
  assert.equal(res.json().suggestions[0].text.includes('terima kasih'), true);
});

test('rute: riwayat yang dikirim ke model dibatasi 10 pesan seperti balasan otomatis, sisanya jadi ingatan DB', async (t) => {
  const long = [];
  for (let i = 1; i <= 16; i += 1) long.push({ from: i % 2 ? 'customer' : 'staf', body: `pesan nomor ${i} tentang rebate Bull Babe` });
  long.push({ from: 'customer', body: 'Jadi syaratnya apa saja untuk mulai?' });
  const { seen, suggest, agentCookie } = await setup(t, { conversation: long });
  const res = await suggest(agentCookie);
  assert.equal(res.statusCode, 200, res.body);
  const main = seen.find((s) => s.options.purpose === 'reply_suggest' && s.options.systemPrompt !== rs.VARIANT_SYSTEM);
  assert.equal(main.options.history.length, 10);
  assert.match(main.options.systemPrompt, /pesan nomor 1 /, 'pesan awal tetap terbaca lewat ingatan percakapan dari DB');
});

test('balasan otomatis dan saran "/" memakai satu sumber instruksi balasan pendek', () => {
  const fs = require('node:fs');
  const src = fs.readFileSync(require.resolve('../src/server.js'), 'utf8');
  assert.equal((src.match(/shortReplyPrompt\(/g) || []).length >= 4, true);
  assert.equal(src.includes('Itu tanda mengerti atas apa yang baru kamu sampaikan'), true);
  assert.equal(src.split('Itu tanda mengerti atas apa yang baru kamu sampaikan').length, 2, 'teks instruksi hanya ada di satu tempat');
});
