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
const callGuard = require('./call-request-guard');
const reaskGuard = require('./credentials-reask-guard');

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

// Meminta data login (email login, username, nomor akun) tanpa menyebut password: pengingat ditambahkan.
// Playbook Bull Babe mewajibkannya, dan berlaku wajar untuk company mana pun yang meminta data login.
const LOGIN_REQUEST = /\b(?:email\s+(?:login|yang\s+(?:dipakai|digunakan)\s+(?:untuk\s+)?login)|login\s+email|username|user\s*id|login\s+id|nomor\s+akun(?:\s+trading)?|account\s+(?:id|number))\b/i;
const ASKS = /\b(?:kirim|kirimkan|kirimin|kasih|sebut|sebutkan|tulis|tuliskan|info(?:kan)?|share|send|boleh\s+minta|minta)\b|\?/i;
const PASSWORD_WORD = /\b(?:password|kata\s+sandi|sandi|pin|otp)\b/i;

function addPasswordReminder(text, english) {
  if (!LOGIN_REQUEST.test(text) || !ASKS.test(text) || PASSWORD_WORD.test(text)) return { text, added: false };
  const note = english ? "(please don't send your password)" : '(jangan kirim password ya)';
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    if (LOGIN_REQUEST.test(lines[i]) && ASKS.test(lines[i])) {
      const parts = sentenceSplit.split(lines[i]);
      const k = parts.findIndex((p) => LOGIN_REQUEST.test(p) && ASKS.test(p));
      if (k < 0) continue;
      // Tepat sesudah anak kalimat yang meminta data login: "kirim email login broker (jangan kirim password ya), nanti ..."
      const clauses = parts[k].split(/(?<=,)\s+/);
      const c = clauses.findIndex((cl) => LOGIN_REQUEST.test(cl));
      const m = clauses[c].match(/^(.*?)([,.!?]*)$/s);
      clauses[c] = `${m[1].trimEnd()} ${note}${m[2] || (c === clauses.length - 1 ? '.' : '')}`;
      parts[k] = clauses.join(' ');
      lines[i] = parts.join(' ');
      return { text: lines.join('\n'), added: true };
    }
  }
  return { text, added: false };
}

// Pertanyaan CS sebelumnya "X apa/mana?" yang sudah dijawab customer dan sudah diakui CS (jawabannya disebut CS
// di giliran berikut): permintaan X di balasan ini dibuang. Bull Babe 7 Des: "trading di broker apa?" dijawab
// "Go hfm", Rosa membalas "HFM bisa ...", lalu kemudian meminta "nama broker-nya" lagi.
const STOP = new Set(('yang dan atau di ke dari ini itu aku saya kak kakak sudah udah belum bisa mau ada apa mana ya iya ok oke go '
  + 'sih dong deh nih tuh juga lagi aja saja kalau kalo gimana bagaimana untuk buat dengan pakai sama tapi terus lalu nya the a is').split(' '));
const tokens = (t) => String(t || '').toLowerCase().match(/[a-z0-9]{3,}/g) || [];

function answeredNouns(history) {
  const turns = (history || []).map((h) => ({ role: h?.role === 'assistant' ? 'assistant' : 'user', text: String(h?.content ?? h?.text ?? '') }));
  const nouns = new Set();
  turns.forEach((turn, i) => {
    if (turn.role !== 'assistant') return;
    for (const m of turn.text.matchAll(/\b([a-z]{3,})(?:-?nya)?\s+(?:apa|mana|yang\s+mana)\s*\?/gi)) {
      const noun = m[1].toLowerCase();
      if (STOP.has(noun)) continue;
      const asked = new Set(tokens(turn.text));
      for (let u = i + 1; u < turns.length; u += 1) {
        if (turns[u].role !== 'user') continue;
        const values = tokens(turns[u].text).filter((w) => !STOP.has(w) && !asked.has(w) && w !== noun);
        const later = turns.slice(u + 1).filter((t) => t.role === 'assistant').map((t) => new Set(tokens(t.text)));
        if (values.some((v) => later.some((set) => set.has(v)))) { nouns.add(noun); break; }
      }
    }
  });
  return nouns;
}

