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

function fakeDatabase(conversation, calls) {
  const known = {
    enabled: true, connected: true,
    async connect() {}, async close() {},
    status() { return { driver: 'postgresql', connected: true }; },
    async ping() { return { driver: 'postgresql', connected: true, enabled: true }; },
    async authenticateUser(email, password) { return [SUP, AGENT].find((u) => u.email === email && password === 'password-123') || null; },
    async getActiveSessionUser(userId) { return [SUP, AGENT].find((u) => u.id === userId) || null; },
    async setPresence() {},
    async getAiSettings() { return { enabled: true, modelChain: [], identity: 'team_member' }; },
    async getCompanyConfig() { return { planStatus: 'active', status: 'active', knowledgeClient: 'agnee', aiIdentity: 'team_member' }; },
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

async function setup(t, { conversation, reply = 'Boleh kak, Bull Babe itu komunitas trading. Mau saya jelaskan cara daftarnya?', variants } = {}) {
  const seen = [];
  const calls = [];
  const llm = {
    enabled: true, model: 'tiruan',
    async generateReply(message, options) {
      seen.push({ message, options });
      if (options.systemPrompt === rs.VARIANT_SYSTEM) {
        return { text: variants ?? JSON.stringify({ singkat: 'Boleh kak, mau saya jelaskan cara daftarnya?', alternatif: 'Siap kak! Bull Babe komunitas trading, enaknya mulai dari mana nih?' }), model: 'tiruan', usage: {} };
      }
      return { text: reply, model: 'tiruan', usage: {} };
    },
  };
  const app = await buildApp({ logger: false, startupEnabled: false, demoMode: true, sessionSecret: 'reply-suggest', database: fakeDatabase(conversation, calls), llmService: llm });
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

test('rute: chat tanpa pesan customer ditolak 409, grup ditolak 400', async (t) => {
  const { suggest, agentCookie } = await setup(t, { conversation: [{ from: 'staf', body: 'Halo kak' }] });
  const none = await suggest(agentCookie);
  assert.equal(none.statusCode, 409);
  assert.equal(none.json().reasonKey, 'suggest.noCustomer');
  const group = await suggest(agentCookie, '12345@g.us');
  assert.equal(group.statusCode, 400);
});

test('rute: tanpa login ditolak', async (t) => {
  const { suggest } = await setup(t, { conversation: CHAT });
  const res = await suggest('');
  assert.equal(res.statusCode, 401);
});
