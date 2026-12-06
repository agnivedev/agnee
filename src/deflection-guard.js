'use strict';

/**
 * Detektor "lempar ke tim" (P2 / F0). Balasan AI yang menunda atau menyerahkan
 * ("saya tanyakan ke tim dulu", "akan diteruskan ke admin", "I'll check with our
 * team") dicatat sebagai deflection supaya persentasenya bisa diukur sebelum
 * saklar apa pun dinyalakan. Modul murni: tidak mengubah balasan.
 */

const sentenceSplit = require('./sentences');
const uncertainty = require('./uncertainty-guard');

const COMMERCIAL_TOPICS = ['harga', 'stok', 'ongkir', 'transfer', 'waktu_kirim', 'diskon', 'order', 'kebijakan'];

const TEAM = '(?:tim|team|admin|management|manajemen|bagian|atasan|gudang|finance|kasir|pusat|supervisor|owner|staf|staff|cs|pihak\\s+terkait|rekan)';

const DEFLECT_PATTERNS = [
  // "saya tanyakan ke tim dulu", "kami pastikan ke tim terkait", "akan saya teruskan ke admin"
  new RegExp(`\\b(?:saya|aku|kami)\\s+(?:akan\\s+|mau\\s+|coba\\s+|(?:sedang|lagi)\\s+)?(?:tanyakan|tanya|konfirmasi(?:kan)?|pastikan|teruskan|sampaikan|cek(?:kan)?|periksa|eskalasikan|koordinasikan)\\b[^.!?\\n]{0,60}?\\b(?:ke|kepada|dengan|sama|pada)\\s+(?:\\w+\\s+){0,2}?${TEAM}\\b`, 'i'),
  // "akan diteruskan ke admin", "sudah diteruskan ke tim", "ditanyakan ke tim dulu"
  new RegExp(`\\b(?:akan\\s+|sudah\\s+|sedang\\s+)?(?:diteruskan|dikonfirmasi(?:kan)?|ditanyakan|dipastikan|dikoordinasikan|disampaikan)\\s+(?:dulu\\s+)?(?:ke|kepada|dengan|pada)\\s+(?:\\w+\\s+){0,2}?${TEAM}\\b`, 'i'),
  // "ini sedang kami pastikan dulu ke tim terkait"
  new RegExp(`\\b(?:sedang|lagi)\\s+(?:kami|saya|aku)\\s+(?:pastikan|cek|periksa|konfirmasi(?:kan)?|tanyakan|teruskan)\\b[^.!?\\n]{0,40}?\\b(?:ke|dengan|sama)\\s+(?:\\w+\\s+){0,2}?${TEAM}\\b`, 'i'),
  // "nanti tim kami hubungi / tim kami akan menghubungi / tim akan membalas"
  new RegExp(`\\b${TEAM}\\s+(?:kami\\s+|kita\\s+)?(?:akan\\s+|nanti\\s+)?(?:segera\\s+)?(?:menghubungi|hubungi|membalas|balas|mengabari|kabari|follow\\s*up|menindaklanjuti|menjawab)\\b`, 'i'),
  // "kami get back ke kakak", "segera kami get back"
  /\b(?:segera\s+|nanti\s+)?(?:kami|saya|aku)\s+(?:akan\s+)?(?:get\s+back|kabari|kabarkan|info(?:kan)?)\b[^.!?\n]{0,30}\b(?:setelah|begitu|sesudah|kalau)\s+(?:ada|sudah|dapat|tim)/i,
  // en
  new RegExp(`\\b(?:i'?ll|i\\s+will|we'?ll|we\\s+will|let\\s+me|i\\s+am\\s+going\\s+to|we\\s+are\\s+going\\s+to)\\s+(?:check|confirm|ask|verify|find\\s+out|forward|pass|escalate|coordinate)\\b[^.!?\\n]{0,40}?\\b(?:with|to|from)\\s+(?:our\\s+|the\\s+|my\\s+)?${TEAM}\\b`, 'i'),
  new RegExp(`\\b(?:our\\s+|the\\s+)?${TEAM}\\s+(?:will|shall|is\\s+going\\s+to)\\s+(?:get\\s+back|contact|reach\\s+out|reply|follow\\s+up|respond)\\b`, 'i'),
];

/**
 * @param {string} replyText
 * @returns {{ deflect: boolean, sentence: string|null }}
 */
function detect(replyText) {
  for (const sentence of sentenceSplit.split(String(replyText || ''))) {
    if (/\?\s*$/.test(sentence)) continue;
    if (DEFLECT_PATTERNS.some((pattern) => pattern.test(sentence))) return { deflect: true, sentence };
  }
  return { deflect: false, sentence: null };
}

const GENERAL_QUESTION = /\b(?:cara\s+(?:pakai|pemakaian|menggunakan|memasang|merawat|menghitung)|apa\s+(?:itu|bedanya|perbedaannya|fungsi|manfaat|kegunaan)|bedanya|beda\s+(?:\w+\s+){0,3}?(?:sama|dan|dengan|atau)|perbedaan|cocok\s+(?:untuk|buat)|spesifikasi|spek|ukuran\s+standar|standar|kegunaan|fungsi|manfaat|how\s+to|what\s+is|what\s+are|difference|which\s+is\s+better|suitable\s+for|specs?|specification)\b/i;

/**
 * Pertanyaan pengetahuan umum (cara pakai, apa itu, beda X dan Y) yang tidak
 * menyentuh topik niaga mana pun.
 */
function isGeneralQuestion(customerText) {
  const text = String(customerText || '');
  if (!GENERAL_QUESTION.test(text)) return false;
  const topics = uncertainty.detectTopics(text);
  if (topics.length) return false;
  if (uncertainty.detectPolicyTopic && uncertainty.detectPolicyTopic(text)) return false;
  return true;
}

module.exports = { COMMERCIAL_TOPICS, detect, isGeneralQuestion };
