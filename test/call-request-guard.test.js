'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { asksForCall, FALLBACK, CALL_RULE } = require('../src/call-request-guard');
const { finalizeReply } = require('../src/customer-reply-final');

const ASK = 'boleh dijelaskan lebih detail, atau telepon saya aja';
// Bull Babe 14 Des 2026, S9 (balasan asli Rosa).
const S9 = 'Bisa, Kak. Saya ingin memastikan jawabannya akurat. Saya teruskan konteks ini ke tim terkait agar Anda tidak perlu mengulang dari awal.';

test('asksForCall mengenali permintaan telepon', () => {
  for (const t of [ASK, 'bisa telpon saya?', 'call me please', 'mau video call', 'nelepon aja deh']) assert.equal(asksForCall(t), true, t);
  for (const t of ['rebate 90% itu apa', 'saya sudah punya akun', 'teleponnya nanti', '']) assert.equal(asksForCall(t), false, t);
});

test('S9: janji telepon/eskalasi palsu dibuang, diganti jawaban jujur', () => {
  const out = finalizeReply({ text: S9, customerText: ASK });
  assert.equal(out.text, FALLBACK);
  assert.doesNotMatch(out.text, /tim|Anda|teruskan/i);
  assert.deepEqual(out.dropped.map((d) => d.code).sort(), ['call_yes', 'forward_promise', 'forward_promise'].sort());
});

test('isi jawaban yang benar tetap dipertahankan, kalimat janji dibuang', () => {
  const text = 'Bisa, Kak. Rebate 90% itu bagian dari komisi IB yang dikembalikan ke Kakak. Kami akan telepon Kakak segera. Kakak sudah punya akun broker belum?';
  const out = finalizeReply({ text, customerText: ASK });
  assert.match(out.text, /belum bisa telepon/);
  assert.match(out.text, /Rebate 90%/);
  assert.match(out.text, /sudah punya akun broker belum\?/);
  assert.doesNotMatch(out.text, /Kami akan telepon|^Bisa, Kak/);
});

test('tanpa permintaan telepon balasan tidak disentuh', () => {
  const text = 'Aku teruskan ke tim ya, Kak.';
  assert.deepEqual(finalizeReply({ text, customerText: 'akun saya belum Connected' }), { text, dropped: [] });
});

test('aturan prompt melarang janji telepon dan "Anda"', () => {
  assert.match(CALL_RULE, /tidak bisa menelepon/);
  assert.match(CALL_RULE, /Kak\/Kakak/);
});
