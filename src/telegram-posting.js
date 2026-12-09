'use strict';

/*
 * Bauran posting channel (default 60% tips, 25% ebook, 15% affiliate) dan format pesannya.
 * Murni: tanpa DB/jaringan, supaya bauran dan aturan label bisa dites.
 */

const KINDS = ['tips', 'ebook', 'affiliate'];
const WINDOW = 20; // berapa posting terakhir yang dihitung saat menimbang bauran

function validateMix(mix) {
  const values = KINDS.map((k) => Number(mix?.[k]));
  if (values.some((v) => !Number.isInteger(v) || v < 0)) return false;
  return values.reduce((a, b) => a + b, 0) === 100;
}

/**
 * Pilih jenis berikutnya: jenis yang paling di bawah target (selisih target - porsi nyata
 * pada WINDOW posting terakhir) di antara yang masih punya stok. Deterministik, jadi bauran
 * tercapai persis dalam jangka pendek, tidak hanya rata-rata seperti undian berbobot.
 * @param {{tips:number,ebook:number,affiliate:number}} mix target persen
 * @param {string[]} recentKinds jenis posting terakhir (terbaru di akhir)
 * @param {Record<string, number>} available jumlah stok per jenis
 */
function pickKind(mix, recentKinds = [], available = {}) {
  const recent = recentKinds.slice(-WINDOW);
  const total = recent.length;
  let best = null;
  for (const kind of KINDS) {
    if (!(available[kind] > 0) || !(mix[kind] > 0)) continue;
    const share = total ? (recent.filter((k) => k === kind).length / total) * 100 : 0;
    const gap = mix[kind] - share;
    // Seri: target lebih besar menang, supaya urutan awal tidak berubah-ubah.
    if (!best || gap > best.gap || (gap === best.gap && mix[kind] > mix[best.kind])) best = { kind, gap };
  }
  if (best) return best.kind;
  // Jenis yang ditargetkan habis: pakai jenis lain yang masih ada, daripada channel diam.
  return KINDS.find((k) => available[k] > 0) || null;
}

const AFFILIATE_LABEL = 'Link affiliate';

/** Teks akhir yang dikirim. Affiliate selalu berlabel; link tips/ebook ditaruh di bawah. */
function formatPost({ kind, body, linkUrl }) {
  const text = String(body || '').trim();
  const link = linkUrl ? String(linkUrl).trim() : '';
  if (kind === 'affiliate') {
    const labelled = /link\s+affiliate/i.test(text) ? text : `${text}\n\n(${AFFILIATE_LABEL}, kami dapat komisi kecil kalau kamu beli lewat sini)`;
    return link ? `${labelled}\n${AFFILIATE_LABEL}: ${link}` : labelled;
  }
  return link ? `${text}\n\n${link}` : text;
}

/** Aturan saat item masuk antrean. Mengembalikan kode masalah (diterjemahkan di layar) atau null. */
function queueItemProblem({ kind, body, linkUrl, photoUrl }) {
  if (!KINDS.includes(kind)) return 'kind';
  const text = String(body || '').trim();
  if (text.length < 5) return 'body_short';
  if (text.length > 3500) return 'body_long';
  if (linkUrl && !/^https:\/\/[^\s]+$/i.test(linkUrl)) return 'link_https';
  if (photoUrl && !/^https:\/\/[^\s]+$/i.test(photoUrl)) return 'photo_https';
  if ((kind === 'affiliate' || kind === 'ebook') && !linkUrl) return 'link_required';
  if (photoUrl && formatPost({ kind, body, linkUrl }).length > 1000) return 'photo_caption_long';
  return null;
}

const QUEUE_MESSAGES = {
  kind: 'Jenis harus tips, ebook, atau affiliate.',
  body_short: 'Isi posting terlalu pendek.',
  body_long: 'Isi posting terlalu panjang (maks 3.500 karakter).',
  link_https: 'Link harus berupa alamat https.',
  photo_https: 'Foto harus berupa alamat https.',
  link_required: 'Posting ebook dan affiliate wajib punya link.',
  photo_caption_long: 'Posting dengan foto maksimal 1.000 karakter.',
};

/** Pesan galat (Indonesia) untuk API/MCP, atau null. */
function validateQueueItem(item) {
  const code = queueItemProblem(item);
  return code ? QUEUE_MESSAGES[code] : null;
}

/** Jam lokal dan penanda slot (tanggal+jam) di zona waktu company. */
function localSlot(now, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type) => parts.find((p) => p.type === type).value;
  const hour = Number(get('hour'));
  return { hour, slot: `${get('year')}-${get('month')}-${get('day')}T${String(hour).padStart(2, '0')}` };
}

module.exports = { queueItemProblem, KINDS, WINDOW, validateMix, pickKind, formatPost, validateQueueItem, localSlot, AFFILIATE_LABEL };
