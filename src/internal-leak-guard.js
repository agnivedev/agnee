'use strict';

/**
 * Penjaga bocoran internal: kalimat balasan yang menyalin catatan internal dari hasil alat
 * dibuang sebelum sampai ke customer. Murni (tanpa I/O), berlaku untuk semua company dan
 * semua alat; tidak ada daftar frasa per company.
 *
 * Kasus 7 Des 2026 (Bull Babe, uji Hanny): alat cek_member menjawab "Nomor ini dipakai lebih
 * dari satu member. Jangan sebut data akun ...", dan Rosa menulis ke customer "Karena nomor
 * ini dipakai lebih dari satu member, aku nggak bisa lihat data akunnya dari sini."
 * Larangannya ada di hasil alat itu sendiri, tapi model tetap menyalinnya.
 *
 * Dua lapis:
 *  1. Alat menaruh alasan internal di field `rahasia`. llm-service tidak mengirim field itu ke
 *     model, jadi model tidak bisa menyalinnya (lihat `splitSecret`).
 *  2. Pagar akhir (`scrubReply`): kalimat balasan dibuang bila
 *     - menyalin >= 4 kata berurutan dari teks rahasia alat (`rahasia`, `alasan`, `error`), atau
 *     - menyalin >= 5 kata berurutan dari larangan untuk AI di hasil alat (kalimat "Jangan ..."), atau
 *     - menyebut nama alat (mis. cek_member, buat_proforma).
 *     Teks hasil alat yang memang untuk disampaikan (harga, link, "Sampaikan: ...") tidak
 *     dibandingkan, jadi balasan yang meneruskan data tidak ikut terbuang.
 */

const sentenceSplit = require('./sentences');

/** Field hasil alat yang hanya untuk sistem: tidak dikirim ke model, tidak boleh muncul di balasan. */
const SECRET_KEYS = new Set(['rahasia']);
/** Field yang dikirim ke model tapi isinya teknis/internal (galat, alasan gagal). */
const INTERNAL_KEYS = new Set(['rahasia', 'alasan', 'error']);
const SECRET_NGRAM = 4;
const PROHIBITION_NGRAM = 5;
// Larangan untuk AI ("Jangan sebut data akun", "Jangan klaim sudah dibuat"), bukan nasihat yang
// memang untuk customer ("Jangan kirim password ya"): hanya kata kerja tentang apa yang AI katakan/lakukan.
const PROHIBITION = /^\s*(?:jangan|dilarang|tidak\s+boleh|do\s+not|don'?t|never)\s+(?:(?:pernah|lagi|dulu)\s+)?(?:sebut|menyebut|sebutkan|klaim|mengklaim|janji|janjikan|menjanjikan|tebak|menebak|bilang|katakan|mengatakan|tulis|menulis|sampaikan|menyampaikan|ceritakan|menceritakan|beri\s+tahu|kasih\s+tahu|bocorkan|tampilkan|proses|diproses|memproses|submit|buat|membuat|panggil|memanggil|mention|say|tell|claim|promise|guess|reveal)\b/i;

/**
 * Pisahkan field rahasia dari hasil alat sebelum dikirim ke model.
 * @param {*} output hasil tool.run
 * @returns {{ visible: * }}
 */
function splitSecret(output) {
  if (!output || typeof output !== 'object' || Array.isArray(output)) return { visible: output };
  if (!Object.keys(output).some((key) => SECRET_KEYS.has(key))) return { visible: output };
  const visible = {};
  for (const [key, value] of Object.entries(output)) if (!SECRET_KEYS.has(key)) visible[key] = value;
  return { visible };
}

/** Semua string di hasil alat beserta nama field terdekatnya. */
function walk(value, key, out) {
  if (value == null) return out;
  if (typeof value === 'string') { out.push({ key, text: value }); return out; }
  if (Array.isArray(value)) { value.forEach((v) => walk(v, key, out)); return out; }
  if (typeof value === 'object') { for (const [k, v] of Object.entries(value)) walk(v, k, out); }
  return out;
}

function words(text) {
  return String(text || '').toLowerCase()
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9$@.]+/g, ' ')
    .split(' ').map((w) => w.replace(/^\.+|\.+$/g, '')).filter(Boolean);
}

function ngrams(list, n) {
  const set = new Set();
  for (let i = 0; i + n <= list.length; i += 1) set.add(list.slice(i, i + n).join(' '));
  return set;
}

function parseOutput(raw) {
  if (typeof raw !== 'string') return raw;
  try { return JSON.parse(raw); } catch { return raw; }
}

/**
 * Teks internal dari hasil alat giliran ini.
 * @param {Array<string|object>} toolOutputs hasil alat utuh (termasuk `rahasia`), objek atau JSON
 *   seperti ctx.toolOutputs di server.js
 * @returns {{ secret: Set<string>, prohibition: Set<string> }} n-gram kata
 */
function collectInternal(toolOutputs = []) {
  const secret = new Set();
  const prohibition = new Set();
  for (const raw of toolOutputs || []) {
    for (const { key, text } of walk(parseOutput(raw), null, [])) {
      if (INTERNAL_KEYS.has(key)) {
        ngrams(words(text), SECRET_NGRAM).forEach((g) => secret.add(g));
        continue;
      }
      for (const sentence of sentenceSplit.split(text)) {
        // "...; jangan sebut data akun" di tengah kalimat juga larangan.
        for (const clause of sentence.split(/[;:]\s*/)) {
          if (PROHIBITION.test(clause)) ngrams(words(clause), PROHIBITION_NGRAM).forEach((g) => prohibition.add(g));
        }
      }
    }
  }
  return { secret, prohibition };
}

function toolNameRe(names) {
  const list = [...new Set((names || []).map((n) => String(n || '').trim()).filter((n) => /^[a-z][a-z0-9]*_[a-z0-9_]+$/i.test(n)))];
  if (!list.length) return null;
  return new RegExp(`(?:^|[^a-z0-9_])(?:${list.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![a-z0-9_])`, 'i');
}

/**
 * Buang kalimat balasan yang membocorkan catatan internal hasil alat.
 * @param {object} input
 * @param {string} input.text
 * @param {Array<string|object>} [input.toolOutputs] hasil alat utuh giliran ini
 * @param {string[]} [input.toolNames] nama semua alat yang tersedia di giliran ini
 * @returns {{ text: string|null, dropped: {code:string, sentence:string}[] }}
 */
function scrubReply({ text, toolOutputs = [], toolNames = [] } = {}) {
  const original = String(text || '');
  if (!original.trim()) return { text: original || null, dropped: [] };
  const { secret, prohibition } = collectInternal(toolOutputs);
  const nameRe = toolNameRe(toolNames);
  if (!secret.size && !prohibition.size && !nameRe) return { text: original, dropped: [] };

  const verdict = (sentence) => {
    if (nameRe && nameRe.test(sentence)) return 'tool_name';
    const list = words(sentence);
    if (secret.size && [...ngrams(list, SECRET_NGRAM)].some((g) => secret.has(g))) return 'internal_reason';
    if (prohibition.size && [...ngrams(list, PROHIBITION_NGRAM)].some((g) => prohibition.has(g))) return 'internal_instruction';
    return null;
  };
  const dropped = [];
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
  // Yang tersisa hanya sapaan pendek ("Siap, Kak."): tidak ada isi, lebih baik diserahkan ke staf.
  if (!rebuilt || words(rebuilt).length < 4) return { text: null, dropped };
  return { text: rebuilt, dropped };
}

module.exports = { scrubReply, splitSecret, collectInternal, SECRET_NGRAM, PROHIBITION_NGRAM };
