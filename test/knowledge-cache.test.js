'use strict';

// Pack knowledge tidak lagi dibaca ulang dari disk di tiap pesan (audit 4 Des 2026).
const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const KnowledgeBase = require('../src/knowledge-loader.js');

test('pack dimuat sekali lalu dipakai bersama sampai kedaluwarsa', async (t) => {
  KnowledgeBase.clearCache();
  const reads = mock.method(fs, 'readFileSync');
  const log = mock.method(console, 'log', () => {});
  t.after(() => { reads.mock.restore(); log.mock.restore(); KnowledgeBase.clearCache(); });

  const a = await KnowledgeBase.cached('netral', { now: 1_000 });
  const readsAfterFirst = reads.mock.callCount();
  const b = await KnowledgeBase.cached('netral', { now: 1_000 + 60_000 });
  assert.equal(a, b, 'objek yang sama dalam 5 menit');
  assert.equal(reads.mock.callCount(), readsAfterFirst, 'tanpa baca disk ulang');

  const c = await KnowledgeBase.cached('netral', { now: 1_000 + 6 * 60_000 });
  assert.notEqual(c, a, 'dimuat ulang setelah 5 menit');
  assert.notEqual(await KnowledgeBase.cached('agnee', { now: 1_000 }), a, 'pack lain terpisah');
});
