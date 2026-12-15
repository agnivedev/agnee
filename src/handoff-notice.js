'use strict';

/**
 * Pemberitahuan serah-terima: ketika balasan AI menjanjikan akan meneruskan
 * sesuatu ke manusia ("aku teruskan ke tim", "akan aku sampaikan ke Bang Al"),
 * orang yang ditunjuk company diberi tahu lewat WhatsApp.
 *
 * Hanya jalur customer-minta-manusia yang membuat tugas dan routing. Kalau AI
 * sendiri yang menulis janji itu, tidak ada yang tahu — celah yang ditemukan
 * di hari pertama Mansur (10 Okt 2026).
 */

// Kata kerja meneruskan + tujuannya harus sama-sama ada, supaya "aku sampaikan
// harga" atau "teruskan ke link ini" tidak ikut terhitung. Tujuan: tim, nama
// orang (Bang/Kak/Pak/Bu/Mas/Mbak), owner, admin, CS, atasan.
const VERB = '(?:ku)?(?:teruskan|sampaikan|diteruskan|disampaikan|kabari|kabarin|kabarkan|dikabarkan|laporkan|dilaporkan|tanyakan|ditanyakan|forward|inform|pass|relay|escalate)';
const TARGET = '(?:tim|team|bang|abang|kak|pak|bu|mas|mbak|owner|pemilik|admin|cs|supervisor|atasan|manusia|orangnya|mereka)';
const CLAIM = new RegExp(`\\b${VERB}\\b[^.!?\\n]{0,40}\\b${TARGET}\\b`, 'i');

/** Apakah balasan AI ini menjanjikan meneruskan sesuatu ke orang? */
function claimsForward(text) {
  return CLAIM.test(String(text || ''));
}

function digits(raw) {
  return String(raw || '').replace(/\D/g, '');
}

/**
 * Nama/nomor customer untuk pesan pemberitahuan; nomor ditulis utuh supaya bisa
 * di-tap. Chat `@lid` hanya membawa id buram, BUKAN nomor telepon: yang
 * ditampilkan nomor hasil peta (`phone`) bila ada, kalau tidak nama saja.
 */
function describeCustomer({ chatId, name, phone, chatNumber = null }) {
  const id = String(chatId || '').split('@')[0];
  const isLid = String(chatId || '').endsWith('@lid');
  const number = isLid ? digits(phone) : (digits(phone) || id);
  const clean = String(name || '').trim();
  if (isLid && !number) {
    // Nomor tak terbaca dari identitas WhatsApp. Angka id @lid bukan nomor HP dan
    // tak pernah ditampilkan; yang boleh: nomor yang customer tulis sendiri di
    // chat, diberi label jelas.
    const who = clean && clean !== id ? clean : 'Customer';
    return chatNumber ? `${who} (nomor HP belum terbaca · nomor di chat: ${chatNumber})` : `${who} (nomor HP belum terbaca)`;
  }
  return clean && clean !== number && clean !== id ? `${clean} (+${number})` : `+${number}`;
}

/** Nomor HP Indonesia yang ditulis customer di chat ("Hp : 0813 1814 0229"); yang terbaru menang. Tak pernah dijadikan nomor chat. */
function phoneInTexts(texts) {
  for (const text of texts || []) {
    const m = /(?<![\d])(?:\+?62|0)8[\d\s().-]{7,14}\d/.exec(String(text || ''));
    if (m) { const d = m[0].replace(/\D/g, ''); if (d.length >= 10 && d.length <= 14) return m[0].replace(/\s+/g, ' ').trim(); }
  }
  return null;
}

const CHAT_LINE_MAX = 200;
const CHAT_TOTAL_MAX = 1500;
const SUMMARY_MAX = 500;
const CHAT_LABEL = { customer: 'Pelanggan', ai: 'AI', human: 'Tim' };

/**
 * Pemberitahuan ini dikirim ke grup/nomor tim: kode OTP dan kata sandi yang kebetulan tertulis di chat tidak boleh ikut.
 * Aturan (sengaja condong aman tapi tidak menghapus data kerja tim):
 *  1. Nilai setelah kata sandi/password/pin/otp/kode verifikasi/verification/kode login disaring, berapa pun digitnya.
 *  2. "kode"/"code" polos diikuti angka disaring hanya bila 4-6 digit dan BUKAN kode IB ("kode IB 27136264" utuh).
 *  3. Angka 4-6 digit berdiri sendiri (OTP tanpa penanda) disaring, kecuali didahului penanda non-rahasia
 *     (IB, akun, account, ID, nomor, Rp, USD, $) atau berupa tahun 19xx/20xx.
 * Kode IB / nomor akun / ID (7+ digit), nomor HP, dan nominal berformat tidak disentuh.
 */
const NON_SECRET_MARK = '(?:ib|akun|account|acc|id|nomor|nomer|no|rp|usd|idr)\\.?\\s*[:#]?\\s*';
const STANDALONE_CODE = new RegExp(`(?<![\\d.,$])(?<!\\b${NON_SECRET_MARK})(?!(?:19|20)\\d\\d(?!\\d))\\d{4,6}(?![\\d.,]\\d)(?!\\d)`, 'gi');

