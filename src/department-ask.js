'use strict';

const sentenceSplit = require('./sentences');

/**
 * AI bertanya ke departemen: bila jawaban tidak ada di playbook/pengetahuan,
 * AI tidak boleh menebak. Ia memanggil alat `ask_department`, semua anggota
 * departemen diberi tahu, dan customer diberi kalimat tunggu yang jujur.
 */

const QUESTION_MAX = 600;

// Cadangan bila model lupa menulis kalimat tunggu setelah memanggil alat.
const HOLDING_FALLBACK = () =>
  'Baik kak, saya pastikan dulu ya supaya informasinya akurat. Mohon ditunggu sebentar, begitu sudah jelas langsung saya kabari kakak 🙏';

// Balasan ke customer HARUS memuat kabar tunggu. Model kadang lupa menulisnya
// setelah memanggil alat, dan customer yang ditinggal diam adalah kegagalan.
const WAITING = /\b(tunggu|menunggu|ditunggu|pastikan|memastikan|dipastikan|konfirmasi|konfirmasikan|kukonfirmasi|cek(?:kan)?|tanyakan|kabari|kabarin|kasih\s?kabar|hubungi)\b/i;
function mentionsWaiting(text) { return WAITING.test(String(text || '')); }

/**
 * Satu pesan tidak boleh berjanji "mohon ditunggu" sekaligus bertanya balik
 * ("mau 40KG atau 50KG?"): customer bingung harus menunggu atau menjawab.
 * Pertanyaan yang memang dibutuhkan sudah ada di pertanyaan departemen, jadi
 * kalimat tanya ke customer dibuang dan sisanya (fakta, kabar tunggu) dipertahankan.
 */
function dropQuestionsBesideHolding(text) {
  const parts = sentenceSplit.split(text);
  const kept = parts.filter((part) => !/\?\s*(?:\p{Extended_Pictographic}|\s)*$/u.test(part));
  return kept.length && kept.length !== parts.length && kept.some(mentionsWaiting) ? kept.join('\n') : String(text);
}

/**
 * Satu kabar tunggu per balasan. ESBEJE 18 Nov: "saya pastikan dulu ..." lalu "Mohon ditunggu
 * sebentar, begitu sudah jelas langsung saya kabari" di pesan yang sama. Yang pertama (biasanya
 * menyebut barangnya) dipertahankan.
 */
function keepOneHolding(text) {
  const parts = sentenceSplit.split(text);
  let seen = false;
  const kept = parts.filter((part) => {
    if (!mentionsWaiting(part)) return true;
    if (seen) return false;
    seen = true;
    return true;
  });
  return kept.length === parts.length ? String(text) : kept.join('\n');
}

/** Pastikan balasan setelah ask_department memuat kabar tunggu; bila tidak, tambahkan. */
function ensureHolding(text) {
  const clean = String(text || '').trim();
  if (clean && mentionsWaiting(clean)) return keepOneHolding(dropQuestionsBesideHolding(clean));
  const hold = HOLDING_FALLBACK();
  return clean ? `${clean}\n\n${hold}` : hold;
}

// Jadwal pengingat ke departemen: MENIT JAM BUKA sejak pertanyaan (reminder-schedule.js),
// bukan menit dinding. Yang ke-4 terakhir; setelah itu 'unresolved'.
const { REMINDER_WORK_MINUTES: REMINDER_MINUTES, FINAL_HOURS } = require('./reminder-schedule');

/** Dua pertanyaan dianggap sama bila kata bermaknanya cukup tumpang tindih (Jaccard >= 0,5). */
function sameQuestion(a, b, threshold = 0.5) {
  const words = (t) => new Set(String(t || '').toLowerCase().match(/[a-z0-9]{3,}/g) || []);
  const x = words(a); const y = words(b);
  if (!x.size || !y.size) return String(a || '').trim() === String(b || '').trim();
  let shared = 0;
  for (const w of x) if (y.has(w)) shared += 1;
  return shared / (x.size + y.size - shared) >= threshold;
}