function dropReasked(text, nouns) {
  if (!nouns.size) return { text, removed: [] };
  const removed = [];
  let out = text;
  for (const noun of nouns) {
    const n = noun.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Pertanyaan utuh tentang hal itu: "Brokernya apa kak?", "Kakak trading di broker apa?"
    const whole = new RegExp(`(^|[.!?]\\s+|\\n)[^.!?\\n]*\\b${n}(?:-?nya)?\\s+(?:apa|mana|yang\\s+mana)\\b[^.!?\\n]*\\?`, 'gi');
    out = out.replace(whole, (all, lead) => { removed.push(all.trim()); return lead; });
    // Bagian permintaan: "email login broker dan nama broker-nya" -> "email login broker"
    const part = new RegExp(`(?:\\s*,\\s*|\\s+(?:dan|serta|atau)\\s+)(?:juga\\s+)?nama\\s+${n}(?:-?nya)?\\b|\\bnama\\s+${n}(?:-?nya)?\\s*(?:,\\s*|\\s+(?:dan|serta)\\s+)`, 'gi');
    out = out.replace(part, (all) => { removed.push(all.trim()); return ''; });
  }
  out = out.replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return { text: out, removed };
}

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
 * @param {string} [input.customerText]      pesan customer yang dijawab (untuk pagar permintaan telepon)
 * @returns {{ text: string|null, dropped: {code:string, sentence:string}[] }}
 */
// Menu Valetax "Pengaturan Akun > Mitra Saya" (12 Des 2026, Hanny): pindah IB akun yang ada = "Ganti Mitra", yang memindahkan
// seluruh aktivitas akun. "Tetapkan Akun" membuat akun trading BARU, jadi tidak boleh dipakai untuk pindah IB dan tidak boleh
// disertai janji "akun/balance tetap sama" (tes WA 14 Des: model menulis ulang pesan siap kirim dengan keduanya).
const PARTNER_MENU = /\b(?:mitra\s+saya|ganti\s+mitra|tetapkan\s+akun|my\s+partner|change\s+partner|assign\s+account)\b/i;
const MOVE_CONTEXT = /\b(?:pindah\w*|dipindah\w*|memindah\w*|ganti\s+mitra|move[ds]?|moving|switch\w*|transfer\w*)\b/i;
const NEW_ACCOUNT_CONTEXT = /\b(?:akun\s+(?:trading\s+)?baru|buka\s+akun|new\s+(?:trading\s+)?account|open\s+(?:a\s+)?(?:new\s+)?account)\b/i;
const SAME_PROMISE = /\b(?:akun(?:\s+trading)?(?:nya)?\s+(?:dan|&)\s+balance(?:-?nya)?|balance(?:-?nya)?(?:\s+(?:dan|&)\s+akun(?:\s+trading)?)?)\s+(?:tetap|sama|tidak\s+berubah)|your\s+(?:trading\s+)?account\s+and\s+balance\s+(?:stay|remain)|(?:account|balance)\b[^.!?\n]{0,30}\b(?:stays?|remains?)\s+the\s+same/i;

