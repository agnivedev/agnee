'use strict';

/**
 * Penjaga generik kontrak integrasi (aturan 3 di docs/KONTRAK-INTEGRASI.md).
 *
 * Angka dan status yang jenisnya dinyatakan sebuah integrasi aktif (uang dalam
 * mata uang apa pun, persen, jam, status, angka berkata kunci) hanya boleh
 * muncul di balasan bila nilainya ada di keluaran alat integrasi giliran ini
 * atau sudah diucapkan toko di riwayat (balasan lama sudah lolos penjaga).
 * Teks playbook BUKAN sumber untuk data yang dimiliki integrasi.
 *
 * Murni (tanpa I/O). Jenis data yang dijaga diturunkan dari `manifest.data`,
 * jadi integrasi baru tidak perlu kode penjaga sendiri.
 */

const sentenceSplit = require('./sentences.js');

// Urutan penting: simbol panjang dulu ("US$", "S$" sebelum "$").
const PREFIX = [
  ['US\\$', 'USD'], ['S\\$', 'SGD'], ['Rp\\.?', 'IDR'], ['IDR', 'IDR'], ['USD', 'USD'], ['\\$', 'USD'],
  ['₱', 'PHP'], ['PHP', 'PHP'], ['€', 'EUR'], ['EUR', 'EUR'], ['SGD', 'SGD'], ['RM', 'MYR'], ['MYR', 'MYR'],
];
const SUFFIX = [
  ['rupiah', 'IDR'], ['IDR', 'IDR'], ['USD', 'USD'], ['dolar', 'USD'], ['dollars?', 'USD'], ['PHP', 'PHP'],
  ['pesos?', 'PHP'], ['EUR', 'EUR'], ['euro', 'EUR'], ['SGD', 'SGD'], ['MYR', 'MYR'], ['ringgit', 'MYR'],
];
const NUM = '\\d[\\d.,]*\\d|\\d';
const MULT = '(?:\\s?(rb|ribu|k|jt|juta)\\b)?';
const PREFIX_RE = new RegExp(`(?<![A-Za-z])(${PREFIX.map(([p]) => p).join('|')})\\s?(${NUM})${MULT}`, 'gi');
const SUFFIX_RE = new RegExp(`(?<![\\d.,])(${NUM})${MULT}\\s?(${SUFFIX.map(([s]) => s).join('|')})\\b`, 'gi');
const PERCENT_RE = /(?<![\d.,])(\d+(?:[.,]\d+)?)\s?(%|persen\b|percent\b)/gi;
const TIME_RE = /(?<![\d.,:])([01]?\d|2[0-3])[:.]([0-5]\d)(?![\d.,:]?\d)/g;
const HOUR_RE = /\b(?:jam|pukul|pk\.?|at)\s+([01]?\d|2[0-3])(?![\d.:])\b/gi;
const PLAIN_NUM_RE = /(?<![\d.,])\d[\d.,]*(?![\d])/g;

function currencyOf(token, table) {
  for (const [pattern, code] of table) if (new RegExp(`^${pattern}$`, 'i').test(token)) return code;
  return null;
}

/** "116.400" / "1,234.56" / "12,50" / "1.5" (+ "jt") -> angka. */
function parseAmount(raw, multiplier = '') {
  let s = String(raw);
  const dots = (s.match(/\./g) || []).length;
  const commas = (s.match(/,/g) || []).length;
  if (dots && commas) {
    const decimal = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ',';
    s = s.split(decimal === '.' ? ',' : '.').join('').replace(decimal, '.');
  } else if (dots + commas > 0) {
    const sep = dots ? '.' : ',';
    const parts = s.split(sep);
    const thousands = parts.length > 2 || (parts[1].length === 3 && !multiplier);
    s = thousands ? parts.join('') : `${parts[0]}.${parts[1]}`;
  }
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  const m = String(multiplier || '').toLowerCase();
  if (m === 'rb' || m === 'ribu' || m === 'k') return n * 1e3;
  if (m === 'jt' || m === 'juta') return n * 1e6;
  return n;
}

/** Semua nominal uang di teks: [{ currency, amount, raw, index, end }]. */
function extractMoney(text) {
  const out = [];
  const s = String(text || '');
  for (const m of s.matchAll(PREFIX_RE)) {
    const amount = parseAmount(m[2], m[3]);
    if (amount !== null) out.push({ currency: currencyOf(m[1], PREFIX), amount, raw: m[0], index: m.index, end: m.index + m[0].length });
  }
  for (const m of s.matchAll(SUFFIX_RE)) {
    if (out.some((o) => m.index < o.end && m.index + m[0].length > o.index)) continue;
    const amount = parseAmount(m[1], m[2]);
    if (amount !== null) out.push({ currency: currencyOf(m[3], SUFFIX), amount, raw: m[0], index: m.index, end: m.index + m[0].length });
  }
  return out;
}

const blank = (s, spans) => spans.reduce((acc, sp) => acc.slice(0, sp.index) + ' '.repeat(sp.end - sp.index) + acc.slice(sp.end), s);

function extractTimes(text) {
  const s = String(text || '');
  const out = [];
  for (const m of s.matchAll(TIME_RE)) out.push({ value: `${m[1].padStart(2, '0')}:${m[2]}`, raw: m[0], index: m.index, end: m.index + m[0].length });
  for (const m of s.matchAll(HOUR_RE)) {
    if (!out.some((o) => m.index <= o.index && m.index + m[0].length >= o.index)) out.push({ value: `${m[1].padStart(2, '0')}:00`, raw: m[0], index: m.index, end: m.index + m[0].length });
  }
  return out;
}