// Kata pengisi yang ditulis model di hampir setiap pertanyaan ke departemen.
// Tanpa daftar ini, dua pertanyaan tentang barang berbeda tampak "sama" karena
// sama-sama memuat "customer menanyakan harga ... mohon konfirmasi".
const TOPIC_FILLER = new Set(`customer pelanggan pembeli menanyakan tanya tanyakan minta meminta mohon tolong
konfirmasi konfirmasikan pastikan dipastikan berapa harga harganya satuan per batang lembar unit pcs buah dus sak zak
kilo meter daftar dealpos katalog ditemukan ditemukannya dicari nama tersebut tidak belum sudah bisa apakah ada
yang dari dengan untuk atau dan juga jika kalau agar supaya dibuatkan rincian sebelumnya disebut kondisi masing
kedua ketiga ketiganya keduanya semua item barang produk merek merk ukuran tersedia ketersediaan stok ready
pesanan pesan memesan order lokasi kirim pengiriman alamat diketahui jumlah inci inch mohon jawab jawabannya
cukup jawab berikan tentang terkait soal sebutkan informasi info data punya datanya menebak sinyal balasan
memakai bahasa uang kirim mau ingin butuh perlu dibutuhkan untuknya beserta serta lain lainnya rekomendasi
direkomendasikan kegunaannya selain promo potongan diskon harganya total tetapi tapi jadi dikirim dikirimkan`.split(/\s+/));

// Kalimat baku yang ditempel penjaga "tidak yakin" (uncertainty-guard.js) ke
// setiap pertanyaannya; bukan bagian dari topik.
const GUARD_BOILERPLATE = [
  /\(sinyal:[^)]*\)/gi,
  /ai tidak punya datanya dan tidak mau menebak;?\s*mohon dipastikan jawabannya\.?/gi,
];

function topicTokens(text) {
  let clean = String(text || '').toLowerCase();
  for (const re of GUARD_BOILERPLATE) clean = clean.replace(re, ' ');
  const words = clean.match(/[a-z]{4,}/g) || [];
  return new Set(words.filter((w) => !TOPIC_FILLER.has(w)));
}

/**
 * Dua pertanyaan membahas barang/hal yang sama: setidaknya separuh kata
 * bermakna milik pertanyaan yang lebih pendek ada di pertanyaan lain.
 * Audit ESBEJE: "paralon 4\" dan 3/4\"", "paralon Rucika 4 inch dan 3/4 inch",
 * dan "paralon 4 inci dan 3/4 inci" dibuat sebagai tiga pertanyaan dalam 5
 * menit (Jaccard teks utuh hanya ~0,4). Gypsum lalu cat tetap dua pertanyaan.
 */
function sameTopic(a, b) {
  const x = topicTokens(a); const y = topicTokens(b);
  if (!x.size || !y.size) return false;
  let shared = 0;
  for (const w of x) if (y.has(w)) shared += 1;
  return shared >= 1 && shared / Math.min(x.size, y.size) >= 0.5;
}

/** Kode pendek pertanyaan (#ab12cd) untuk menjawab dari grup tanpa reply. */
function questionCode(id) { return String(id || '').replace(/-/g, '').slice(0, 6).toLowerCase(); }

/** Kode di teks jawaban grup, mis. "#ab12cd stok ada 40 sak". */
function codeInText(text) {
  const match = /#([0-9a-f]{6})\b/i.exec(String(text || ''));
  return match ? match[1].toLowerCase() : null;
}

/** Baris cara menjawab: dari grup (reply atau kode) atau dari Agnee. */
function answerHint({ code, group, dm = false }) {
  if (dm && !group) return `Balas pesan ini langsung dengan jawabannya. Kalau ada beberapa pertanyaan terbuka, tulis #${code} di jawabanmu. Bisa juga lewat Agnee (menu Pertanyaan AI).`;
  return group
    ? `Jawab dengan *reply* pesan ini di grup, atau tulis #${code} di jawabanmu. Bisa juga lewat Agnee (menu Pertanyaan AI).`
    : 'Mohon dijawab lewat Agnee (menu Pertanyaan AI).';
}

/** Cara menjawab di pengingat: satu kalimat, kodenya sudah ada di baris atas. */
function shortAnswerHint({ code, group, dm = false }) {
  if (dm && !group) return `Balas pesan ini dengan jawabannya (tulis #${code} bila ada beberapa pertanyaan terbuka).`;
  return group ? `Reply pesan ini di grup atau tulis #${code} di jawabanmu.` : 'Mohon dijawab lewat Agnee (menu Pertanyaan AI).';
}

/**
 * Pengingat sengaja ringkas: isi lengkap pertanyaan hanya ada di pesan
 * pertama. Di sini cukup siapa customernya, kode #xxxxxx, dan satu baris
 * cuplikan supaya pembaca tahu pertanyaan yang mana.
 */
