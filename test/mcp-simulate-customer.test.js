'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

/*
 * Alat MCP simulate_customer_message memanggil POST /v1/coach/simulate-customer (dryRun jalur produksi, supervisor-only
 * di handler). fetch tiruan: tidak ada yang dijalankan atau dikirim.
 */

async function setup(t, scopes = ['whatsapp:read', 'whatsapp:write']) {
  process.env.API_KEY = 'mcp-sim-key';
  process.env.MCP_API_BASE_URL = 'http://backend.internal';
  const { buildMcpServer } = await import('../src/mcp-server.mjs');
  const { mcpContext } = await import('../src/mcp-context.mjs');
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), method: options.method, body: options.body ? JSON.parse(options.body) : null, headers: options.headers });
    return new Response(JSON.stringify({ simulated: true, sent: false, reply: 'Halo kak' }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  t.after(() => { globalThis.fetch = realFetch; });
  const identity = { userId: 'u-1', companyId: 'c-1', scopes };
  const tools = mcpContext.run(identity, () => {
    const server = buildMcpServer();
    return server._registeredTools || server.registeredTools || {};
  });
  const run = (args) => mcpContext.run(identity, () => tools.simulate_customer_message.handler(args, {}));
  return { tools, run, calls };
}

test('simulate_customer_message: memanggil simulate-customer sebagai anggota yang terhubung, tanpa rute kirim', async (t) => {
  const { tools, run, calls } = await setup(t);
  assert.ok(tools.simulate_customer_message);
  assert.match(tools.simulate_customer_message.description, /NOTHING is sent to WhatsApp/);
  const out = await run({ text: 'kapan rebate masuk?', chatId: '639558224733@c.us', history: [{ role: 'customer', text: 'halo' }], ignoreRouting: true });
  assert.equal(out.structuredContent.sent, false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://backend.internal/v1/coach/simulate-customer');
  assert.equal(calls[0].method, 'POST');
  assert.deepEqual(calls[0].body, { text: 'kapan rebate masuk?', chatId: '639558224733@c.us', history: [{ role: 'customer', text: 'halo' }], ignoreRouting: true });
  assert.equal(calls[0].headers['x-agnee-user'], 'u-1');
  assert.ok(calls.every((c) => !c.url.includes('/messages/send')));
});

test('simulate_customer_message: input minimal hanya mengirim text; grup ditolak sebelum menyentuh server', async (t) => {
  const { run, calls } = await setup(t);
  await run({ text: 'halo' });
  assert.deepEqual(calls[0].body, { text: 'halo' });
  assert.equal((await run({ text: 'halo', chatId: '123-456@g.us' })).isError, true);
  assert.equal(calls.length, 1);
});

test('simulate_customer_message: koneksi hanya-baca tidak ditawari alatnya (memakai kredit AI)', async (t) => {
  const { tools } = await setup(t, ['whatsapp:read']);
  assert.equal(Boolean(tools.simulate_customer_message), false);
});

test('simulate_customer_message: memberSnapshot (data member buatan, simulasi saja) diteruskan apa adanya', async (t) => {
  const { tools, run, calls } = await setup(t);
  const memberSnapshot = { first_name: 'Rina', accounts: [{ broker: 'Vantage', status: 'pending', account: 'ri•••@mail.test', last_check_at: '2026-12-16T03:11:00Z', last_check_state: 'not_found' }] };
  await run({ text: 'akun Vantage saya belum terhubung', chatId: '639558224733@c.us', memberSnapshot });
  assert.deepEqual(calls[0].body, { text: 'akun Vantage saya belum terhubung', chatId: '639558224733@c.us', memberSnapshot });
  assert.match(tools.simulate_customer_message.inputSchema.shape.memberSnapshot.description, /Never affects live replies/);
});
