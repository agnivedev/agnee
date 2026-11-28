'use strict';

/**
 * Penjaga chat yang bukan customer.
 *
 * Audit ESBEJE 9 Nov: 19% balasan AI terkirim ke yang bukan customer. Bot
 * tagihan (SPayLater, SPinjam, Telkomsel Halo) dibalas seperti pembeli, dan
 * teman pemilik yang mengira nomor itu nomor pribadinya dibalas 31 kali dengan
 * kalimat yang sama ("Ada yang bisa saya bantu terkait bahan bangunan?").
 * Aturan "tiga giliran tanpa kemajuan" sudah ada di prompt dan tidak dipatuhi,
 * jadi keduanya ditegakkan di sini.
 */

// Pesan tagihan, OTP, dan pemberitahuan otomatis. Satu pola kuat sudah cukup;
// pola lemah (sebut "tagihan" saja) butuh pasangan supaya customer yang menulis
// "tagihan saya kemarin sudah dibayar" tidak ikut terbuang.
const STRONG_NOTICE = [
  /\bjatuh\s+tempo\b/i,
  /\bmohon\s+abaikan\s+pesan\s+ini\b/i,
  /\babaikan\s+pesan\s+ini\s+jika\b/i,
  /\b(?:kode\s+)?otp\b.*\b(?:jangan|rahasiakan|berikan)\b/i,
  /\bkode\s+verifikasi\b/i,
  /\b(?:spaylater|spinjam|kredivo|akulaku|gopaylater|indodana|kartu\s+kredit\s+anda)\b/i,
  /\bpengingat\s+tagihan\b/i,
  /\bmsisdn\b/i,
];
const WEAK_NOTICE = [
  /\btagihan\b/i,
  /\bsegera\s+(?:lakukan\s+)?(?:pembayaran|bayar|selesaikan)\b/i,
  /\bcall\s+center\b/i,
  /\bpelanggan\s+yth\b/i,
  /\bnomor\s+anda\b/i,
];

/** Teks pemberitahuan otomatis (tagihan, OTP), bukan tulisan orang. */
function isAutomatedNotice(text) {
  const t = String(text || '');
  if (!t.trim()) return false;
  if (STRONG_NOTICE.some((re) => re.test(t))) return true;
  return WEAK_NOTICE.filter((re) => re.test(t)).length >= 2;
}


// Balasan otomatis WA Business / robot ("Terima kasih telah menghubungi kami,
// jam operasional 09.00-17.00", "Ini adalah pesan otomatis"). QA Bull Babe
// 28 Nov: model membalas "Siap Kak." ke pesan seperti ini. Pola ditegakkan di
// kode, dan hanya berlaku bila pesan TIDAK berisi pertanyaan/permintaan orang.
const AUTO_REPLY_STRONG = [
  /\b(?:ini\s+(?:adalah\s+)?)?(?:sebuah\s+)?pesan\s+(?:ini\s+)?(?:dikirim\s+)?(?:secara\s+)?otomatis\b/i,
  /\bbalasan\s+otomatis\b/i,
  /\bautomated\s+(?:message|reply|response)\b/i,
  /\bthis\s+is\s+an?\s+auto(?:matic|mated)?[-\s]?(?:message|reply|response)\b/i,
  /\bauto[-\s]?reply\b/i,
  /\bdi\s+luar\s+jam\s+(?:operasional|kerja|layanan|buka)\b/i,
  /\b(?:outside|out\s+of)\s+(?:of\s+)?(?:our\s+)?(?:business|office|working|operating)\s+hours\b/i,
];
const AUTO_REPLY_GREETING = [
  /\bterima\s*kasih\s+(?:telah|sudah|atas)\s+(?:menghubungi|pesan(?:nya)?|mengirim\s+pesan)\b[^]*\bkami\b/i,
  /\bthank\s+you\s+for\s+(?:contacting|messaging|reaching\s+out\s+to)\s+(?:us|[^.\n]{0,40})/i,
  /\bkami\s+akan\s+(?:segera\s+)?(?:membalas|merespons?|menghubungi\s+(?:anda|kembali)|menjawab)\b/i,
  /\bwe\s+will\s+(?:get\s+back|reply|respond)\b/i,
  /\bjam\s+(?:operasional|kerja|layanan)\s+(?:kami|:)?/i,
  /\bmohon\s+(?:menunggu|tunggu)\b/i,
];
// Tanda orang sungguhan yang bertanya atau meminta sesuatu.
const HUMAN_ASK = /\b(?:tolong|saya|aku|gue|gw|kapan|berapa|gimana|bagaimana|apakah|kenapa|kok|mau|ingin|minta|please|can\s+you|could\s+you|i\s+(?:want|need|would))\b/i;
const BOILERPLATE_QUESTION = /\b(?:ada\s+yang\s+(?:bisa|dapat)\s+kami\s+bantu|how\s+can\s+we\s+help(?:\s+you)?)\s*\??/gi;

/**
 * Pesan ini balasan otomatis (bukan tulisan orang). Mengembalikan alasan
 * (string) atau null. Cocok bila: ada pola kuat, atau sapaan "terima kasih
 * telah menghubungi ... kami" plus pola pendukung lain; DAN tak ada tanda
 * pertanyaan/permintaan. Pelanggan seperti "terima kasih sudah menghubungi
 * saya, kapan rebate masuk?" tetap dibalas.
 */