function buildReminderNotice({ department, question, customerLabel, reminderCount, final, code = null, group = false, dm = false, brief = null }) {
  const cut = (v, n) => { const t = String(v || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
  return [
    final ? `*Pengingat terakhir — tim ${department}*` : `*Pengingat ${reminderCount}/${REMINDER_MINUTES.length} — tim ${department}*`,
    `${customerLabel}${code ? ` · #${code}` : ''}`,
    brief?.putuskan ? `Putuskan: ${cut(brief.putuskan, 140)}${brief.diketahui ? ` (${cut(brief.diketahui, 80)})` : ''}` : `"${cut(question, 110)}"`,
    final
      ? `Belum ada yang menjawab selama ${FINAL_HOURS} jam buka. Customer ditandai belum terjawab. ${shortAnswerHint({ code, group, dm })}`
      : `Customer masih menunggu. ${shortAnswerHint({ code, group, dm })}`,
  ].join('\n');
}

function guide(departments) {
  const list = departments.map((d) => `- ${d.name}${d.description ? `: ${d.description}` : ''}`).join('\n');
  return `## BERTANYA KE DEPARTEMEN INTERNAL (alat ask_department)
Kalau customer menanyakan sesuatu yang jawabannya TIDAK ada di playbook, FAQ, atau pengetahuan di atas, JANGAN menebak, mengarang angka, stok, harga, jadwal, atau kebijakan. Panggil alat ask_department ke departemen yang paling berwenang, lalu beri tahu customer bahwa kamu sedang mengonfirmasi.

Departemen yang tersedia:
${list}

Aturan:
- Pilih SATU departemen yang paling relevan. Tulis pertanyaan yang singkat, lengkap, dan bisa dijawab tanpa membaca chat (sebut produk/hal yang dimaksud). Jangan menyertakan nomor telepon atau data pribadi customer.
- SATU pertanyaan = SATU keputusan, maksimal 2 kalimat, jawabannya cukup "ya/tidak" atau satu angka. DILARANG menumpuk beberapa pertanyaan bernomor (1)(2)(3) dalam satu panggilan. Kalau customer menanyakan banyak hal, tanyakan dulu yang paling menentukan (biasanya diskon/kebijakan harga), dan lanjutkan hal lain setelah jawabannya masuk.
- Cek data sendiri DULU, jangan tanyakan yang bisa dijawab alat: stok dan harga lewat cek_harga/katalog, ongkir lewat cek_ongkir, alamat/jam buka/toko lewat data Lokasi, promo lewat aturan Promo. Tanya departemen hanya untuk keputusan yang memang hanya manusia yang boleh memutuskan (diskon di luar aturan, termin DP/tempo, faktur pajak, pengecualian).
- Sertakan juga fakta yang sudah disebut STAF di chat (harga, stok, kondisi barang, merek) apa adanya, jangan hanya "tidak ada di katalog", supaya tim melihat gambaran yang benar. Jangan menyebut fakta yang tidak ada di chat atau data.
- Tulis angka dan fakta yang sudah kamu cek di pertanyaan (mis. "Semen PCC 50kg 20 zak @Rp57.500 — boleh diskon? berapa?") supaya tim tinggal menjawab dari HP.
- Setelah alat dipanggil, balas customer dengan 1–2 kalimat sesuai persona: katakan kamu memastikan dulu supaya informasinya akurat, minta ditunggu sebentar, dan kamu akan kabari begitu sudah jelas. Contoh nada: "Baik kak, saya pastikan dulu ya supaya informasinya akurat. Mohon ditunggu sebentar, begitu sudah jelas langsung saya kabari 🙏".
- JANGAN menyebut proses internal ke customer: tanpa kata "tim", "internal", "departemen", "bagian", "supplier", "pabrik", nama divisi, atau "saya tanyakan ke…". Customer cukup tahu kamu sedang memastikan. Jangan menyebut kata "AI", "alat", atau "sistem", dan jangan menjanjikan jam atau durasi tertentu.
- Jangan bertanya ke departemen untuk hal yang sudah ada jawabannya di pengetahuan, dan jangan memanggil alat dua kali untuk pertanyaan yang sama.
- Setelah alat dipanggil, jangan memberi jawaban tebakan sambil menunggu.`;
}

/**
 * Panduan alat untuk mode operasi antar-departemen. Penerimanya orang dalam,
 * jadi larangan menyebut "tim/departemen" di panduan customer tidak berlaku;
 * yang tetap berlaku: jangan menebak, jangan berbohong, jangan bocorkan data.
 */
function guideOps(departments) {
  const list = departments.map((d) => `- ${d.name}${d.description ? `: ${d.description}` : ''}`).join('\n');
  return `## BERTANYA KE DEPARTEMEN (alat ask_department)
Kalau pengirim menanyakan sesuatu yang jawabannya TIDAK ada di playbook atau pengetahuan di atas, JANGAN menebak. Panggil ask_department ke departemen yang paling berwenang.

Departemen yang tersedia:
${list}

Aturan:
- Pilih SATU departemen yang paling relevan. Tulis pertanyaan yang singkat dan lengkap (hal/barang yang dimaksud, jumlah atau ukuran, kapan dibutuhkan) sehingga bisa dijawab tanpa membaca chat.
- Setelah alat dipanggil, katakan kepada pengirim bahwa pertanyaannya sudah diteruskan ke departemen terkait dan kamu akan mengabari begitu ada jawaban. Jangan menjanjikan jam atau durasi.
- Jangan bertanya untuk hal yang sudah ada jawabannya, dan jangan memanggil alat dua kali untuk pertanyaan yang sama.
- Jangan menebak sambil menunggu, dan jangan mengaku sudah mengecek sesuatu yang belum.`;
}

function guideThirdPartiesOps(parties) {
  const list = parties.map((p) => `- ${p.name} [${p.tags.join(', ')}]${p.notes ? `: ${p.notes}` : ''}`).join('\n');
  return `## BERTANYA KE PIHAK LUAR (alat ask_third_party)
Untuk hal yang hanya diketahui pihak luar (stok bahan, kapasitas, jadwal kirim dari supplier) dan tidak ada di pengetahuan. Hal internal ditanyakan ke departemen, bukan ke pihak luar.

Pihak luar yang tersedia (tag di dalam kurung):
${list}

Aturan:
- Pilih pihak yang tag dan catatannya paling cocok. Tulis pertanyaan singkat dan teknis.
- JANGAN menyebut nama, nomor, atau data customer, dan jangan membuka harga jual atau margin kita.
- Setelah alat dipanggil, katakan kepada pengirim bahwa pertanyaannya sudah diteruskan dan akan dikabari. Jangan menebak sambil menunggu.`;
}

function guideThirdParties(parties) {
  const list = parties.map((p) => `- ${p.name} [${p.tags.join(', ')}]${p.notes ? `: ${p.notes}` : ''}`).join('\n');
  return `## BERTANYA KE PIHAK KETIGA (alat ask_third_party)
Untuk hal yang hanya diketahui pihak LUAR perusahaan (stok atau harga bahan dari supplier, kapasitas pabrik, dsb.) dan tidak ada di pengetahuan, kamu boleh bertanya ke pihak ketiga yang tersedia lewat WhatsApp. Departemen internal diutamakan untuk hal internal; pihak ketiga untuk hal yang jelas ada di luar.

Pihak ketiga yang tersedia (tag di dalam kurung):
${list}

Aturan:
- Pilih pihak yang tag dan catatannya paling cocok. Tulis pertanyaan singkat dan teknis (bahan, ukuran, jumlah). JANGAN menyebut nama, nomor, atau data pribadi customer, dan jangan membuka harga jual atau margin kita.
- Setelah alat dipanggil, beri tahu customer bahwa kamu sedang memastikan dulu dan akan mengabari. JANGAN menyebut pihak ketiga, supplier, atau pabrik itu ke customer.
- Jangan memberi jawaban tebakan sambil menunggu.
- Jangan berbohong: jangan mengaku sudah mengecek sesuatu yang belum kamu cek, dan jangan mengarang alasan penundaan. Cukup katakan kamu sedang memastikan.`;
}

function toolSpecThirdParty({ parties, run }) {
  return {
    name: 'ask_third_party',
    description: 'Tanya ke pihak ketiga (supplier/pabrik) lewat WhatsApp saat jawaban untuk customer hanya diketahui pihak luar. Balasan ditinjau staf dulu sebelum diteruskan; balas customer dengan kalimat tunggu.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['party', 'question'],
      properties: {
        party: { type: 'string', enum: parties.map((p) => p.name), description: 'Nama pihak ketiga yang paling cocok dengan tag-nya.' },
        question: { type: 'string', maxLength: QUESTION_MAX, description: 'Pertanyaan singkat tanpa data customer.' },
      },
    },
    run,
  };
}

/** Pesan WhatsApp ke pihak ketiga. Tidak memuat data customer. */
function buildThirdPartyMessage({ companyName, partyName, question }) {
  return `Halo ${partyName}, kami dari ${companyName || 'tim kami'}. Mau menanyakan: ${String(question).replace(/\s+/g, ' ').trim()}\n\nMohon dibalas di chat ini ya. Terima kasih 🙏`;
}

function toolSpec({ departments, run }) {
  const names = departments.map((d) => d.name);
  return {
    name: 'ask_department',
    description: 'Tanya ke departemen internal (semua anggotanya diberi tahu) saat jawaban untuk customer tidak ada di pengetahuan dan tidak bisa dicek lewat alat lain. SATU keputusan per pertanyaan, maksimal 2 kalimat, tanpa daftar bernomor. Jawaban datang belakangan; balas customer dengan kalimat tunggu.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['department', 'question'],
      properties: {
        department: { type: 'string', enum: names, description: 'Nama departemen yang paling berwenang.' },
        question: { type: 'string', maxLength: QUESTION_MAX, description: 'Satu keputusan, maksimal 2 kalimat, bisa dijawab ya/tidak atau satu angka; sebut produk, jumlah, dan harga yang sudah dicek.' },
      },
    },
    run,
  };
}

