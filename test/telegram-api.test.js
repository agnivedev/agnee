'use strict';

/* Adapter Bot API dengan Telegram tiruan: parse_mode HTML, album (sendMediaGroup) URL dan unggahan, 429, token tak bocor. */

const test = require('node:test');
const assert = require('node:assert/strict');
const { createClient, TelegramApiError } = require('../src/telegram-api.js');

const TOKEN = '1234567:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

function fakeTelegram(respond = () => ({ ok: true, result: { message_id: 7 } })) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const method = String(url).split('/').pop();
    let body;
    let files = {};
    if (init.body instanceof FormData) {
      body = {};
      for (const [key, value] of init.body.entries()) {
        if (value instanceof Blob) files[key] = { type: value.type, size: value.size, bytes: Buffer.from(await value.arrayBuffer()) };
        else body[key] = value;
      }
    } else body = JSON.parse(init.body);
    calls.push({ url: String(url), method, body, files, headers: init.headers });
    const { status = 200, ...payload } = respond(method, body) || {};
    return new Response(JSON.stringify(payload), { status });
  };
  return { calls, fetchImpl };
}

test('sendMessage HTML: parse_mode HTML, pratinjau link mati, teks HTML tidak dipotong', async () => {
  const tg = fakeTelegram();
  const client = createClient(TOKEN, tg.fetchImpl);
  const text = `<b>Setup</b>\nEntry : <code>4210.50</code>\n${'x'.repeat(4050)}`;
  await client.sendMessage({ chatId: '-100123', text, parseMode: 'html', disablePreview: true });
  assert.equal(tg.calls[0].method, 'sendMessage');
  assert.equal(tg.calls[0].body.parse_mode, 'HTML');
  assert.deepEqual(tg.calls[0].body.link_preview_options, { is_disabled: true });
  assert.equal(tg.calls[0].body.text, text);
  // Teks biasa (balasan DM lama) tetap dipotong 4000 dan tanpa parse_mode.
  await client.sendMessage({ chatId: 1, text: 'y'.repeat(5000) });
  assert.equal(tg.calls[1].body.text.length, 4000);
  assert.equal(tg.calls[1].body.parse_mode, undefined);
});

test('sendMediaGroup dengan URL/file_id: JSON biasa, caption + parse_mode hanya di foto pertama', async () => {
  const tg = fakeTelegram(() => ({ ok: true, result: [{ message_id: 1 }, { message_id: 2 }, { message_id: 3 }] }));
  const client = createClient(TOKEN, tg.fetchImpl);
  const result = await client.sendMediaGroup({ chatId: '-100123', photos: ['https://x.co/1.png', 'FILEID2', 'https://x.co/3.png'], caption: '📚 <b>Akun kecil</b>', parseMode: 'html' });
  assert.equal(result.length, 3);
  const { media } = tg.calls[0].body;
  assert.deepEqual(media[0], { type: 'photo', media: 'https://x.co/1.png', caption: '📚 <b>Akun kecil</b>', parse_mode: 'HTML' });
  assert.deepEqual(media[1], { type: 'photo', media: 'FILEID2' });
  assert.equal(media[2].caption, undefined);
});

test('sendMediaGroup dengan unggahan: multipart, attach://, berkas terkirim utuh', async () => {
  const tg = fakeTelegram(() => ({ ok: true, result: [{ message_id: 1 }, { message_id: 2 }] }));
  const client = createClient(TOKEN, tg.fetchImpl);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
  await client.sendMediaGroup({ chatId: '-100123', photos: [{ buffer: png, mimeType: 'image/png', filename: 'a.png' }, 'FILEID2'], caption: 'Album' });
  const call = tg.calls[0];
  assert.equal(call.headers['content-type'], undefined, 'fetch mengisi boundary multipart sendiri');
  const media = JSON.parse(call.body.media);
  assert.equal(media[0].media, 'attach://p0');
  assert.equal(media[1].media, 'FILEID2');
  assert.equal(call.body.chat_id, '-100123');
  assert.deepEqual(call.files.p0.bytes, png);
  assert.equal(call.files.p0.type, 'image/png');
});

test('sendPhotoRich: URL lewat JSON, unggahan lewat multipart', async () => {
  const tg = fakeTelegram();
  const client = createClient(TOKEN, tg.fetchImpl);
  await client.sendPhotoRich({ chatId: 5, photo: 'https://x.co/1.png', caption: '<i>a</i>', parseMode: 'html' });
  assert.equal(tg.calls[0].body.photo, 'https://x.co/1.png');
  assert.equal(tg.calls[0].body.parse_mode, 'HTML');
  await client.sendPhotoRich({ chatId: 5, photo: { buffer: Buffer.from('abc'), mimeType: 'image/jpeg' }, caption: 'b' });
  assert.equal(tg.calls[1].body.photo, 'attach://p0');
  assert.equal(tg.calls[1].files.p0.size, 3);
});

test('galat: 429 membawa retry_after, kode 400 tercatat, token tidak muncul di pesan galat', async () => {
  const tg = fakeTelegram((method) => (method === 'sendMessage'
    ? { status: 429, ok: false, error_code: 429, description: 'Too Many Requests: retry after 12', parameters: { retry_after: 12 } }
    : { status: 400, ok: false, error_code: 400, description: "Bad Request: can't parse entities" }));
  const client = createClient(TOKEN, tg.fetchImpl);
  const limited = await client.sendMessage({ chatId: 1, text: 'x' }).catch((e) => e);
  assert.ok(limited instanceof TelegramApiError);
  assert.equal(limited.telegramCode, 429);
  assert.equal(limited.retryAfter, 12);
  const bad = await client.sendMediaGroup({ chatId: 1, photos: ['a', 'b'] }).catch((e) => e);
  assert.equal(bad.telegramCode, 400);
  const down = await createClient(TOKEN, async () => { throw new Error(`connect ECONNREFUSED https://api.telegram.org/bot${TOKEN}/x`); }).getMe().catch((e) => e);
  assert.ok(!down.message.includes(TOKEN));
  assert.ok(!limited.message.includes(TOKEN) && !bad.message.includes(TOKEN));
});
