'use strict';

/**
 * Saran balasan untuk staf di inbox (ketik "/" di kotak balasan).
 *
 * Saran pertama dibuat lewat jalur yang sama dengan balasan otomatis (playbook,
 * alat baca, kontrak keluaran, penjaga harga, penjaga "tidak yakin"), hanya
 * tanpa efek samping: tidak ada yang dikirim, ditanyakan ke departemen, atau
 * dicatat sebagai pesanan. Dua saran lainnya adalah tulisan ulang dari saran
 * pertama (singkat, dan pendekatan lain). Tulisan ulang tidak boleh membawa
 * angka atau link yang tidak ada di saran pertama: angka baru berarti harga,
 * ongkir, atau jumlah yang tidak pernah diperiksa penjaga harga.
 */

const MAX_TEXT = 4096;
const MAX_SUGGESTIONS = 3;

function clean(text) {
  return String(text || '').replace(/\r\n/g, '\n').trim();
}

/**
 * Pesan customer yang dijawab: deretan pesan customer terakhir yang berurutan.
 * `before` = giliran sebelum deretan itu (jadi riwayat), `after` = pesan tim
 * yang sudah terkirim setelahnya (staf sudah membalas, saran jadi lanjutan).
 * Null bila chat belum punya pesan customer.
 */
function anchorFromTurns(turns) {
  const list = (Array.isArray(turns) ? turns : []).filter((t) => clean(t?.body));
  let last = -1;
  for (let i = list.length - 1; i >= 0; i -= 1) {
    if (list[i].from === 'customer') { last = i; break; }
  }
  if (last < 0) return null;
  let start = last;
  while (start > 0 && list[start - 1].from === 'customer') start -= 1;
  return {
    customerText: list.slice(start, last + 1).map((t) => clean(t.body)).join('\n'),
    before: list.slice(0, start),
    after: list.slice(last + 1),
  };
}

/** Bentuk transkrip simulator (dipakai konteks funnel mode "dry"). */
function toTranscript(turns) {
  return (Array.isArray(turns) ? turns : []).slice(-40).map((t) => ({
    role: t.from === 'customer' ? 'customer' : (t.from === 'staf' ? 'staff' : 'agent'),
    text: clean(t.body).slice(0, 4000),
  })).filter((t) => t.text);
}

/** Catatan system prompt bila tim sudah membalas setelah pesan customer terakhir. */
function afterNote(after) {
  const sent = (Array.isArray(after) ? after : []).map((t) => clean(t.body)).filter(Boolean).slice(-4);
  if (!sent.length) return '';
  return [
    '## Sudah terkirim setelah pesan customer terakhir',
    'Tim sudah mengirim pesan berikut sesudah pesan customer itu. Tulis lanjutan yang tidak mengulang isinya dan tidak menyapa ulang.',
    ...sent.map((body) => `- ${body.replace(/\s+/g, ' ').slice(0, 400)}`),
  ].join('\n');
}

const VARIANT_SYSTEM = `Kamu membantu staf customer service menulis ulang draf balasan WhatsApp.
Aturan:
- Pakai bahasa, sapaan, dan gaya yang sama dengan draf.
- Jangan menambah fakta baru: tidak ada harga, angka, tanggal, link, nama produk, atau janji yang tidak ada di draf.
- Boleh membuang bagian yang kurang penting.
- Keluarkan HANYA JSON: {"singkat": "...", "alternatif": "..."}`;

function variantPrompt(primary, customerText) {
  return [
    `Pesan customer:\n${clean(customerText).slice(0, 1500)}`,
    `Draf balasan:\n${clean(primary)}`,
    'Tulis dua versi lain dari draf itu:',
    '1. "singkat": isi pokok yang sama dalam satu atau dua kalimat pendek.',
    '2. "alternatif": pendekatan lain yang tetap sesuai fakta draf, misalnya lebih hangat atau ditutup dengan satu pertanyaan yang memudahkan customer melangkah.',
  ].join('\n\n');
}

/** Ambil dua versi dari keluaran model; JSON boleh dibungkus teks atau blok kode. */
function parseVariants(text) {
  const raw = String(text || '');
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return [];
  try {
    const parsed = JSON.parse(raw.slice(start, end + 1));
    return [['short', parsed.singkat], ['alt', parsed.alternatif]]
      .map(([kind, value]) => ({ kind, text: clean(typeof value === 'string' ? value : '') }))
      .filter((v) => v.text);
  } catch {
    return [];
  }
}

const URL_RE = /https?:\/\/[^\s)]+/gi;

function numbersIn(text) {
  // Pemisah ribuan disamakan: "Rp 116.400" dan "116,400" adalah angka yang sama.
  return new Set((String(text || '').replace(URL_RE, ' ').match(/\d[\d.,]*/g) || [])
    .map((n) => n.replace(/[.,]+$/, '').replace(/[.,]/g, ''))
    .filter(Boolean));
}

function urlsIn(text) {
  return new Set((String(text || '').match(URL_RE) || []).map((u) => u.replace(/[.,!?]+$/, '')));
}

/** Angka atau link di versi tulis ulang yang tidak ada di draf asli. */
function unsupportedFacts(variant, primary) {
  const knownNumbers = numbersIn(primary);
  const knownUrls = urlsIn(primary);
  return [
    ...[...numbersIn(variant)].filter((n) => !knownNumbers.has(n)),
    ...[...urlsIn(variant)].filter((u) => !knownUrls.has(u)),
  ];
}

function sameText(a, b) {
  const norm = (s) => clean(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return norm(a) === norm(b);
}

/** Saran akhir: utama dulu, lalu versi yang lolos pemeriksaan, tanpa duplikat. */
function pickSuggestions(primary, variants = []) {
  const main = clean(primary);
  if (!main) return [];
  const out = [{ kind: 'recommended', text: main.slice(0, MAX_TEXT) }];
  for (const variant of variants) {
    if (out.length >= MAX_SUGGESTIONS) break;
    const text = clean(variant?.text);
    if (!text || text.length > MAX_TEXT) continue;
    if (out.some((s) => sameText(s.text, text))) continue;
    if (unsupportedFacts(text, main).length) continue;
    out.push({ kind: variant.kind === 'short' ? 'short' : 'alt', text });
  }
  return out;
}

module.exports = {
  MAX_SUGGESTIONS,
  VARIANT_SYSTEM,
  afterNote,
  anchorFromTurns,
  parseVariants,
  pickSuggestions,
  toTranscript,
  unsupportedFacts,
  variantPrompt,
};