function redactSecrets(text) {
  const SEP = '(\\s*(?:nya|saya|aku|ku)?\\s*(?:adalah|is|=|:|-)?\\s*)';
  return String(text || '')
    .replace(new RegExp(`\\b(password|passwd|pass|pw|kata\\s*sandi|sandi)\\b${SEP}(\\S+)`, 'gi'), (m, k, sep) => `${k}${sep}[disaring]`)
    .replace(new RegExp(`\\b(pin|otp|(?:kode|code)\\s*(?:otp|verifikasi|verification|login|masuk)|verification(?:\\s*code)?|verifikasi)\\b${SEP}(?=\\S*\\d)(\\S+)`, 'gi'), (m, k, sep) => `${k}${sep}[disaring]`)
    .replace(new RegExp(`(?<!\\bib\\s)\\b(kode|code)\\b${SEP}(?=\\d{4,6}(?!\\d))(\\S+)`, 'gi'), (m, k, sep) => `${k}${sep}[disaring]`)
    .replace(STANDALONE_CODE, '[kode disaring]');
}

const oneLine = (value, max) => {
  const text = redactSecrets(String(value || '').replace(/\s+/g, ' ').trim());
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};

/**
 * Konteks di bagian atas: ringkasan percakapan (bila sudah ada) lalu beberapa chat terakhir, lama ke baru.
 * @param turns [{ role: 'customer'|'ai'|'human', body }] urut lama ke baru
 * Total dibatasi: pesan paling lama dibuang lebih dulu. Kosong bila tidak ada apa-apa.
 */
function buildContext({ summary = '', turns = [], aiLabel = null } = {}) {
  const out = [];
  const sum = String(summary || '').split(/\n+/).map((x) => x.trim()).filter(Boolean).join(' ');
  if (sum) out.push('*Ringkasan:*', oneLine(sum, SUMMARY_MAX), '');
  const lines = [];
  for (const t of (turns || []).slice(-8)) {
    const body = oneLine(t?.body, CHAT_LINE_MAX);
    if (!body) continue;
    const label = t.role === 'ai' && aiLabel ? aiLabel : (CHAT_LABEL[t.role] || 'Pelanggan');
    lines.push(`${label}: ${body}`);
  }
  let total = 0;
  const kept = [];
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    total += lines[i].length + 1;
    if (total > CHAT_TOTAL_MAX && kept.length) break;
    kept.unshift(lines[i]);
  }
  if (kept.length) out.push('*Chat terakhir:*', ...kept, '');
  return out;
}

/**
 * @param {object} p
 * @param p.chatId        id chat customer
 * @param p.name          nama tampilan customer kalau ada
 * @param p.phone         nomor HP hasil peta @lid kalau ada
 * @param p.customerText  pesan terakhir customer
 * @param p.aiText        balasan AI yang menjanjikan meneruskan
 * @param p.summary       ringkasan percakapan yang sudah ada (opsional)
 * @param p.turns         chat terakhir [{ role, body }] lama ke baru (opsional)
 */
function buildNotice({ chatId, name, phone, customerText, aiText, aiFailed = false, summary = '', turns = [], aiLabel = null }) {
  const cut = (value, max) => oneLine(value, max);
  const context = buildContext({ summary, turns, aiLabel });
  if (aiFailed) {
    // AI tidak menghasilkan balasan sama sekali (mis. layanan model gangguan):
    // customer belum dibalas siapa pun.
    return [
      '*Perlu dibalas manual*',
      ...(context.length ? ['', ...context] : []),
      `Customer: ${describeCustomer({ chatId, name, phone })}`,
      `Bertanya: "${cut(customerText, 400)}"`,
      '',
      'Asisten sedang gangguan dan BELUM membalas customer ini. Mohon dibalas langsung.',
    ].join('\n');
  }
  const lines = [
    '*Perlu ditindaklanjuti*',
    ...(context.length ? ['', ...context] : []),
    `Customer: ${describeCustomer({ chatId, name, phone })}`,
    `Bertanya: "${cut(customerText, 400)}"`,
    `Asisten membalas: "${cut(aiText, 300)}"`,
    '',
    'Asisten sudah menjanjikan akan menyampaikan ini. Mohon dibalas langsung ke customer.',
  ];
  return lines.join('\n');
}

/**
 * Pembatas kirim per chat: satu pemberitahuan per jendela waktu, supaya
 * customer yang menagih berulang tidak membanjiri penerima.
 */
function createCooldown({ windowMs = 20 * 60_000, now = () => Date.now() } = {}) {
  const last = new Map();
  return {
    /** true kalau boleh kirim (dan langsung dicatat). */
    take(key) {
      const t = now();
      const prev = last.get(key);
      if (prev !== undefined && t - prev < windowMs) return false;
      last.set(key, t);
      if (last.size > 5000) {
        for (const [k, v] of last) if (t - v >= windowMs) last.delete(k);
      }
      return true;
    },
    /** Kirim gagal total: lepaskan supaya balasan berikutnya mencoba lagi. */
    release(key) { last.delete(key); },
  };
}

module.exports = { phoneInTexts, claimsForward, buildNotice, buildContext, redactSecrets, createCooldown, describeCustomer, digits };