const CANCEL_RE = /\b(?:ga|gak|nggak|ngga|enggak|tidak|tak|ndak)\s+jadi\b|\bbatal(?:kan|nya)?\b|\bdibatalkan\b|\bcancel(?:ed|led)?\b/i;
const CLOSE_RE = /^(?:batal|dibatalkan|cancel|tutup|selesai)[.!\s]*$/i;
const QUESTION_RE = /\?\s*$/;

/**
 * Isi balasan staf di grup, setelah kode #xxxxxx dibuang:
 *  close    perintah menutup ("batal", "tutup"): pertanyaan ditutup tanpa diteruskan
 *  cancel   kabar pesanan batal dalam kalimat ("ini kan ga jadi yah"): bukan jawaban
 *  question pertanyaan balik / komentar berakhir tanda tanya: bukan jawaban
 *  answer   selain itu
 * Kalimat panjang yang kebetulan memuat "batal" tetap dianggap jawaban.
 */
const COMPLAINT_RE = /\b(?:ud[ah]*h?|sudah|dah)\s+(?:di)?jawab\b|\b(?:nanya|tanya)\s+lagi\b|\bkok\s+(?:nanya|tanya)\b/i;

function classifyGroupReply(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (CLOSE_RE.test(t)) return 'close';
  if (t.length <= 120 && COMPLAINT_RE.test(t)) return 'complaint';
  if (t.length <= 60 && CANCEL_RE.test(t)) return 'cancel';
  if (t.length <= 60 && QUESTION_RE.test(t)) return 'question';
  return 'answer';
}

