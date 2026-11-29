'use strict';

/**
 * Nomor WhatsApp yang dipromosikan sebuah company, per bahasa.
 *
 * Bentuk tersimpan: { id: [{ number, label }], en: [...], default: [...] }.
 * Urutan array = prioritas (yang pertama dipakai situs). "default" melayani
 * bahasa yang tidak punya entri sendiri. Objek kosong = tidak diatur.
 *
 * Nomor di sini dipajang di situs publik, jadi bukan rahasia; yang dijaga
 * hanya format, supaya salah ketik tidak mengirim pengunjung ke nomor orang lain.
 */

const MAX_LANGUAGES = 12;
const MAX_NUMBERS_PER_LANGUAGE = 5;
const MAX_LABEL = 40;
const LANGUAGE_PATTERN = /^(default|[a-z]{2,3})$/;

/** Hanya angka dengan kode negara: 8-15 digit (E.164), tidak diawali 0. Null bila tak valid. */
function normalizePhoneDigits(raw) {
  const text = String(raw ?? '').trim();
  // Tanda baca yang lazim di nomor telepon boleh; huruf dan simbol lain tidak.
  if (!/^\+?[\d\s().-]+$/.test(text)) return null;
  const digits = text.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15 || digits.startsWith('0')) return null;
  return digits;
}

/** @returns {{ value: object } | { error: string }} */
function normalizePromoNumbers(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { error: 'Nomor promosi harus berupa objek bahasa → daftar nomor.' };
  }
  const languages = Object.keys(input);
  if (languages.length > MAX_LANGUAGES) return { error: `Maksimal ${MAX_LANGUAGES} bahasa.` };

  const value = {};
  for (const rawLang of languages) {
    const lang = String(rawLang).trim().toLowerCase();
    if (!LANGUAGE_PATTERN.test(lang)) {
      return { error: `Kode bahasa "${rawLang}" tidak valid. Pakai 2-3 huruf (id, en) atau "default".` };
    }
    if (lang in value) return { error: `Bahasa "${lang}" tertulis dua kali.` };
    const entries = input[rawLang];
    if (!Array.isArray(entries)) return { error: `Bahasa "${lang}": nomor harus berupa daftar.` };
    // Daftar kosong berarti bahasa itu dilepas dari pengaturan, bukan error.
    if (!entries.length) continue;
    if (entries.length > MAX_NUMBERS_PER_LANGUAGE) {
      return { error: `Bahasa "${lang}": maksimal ${MAX_NUMBERS_PER_LANGUAGE} nomor.` };
    }
    const seen = new Set();
    const list = [];
    for (const entry of entries) {
      const raw = entry && typeof entry === 'object' ? entry.number : entry;
      const number = normalizePhoneDigits(raw);
      if (!number) {
        return { error: `Bahasa "${lang}": nomor "${String(raw ?? '').slice(0, 30)}" tidak valid. Pakai format internasional tanpa 0 di depan, 8-15 angka (mis. 639558224733).` };
      }
      if (seen.has(number)) return { error: `Bahasa "${lang}": nomor ${number} muncul dua kali.` };
      seen.add(number);
      const label = entry && typeof entry === 'object' ? String(entry.label ?? '').trim() : '';
      if (label.length > MAX_LABEL) return { error: `Label nomor ${number} maksimal ${MAX_LABEL} karakter.` };
      list.push({ number, label });
    }
    value[lang] = list;
  }
  return { value };
}

/** Bentuk publik: hanya angka, urut prioritas. Label internal tidak ikut. */
function publicPromoNumbers(stored) {
  const out = {};
  for (const [lang, list] of Object.entries(stored && typeof stored === 'object' ? stored : {})) {
    if (!Array.isArray(list) || !list.length) continue;
    out[lang] = list.map((item) => item.number).filter(Boolean);
  }
  return out;
}

module.exports = {
  normalizePromoNumbers, normalizePhoneDigits, publicPromoNumbers, MAX_LANGUAGES, MAX_NUMBERS_PER_LANGUAGE,
};
