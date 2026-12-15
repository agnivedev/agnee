'use strict';

/**
 * Pagar bocoran internal (src/internal-leak-guard.js) dan lapis sumbernya:
 *  - field `rahasia` hasil alat tidak dikirim ke model (llm-service),
 *  - kalimat balasan yang menyalin alasan/larangan internal atau menyebut nama alat dibuang,
 *  - cek_member tidak lagi memberi alasan "dipakai lebih dari satu member" ke model,
 *  - jalur chat sungguhan dan /v1/coach/simulate memakai pagar yang sama.
 * Kasus asal: Bull Babe 7 Des 2026, Rosa menulis ke customer
 * "Karena nomor ini dipakai lebih dari satu member, aku nggak bisa lihat data akunnya dari sini."
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const guard = require('../src/internal-leak-guard');
const mf = require('../src/member-funnel');
const LLMService = require('../src/llm-service');
const { harness, CHAT } = require('./support/behavior-harness');

const LEAK = 'Siap, Kak. Karena nomor ini dipakai lebih dari satu member, aku nggak bisa lihat data akunnya dari sini.\n\nBoleh kirim email login broker dan nomor akun tradingnya? (jangan kirim password ya)';

test('rahasia hasil alat: kalimat yang menyalinnya dibuang, sisanya utuh', () => {
  const out = guard.scrubReply({
    text: LEAK,
    toolOutputs: [JSON.stringify({ status: 'tidak_pasti', pesan: 'Data akun belum bisa dipastikan.', rahasia: 'Nomor WhatsApp ini terdaftar di lebih dari satu member.' })],
    toolNames: ['cek_member'],
  });
  assert.equal(out.text, 'Siap, Kak.\n\nBoleh kirim email login broker dan nomor akun tradingnya? (jangan kirim password ya)');
  assert.deepEqual(out.dropped.map((d) => d.code), ['internal_reason']);
});

test('larangan untuk AI yang disalin ke customer dibuang; nasihat untuk customer tetap', () => {
  const toolOutputs = [{ status: 'gagal', pesan: 'Server member tidak menjawab. Jangan klaim akun sudah dibuat dan jangan menebak status akunnya.' }];
  const out = guard.scrubReply({ text: 'Maaf kak. Jangan klaim akun sudah dibuat dan jangan menebak ya. Kirim email login brokernya ya kak, jangan kirim password.', toolOutputs });
  assert.equal(out.text, 'Maaf kak. Kirim email login brokernya ya kak, jangan kirim password.');
  assert.equal(out.dropped[0].code, 'internal_instruction');
});

test('nama alat di balasan dibuang', () => {
  const out = guard.scrubReply({ text: 'Siap kak, saya cek dulu. Saya panggil cek_member untuk nomor kakak.', toolNames: ['cek_member', 'cek_harga'] });
  assert.equal(out.text, 'Siap kak, saya cek dulu.');
  assert.equal(out.dropped[0].code, 'tool_name');
});

test('data dari alat yang memang untuk customer tidak tersentuh (harga, link, "Sampaikan")', () => {
  const toolOutputs = [
    JSON.stringify({ status: 'ok', barang: [{ nama: 'MU 301 Perekat Bata Ringan 40 kg', harga: 'Rp 116.400' }] }),
    JSON.stringify({ status: 'dibuat', pesan: 'Akun Bull Babe sudah dibuat. Sampaikan: email atur password sudah dikirim ke email itu.' }),
  ];
  const text = 'MU 301 Perekat Bata Ringan 40 kg harganya Rp 116.400 per sak kak.\nAkun Bull Babe sudah dibuat, email atur password sudah dikirim ke email itu ya kak.';
  const out = guard.scrubReply({ text, toolOutputs, toolNames: ['cek_harga'] });
  assert.equal(out.text, text);
  assert.equal(out.dropped.length, 0);
});

test('galat teknis (field error/alasan) tidak sampai ke customer', () => {
  const toolOutputs = [{ status: 'gagal', pesan: 'Invoice belum bisa dibuat di DealPOS. Tim akan menindaklanjuti.', alasan: 'DealPOS 500 Internal Server Error on /Invoice' }];
  const out = guard.scrubReply({ text: 'Invoice-nya sedang diproses tim ya kak. Ada kendala DealPOS 500 Internal Server Error tadi.', toolOutputs });
  assert.equal(out.text, 'Invoice-nya sedang diproses tim ya kak.');
});

test('yang tersisa hanya sapaan: tidak dikirim (null), staf yang melanjutkan', () => {
  const out = guard.scrubReply({ text: 'Siap, Kak. Karena nomor ini dipakai lebih dari satu member, aku nggak bisa lihat data akunnya.', toolOutputs: [{ rahasia: 'Nomor WhatsApp ini terdaftar di lebih dari satu member.' }] });
  assert.equal(out.text, null);
});

test('tanpa hasil alat dan tanpa nama alat: balasan tidak disentuh', () => {
  assert.deepEqual(guard.scrubReply({ text: 'Halo kak, ada yang bisa dibantu?' }), { text: 'Halo kak, ada yang bisa dibantu?', dropped: [] });
});

test('splitSecret: rahasia dibuang dari yang dikirim ke model, objek tanpa rahasia dikembalikan apa adanya', () => {
  const plain = { status: 'ok', pesan: 'x' };
  assert.equal(guard.splitSecret(plain).visible, plain);
  assert.deepEqual(guard.splitSecret({ status: 'tidak_pasti', pesan: 'y', rahasia: 'z' }).visible, { status: 'tidak_pasti', pesan: 'y' });
  assert.equal(guard.splitSecret('teks').visible, 'teks');
});

test('llm-service: hasil alat yang dikirim ke model tanpa field rahasia', async (t) => {
  const bodies = [];
  const realFetch = global.fetch;
  global.fetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    bodies.push(body);
    const message = bodies.length === 1
      ? { content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'cek_member', arguments: '{}' } }] }
      : { content: 'Boleh kirim email login broker dan nomor akun tradingnya kak?' };
    return new Response(JSON.stringify({ choices: [{ message, finish_reason: 'stop' }], usage: {} }), { status: 200 });
  };
  t.after(() => { global.fetch = realFetch; });
  const llm = new LLMService({ apiKey: 'k', model: 'uji/model' });
  const out = await llm.generateReply('akun saya gimana?', {
    tools: [{ name: 'cek_member', description: 'x', parameters: { type: 'object', properties: {} }, run: async () => ({ status: 'tidak_pasti', pesan: 'Data akun belum bisa dipastikan.', rahasia: 'Nomor WhatsApp ini terdaftar di lebih dari satu member.' }) }],
  });
  assert.match(out.text, /email login broker/);
  const toolMsg = bodies[1].messages.find((m) => m.role === 'tool');
  assert.ok(toolMsg, 'putaran kedua membawa hasil alat');
  assert.doesNotMatch(toolMsg.content, /lebih dari satu member|rahasia/);
  assert.match(toolMsg.content, /tidak_pasti/);
});

test('cek_member: alasan internal di field rahasia, langkah berikutnya ke wizard #connect tanpa minta data lewat chat (15 Des)', () => {
  const multi = mf.shapeResult({ ok: true, found: false, reason: 'multiple' });
  assert.equal(multi.status, 'tidak_pasti');
  assert.doesNotMatch(multi.pesan, /lebih dari satu|Support di app/);
  assert.match(multi.rahasia, /lebih dari satu member/);
  assert.match(multi.pesan, /Jangan meminta email login broker atau nomor akun trading lewat chat/);
  assert.match(multi.pesan, /app\.bullbabecapital\.com\/#connect/);
  assert.doesNotMatch(multi.pesan, /kami cek yah/);
  const down = mf.shapeResult({ ok: false });
  assert.equal(down.status, 'gagal');
  assert.match(down.pesan, /#connect/);
});

/** Model tiruan: memanggil cek_member bila ditawarkan, lalu menjawab teks yang membocorkan alasan. */
function modelLeaks(seen) {
  return async (_msg, opts) => {
    seen.calls = (seen.calls || 0) + 1;
    if (seen.calls === 1) {
      const tool = (opts.tools || []).find((x) => x.name === 'cek_member');
      seen.out = tool ? await tool.run({}) : null;
    }
    return LEAK;
  };
}

