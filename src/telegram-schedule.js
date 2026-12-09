'use strict';

/*
 * Aturan posting Telegram terjadwal: pemeriksa isi, keputusan persetujuan, batas laju, jeda ulang.
 * Murni (tanpa DB/jaringan) supaya aturan persetujuan bisa dites tuntas.
 *
 * Aturan inti:
 * - kind 'setup' (angka entry/SL/TP) SELALU mulai sebagai draft dan hanya bisa antre lewat persetujuan orang.
 *   Mesin/templat tidak pernah menyetujui setup (juga dijaga CHECK di migrasi 127).
 * - Jenis lain otomatis antre bila dibuat dari templat yang sudah disetujui DAN isinya lolos pemeriksa.
 *   Selain itu draft.
 * - Isi yang masih punya placeholder, kata terlarang, atau HTML rusak tidak bisa disetujui.
 */

const crypto = require('node:crypto');
const html = require('./telegram-html.js');

const SCHEDULED_KINDS = ['setup', 'ebook', 'promo', 'info', 'recap', 'tips', 'affiliate'];
const MAX_ATTEMPTS = 3;
const DEFAULT_EXPIRY_MINUTES = { setup: 120, recap: 180 }; // jenis lain: 6 jam
const FALLBACK_EXPIRY_MINUTES = 360;
const TEXT_LIMIT = 4096;
const CAPTION_LIMIT = 1024;
const MAX_ALBUM = 10;

// Janji hasil yang tidak boleh ada di posting company mana pun (huruf kecil, dicocokkan pada teks terlihat).
const DEFAULT_BANNED = ['pasti profit', 'pasti untung', 'pasti cuan', 'auto cuan', 'dijamin profit', 'dijamin untung', 'profit konsisten', 'tanpa risiko', 'anti loss', 'anti rugi', 'win rate 100'];
const DEFAULT_SETUP_DISCLAIMER = 'Edukasi, bukan saran investasi. Trading berisiko.';

const normalize = (text) => String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Masalah isi sebuah posting. Mengembalikan daftar { code, detail } (kosong = boleh disetujui/dikirim).
 * rules: { bannedTerms: string[], setupDisclaimer: string|null }
 */