/** Balasan bot di grup untuk pesan yang bukan jawaban. Pertanyaan tetap terbuka. */
function nonAnswerNotice(kind, code) {
  const tag = code ? ` #${code}` : '';
  if (kind === 'complaint') {
    return 'Maaf kak, itu pertanyaan kembar dari asisten. Pesan ini dicatat sebagai keluhan, bukan jawaban, dan tidak dikirim ke customer.';
  }
  if (kind === 'cancel') {
    return `Dicatat, tetapi pesan itu belum dianggap jawaban, jadi pertanyaan masih terbuka dan pengingat tetap jalan. Kalau pesanan memang dibatalkan, balas pesan pertanyaan dengan kata "batal" (atau tulis${tag} batal): pertanyaan ditutup dan tidak ada yang dikirim ke customer. Kalau ada jawaban untuk customer, balas dengan jawabannya.`;
  }
  return `Pesan itu berupa pertanyaan, bukan jawaban, jadi pertanyaan masih terbuka. Mohon balas pesan pertanyaan dengan jawabannya (atau "batal" bila tidak jadi).`;
}

/** Kabar jujur ke customer saat pertanyaan 12 jam tak terjawab. Tanpa menyebut proses internal. */
function unresolvedCustomerNotice() {
  return 'Mohon maaf kak, informasi ini belum bisa kami pastikan sampai sekarang. Kami masih menindaklanjutinya dan akan mengabari kakak begitu sudah jelas ya 🙏';
}

