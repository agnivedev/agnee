'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

/*
 * Alat MCP whatsapp_delete_chat (reset kontak uji) memanggil POST /v1/chats/:chatId/wa-delete, jalur yang sama dengan layar:
 * handlernya supervisor-only dan mencatat audit chat.wa_delete. fetch tiruan: tidak ada chat yang dihapus.
 */

async function setup(t, scopes = ['whatsapp:read', 'whatsapp:write']) {
  process.env.API_KEY = 'mcp-delete-key';
  process.env.MCP_API_BASE_URL = 'http://backend.internal';
  const { buildMcpServer } = await import('../src/mcp-server.mjs');
  const { mcpContext } = await import('../src/mcp-context.mjs');
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), method: options.method, body: options.body ? JSON.parse(options.body) : null, headers: options.headers });
    return new Response(JSON.stringify({ success: true }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  t.after(() => { globalThis.fetch = realFetch; });
  const identity = { userId: 'u-1', companyId: 'c-1', scopes };
  const tools = mcpContext.run(identity, () => {
    const server = buildMcpServer();
    return server._registeredTools || server.registeredTools || {};
  });
  const run = (args) => mcpContext.run(identity, () => tools.whatsapp_delete_chat.handler(args, {}));
  return { tools, run, calls };
}

test('whatsapp_delete_chat: memanggil wa-delete dengan confirm + connectionId, sebagai anggota yang terhubung', async (t) => {
  const { tools, run, calls } = await setup(t);
  assert.ok(tools.whatsapp_delete_chat);
  assert.equal(tools.whatsapp_delete_chat.annotations?.destructiveHint, true);
  assert.match(tools.whatsapp_delete_chat.description, /NO message.*NOT log the number out.*TEST contact/s);
  await run({ chatId: '276213792813094@lid', connectionId: 'conn-1', confirm: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://backend.internal/v1/chats/276213792813094%40lid/wa-delete');
  assert.equal(calls[0].method, 'POST');
  assert.deepEqual(calls[0].body, { confirm: true, connectionId: 'conn-1' });
  assert.equal(calls[0].headers['x-agnee-user'], 'u-1');
});

test('whatsapp_delete_chat: grup, tanpa confirm, tanpa connectionId ditolak sebelum menyentuh server', async (t) => {
  const { run, calls } = await setup(t);
  assert.equal((await run({ chatId: '123-456@g.us', connectionId: 'conn-1', confirm: true })).isError, true);
  assert.equal((await run({ chatId: '1@lid', connectionId: 'conn-1', confirm: false })).isError, true);
  assert.equal((await run({ chatId: '1@lid', connectionId: '', confirm: true })).isError, true);
  assert.equal(calls.length, 0);
});

test('whatsapp_delete_chat: koneksi hanya-baca tidak ditawari alatnya', async (t) => {
  const { tools } = await setup(t, ['whatsapp:read']);
  assert.equal(Boolean(tools.whatsapp_delete_chat), false);
});
