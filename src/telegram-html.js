'use strict';

/*
 * HTML versi Telegram (parse_mode HTML): hanya sedikit tag yang diterima, sisanya membuat sendMessage ditolak
 * ("can't parse entities"). Di sini: pemeriksa tag, teks yang terlihat (untuk batas panjang dan pencarian kata),
 * escape, dan pengisi templat {{VAR}} / {{#DAFTAR}}...{{/DAFTAR}}. Murni, tanpa DB/jaringan.
 */

// Tag yang diterima Telegram Bot API (https://core.telegram.org/bots/api#html-style).
const ALLOWED = new Set(['b', 'strong', 'i', 'em', 'u', 'ins', 's', 'strike', 'del', 'a', 'code', 'pre', 'blockquote', 'tg-spoiler', 'span', 'tg-emoji']);
const ENTITIES = { '&lt;': '<', '&gt;': '>', '&amp;': '&', '&quot;': '"' };

function escapeHtml(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Periksa HTML Telegram. Mengembalikan null bila sah, atau { code, detail }.
 * code: tag (tag tidak diizinkan), unclosed, mismatch, entity (& tanpa entitas), href (link bukan http/https/tg).
 */
function checkHtml(html) {
  const text = String(html ?? '');
  const stack = [];
  const tagRe = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([^<>]*)>|<|>/g;
  let m;
  while ((m = tagRe.exec(text))) {
    if (m[0] === '<' || m[0] === '>') return { code: 'entity', detail: m[0] };
    const [, closing, rawName, attrs] = m;
    const name = rawName.toLowerCase();
    if (!ALLOWED.has(name)) return { code: 'tag', detail: name };
    if (closing) {
      if (stack.pop() !== name) return { code: 'mismatch', detail: name };
      continue;
    }
    if (name === 'a') {
      const href = /href\s*=\s*"([^"]*)"/i.exec(attrs)?.[1] || '';
      if (!/^(https?:\/\/|tg:\/\/)\S+$/i.test(href)) return { code: 'href', detail: href.slice(0, 60) };
    }
    if (name === 'span' && !/class\s*=\s*"tg-spoiler"/i.test(attrs)) return { code: 'tag', detail: 'span' };
    stack.push(name);
  }
  if (stack.length) return { code: 'unclosed', detail: stack.at(-1) };
  const loose = /&(?!(lt|gt|amp|quot|#\d+|#x[0-9a-f]+);)/i.exec(text);
  if (loose) return { code: 'entity', detail: '&' };
  return null;
}

/** Teks seperti yang dilihat member: tag dibuang, entitas dibuka. Dipakai untuk batas panjang dan cek kata. */
function visibleText(html, parseMode = 'html') {
  const text = String(html ?? '');
  if (parseMode !== 'html') return text;
  return text
    .replace(/<[^<>]+>/g, '')
    .replace(/&(lt|gt|amp|quot);/g, (e) => ENTITIES[e])
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

/** Panjang menurut Telegram (UTF-16 code unit), bukan jumlah karakter JS yang sama saja, tapi eksplisit. */
const telegramLength = (text) => String(text).length;

/**
 * Isi templat. {{NAMA}} diganti nilai (di-escape), {{#DAFTAR}}..{{/DAFTAR}} diulang untuk tiap objek di vars.DAFTAR.
 * Placeholder yang tidak punya nilai dibiarkan apa adanya, supaya pemeriksa isi menahannya sebagai draft.
 */
function renderTemplate(template, vars = {}) {
  const fill = (part, scope) => part.replace(/\{\{([A-Z0-9_]+)\}\}/g, (whole, key) => {
    const value = scope[key] !== undefined ? scope[key] : vars[key];
    if (value === undefined || value === null || typeof value === 'object') return whole;
    return escapeHtml(value);
  });
  const withSections = String(template).replace(/\{\{#([A-Z0-9_]+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (whole, key, inner) => {
    const list = vars[key];
    if (!Array.isArray(list)) return whole;
    return list.map((row, index) => fill(inner, { NO: String(index + 1), ...(row && typeof row === 'object' ? row : {}) })).join('');
  });
  return fill(withSections, {});
}

/** Placeholder yang belum diisi ({{X}}, atau isian kosong ____ yang dipakai draft setup). */
function placeholders(text) {
  const found = new Set();
  for (const m of String(text).matchAll(/\{\{[#/]?([A-Z0-9_]+)\}\}/g)) found.add(m[1]);
  if (/_{3,}/.test(String(text))) found.add('____');
  return [...found];
}

/** HTML Telegram yang sudah lolos checkHtml -> HTML untuk pratinjau di browser (baris baru jadi <br>). */
function previewHtml(html, parseMode = 'html') {
  if (parseMode !== 'html') return escapeHtml(html).replace(/\n/g, '<br>');
  if (checkHtml(html)) return escapeHtml(html).replace(/\n/g, '<br>');
  return String(html)
    .replace(/<tg-spoiler>/g, '<span class="tg-spoiler">').replace(/<\/tg-spoiler>/g, '</span>')
    .replace(/<a\s+href="([^"]*)"[^>]*>/gi, (_, href) => `<a href="${href}" target="_blank" rel="noopener noreferrer">`)
    .replace(/\n/g, '<br>');
}

module.exports = { ALLOWED, escapeHtml, checkHtml, visibleText, telegramLength, renderTemplate, placeholders, previewHtml };
