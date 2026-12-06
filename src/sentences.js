'use strict';

/**
 * Pemecah kalimat bersama untuk penjaga balasan.
 *
 * Penjaga memecah balasan per kalimat lalu menyambungnya lagi dengan baris
 * baru. Pemecah lama memotong di setiap titik, termasuk titik singkatan
 * alamat: ESBEJE 17 Nov 09.09 alamat customer terkirim sebagai
 * "Cisauk RT 007/004 No. / 41, Ds. / Situgadung, Kec. / Pagedangan."
 * Titik setelah singkatan di bawah ini bukan akhir kalimat.
 */

// Hanya singkatan yang hampir tak pernah menutup kalimat. "pak", "bu", "WA", "dll" sengaja tidak
// ikut: "Baik pak. Saya cek" dan "lewat WA. Besok" harus tetap dua kalimat.
const ABBREVIATIONS = [
  'no', 'ds', 'dsn', 'kp', 'kmp', 'kec', 'kel', 'kab', 'prov', 'jl', 'jln', 'gg', 'rt', 'rw',
  'blk', 'perum', 'kav', 'komp', 'telp', 'tlp', 'yth', 'pt', 'cv', 'sdr', 'bpk',
];
const ABBREV_RE = new RegExp(`(^|[\\s(,/])(${ABBREVIATIONS.join('|')})\\.(?=\\s+\\S)`, 'gi');
const MARK = '\u2063'; // INVISIBLE SEPARATOR: tidak muncul di balasan WhatsApp biasa
const DEFAULT_RE = /(?<=[.!?])\s+|\n+/;

/**
 * Pecah `text` dengan pola pemanggil (bawaan: titik/tanya/seru + spasi, atau baris baru),
 * tanpa memotong di titik singkatan.
 * @param {string} text
 * @param {RegExp} [re]
 * @returns {string[]}
 */
function split(text, re = DEFAULT_RE) {
  const guarded = String(text || '').replace(ABBREV_RE, (_, pre, word) => `${pre}${word}${MARK}`);
  return guarded
    .split(re)
    .map((part) => part.replaceAll(MARK, '.').trim())
    .filter(Boolean);
}

module.exports = { split, ABBREVIATIONS };