function contentProblems(post, rules = {}) {
  const problems = [];
  const parseMode = post.parseMode === 'html' ? 'html' : null;
  const body = String(post.body || '');
  const media = Array.isArray(post.media) ? post.media : [];
  if (!SCHEDULED_KINDS.includes(post.kind)) problems.push({ code: 'kind', detail: String(post.kind) });
  if (parseMode === 'html') {
    const bad = html.checkHtml(body);
    if (bad) problems.push({ code: `html_${bad.code}`, detail: bad.detail });
  }
  const visible = html.visibleText(body, parseMode);
  if (visible.trim().length < 5) problems.push({ code: 'body_short' });
  const limit = media.length ? CAPTION_LIMIT : TEXT_LIMIT;
  if (html.telegramLength(visible) > limit) problems.push({ code: media.length ? 'caption_long' : 'body_long', detail: String(limit) });
  if (media.length > MAX_ALBUM) problems.push({ code: 'album_size', detail: String(MAX_ALBUM) });
  for (const m of media) {
    if (!m || (!m.mediaId && !m.url)) { problems.push({ code: 'media_ref' }); break; }
    if (m.url && !/^https:\/\/\S+$/i.test(m.url)) { problems.push({ code: 'media_https' }); break; }
  }
  const missing = html.placeholders(body);
  if (missing.length) problems.push({ code: 'placeholder', detail: missing.join(', ') });
  const flat = normalize(visible);
  for (const term of [...DEFAULT_BANNED, ...(rules.bannedTerms || [])]) {
    const needle = normalize(term);
    if (!needle) continue;
    // Kata pendek (mis. "bk") dicocokkan utuh supaya tidak menyala di tengah kata lain.
    const pattern = new RegExp(`(^|[^\\p{L}\\p{N}])${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'u');
    if (pattern.test(flat)) problems.push({ code: 'banned_term', detail: term });
  }
  if (post.kind === 'setup') {
    // Setup trading tanpa SL atau tanpa kalimat risiko tidak boleh keluar.
    if (!/\bentry\b[^\n\d]{0,20}\d/i.test(visible)) problems.push({ code: 'setup_entry' });
    if (!/\bSL\b[^\n\d]{0,20}\d/.test(visible)) problems.push({ code: 'setup_sl' });
    if (!/\bTP\d?\b[^\n\d]{0,20}\d/.test(visible)) problems.push({ code: 'setup_tp' });
    const disclaimer = normalize(rules.setupDisclaimer || DEFAULT_SETUP_DISCLAIMER);
    if (!flat.includes(disclaimer)) problems.push({ code: 'setup_disclaimer', detail: rules.setupDisclaimer || DEFAULT_SETUP_DISCLAIMER });
  }
  return problems;
}

const templateHash = ({ kind, body }) => crypto.createHash('sha256').update(`${kind}\n${body}`).digest('hex');
const isTemplateApproved = (template) => Boolean(template && template.approvedHash && template.approvedHash === templateHash(template));

/**
 * Status awal item baru. Setup selalu draft. Templat yang disetujui + isi bersih -> queued (sumber 'template').
 * @returns {{ status: 'draft'|'queued', approvalSource: null|'template', problems: object[] }}
 */
function initialStatus(post, { template = null, rules = {} } = {}) {
  const problems = contentProblems(post, rules);
  if (post.kind === 'setup') return { status: 'draft', approvalSource: null, problems };
  if (template && isTemplateApproved(template) && template.kind === post.kind && !problems.length) {
    return { status: 'queued', approvalSource: 'template', problems };
  }
  return { status: 'draft', approvalSource: null, problems };
}

/** Boleh disetujui orang? Mengembalikan kode alasan atau null. */
function approvalBlocker(item, rules = {}) {
  if (!['draft', 'failed', 'expired'].includes(item.status)) return 'status';
  if (!item.scheduledAt) return 'no_schedule';
  if (item.expiresAt && new Date(item.expiresAt) <= new Date()) return 'expired';
  if (contentProblems(item, rules).length) return 'content';
  return null;
}

/** Batas kedaluwarsa: setelah ini item tidak dikirim lagi (setup jam 07.30 yang telat 5 jam menyesatkan). */
function expiryFor(item) {
  if (item.expiresAt) return new Date(item.expiresAt);
  const minutes = DEFAULT_EXPIRY_MINUTES[item.kind] || FALLBACK_EXPIRY_MINUTES;
  return new Date(new Date(item.scheduledAt).getTime() + minutes * 60_000);
}

/** Jumlah pesan yang dihasilkan satu item (album = satu pesan per foto). */
const messageCount = (item) => Math.max(1, Array.isArray(item.media) ? item.media.length : 0);

/**
 * Pilih item yang dikirim pada tick ini dengan anggaran laju per menit.
 * items: antre (queued), sudah jatuh tempo, terurut scheduled_at. usedLastMinute: pesan ke chat ini 60 dtk terakhir.
 * Item yang tidak muat menunggu tick berikutnya (urutan dijaga: item besar di depan tidak dilompati).
 */
function pickDue(items, { ratePerMinute = 15, usedLastMinute = 0 } = {}) {
  let budget = Math.max(0, ratePerMinute - usedLastMinute);
  const picked = [];
  for (const item of items) {
    const cost = messageCount(item);
    if (cost > budget) break;
    picked.push(item);
    budget -= cost;
  }
  return picked;
}

/**
 * Setelah gagal: coba lagi kapan, atau berhenti. Galat 400 (isi ditolak) tidak diulang; 429 ikut retry_after.
 * @returns {{ status: 'queued'|'failed', nextAttemptAt: Date|null }}
 */
function afterFailure({ attempts, telegramCode = null, retryAfter = null, now = new Date() }) {
  if (telegramCode === 400 || telegramCode === 403 || attempts >= MAX_ATTEMPTS) return { status: 'failed', nextAttemptAt: null };
  const waitSeconds = telegramCode === 429 && retryAfter ? Number(retryAfter) + 1 : 60 * 2 ** attempts; // 2, 4 menit
  return { status: 'queued', nextAttemptAt: new Date(now.getTime() + waitSeconds * 1000) };
}

/** Rentang satu hari lokal (mis. WIB) dalam UTC, untuk daftar antrean per hari. */
function dayRange(dateText, timeZone = 'Asia/Jakarta') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateText))) return null;
  const offset = (date) => {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' }).formatToParts(date);
    const name = parts.find((p) => p.type === 'timeZoneName')?.value || 'GMT';
    const m = /GMT([+-])(\d{2}):?(\d{2})?/.exec(name);
    return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] || 0)) : 0;
  };
  const guess = new Date(`${dateText}T00:00:00Z`);
  const start = new Date(guess.getTime() - offset(guess) * 60_000);
  return { from: start, to: new Date(start.getTime() + 24 * 3600_000) };
}

/** "2026-12-11" + "07:30" di zona company -> Date UTC. */
function localTimeToDate(dateText, hhmm, timeZone = 'Asia/Jakarta') {
  const range = dayRange(dateText, timeZone);
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm));
  if (!range || !m) return null;
  return new Date(range.from.getTime() + (Number(m[1]) * 60 + Number(m[2])) * 60_000);
}

module.exports = {
  SCHEDULED_KINDS, MAX_ATTEMPTS, DEFAULT_BANNED, DEFAULT_SETUP_DISCLAIMER, TEXT_LIMIT, CAPTION_LIMIT, MAX_ALBUM,
  contentProblems, templateHash, isTemplateApproved, initialStatus, approvalBlocker, expiryFor, messageCount,
  pickDue, afterFailure, dayRange, localTimeToDate,
};