function autoReplyReason(text) {
  const t = String(text || '').trim();
  if (!t || t.length > 700) return null;
  const rest = t.replace(BOILERPLATE_QUESTION, ' ');
  if (rest.includes('?') || HUMAN_ASK.test(rest)) return null;
  const strong = AUTO_REPLY_STRONG.find((re) => re.test(t));
  if (strong) return `pola kuat balasan otomatis (${strong.source.slice(0, 40)})`;
  const greeting = AUTO_REPLY_GREETING.filter((re) => re.test(t));
  const hasThanks = AUTO_REPLY_GREETING[0].test(t) || AUTO_REPLY_GREETING[1].test(t);
  if (hasThanks && greeting.length >= 1 && /\b(?:kami|us|our)\b/i.test(t)) return 'sapaan terima kasih menghubungi kami';
  if (greeting.length >= 2) return 'beberapa pola balasan otomatis';
  return null;
}

function isAutoReplyMessage(text) {
  return autoReplyReason(text) !== null;
}

/**
 * Teks yang menyusul sebuah template WhatsApp dan masih berbau bot: memuat sedikitnya
 * satu pola pemberitahuan. WhatsApp juga mengirim `notification_template` (isi kosong) untuk customer
 * sungguhan yang baru pertama kali menulis ke nomor bisnis; ESBEJE 11-18 Nov: "Mau nanya keramik teras
 * 40x40", "Saya mau tanya esbeje punya paving blok gak ya?" ikut dibuang selama 10 menit dan tak pernah
 * dibalas. Tulisan biasa tanpa pola pemberitahuan = customer.
 */
function looksLikeBotFollowup(text) {
  const t = String(text || '');
  if (!t.trim()) return false; // foto/stiker customer tanpa teks tidak dibuang
  return isAutomatedNotice(t) || WEAK_NOTICE.some((re) => re.test(t));
}

// Jenis pesan yang hanya dikirim akun bisnis lewat template resmi WhatsApp.
// Customer biasa tidak bisa mengirimnya.
const BUSINESS_TEMPLATE_TYPES = new Set(['notification_template']);

/** Pesan ini sendiri berjenis template akun bisnis. */
function isBusinessTemplateType(type) {
  return BUSINESS_TEMPLATE_TYPES.has(String(type || ''));
}

// Balasan AI yang hanya menawarkan bantuan tanpa isi: inilah yang diulang 31
// kali di chat teman pemilik.
const GENERIC_OFFER = [
  /\bada\s+yang\s+bisa\s+\S+\s+bantu\b/i,
  /\bada\s+kebutuhan\b.*\?/i,
  /\b(?:kakak|kak|anda)\s+(?:lagi|sedang)\s+cari\s+(?:apa|produk)\b/i,
  /\bsalah\s+sambung\b/i,
  /\bsaya\s+tidak\s+mengerti\s+maksud/i,
  /\bbukan\s+nomor\s+pribadi\b/i,
  /\bsiap\s+bantu\b/i,
  /\bmungkin\s+ada\s+yang\s+(?:sedang\s+)?dicari\b/i,
];

/**
 * Balasan yang isinya cuma tawaran bantuan: cocok pola tawaran, dan tidak
 * memuat angka harga atau keterangan barang yang panjang.
 */
function isGenericOffer(text) {
  const t = String(text || '').trim();
  if (!t) return false;
  if (/\brp\.?\s*\d/i.test(t)) return false;
  if (!GENERIC_OFFER.some((re) => re.test(t))) return false;
  // Balasan panjang yang kebetulan ditutup "ada yang bisa dibantu lagi?"
  // biasanya membawa isi; batasnya longgar karena perkenalan ulang juga panjang.
  return t.length <= 320;
}

// Tanda customer sedang membicarakan jual-beli. Sengaja longgar: lebih baik
// AI tetap menjawab customer sungguhan daripada mendiamkannya.
const COMMERCE = /\b(?:harga|hrg|berapa|brp|ready|stok|stock|beli|order|pesan|psn|kirim|ongkir|antar|alamat|lokasi|toko|buka|jam|bayar|transfer|tf|rekening|invoice|nota|diskon|promo|katalog|ukuran|warna|merk|merek|sak|batang|btg|lembar|lbr|dus|pcs|meter|kg|semen|cat|pipa|paralon|keramik|besi|triplek|gypsum|baja|genteng|kloset|closet|kran|keran|bata|pasir|hollow|holo|mortar|lem|seng|atap|plafon|rangka)\b/i;

function hasCommerceSignal(text) {
  return COMMERCE.test(String(text || ''));
}

/**
 * Balasan baru akan menjadi tawaran kosong ketiga berturut-turut, dan
 * customer di giliran-giliran itu tidak menyebut apa pun soal jual-beli.
 *
 * `history` berurutan lama→baru dengan `role` 'user'/'assistant'. Pesan
 * customer yang beruntun di antara dua balasan AI dihitung bersama.
 */
function isStuckLoop({ history = [], reply = '', customerText = '', limit = 3 } = {}) {
  if (!isGenericOffer(reply)) return false;
  if (hasCommerceSignal(customerText)) return false;
  let generic = 1;
  for (let i = history.length - 1; i >= 0 && generic < limit; i -= 1) {
    const turn = history[i];
    if (!turn) continue;
    if (turn.role === 'assistant') {
      if (!isGenericOffer(turn.content)) return false;
      generic += 1;
    } else if (hasCommerceSignal(turn.content)) {
      return false;
    }
  }
  return generic >= limit;
}

module.exports = {
  autoReplyReason,
  isAutoReplyMessage,
  looksLikeBotFollowup,
  isAutomatedNotice,
  isBusinessTemplateType,
  isGenericOffer,
  hasCommerceSignal,
  isStuckLoop,
};
