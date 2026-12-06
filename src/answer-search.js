'use strict';

/**
 * "Cari dulu" sebelum AI melempar ke tim (P2 / F1). Modul murni (kecuali
 * searchWebGeneral yang memanggil Serper): mencari jawaban di playbook, fakta,
 * jawaban departemen yang masih segar, dan riwayat balasan toko.
 *
 * Web (Serper) hanya untuk pengetahuan umum, tidak pernah untuk topik niaga,
 * dan hasilnya diberi penanda [INFO UMUM DARI WEB] supaya penjaga harga tidak
 * menganggapnya sumber.
 */

const fuzzy = require('./fuzzy');
const uncertainty = require('./uncertainty-guard');
const deflection = require('./deflection-guard');
const serperSearch = require('./serper-search');

const MIN_SCORE = 0.35;
const MAX_HITS = 5;
const HIT_MAX_CHARS = 600;
const WEB_MARK = '[INFO UMUM DARI WEB]';
const HOUR = 3600_000;
const FRESH_HOURS_COMMERCIAL = 3;
const FRESH_DAYS_OTHER = 7;

const STOP = new Set(`ada apa apakah atau dan dengan dari dong deh gak ga nggak engga tidak bisa boleh bukan kak kakak ka kok sih ya yaa
yang ini itu mau minta tolong mohon dulu aja saja juga lagi udah sudah belum akan untuk buat bagi pada oleh sama saya aku kami kita anda
halo hai hi pagi siang sore malam selamat terima kasih makasih ok oke the and for you are can how what does with this that have
please hello thanks any there your our`.split(/\s+/));

/** Token bermakna: > 2 huruf (angka ikut), bukan kata sapaan/penghubung. */
function meaningful(text) {
  return [...new Set(fuzzy.tokens(text).filter((t) => (t.length > 2 || /^\d+$/.test(t)) && !STOP.has(t)))];
}

function scoreOf(queryTokens, chunk) {
  if (!queryTokens.length) return 0;
  const have = new Set(fuzzy.tokens(chunk));
  let matched = 0;
  for (const token of queryTokens) if (have.has(token)) matched += 1;
  // Satu kata yang kebetulan cocok bukan bukti; kueri berkata banyak butuh minimal dua.
  if (queryTokens.length >= 2 && matched < 2) return 0;
  return matched / queryTokens.length;
}

/** Potong playbook per paragraf/heading; heading terakhir ikut sebagai awalan potongan berikutnya. */
function chunkPlaybook(text) {
  const chunks = [];
  let heading = '';
  let buffer = [];
  const flush = () => {
    const body = buffer.join('\n').trim();
    buffer = [];
    if (!body) return;
    const full = heading && !body.startsWith(heading) ? `${heading}\n${body}` : body;
    for (let at = 0; at < full.length; at += HIT_MAX_CHARS) chunks.push(full.slice(at, at + HIT_MAX_CHARS));
  };
  for (const line of String(text || '').split('\n')) {
    if (/^\s{0,3}#{1,6}\s+\S/.test(line)) { flush(); heading = line.trim(); buffer.push(line); continue; }
    if (!line.trim()) { flush(); continue; }
    buffer.push(line);
  }
  flush();
  return chunks;
}

/** Jawaban departemen: harga/stok ≤ 3 jam, topik lain ≤ 7 hari. */
function freshEnough({ topic = null, answeredAt, nowMs = Date.now() }) {
  const at = new Date(answeredAt).getTime();
  if (!Number.isFinite(at)) return false;
  const age = nowMs - at;
  if (age < 0) return true;
  const limit = (topic === 'harga' || topic === 'stok') ? FRESH_HOURS_COMMERCIAL * HOUR : FRESH_DAYS_OTHER * 24 * HOUR;
  return age <= limit;
}

/**
 * @returns {{ hits: { source: 'playbook'|'fakta'|'departemen'|'riwayat', text: string, score: number }[] }}
 */
function searchInternal({ query = '', topic = null, playbookText = '', facts = [], departmentAnswers = [], historyTexts = [], nowMs = Date.now() } = {}) {
  const tokens = meaningful(query);
  if (!tokens.length) return { hits: [] };
  const hits = [];
  const add = (source, text, score) => {
    if (score >= MIN_SCORE) hits.push({ source, text: String(text).slice(0, HIT_MAX_CHARS), score });
  };
  for (const chunk of chunkPlaybook(playbookText)) add('playbook', chunk, scoreOf(tokens, chunk));
  for (const fact of facts || []) {
    if (!fact?.answer) continue;
    add('fakta', `${fact.question}\n${fact.answer}`, scoreOf(tokens, `${fact.question} ${fact.answer}`));
  }
  for (const row of departmentAnswers || []) {
    if (!row?.answer) continue;
    const rowTopics = uncertainty.detectTopics(`${row.question || ''} ${row.customerText || ''}`);
    const effective = (topic === 'harga' || topic === 'stok' || rowTopics.includes('harga') || rowTopics.includes('stok')) ? (topic === 'stok' ? 'stok' : 'harga') : topic;
    if (!freshEnough({ topic: effective, answeredAt: row.answeredAt, nowMs })) continue;
    add('departemen', String(row.answer), scoreOf(tokens, `${row.question || ''} ${row.customerText || ''}`));
  }
  for (const text of historyTexts || []) {
    if (!text) continue;
    add('riwayat', text, scoreOf(tokens, text));
  }
  hits.sort((a, b) => b.score - a.score);
  return { hits: hits.slice(0, MAX_HITS) };
}

function allowWeb({ customerText = '', webGeneral = false } = {}) {
  return Boolean(webGeneral) && deflection.isGeneralQuestion(customerText);
}

async function searchWebGeneral(query, opts = {}) {
  const rows = await serperSearch.searchWeb(query, opts).catch(() => null);
  if (!Array.isArray(rows)) return [];
  return rows.slice(0, 3).map((row) => ({
    source: 'web', score: 0.5, text: `${WEB_MARK} ${row.judul}${row.ringkasan ? `: ${row.ringkasan}` : ''}`.slice(0, HIT_MAX_CHARS),
  }));
}

const SOURCE_LABEL = { playbook: 'Playbook', fakta: 'Fakta toko', departemen: 'Jawaban tim', riwayat: 'Balasan toko sebelumnya', web: 'Web' };

/** Blok prompt hasil pencarian; kosong bila tidak ada hit. */
function section(hits = []) {
  if (!hits.length) return '';
  const lines = hits.map((hit) => `- [${SOURCE_LABEL[hit.source] || hit.source}] ${String(hit.text).replace(/\s*\n\s*/g, ' / ')}`);
  return `## HASIL PENCARIAN (dipakai untuk menjawab; bukan janji harga/stok/kebijakan bila sumbernya web)\n${lines.join('\n')}`;
}

/** Section tanpa baris berpenanda web: dipakai penjaga harga/ketidakyakinan sebagai sumber. */
function sectionWithoutWeb(hits = []) {
  return section(hits.filter((hit) => hit.source !== 'web'));
}

module.exports = { MIN_SCORE, WEB_MARK, searchInternal, freshEnough, allowWeb, searchWebGeneral, section, sectionWithoutWeb, meaningful, chunkPlaybook };
