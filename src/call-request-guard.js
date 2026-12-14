'use strict';

/**
 * Customer minta ditelepon ("atau telepon saya aja"). AI di WhatsApp tidak bisa menelepon dan tidak ada
 * jalur telepon di Agnee. Bull Babe 14 Des (S9): Rosa menjawab "Bisa, Kak. ... Saya teruskan konteks ini ke
 * tim terkait agar Anda tidak perlu mengulang dari awal" — janji telepon/eskalasi palsu, dan "Anda" formal.
 *
 * Murni (tanpa I/O). Generik: berlaku untuk company mana pun, tanpa data per company.
 * - asksForCall: customer menyebut telepon/menelepon/call.
 * - CALL_RULE: aturan prompt giliran itu (ditambahkan buildReplyContext).
 * - scrubCallPromise: pagar akhir; membuang kalimat yang mengiyakan telepon atau mengaku meneruskan ke tim.
 */

const ASKS_CALL = /\b(?:tele?p(?:h)?on(?:e|an|in|lah)?|menelepon|menelpon|nelepon|nelpon|telp|telfon|menelfon|vc|video\s*call|voice\s*call|(?:phone\s+)?call\s+me|call\s+back|give\s+me\s+a\s+call|ring\s+me)\b/i;

function asksForCall(text) {
  return ASKS_CALL.test(String(text || ''));
}

const CALL_RULE = `ATURAN GILIRAN INI: customer menyebut telepon. Kamu tidak bisa menelepon dan tidak ada jalur telepon dari kamu atau tim. Jangan mengiyakan telepon ("bisa, nanti ditelepon"), jangan berjanji tim akan menghubungi, dan jangan menulis "saya teruskan ke tim" atau "tim terkait" kecuali alat serah-terima benar-benar kamu panggil giliran ini. Katakan singkat dan ramah bahwa bantuan lewat chat WhatsApp ini, lalu JAWAB isi permintaannya (mis. "jelaskan lebih detail": jelaskan alurnya singkat sesuai broker dan tahap yang terakhir dibahas) langsung dan lengkap; jangan mengulang soal status akun, email, atau nomor akun kecuali member menanyakannya di pesan ini dengan gaya bicara yang sama seperti sebelumnya (jangan berganti ke "Anda" kalau kamu biasa memakai "Kak/Kakak"), dan akhiri dengan satu pertanyaan.`;

const FALLBACK = 'Maaf kak, saya belum bisa telepon, semua bantuan lewat chat WhatsApp ini ya. Bagian mana yang mau Kakak tahu lebih detail? Saya jelaskan di sini 🙏';

// Mengiyakan telepon / berjanji dihubungi.
const CALL_PROMISE = /\b(?:kami|saya|aku|tim|admin|cs)\b[^.!?\n]{0,40}\b(?:telepon|telpon|telfon|menelepon|menelpon|call|hubungi(?:\s+(?:anda|kakak|kak))?)\b|\b(?:akan|segera|nanti)\s+(?:di)?(?:telepon|telpon|hubungi|dihubungi)\b|\bdi(?:telepon|telpon|telfon|hubungi)\b/i;
// Mengaku meneruskan konteks/percakapan ke orang lain.
// Kalimat yang MENOLAK telepon ("belum bisa telepon", "tidak bisa menelepon") bukan janji.
const CALL_REFUSAL = /\b(?:belum|tidak|tak|nggak|gak|ga|bukan)\s+(?:bisa|dapat|melayani|menyediakan)\b[^.!?\n]{0,20}\b(?:telepon|telpon|telfon|menelepon|menelpon|call)\b/i;
const FORWARD = /\b(?:saya|aku|kami)\s+(?:akan\s+|sudah\s+|telah\s+)?(?:teruskan|sampaikan|eskalasi(?:kan)?|forward|oper)\b[^.!?\n]{0,80}\b(?:tim|team|bagian|atasan|admin|cs|supervisor|owner|pihak|manusia)\b|\b(?:tim|bagian|pihak)\s+terkait\b|\bdiforward\b|\bagar\s+(?:anda|kakak|kak)\s+tidak\s+perlu\s+mengulang\b|\bmemastikan\s+jawaban\w*\s+akurat\b/i;
// Kalimat pendek yang cuma mengiyakan: "Bisa, Kak." "Bisa kok." "Siap."
const BARE_YES = /^\s*(?:bisa|boleh|siap|tentu|baik|oke|ok|sure|of course)(?:\s+(?:kok|banget|ya|kak|kakak|sih))*\s*[,.!]?\s*(?:kak|kakak)?\s*[.!]?\s*$/i;

/**
 * @returns {{ text: string|null, dropped: {code:string, sentence:string}[] }}
 */
function scrubCallPromise({ text, customerText, split }) {
  const original = String(text || '');
  if (!original.trim() || !asksForCall(customerText)) return { text: original, dropped: [] };
  const dropped = [];
  const lines = original.split('\n').map((line) => {
    const parts = split(line);
    const kept = parts.filter((sentence) => {
      if (CALL_PROMISE.test(sentence) && !CALL_REFUSAL.test(sentence)) { dropped.push({ code: 'call_promise', sentence }); return false; }
      if (FORWARD.test(sentence)) { dropped.push({ code: 'forward_promise', sentence }); return false; }
      return true;
    });
    return kept.length === parts.length ? line : (kept.length ? kept.join(' ') : null);
  });
  if (!dropped.length) return { text: original, dropped };
  let out = lines.filter((line) => line !== null).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  // "Bisa, Kak." yang tersisa tanpa kalimat telepon di belakangnya tetap mengiyakan telepon.
  const rest = split(out).filter((sentence) => {
    if (BARE_YES.test(sentence)) { dropped.push({ code: 'call_yes', sentence }); return false; }
    return true;
  });
  out = rest.join(' ').trim();
  return { text: out ? `Maaf kak, saya belum bisa telepon, semua bantuan lewat chat WhatsApp ini ya. ${out}` : FALLBACK, dropped };
}

module.exports = { asksForCall, scrubCallPromise, CALL_RULE, FALLBACK };
