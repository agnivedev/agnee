'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { runLimited } = require('../src/concurrency.js');

const tick = (ms) => new Promise((r) => setTimeout(r, ms));

test('paling banyak `limit` sekaligus, semua item diproses', async () => {
  let active = 0; let peak = 0; const done = [];
  await runLimited([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
    active += 1; peak = Math.max(peak, active);
    await tick(5);
    active -= 1; done.push(n);
    return true;
  });
  assert.equal(peak, 3);
  assert.deepEqual(done.sort(), [1, 2, 3, 4, 5, 6, 7]);
});

test('galat satu item tidak menghentikan yang lain; false menghentikan pekerjanya', async () => {
  const done = [];
  await runLimited(['a', 'boom', 'b'], 1, async (x) => { if (x === 'boom') throw new Error('x'); done.push(x); return true; });
  assert.deepEqual(done, ['a', 'b']);
  const seen = [];
  await runLimited([1, 2, 3], 1, async (n) => { seen.push(n); return n < 2; });
  assert.deepEqual(seen, [1, 2]);
});

test('daftar kosong selesai tanpa menunggu', async () => {
  await runLimited([], 3, async () => { throw new Error('tidak boleh dipanggil'); });
});

const { withDeadline } = require('../src/concurrency.js');

test('withDeadline: hasil tepat waktu diteruskan, yang lambat ditolak dengan code DEADLINE', async () => {
  assert.equal(await withDeadline(Promise.resolve(7), 50), 7);
  await assert.rejects(withDeadline(new Promise(() => {}), 20, 'Riwayat WhatsApp'), (err) => err.code === 'DEADLINE' && /Riwayat WhatsApp/.test(err.message));
  await assert.rejects(withDeadline(Promise.reject(new Error('asli')), 50), /asli/);
});