function extractPercents(text) {
  return [...String(text || '').matchAll(PERCENT_RE)].map((m) => ({ amount: parseAmount(m[1]), raw: m[0], index: m.index, end: m.index + m[0].length }));
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordRe = (w) => new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRe(w)}(?![\\p{L}\\p{N}_])`, 'iu');

// ── Spesifikasi dari manifest ───────────────────────────────────────────────

/** Jenis data yang dijaga, dari manifest integrasi DEKLARATIF yang aktif. */
function specsFrom(manifests = []) {
  const specs = { currencies: new Set(), percent: false, time: false, statuses: [], numbers: [] };
  for (const m of manifests) {
    for (const d of m.data || []) {
      if (d.guard === false) continue;
      if (d.type === 'money') specs.currencies.add(String(d.currency).toUpperCase());
      if (d.type === 'percent') specs.percent = true;
      if (d.type === 'time') specs.time = true;
      if (d.type === 'status') specs.statuses.push({ key: d.key, integration: m.id, values: d.values.map((v) => String(v).toLowerCase()), keywords: (d.keywords || []).map(String) });
      if (d.type === 'number') specs.numbers.push({ key: d.key, integration: m.id, keywords: (d.keywords || []).map(String) });
    }
  }
  return specs;
}

const isGuarding = (specs) => Boolean(specs && (specs.currencies.size || specs.percent || specs.time || specs.statuses.length || specs.numbers.length));

// ── Sumber nilai ────────────────────────────────────────────────────────────

/**
 * Nilai sah: semua angka/jam/teks di keluaran alat integrasi (objek) dan
 * nominal/jam di balasan toko sebelumnya (teks).
 */
function valuesFrom(outputs = [], texts = []) {
  const values = { numbers: [], times: new Set(), strings: new Set() };
  const addText = (s) => {
    const str = String(s);
    values.strings.add(str.toLowerCase());
    for (const m of extractMoney(str)) values.numbers.push(m.amount);
    for (const t of extractTimes(str)) values.times.add(t.value);
    const t = /^(\d{1,2})[:.](\d{2})(?::\d{2})?$/.exec(str.trim());
    if (t) values.times.add(`${t[1].padStart(2, '0')}:${t[2]}`);
    for (const m of str.matchAll(PLAIN_NUM_RE)) { const n = parseAmount(m[0]); if (n !== null) values.numbers.push(n); }
  };
  const walk = (node, depth = 0) => {
    if (depth > 12 || node === null || node === undefined) return;
    if (typeof node === 'number') { if (Number.isFinite(node)) values.numbers.push(node); return; }
    if (typeof node === 'string') { addText(node); return; }
    if (Array.isArray(node)) { node.forEach((x) => walk(x, depth + 1)); return; }
    // Metadata (waktu tarik, nama alat, kode galat) bukan data: tanggal "2026-12-07" tidak boleh mensahkan "Rp 7".
    if (typeof node === 'object') for (const [k, v] of Object.entries(node)) if (!(depth === 0 && META_KEYS.has(k))) walk(v, depth + 1);
  };
  outputs.forEach((o) => walk(o));
  for (const text of texts) {
    for (const m of extractMoney(text)) values.numbers.push(m.amount);
    for (const t of extractTimes(text)) values.times.add(t.value);
    for (const p of extractPercents(text)) if (p.amount !== null) values.numbers.push(p.amount);
    values.strings.add(String(text).toLowerCase());
  }
  return values;
}

const META_KEYS = new Set(['diambil_pada', 'integrasi', 'alat', 'kode', 'status', 'sumber', 'pesan']);

const backedNumber =(n, values) => values.numbers.some((v) => Math.abs(v - n) < 0.005);

// ── Penilaian ───────────────────────────────────────────────────────────────

/**
 * @returns {{ violations: {sentence:string, kind:string, value:string}[], kept: string }}
 */
function check(reply, specs, values) {
  const violations = [];
  const sentences = sentenceSplit.split(String(reply || ''));
  const bad = new Set();
  if (!isGuarding(specs)) return { violations, kept: String(reply || '') };
  for (const sentence of sentences) {
    const add = (kind, value) => { violations.push({ sentence, kind, value }); bad.add(sentence); };
    const money = extractMoney(sentence);
    for (const m of money) {
      if (specs.currencies.has(m.currency) && !backedNumber(m.amount, values)) add('money', m.raw);
    }
    const percents = extractPercents(sentence);
    if (specs.percent) for (const p of percents) if (p.amount !== null && !backedNumber(p.amount, values)) add('percent', p.raw);
    const rest = blank(sentence, [...money, ...percents]);
    const times = extractTimes(rest);
    if (specs.time) for (const t of times) if (!values.times.has(t.value)) add('time', t.raw);
    for (const st of specs.statuses) {
      if (st.keywords.length && !st.keywords.some((k) => wordRe(k).test(sentence))) continue;
      let probe = sentence;
      for (const v of [...st.values].sort((a, b) => b.length - a.length)) {
        const re = wordRe(v);
        if (!re.test(probe)) continue;
        probe = probe.replace(new RegExp(re.source, 'giu'), ' ');
        if (!values.strings.has(v) && ![...values.strings].some((s) => wordRe(v).test(s))) add('status', v);
      }
    }
    for (const num of specs.numbers) {
      if (!num.keywords.some((k) => wordRe(k).test(sentence))) continue;
      const plain = blank(rest, times);
      for (const m of plain.matchAll(PLAIN_NUM_RE)) {
        const n = parseAmount(m[0]);
        if (n !== null && !backedNumber(n, values)) add('number', m[0]);
      }
    }
  }
  const kept = sentences.filter((s) => !bad.has(s)).join('\n').trim();
  return { violations, kept };
}

module.exports = { extractMoney, extractTimes, extractPercents, parseAmount, specsFrom, valuesFrom, check, isGuarding };
