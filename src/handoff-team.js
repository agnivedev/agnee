'use strict';

/**
 * Daftar penerima pemberitahuan serah-terima ("aku teruskan ke tim") per company
 * (kolom `companies.handoff_notify_numbers`, migrasi 052). Modul ini hanya logika
 * murni: validasi, kunci duplikat, dan klasifikasi. Rute dan kirim ada di server.js.
 *
 * Satu entri = nomor orang (E.164) atau id grup WhatsApp (`...@g.us`). Entri lama
 * ditulis bebas (08…, +62…) sebelum ada layar ini, jadi pembacaan menerima format
 * lama; penulisan selalu format baku.
 */

/** Batas wajar: tim kecil + beberapa grup. Lebih dari ini hampir pasti salah tempel. */
const MAX_RECIPIENTS = 10;

// Id grup lama: "<nomor pembuat>-<stempel>@g.us"; baru: "<digit panjang>@g.us".
const GROUP_RE = /^\d{10,20}(?:-\d{5,20})?@g\.us$/;

/**
 * Normalkan satu masukan menjadi { ok, kind, value, key } atau { ok:false, code }.
 * `value` = bentuk simpan (`+<digit>` atau id grup), `key` = kunci pembanding duplikat.
 */
function parseRecipient(raw, defaultCountryCode = '62') {
  if (typeof raw !== 'string') return { ok: false, code: 'invalid_format' };
  const input = raw.trim();
  if (!input) return { ok: false, code: 'invalid_format' };

  if (input.includes('@')) {
    const id = input.toLowerCase();
    if (GROUP_RE.test(id)) return { ok: true, kind: 'group', value: id, key: id };
    // @c.us/@lid sengaja ditolak: nomor orang ditulis sebagai nomor, bukan alamat WhatsApp.
    return { ok: false, code: 'invalid_group_id' };
  }

  // Pemisah yang lazim diketik manusia; huruf atau simbol lain = salah ketik.
  const compact = input.replace(/[\s().-]/g, '');
  if (!/^\+?\d+$/.test(compact)) return { ok: false, code: 'invalid_format' };
  let digits = compact.replace(/\D/g, '');
  // Dengan '+' angkanya sudah internasional: '+0…' tidak pernah sah, jangan dianggap nomor lokal.
  if (compact.startsWith('+')) { /* tetap */ } else if (digits.startsWith('00')) digits = digits.slice(2);
  else if (digits.startsWith('0')) digits = `${defaultCountryCode}${digits.slice(1)}`;
  // E.164: 8–15 digit, digit pertama bukan 0.
  if (digits.length < 8 || digits.length > 15 || digits.startsWith('0')) return { ok: false, code: 'invalid_phone' };
  return { ok: true, kind: 'person', value: `+${digits}`, key: digits };
}

/** Penerima yang tersimpan, dengan kunci/jenis; entri rusak tetap ditampilkan supaya bisa dihapus. */
function describeStored(raw, defaultCountryCode) {
  const parsed = parseRecipient(raw, defaultCountryCode);
  if (parsed.ok) return { raw, kind: parsed.kind, value: parsed.value, key: parsed.key, valid: true };
  return { raw, kind: String(raw).includes('@') ? 'group' : 'person', value: String(raw), key: `raw:${raw}`, valid: false };
}

/** Samarkan nomor untuk log/audit ringan: 4 digit terakhir saja. Id grup tidak sensitif. */
function maskRecipient(value) {
  const text = String(value || '');
  if (text.endsWith('@g.us')) return text;
  return `***${text.replace(/\D/g, '').slice(-4)}`;
}

/**
 * Tambah satu penerima ke daftar. Murni: mengembalikan { ok, next, entry } atau { ok:false, code }.
 */
function planAdd(current, raw, defaultCountryCode, max = MAX_RECIPIENTS) {
  const parsed = parseRecipient(raw, defaultCountryCode);
  if (!parsed.ok) return parsed;
  const list = Array.isArray(current) ? current : [];
  if (list.some((item) => describeStored(item, defaultCountryCode).key === parsed.key)) {
    return { ok: false, code: 'duplicate' };
  }
  if (list.length >= max) return { ok: false, code: 'limit_reached', max };
  return { ok: true, next: [...list, parsed.value], entry: parsed };
}

/** Hapus penerima (cocok lewat kunci, jadi "0812…" menghapus entri lama "+62812…"). */
function planRemove(current, raw, defaultCountryCode) {
  const list = Array.isArray(current) ? current : [];
  const parsed = parseRecipient(raw, defaultCountryCode);
  const key = parsed.ok ? parsed.key : `raw:${String(raw || '').trim()}`;
  const keep = list.filter((item) => describeStored(item, defaultCountryCode).key !== key);
  if (keep.length === list.length) return { ok: false, code: 'not_found' };
  return { ok: true, next: keep, removed: list.find((item) => describeStored(item, defaultCountryCode).key === key) };
}

/** Teks pesan uji. Netral dan jelas bahwa ini bukan serah-terima sungguhan. */
function buildTestMessage({ companyName, actorName }) {
  const who = actorName ? ` oleh ${actorName}` : '';
  return [
    `✅ Pesan uji dari Agnee${companyName ? ` (${companyName})` : ''}`,
    '',
    `Dikirim${who} untuk memastikan nomor/grup ini menerima pemberitahuan serah-terima (saat AI meneruskan chat customer ke tim).`,
    'Tidak perlu dibalas.',
  ].join('\n');
}

module.exports = {
  MAX_RECIPIENTS, parseRecipient, describeStored, maskRecipient, planAdd, planRemove, buildTestMessage,
};
