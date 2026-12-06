'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const answerSearch = require('../src/answer-search');

const NOW = Date.parse('2026-12-07T05:00:00Z');
const ago = (ms) => new Date(NOW - ms).toISOString();
const H = 3600_000;

test('playbook: jam buka ditemukan dari potongan heading', () => {
  const { hits } = answerSearch.searchInternal({
    query: 'jam buka hari sabtu', playbookText: '# Produk\nSemen 40 kg\n\n## Jam buka\nSenin–Sabtu 08.00–17.00\n', nowMs: NOW,
  });
  assert.equal(hits[0].source, 'playbook');
  assert.match(hits[0].text, /08\.00–17\.00/);
});

test('fakta dipakai', () => {
  const { hits } = answerSearch.searchInternal({
    query: 'kirim ke bekasi bisa?', facts: [{ question: 'Bisa kirim ke Bekasi?', answer: 'Bisa, via Lalamove' }], nowMs: NOW,
  });
  assert.equal(hits[0].source, 'fakta');
  assert.match(hits[0].text, /Lalamove/);
});

test('jawaban departemen: harga maks 3 jam, topik lain maks 7 hari', () => {
  const mk = (age, text) => [{ question: 'Harga MU 480 berapa', customerText: 'harga MU 480', answer: text, answeredAt: ago(age) }];
  const q = { query: 'harga MU 480 berapa', topic: 'harga', nowMs: NOW };
  assert.equal(answerSearch.searchInternal({ ...q, departmentAnswers: mk(2 * H, 'Rp 315.000') }).hits[0].source, 'departemen');
  assert.deepEqual(answerSearch.searchInternal({ ...q, departmentAnswers: mk(5 * H, 'Rp 315.000') }).hits, []);
  const other = (age) => [{ question: 'Bisa antar ke Cibubur', customerText: 'antar cibubur', answer: 'Bisa', answeredAt: ago(age) }];
  const o = { query: 'antar ke cibubur bisa', topic: null, nowMs: NOW };
  assert.equal(answerSearch.searchInternal({ ...o, departmentAnswers: other(6 * 24 * H) }).hits.length, 1);
  assert.deepEqual(answerSearch.searchInternal({ ...o, departmentAnswers: other(8 * 24 * H) }).hits, []);
});

test('freshEnough', () => {
  assert.equal(answerSearch.freshEnough({ topic: 'stok', answeredAt: ago(2 * H), nowMs: NOW }), true);
  assert.equal(answerSearch.freshEnough({ topic: 'stok', answeredAt: ago(4 * H), nowMs: NOW }), false);
  assert.equal(answerSearch.freshEnough({ topic: null, answeredAt: ago(48 * H), nowMs: NOW }), true);
  assert.equal(answerSearch.freshEnough({ topic: null, answeredAt: 'bukan tanggal', nowMs: NOW }), false);
});

test('kueri tanpa token bermakna: tidak ada hit', () => {
  assert.deepEqual(answerSearch.searchInternal({ query: 'ok kak', playbookText: 'ok kak halo', nowMs: NOW }).hits, []);
});

test('allowWeb: hanya pengetahuan umum dan saklar nyala', () => {
  assert.equal(answerSearch.allowWeb({ customerText: 'beda semen PCC dan OPC apa?', webGeneral: true }), true);
  assert.equal(answerSearch.allowWeb({ customerText: 'harga semen PCC?', webGeneral: true }), false);
  assert.equal(answerSearch.allowWeb({ customerText: 'beda semen PCC dan OPC apa?', webGeneral: false }), false);
});

test('searchWebGeneral: penanda web, kunci kosong = tanpa hasil', async () => {
  const fetchImpl = async () => ({
    ok: true, status: 200,
    json: async () => ({ organic: [{ title: 'PCC vs OPC', snippet: 'PCC lebih tahan sulfat' }, { title: 'Semen', snippet: 'OPC cepat kering' }] }),
  });
  const hits = await answerSearch.searchWebGeneral('beda semen pcc dan opc unik1', { fetchImpl, apiKey: 'k' });
  assert.equal(hits.length, 2);
  assert.ok(hits.every((h) => h.text.startsWith('[INFO UMUM DARI WEB]') && h.source === 'web'));
  assert.deepEqual(await answerSearch.searchWebGeneral('apa saja', { fetchImpl, apiKey: '' }), []);
});

test('section: kosong bila tanpa hit, memuat label sumber, sectionWithoutWeb membuang web', () => {
  assert.equal(answerSearch.section([]), '');
  const hits = [{ source: 'playbook', text: 'Buka 08.00', score: 1 }, { source: 'web', text: '[INFO UMUM DARI WEB] x', score: 0.5 }];
  const s = answerSearch.section(hits);
  assert.match(s, /HASIL PENCARIAN/);
  assert.match(s, /\[Playbook\] Buka 08\.00/);
  assert.doesNotMatch(answerSearch.sectionWithoutWeb(hits), /INFO UMUM DARI WEB/);
});
