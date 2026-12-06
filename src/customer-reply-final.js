'use strict';

/**
 * Pagar terakhir sebelum balasan AI sampai ke customer. Murni (tanpa I/O):
 * dipanggil di generateAutoReply dan di /v1/coach/simulate supaya simulator
 * menampilkan teks yang sama dengan yang terkirim.
 *
 * Audit grup ESBEJE 18 Nov:
 *  - catatan untuk staf terkirim ke customer (12 Nov 17.21: "Saya sudah menanyakan
 *    ke Management ... jangan kirim angka itu ke customer sebagai harga final");
 *  - "Ada kebutuhan lain yang bisa saya bantu?" padahal pertanyaannya masih
 *    menunggu jawaban Management (18 Nov 09.06);
 *  - "Halo kak, saya Agnes dari ESBEJE" diulang ke customer yang sudah chat
 *    sehari sebelumnya (17 Nov 09.04).
 * Aturannya sudah ada di prompt; di sini ditegakkan per kalimat. Baris yang
 * tidak tersentuh dibiarkan apa adanya (daftar, paragraf, format).
 */

const sentenceSplit = require('./sentences');

// "customer" yang dibicarakan sebagai pihak ketiga dalam catatan untuk staf. Sengaja sempit: Beweix
// menjual Agnee dan balasannya sah menyebut "customer" milik calon pengguna ("hanya ke customer yang
// pernah membalas"), dan Rose membalas dalam bahasa Inggris.
const CUSTOMER_THIRD_PERSON = /\b(?:ke|kepada)\s+customer\b(?!\s+(?:service|care|support|success|experience|yang|kakak|kak|anda|kamu|bapak|ibu|mu)\b)|\b(?:si\s+|sang\s+)?customer\s+(?:minta|meminta|menanyakan|bertanya|sebelumnya|tersebut|ini\s+(?:minta|menanyakan|bertanya))\b/i;
const STAFF_NOTE = [
  /\bcatatan\s+(?:internal|untuk\s+(?:staf|tim|cs|admin))\b/i,
  /\bjangan\s+(?:kirim|sampaikan|berikan|kasih|teruskan)\b[^.!?\n]{0,60}\bke\s+(?:customer|pelanggan)\b/i,
];
const DEFAULT_DEPARTMENTS = ['Management', 'Manajemen', 'Finance', 'Procurement'];

// Tawaran bantuan/penutup yang menandakan urusan selesai.
const DONE_OFFER = [
  /\bada\s+(?:kebutuhan|yang)\b[^.!?\n]{0,40}\b(?:lain|lainnya|lagi)\b[^.!?\n]*\?/i,
  /\bada\s+yang\s+(?:bisa|dapat)\s+\S+\s+bantu\b[^.!?\n]*\?/i,
  /\bjangan\s+ragu\b[^.!?\n]{0,60}\b(?:hubungi|menghubungi|chat|kontak)\b/i,
  /\bselamat\s+melanjutkan\b/i,
];
const OPEN_QUESTION_ACK = 'Baik kak 🙏 Begitu sudah ada kabar, langsung saya sampaikan ya.';

// Kalimat perkenalan utuh: "Halo kak, saya Agnes dari ESBEJE." / "Perkenalkan, saya Rosa dari Bull Babe."
const INTRO = /^(?:(?:halo|hallo|hai|hi|hello|selamat\s+(?:pagi|siang|sore|malam))\b[^.!?\n]{0,25}?[,!]?\s*|perkenalkan,?\s*)(?:saya|aku|i'?m|i\s+am|my\s+name\s+is)\s+\S+\s+(?:dari|from)\s+[^.!?\n]{1,60}[.!]?\s*(?:\p{Extended_Pictographic}\s*)*$/iu;

function escapeRe(text) { return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

function departmentPattern(names) {
  const list = [...new Set([...(names || []), ...DEFAULT_DEPARTMENTS].map((n) => String(n || '').trim()).filter((n) => n.length >= 3))];
  return new RegExp(`\\b(?:ke|kepada|dari|oleh|tim|bagian|divisi|departemen)\\s+(?:${list.map(escapeRe).join('|')})\\b`, 'i');
}

/**
 * @param {object} input
 * @param {string} input.text                balasan yang akan dikirim
 * @param {{role:string, content:string}[]} [input.history] riwayat sebelum pesan ini
 * @param {string[]} [input.departmentNames] nama departemen company
 * @param {boolean} [input.openQuestion]     ada pertanyaan departemen terbuka untuk chat ini
 * @returns {{ text: string|null, dropped: {code:string, sentence:string}[] }}
 */
function finalizeReply({ text, history = [], departmentNames = [], openQuestion = false } = {}) {
  const original = String(text || '');
  if (!original.trim()) return { text: original || null, dropped: [] };
  const deptRe = departmentPattern(departmentNames);
  const spokeBefore = (history || []).some((turn) => turn?.role === 'assistant' && String(turn.content || '').trim());
  const dropped = [];
  const verdict = (sentence) => {
    if (CUSTOMER_THIRD_PERSON.test(sentence) || STAFF_NOTE.some((re) => re.test(sentence)) || deptRe.test(sentence)) return 'staff_note';
    if (openQuestion && DONE_OFFER.some((re) => re.test(sentence))) return 'offer_while_waiting';
    if (spokeBefore && INTRO.test(sentence)) return 'repeat_intro';
    return null;
  };
  const lines = original.split('\n').map((line) => {
    const parts = sentenceSplit.split(line);
    const kept = parts.filter((sentence) => {
      const code = verdict(sentence);
      if (code) dropped.push({ code, sentence });
      return !code;
    });
    if (kept.length === parts.length) return line;
    return kept.length ? kept.join(' ') : null;
  });
  if (!dropped.length) return { text: original, dropped };
  const rebuilt = lines.filter((line) => line !== null).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (rebuilt) return { text: rebuilt, dropped };
  // Balasan yang cuma perkenalan (customer menyapa lagi): lebih baik terkirim daripada diam.
  if (dropped.every((d) => d.code === 'repeat_intro')) return { text: original, dropped: [] };
  // Hanya tawaran/perkenalan yang terbuang: tetap jawab customer dengan kabar jujur.
  if (dropped.every((d) => d.code !== 'staff_note') && openQuestion) return { text: OPEN_QUESTION_ACK, dropped };
  return { text: null, dropped };
}

module.exports = { finalizeReply, OPEN_QUESTION_ACK };