/** Valetax: "Tetapkan Akun" di jawaban pindah IB diganti "Ganti Mitra"; janji akun/balance sama dibuang. Murni, per kalimat. */
function fixValetaxPartnerMenu(text) {
  const src = String(text || '');
  if (!PARTNER_MENU.test(src)) return { text: src, dropped: [] };
  const dropped = [];
  let out = src;
  if (/\b(?:tetapkan\s+akun|assign\s+account)\b/i.test(out) && MOVE_CONTEXT.test(out) && !NEW_ACCOUNT_CONTEXT.test(out)) {
    out = out.replace(/(["“'*]?)\btetapkan\s+akun\b/gi, '$1Ganti Mitra').replace(/(["“'*]?)\bassign\s+account\b/gi, '$1Change Partner');
    dropped.push({ code: 'valetax_tetapkan_to_ganti', sentence: 'Tetapkan Akun' });
  }
  out = out.split('\n').map((line) => {
    const parts = sentenceSplit.split(line);
    const kept = parts.filter((sentence) => {
      if (!SAME_PROMISE.test(sentence)) return true;
      dropped.push({ code: 'valetax_same_account_promise', sentence });
      return false;
    });
    return kept.length === parts.length ? line : kept.join(' ');
  }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { text: out, dropped };
}

/*
 * 16 Des 2026 (chat Rosa, semua company): kalimat yang mengaku "belum tercatat di informasiku" / "tidak ada di data saya"
 * membocorkan cara kerja AI dan tidak menolong customer. Kalimat itu dibuang; sisanya (saran praktis atau "aku teruskan ke
 * tim") tetap terkirim. Bila tak ada sisa, balasan asli dibiarkan (lebih baik terkirim daripada diam).
 */
const NO_DATA_CLAIM = [
  /\b(?:belum|tidak|nggak|ngga|gak|ga|tak)\s+(?:tercatat|ada|tersedia|termuat|tertulis|kutemukan|saya\s+temukan)\s+(?:di|dalam|pada)\s+(?:informasi|info|data|catatan|sumber|knowledge|pengetahuan|database)\s*(?:ku|saya|aku|kami|yang\s+(?:aku|saya|kami)\s+(?:punya|miliki))?\b/i,
  /\b(?:informasi|info|data|catatan|pengetahuan)\s*(?:ku|saya|aku|kami|yang\s+(?:aku|saya|kami)\s+(?:punya|miliki))\s+(?:belum|tidak|nggak|gak)\s+(?:mencatat|memuat|mencakup|menyebut|ada|punya)\b/i,
  /\b(?:di\s+luar|bukan\s+bagian\s+dari)\s+(?:informasi|data|pengetahuan)\s*(?:ku|saya|aku|kami)\b/i,
  /\b(?:not|isn't|is\s+not)\s+(?:in|part\s+of)\s+my\s+(?:data|information|records|knowledge|notes)\b|\bI\s+(?:don't|do\s+not)\s+have\s+(?:that|this|any)\s+(?:information|info|data)\b/i,
];

function dropNoDataClaims(text) {
  const original = String(text || '');
  if (!NO_DATA_CLAIM.some((re) => re.test(original))) return { text: original, dropped: [] };
  const dropped = [];
  const lines = original.split('\n').map((line) => {
    // Pemecah bersama tidak memotong sesudah kutipan ("... Capital." Alasan ...): dipecah lagi di sini saja.
    const parts = sentenceSplit.split(line).flatMap((part) => part.split(/(?<=[.!?]["\u201d\u2019'])\s+/));
    const kept = parts.filter((sentence) => {
      const hit = NO_DATA_CLAIM.some((re) => re.test(sentence));
      if (hit) dropped.push({ code: 'no_data_claim', sentence });
      return !hit;
    });
    if (kept.length === parts.length) return line;
    return kept.length ? kept.join(' ') : null;
  });
  const out = lines.filter((line) => line !== null).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return out ? { text: out, dropped } : { text: original, dropped: [] };
}

/** Em dash (—) diganti koma; tanda pisah pembuka baris jadi "- ". En dash (rentang "5–60") tidak disentuh. */
function stripEmDash(text) {
  const original = String(text || '');
  if (!original.includes('\u2014')) return { text: original, dropped: [] };
  const out = original
    .replace(/^[ \t]*\u2014[ \t]*/gm, '- ')
    .replace(/[ \t]*\u2014[ \t]*(?=[.!?,;:)]|$)/gm, '')
    .replace(/[ \t]*\u2014+[ \t]*/g, ', ')
    .replace(/,\s*,/g, ',');
  return { text: out, dropped: [{ code: 'em_dash', sentence: '' }] };
}

function finalizeReply(input = {}) {
  const dash = stripEmDash(input.text);
  const noData = dropNoDataClaims(dash.text);
  const pre = [...dash.dropped, ...noData.dropped];
  if (pre.length) {
    const res = finalizeInner({ ...input, text: noData.text });
    return { text: res.text, dropped: [...pre, ...res.dropped] };
  }
  return finalizeInner(input);
}

function finalizeInner(input = {}) {
  const fixed = fixValetaxPartnerMenu(input.text);
  if (!fixed.dropped.length) return finalizeCore(input);
  const res = finalizeCore({ ...input, text: fixed.text });
  return { text: res.text, dropped: [...fixed.dropped, ...res.dropped] };
}

function finalizeCore({ text, history = [], departmentNames = [], openQuestion = false, customerText = '' } = {}) {
  const called = callGuard.scrubCallPromise({ text, customerText, split: sentenceSplit.split });
  if (called.dropped.length) return { text: called.text, dropped: called.dropped };
  const reasked0 = reaskGuard.scrubReask({ text, history, customerText, split: sentenceSplit.split });
  if (reasked0.dropped.length) return { text: reasked0.text, dropped: reasked0.dropped };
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
  const base = dropped.length ? lines.filter((line) => line !== null).join('\n').replace(/\n{3,}/g, '\n\n').trim() : original;
  if (base) {
    const reasked = dropReasked(base, answeredNouns(history));
    reasked.removed.forEach((sentence) => dropped.push({ code: 'reasked', sentence }));
    const english = /\b(?:please|your|you|the)\b/i.test(reasked.text) && !/\b(?:kak|kakak|yang|dan|untuk)\b/i.test(reasked.text);
    const reminded = addPasswordReminder(reasked.text || base, english);
    if (reminded.added) dropped.push({ code: 'password_reminder', sentence: '' });
    if (!dropped.length) return { text: original, dropped };
    if (reminded.text) return { text: reminded.text, dropped };
  }
  // Balasan yang cuma perkenalan (customer menyapa lagi): lebih baik terkirim daripada diam.
  if (dropped.every((d) => d.code === 'repeat_intro')) return { text: original, dropped: [] };
  // Hanya tawaran/perkenalan yang terbuang: tetap jawab customer dengan kabar jujur.
  if (dropped.every((d) => d.code !== 'staff_note') && openQuestion) return { text: OPEN_QUESTION_ACK, dropped };
  return { text: null, dropped };
}

module.exports = { finalizeReply, fixValetaxPartnerMenu, stripEmDash, dropNoDataClaims, OPEN_QUESTION_ACK };
