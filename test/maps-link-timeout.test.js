'use strict';

// Batas waktu juga berlaku saat membaca body, bukan hanya sampai header datang.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { fetchWithTimeout } = require('../src/maps-link.js');

test('body yang dikirim pelan-pelan dibatalkan oleh batas waktu', async (t) => {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.write('<html>'); // header + sedikit body, lalu diam
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}/`;
  const started = Date.now();
  const response = await fetchWithTimeout(fetch, url, {}, 150);
  await assert.rejects(response.text(), (err) => /abort|timeout/i.test(`${err.name} ${err.message}`));
  assert.ok(Date.now() - started < 2_000);
});
