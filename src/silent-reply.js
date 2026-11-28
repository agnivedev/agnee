'use strict';

/**
 * Balasan "diam": playbook menyuruh AI tidak membalas, tetapi model hanya bisa
 * menulis teks. Tanpa penanda, perintah itu ikut terkirim ke customer sebagai
 * "[Tidak dibalas. Pesan ini bersifat personal...]" (agnive-hanny, 28 Nov).
 *
 * Playbook menulis tepat `[DIAM]`; server tidak mengirim apa pun.
 * Bentuk lama yang pernah bocor dikenali juga.
 */
const SILENT_MARKER = '[DIAM]';

const SILENT_PATTERNS = [
  /^\s*\[\s*DIAM\b/i,
  /^\s*\[\s*SILENT\b/i,
  /^\s*\[\s*tidak\s+dibalas\b/i,
];

function isSilentReply(text) {
  const value = String(text || '');
  return SILENT_PATTERNS.some((pattern) => pattern.test(value));
}

module.exports = { SILENT_MARKER, isSilentReply };
