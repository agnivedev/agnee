'use strict';

/**
 * Sumber harga yang sah saat kontrak integrasi menyala (docs/KONTRAK-INTEGRASI.md aturan 1).
 *
 * Aturan Hanny, 7 Des 2026: "harga tidak boleh dari playbook general / harga harus dari buat
 * playbook new topic product atau service begitu >> bisa refere ke dealpos dll".
 *
 * Jadi angka harga hanya sah dari dua tempat:
 * - data integrasi/terstruktur: katalog, daftar harga DealPOS, promo, hasil alat (cek_harga, cek_ongkir, ...);
 * - bagian "## PLAYBOOK TOPIK" yang aktif untuk percakapan itu.
 * Bagian Umum playbook, Fakta, brief, dokumen unggahan, KS, dan panduan mode bukan sumber harga.
 * Berlaku sama untuk semua company: tidak ada saklar per company.
 */

/** Satu baris panduan untuk prompt (dipakai saat kontrak `on`). */
const PRICE_SOURCE_GUIDE = '## SUMBER HARGA\n'
  + 'Angka harga hanya boleh diambil dari Topik produk/service di playbook atau dari data integrasi (katalog, daftar harga, hasil alat). '
  + 'Harga yang tertulis di bagian Umum, Fakta, atau dokumen bukan sumber harga. Kalau tidak ada sumbernya, jangan sebut angka: '
  + 'katakan akan dicek dulu, lalu tanyakan ke tim atau pakai alat cek harga bila ada.';

/**
 * Menyeragamkan hasil pembacaan playbook. Database lama atau tiruan tes hanya punya
 * getPlaybookContext (string): seluruh teksnya dianggap Umum, tidak ada teks Topik.
 * @param {string|{text?: string, topicText?: string}|null|undefined} value
 * @returns {{ text: string, topicText: string }}
 */
function normalizePlaybookParts(value) {
  if (typeof value === 'string') return { text: value, topicText: '' };
  if (!value || typeof value !== 'object') return { text: '', topicText: '' };
  return { text: String(value.text || ''), topicText: String(value.topicText || '') };
}

/**
 * Teks sumber harga untuk penjaga harga saat kontrak ketat.
 * @param {object} input
 * @param {string[]} input.parts     bagian prompt non-tulisan-manusia (katalog, daftar harga, promo, panduan alat)
 * @param {string}   input.topicText teks "## PLAYBOOK TOPIK" yang aktif (boleh kosong)
 * @param {string}   input.rulesText aturan percakapan Agnee
 */
function strictPriceSource({ parts = [], topicText = '', rulesText = '' } = {}) {
  return [(parts || []).filter(Boolean).join('\n\n'), topicText, rulesText].filter(Boolean).join('\n\n');
}

module.exports = { PRICE_SOURCE_GUIDE, normalizePlaybookParts, strictPriceSource };
