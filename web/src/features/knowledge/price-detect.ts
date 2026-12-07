/**
 * Mendeteksi angka harga rupiah di teks playbook, untuk peringatan di bagian Umum.
 *
 * Aturan Hanny 7 Des 2026: harga di bagian Umum tidak dipakai AI; harga harus ada di Topik
 * produk/service atau datang dari integrasi. Polanya sama dengan `extractAmounts` di
 * src/price-guard.js (penjaga harga di server), supaya yang diperingatkan di layar sama
 * dengan yang dihitung penjaga: "Rp 150.000", "Rp150rb", "150rb", "150 ribu", "1,5 juta", "2jt".
 * Hanya angka >= 1.000 yang dihitung; "10 sak" atau "3 hari" bukan harga.
 */

const MIN_AMOUNT = 1000;

function parseNumber(raw: string): number {
  const text = raw.trim();
  if (/^\d{1,3}(?:\.\d{3})+$/.test(text)) return Number(text.replace(/\./g, ''));
  if (/^\d+(?:,\d+)?$/.test(text)) return Number(text.replace(',', '.'));
  if (/^\d+(?:\.\d+)?$/.test(text)) return Number(text);
  return Number.NaN;
}

function multiplier(unit: string): number {
  const u = unit.toLowerCase();
  if (u === 'juta' || u === 'jt') return 1_000_000;
  if (u === 'ribu' || u === 'rb' || u === 'k') return 1000;
  return 1;
}

export type PriceMention = { amount: number; text: string };

/** Semua sebutan harga di teks, urut sesuai kemunculan. */
export function findPriceMentions(source: string): PriceMention[] {
  const value = String(source || '');
  const found: Array<PriceMention & { index: number; end: number }> = [];
  for (const m of value.matchAll(/\bRp\.?\s*(\d[\d.,]*\d|\d)(?:\s*(juta|jt|ribu|rb|k)\b)?/gi)) {
    const n = parseNumber(m[1].replace(/[.,]$/, ''));
    if (!Number.isFinite(n)) continue;
    const index = m.index ?? 0;
    found.push({ amount: Math.round(n * multiplier(m[2] || '')), text: m[0], index, end: index + m[0].length });
  }
  for (const m of value.matchAll(/(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(juta|jt|ribu|rb)\b/gi)) {
    const index = m.index ?? 0;
    // "Rp 2,5 juta" sudah terbaca oleh pola Rp di atas.
    if (found.some((f) => index >= f.index && index < f.end)) continue;
    const base = parseNumber(m[1]);
    if (!Number.isFinite(base)) continue;
    found.push({ amount: Math.round(base * multiplier(m[2])), text: m[0], index, end: index + m[0].length });
  }
  return found
    .filter((f) => f.amount >= MIN_AMOUNT)
    .sort((a, b) => a.index - b.index)
    .map(({ amount, text }) => ({ amount, text }));
}

/** True bila teks memuat setidaknya satu angka harga rupiah. */
export function hasPriceMention(source: string): boolean {
  return findPriceMentions(source).length > 0;
}