async function withMemberLookup(t, fn) {
  const env = { MEMBER_LOOKUP_URL: 'https://bb.test/agnee/member', MEMBER_LOOKUP_SECRET: 'r', MEMBER_LOOKUP_COMPANY: 'co-1' };
  const saved = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  Object.assign(process.env, env);
  const realFetch = global.fetch;
  global.fetch = async (url, init) => (String(url).startsWith('https://bb.test/agnee/member')
    ? new Response(JSON.stringify({ ok: true, found: false, reason: 'multiple' }), { status: 200 })
    : realFetch(url, init));
  t.after(() => {
    global.fetch = realFetch;
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  });
  return fn();
}

test('simulate: alasan internal yang ditulis model tidak tampil, sisa balasan utuh', async (t) => {
  await withMemberLookup(t, async () => {
    const seen = {};
    const h = await harness(t, { script: modelLeaks(seen) });
    const res = await h.server.inject({ method: 'POST', url: '/v1/coach/simulate', headers: { cookie: h.login }, payload: { mode: 'ai', grade: false, customerMessage: 'Akun trading liat nya dimana', chatId: CHAT } });
    assert.equal(res.statusCode, 200, res.body);
    assert.equal(seen.out?.status, 'tidak_pasti', 'cek_member dipanggil dan menjawab tidak_pasti');
    const reply = res.json().reply;
    assert.doesNotMatch(reply, /lebih dari satu member/);
    assert.match(reply, /email login broker dan nomor akun tradingnya/);
  });
});

test('chat sungguhan: kalimat bocoran tidak terkirim ke customer', async (t) => {
  await withMemberLookup(t, async () => {
    const seen = {};
    const h = await harness(t, { script: modelLeaks(seen) });
    const sent = await h.chat('Akun trading liat nya dimana');
    assert.equal(seen.out?.status, 'tidak_pasti');
    assert.ok(sent, 'balasan tetap terkirim');
    assert.doesNotMatch(sent, /lebih dari satu member/);
    assert.match(sent, /email login broker dan nomor akun tradingnya/);
    assert.ok(h.state.outbound.every((o) => !/lebih dari satu member/.test(o.body || '')), 'yang dicatat juga bersih');
  });
});

test('simulate: tidak menanyakan ulang broker yang sudah dijawab, pengingat password ikut', async (t) => {
  // Penjaga ketidakyakinan bawaan harness (playbook toko) dimatikan: yang diuji pagar akhir.
  const h = await harness(t, { script: async () => 'Kalau belum ketemu, kirim saja email login broker dan nama broker-nya, nanti aku teruskan ke tim ya.', extra: { async getUncertaintyGuard() { return 'off'; } } });
  const transcript = [
    { role: 'agent', text: 'Biasanya Kakak trading di broker apa?' },
    { role: 'customer', text: 'Go hfm' },
    { role: 'agent', text: 'Siap, Kak. HFM bisa, tinggal lanjut daftar lewat link ini.' },
  ];
  const res = await h.simulate('Akun trading liat nya dimana', transcript);
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(res.json().reply, 'Kalau belum ketemu, kirim saja email login broker (jangan kirim password ya), nanti aku teruskan ke tim ya.');
});