/** Daftar pertanyaan terbuka untuk anggota yang membalas DM tanpa kode. */
function ambiguousDmNotice(items) {
  const cut = (v, n) => { const t = String(v || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
  const list = items.slice(0, 5).map((q) => `#${questionCode(q.id)} — ${cut(q.question, 80)}`).join('\n');
  return `Ada ${items.length} pertanyaan yang masih terbuka, jadi jawabanmu belum bisa dicocokkan. Tulis kodenya di jawabanmu, mis. "#${questionCode(items[0].id)} jawaban":\n${list}`;
}

const COMPOUND_MAX = 400;

/**
 * Pertanyaan majemuk (3+ butir bernomor atau terlalu panjang) tidak bisa
 * dijawab dari HP dan membuat jawaban setengah-setengah. Mengembalikan pesan
 * penolakan untuk model, atau null bila pertanyaan layak.
 */
function compoundProblem(question) {
  const text = String(question || '');
  const numbered = (text.match(/(?:^|[\s;:])\(?\d{1,2}[).]\s*\S/g) || []).length;
  if (numbered >= 3 || text.length > COMPOUND_MAX) {
    return 'Pertanyaan terlalu majemuk atau panjang. Tanyakan SATU keputusan saja (maksimal 2 kalimat, tanpa daftar bernomor), yang paling menentukan; hal yang bisa dicek lewat alat (stok, harga, ongkir, Lokasi, Promo) cek sendiri dulu. Lanjutkan hal lain setelah jawabannya masuk.';
  }
  return null;
}

/** Pesan WhatsApp ke anggota departemen. */
function buildQuestionNotice({ department, question, customerLabel, askerLabel = null, code = null, group = false, dm = false, brief = null, checked = null, stageText = null, suggest = null }) {
  const cut = (v, n) => { const t = String(v || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
  const tail = `${answerHint({ code, group, dm })} Jawaban pertama yang masuk akan diteruskan ke ${askerLabel ? 'penanya' : 'customer'}.`;
  // Ringkasan percakapan (department-brief.js): bisa diputuskan dari HP tanpa membuka chat.
  if (brief?.putuskan) {
    return [
      `*Pertanyaan dari asisten untuk tim ${department}*`,
      askerLabel ? `Penanya: ${askerLabel}` : `Customer: ${customerLabel}`,
      brief.awal ? `Awal chat: "${brief.awal}"` : null,
      brief.ringkasan ? `Ringkasan: ${brief.ringkasan}` : null,
      brief.pemicu ? `Pesan terakhir: "${brief.pemicu}"` : null,
      stageText ? `Tahap (asumsi Agnes): ${stageText}` : null,
      brief.diketahui ? `Sudah diketahui: ${brief.diketahui}` : null,
      checked ? `Sudah dicek: ${checked}` : null,
      `*Mohon diputuskan:* ${brief.putuskan}`,
      suggest ? `Usul barang berikutnya: ${suggest} (balas 'ganti ...' atau 'tahap N' kalau keliru)` : null,
      '',
      tail,
    ].filter((x) => x !== null).join('\n');
  }
  return [
    `*Pertanyaan dari asisten untuk tim ${department}*`,
    askerLabel ? `Penanya: ${askerLabel}` : `Customer: ${customerLabel}`,
    `Pertanyaan: "${cut(question, 650)}"`,
    checked ? `Sudah dicek: ${checked}` : null,
    '',
    tail,
  ].filter((x) => x !== null).join('\n');
}

/** Pesan WhatsApp ke anggota departemen yang di-mention di komentar samping chat. */
/**
 * Detail susulan customer untuk pertanyaan yang masih terbuka. Kode sama dengan pertanyaan aslinya,
 * jadi reply ke pesan ini atau #kode menjawab pertanyaan yang sama.
 */
function buildFollowupNotice({ department, customerLabel, addition, code, group = false, dm = false }) {
  const cut = String(addition || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  return [
    `*Tambahan dari customer untuk pertanyaan ${department} #${code}*`,
    `Customer: ${customerLabel}`,
    `Tambahan: ${cut}`,
    '',
    'Pertanyaannya masih terbuka; mohon dijawab sekalian.',
    answerHint({ code, group, dm }),
  ].join('\n');
}

function buildMentionNotice({ department, authorName, customerLabel, body }) {
  const cut = (v, n) => { const t = String(v || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
  return [
    `*${authorName || 'Rekan tim'} menyebut tim ${department} di catatan chat*`,
    `Customer: ${customerLabel}`,
    `Catatan: "${cut(body, 500)}"`,
    '',
    'Buka Agnee untuk membaca dan membalas di catatan. Pesan ini tidak dikirim ke customer.',
  ].join('\n');
}

const UNSURE_TOKEN = '[BELUM_PASTI]';

/** Kata yang membuka proses internal. Dipakai sebagai pagar setelah model menulis. */
const INTERNAL_LEAK = /\b(internal|departemen|divisi|supplier|vendor|pemasok|tim\s+(?:product|produk|procurement|management|manajemen|kami\s+di\s+dalam)|saya\s+(?:tanyakan|tanya)\s+(?:ke|kepada)|sudah\s+(?:kami\s+)?(?:bahas|tanyakan)|dibahas)\b/i;

function leaksInternal(text) { return INTERNAL_LEAK.test(String(text || '')); }

const RELAY_RULES = `Aturan keras:
- Pakai HANYA isi jawaban yang diberikan. Jangan menambah fakta, angka, janji, atau kepastian yang tidak ada di sana.
- Angka harga ditulis PERSIS seperti di hasil. JANGAN menjumlahkan, mengalikan, atau menghitung total sendiri; kalau customer perlu total, sebut harga satuannya saja.
- Jangan menjanjikan langkah berikutnya yang tidak ada di hasil (memproses pesanan, menghitung ongkir, mengirim barang, menghubungi lagi).
- Jangan menanyakan lagi hal yang sudah dijawab customer di riwayat percakapan.
- Kalau jawabannya belum pasti (mengandung "kurang tahu", "belum tahu", "mungkin", "sepertinya", "nanti dicek", atau tidak menjawab pertanyaan), JANGAN menyampaikannya sebagai fakta. Keluarkan HANYA tulisan ${UNSURE_TOKEN} dan tidak ada yang lain.
- Kalau hasilnya berupa instruksi untuk staf, bukan informasi untuk customer, keluarkan HANYA tulisan ${UNSURE_TOKEN}.
- Jangan menceritakan apa yang terjadi di dalam: tanpa kata "tim", "internal", "departemen", "divisi", "bagian", "supplier", "pabrik", "vendor", tanpa nama orang atau divisi, tanpa "sudah kami tanyakan/bahas". Sampaikan hasilnya saja. Menahan detail proses itu boleh; memalsukannya tidak.
- JANGAN berbohong: jangan mengaku melakukan hal yang tidak kamu lakukan (mis. "sudah saya cek langsung ke gudang"), jangan mengarang sumber, angka, atau kepastian. Hanya katakan apa yang memang ada di hasil di atas.
- Nada santun, hangat, dan rendah hati. Tidak menggurui, tidak sombong, tidak menyalahkan, tidak membesar-besarkan, tidak berlebihan memohon maaf. Singkat (1–3 kalimat), sesuai persona.
- Hasil di atas menjawab hal yang kamu pastikan itu, walau customer sudah menulis hal lain sesudahnya. Sampaikan hasilnya SEKARANG dan sebut barangnya. JANGAN menulis bahwa kamu akan memastikan, mengecek, menanyakan, atau meneruskan lagi.
- Keluarkan HANYA pesannya.`;

function historyBlock(history = []) {
  const lines = (Array.isArray(history) ? history : [])
    .filter((m) => m && String(m.content || m.body || '').trim())
    .slice(-8)
    .map((m) => {
      const who = (m.role ? m.role === 'assistant' : m.fromMe) ? 'Kamu' : 'Customer';
      const body = String(m.content || m.body).replace(/\s+/g, ' ').trim();
      return `${who}: ${body.length > 300 ? `${body.slice(0, 299)}…` : body}`;
    });
  return lines.length ? `Riwayat percakapan terakhir (lama ke baru):\n${lines.join('\n')}\n\n` : '';
}

/** Perintah ke model untuk menyusun balasan ke customer dari jawaban yang sudah ditinjau. */
function relayPrompt({ customerText, question, answer, history = [], strict = false, numbersStrict = false, promiseStrict = false, stageNote = '' }) {
  const notes = [];
  if (promiseStrict) notes.push('PERHATIAN: percobaan sebelumnya menjanjikan akan memastikan lagi padahal hasilnya sudah ada. Tulis hasilnya saja, tanpa janji mengecek atau menanyakan.');
  if (stageNote) notes.push(stageNote);
  if (strict) notes.push('PERHATIAN: percobaan sebelumnya menyebut proses internal. Ulangi tanpa menyebut siapa pun atau proses apa pun, hanya hasilnya.');
  if (numbersStrict) notes.push('PERHATIAN: percobaan sebelumnya memuat angka yang tidak ada di hasil. Tulis hanya angka yang tertulis persis di hasil, tanpa total atau hitungan.');
  return `${historyBlock(history)}Customer sebelumnya menulis: "${customerText}"\nKamu memastikan hal ini: "${question}"\nHasil yang sudah dipastikan: "${answer}"\n\nTulis balasan ke customer berdasarkan hasil itu.\n\n${RELAY_RULES}${notes.length ? `\n\n${notes.join('\n')}` : ''}`;
}

/**
 * Jawaban staf yang tidak boleh diteruskan ke customer dalam bentuk apa pun:
 *  stop_ai   perintah agar chat ini tidak dijawab ("jangan dijawab", "abaikan")
 *  mention   menyebut orang lain di grup (@628…): ditujukan ke rekan, bukan customer
 * Audit ESBEJE 9 Nov: "kalo dapet message dari nomer ini jangan dijawab"
 * diteruskan apa adanya ke bot tagihan Telkomsel.
 */
const STOP_AI_RE = /\b(?:jangan|ga\s*usah|gak\s*usah|nggak\s*usah|ngga\s*usah|tidak\s+usah|gausah|gk\s*usah|ndak\s*usah)\s+(?:di)?(?:jawab|balas|bales|respon|respons|ladeni|layani|tanggapi)\b|^\s*(?:abaikan|cuekin|skip|blokir|block)\b|\b(?:spam|penipuan|nomor\s+tagihan|bukan\s+customer|bukan\s+pelanggan)\b/i;
const MENTION_RE = /@\d{6,}/;

function answerProblem(answer) {
  const t = String(answer || '').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  if (STOP_AI_RE.test(t)) return 'stop_ai';
  if (MENTION_RE.test(t)) return 'mention';
  return null;
}

/**
 * Angka rupiah dalam teks, dinormalkan ke bilangan bulat: "Rp 1.508.500",
 * "193.500", "193500", "193rb", "193,5 rb", "1,5jt". Angka kecil (< 1.000)
 * tanpa satuan diabaikan: itu jumlah barang, ukuran, atau jam.
 */
function moneyAmounts(text) {
  const out = new Set();
  const src = String(text || '');
  const re = /(rp\.?\s*)?(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(rb|ribu|k|jt|juta)?\b/gi;
  let m;
  while ((m = re.exec(src))) {
    const [, rp, numRaw, unitRaw] = m;
    const unit = String(unitRaw || '').toLowerCase();
    let value;
    if (/^\d{1,3}(?:[.,]\d{3})+$/.test(numRaw)) value = Number(numRaw.replace(/[.,]/g, ''));
    else value = Number(numRaw.replace(',', '.'));
    if (!Number.isFinite(value)) continue;
    if (unit === 'rb' || unit === 'ribu' || unit === 'k') value *= 1000;
    else if (unit === 'jt' || unit === 'juta') value *= 1000000;
    value = Math.round(value);
    if (!rp && !unit && value < 1000) continue;
    if (value < 100) continue;
    out.add(value);
  }
  return out;
}

/** Angka rupiah di balasan yang tidak ada di jawaban staf (mis. total hasil hitungan model). */
function foreignAmounts(text, answer) {
  const allowed = moneyAmounts(answer);
  return [...moneyAmounts(text)].filter((v) => !allowed.has(v));
}

const RELAY_PROMISE = /\b(?:saya|kami|aku)\s+(?:akan\s+|coba\s+)?(?:pastikan|cek(?:kan)?|periksa|tanyakan|konfirmasi(?:kan)?|teruskan)\b|\b(?:akan|masih)\s+(?:saya|kami)\s+(?:pastikan|cek|tanyakan|konfirmasi(?:kan)?)\b|\b(?:mohon|harap)\s+(?:ditunggu|menunggu|tunggu)\b|\bnanti\s+(?:saya|kami|aku)\s+(?:kabari|kabarkan|info(?:kan)?)\b/i;

/** Bacaan model: pasti / belum pasti / bocor / janji lagi / angka asing. */
function judgeRelay(text, answer = null) {
  const clean = String(text || '').trim();
  if (!clean) return { kind: 'empty' };
  if (clean.includes(UNSURE_TOKEN)) return { kind: 'unsure' };
  if (leaksInternal(clean)) return { kind: 'leak' };
  // Relay yang berjanji memastikan lagi bukan jawaban (ESBEJE 16 Nov: "Ada yang varian merah" diteruskan
  // sebagai "diameternya akan saya pastikan dulu"). Kalimat janjinya dibuang; sisanya dinilai ulang.
  const parts = sentenceSplit.split(clean);
  const kept = parts.filter((part) => !RELAY_PROMISE.test(part));
  if (kept.length !== parts.length) return { kind: 'promise', stripped: kept.join('\n') };
  if (answer != null) {
    const foreign = foreignAmounts(clean, answer);
    if (foreign.length) return { kind: 'numbers', foreign };
  }
  return { kind: 'ok', text: clean };
}

module.exports = {
  sameTopic, topicTokens, answerProblem, moneyAmounts, foreignAmounts, historyBlock,
  sameQuestion, unresolvedCustomerNotice, ambiguousDmNotice,
  classifyGroupReply, nonAnswerNotice, compoundProblem, questionCode, codeInText, buildMentionNotice, buildFollowupNotice, guideOps, guideThirdPartiesOps, judgeRelay, leaksInternal, UNSURE_TOKEN, guideThirdParties, toolSpecThirdParty, buildThirdPartyMessage, mentionsWaiting, ensureHolding, keepOneHolding, buildReminderNotice, REMINDER_MINUTES, guide, toolSpec, buildQuestionNotice, relayPrompt, HOLDING_FALLBACK, QUESTION_MAX };
