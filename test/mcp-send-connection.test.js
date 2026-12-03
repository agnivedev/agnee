'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

/*
 * Alat MCP send_whatsapp_message meneruskan `connectionId` (nomor pengirim)
 * ke POST /v1/messages/send. 3 Des 2026: tanpa bidang ini balasan untuk chat
 * di nomor kedua keluar dari nomor utama. fetch tiruan: tidak ada yang terkirim.
 */

async function setup(t) {
  process.env.API_KEY = 'mcp-send-key';
  process.env.MCP_API_BASE_URL = 'http://backend.internal';
  const { buildMcpServer } = await import('../src/mcp-server.mjs');
  const { mcpContext } = await import('../src/mcp-context.mjs');
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), body: options.body ? JSON.parse(options.body) : null });
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  t.after(() => { globalThis.fetch = realFetch; });
  const identity = { userId: 'u-1', companyId: 'c-1', scopes: ['whatsapp:read', 'whatsapp:write'] };
  const tools = mcpContext.run(identity, () => {
    const server = buildMcpServer();
    return server._registeredTools || server.registeredTools || {};
  });
  const run = (args) => mcpContext.run(identity, () => tools.send_whatsapp_message.handler(args, {}));
  return { tools, run, calls };
}

test('send_whatsapp_message meneruskan connectionId bila disebut, dan tidak mengarangnya bila tidak', async (t) => {
  const { tools, run, calls } = await setup(t);
  assert.ok(tools.send_whatsapp_message, 'alat kirim terdaftar untuk koneksi dengan izin tulis');

  await run({ chatId: '6281@c.us', connectionId: 'conn-xl', text: 'Halo kak', clientRequestId: 'req-12345678' });
  assert.equal(calls[0].url, 'http://backend.internal/v1/messages/send');
  assert.deepEqual(calls[0].body, { chatId: '6281@c.us', connectionId: 'conn-xl', text: 'Halo kak', clientRequestId: 'req-12345678' });

  await run({ chatId: '6281@c.us', text: 'Halo lagi', clientRequestId: 'req-87654321' });
  assert.equal('connectionId' in calls[1].body, false, 'tanpa connectionId server memilih pemilik chat');
});
