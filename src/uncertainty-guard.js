'use strict';

const sentenceSplit = require('./sentences');

/**
 * "Kalau tidak yakin, jangan menebak."
 *
 * Penjaga harga dan rekening (price-guard, account-guard) membuang ANGKA yang
 * dikarang. Yang belum tertutup: kalimat yang bukan angka tapi sama
 * berbahayanya — "stok ready", "transfer sudah masuk", "sampai besok",
 * "diskon 10%" — dan balasan yang mengambang ("sepertinya sekitar segitu")
 * atau alat yang gagal lalu model menutupinya dengan tebakan.
 *
 * Keputusan "yakin atau tidak" TIDAK diminta dari model (ia menilai dirinya
 * terlalu percaya diri). Ia dibaca dari sinyal yang bisa diperiksa kode:
 *   - harga/rekening yang dikarang (sumber sama dengan penjaga harga),
 *   - klaim stok, pembayaran, waktu kirim, diskon yang tak ada di prompt atau
 *     hasil alat giliran itu,
 *   - customer mengaku sudah transfer tetapi tak ada bukti yang diperiksa,
 *   - alat cek_harga/cek_ongkir/cek_alamat tidak menemukan apa-apa,
 *   - model sendiri berhedging di kalimat tentang uang/stok/kirim.
 *
 * Modul ini murni (tanpa I/O): menilai, memilih tindakan, menyusun kalimat.
 * Menjalankan tindakannya (bertanya ke departemen, menyerahkan chat) urusan
 * server.js, supaya balasan sungguhan dan simulator memakai penilaian yang
 * sama persis.
 */

const { findInventedPrices } = require('./price-guard');
const { findInventedAccounts } = require('./account-guard');

const MODES = ['off', 'on', 'handoff'];

/** Topik berisiko -> label untuk supervisor (bukan untuk customer). */
const TOPIC_LABELS = {
  harga: 'Harga/produk',
  stok: 'Stok',
  ongkir: 'Ongkir/alamat',
  transfer: 'Transfer/pembayaran',
  waktu_kirim: 'Janji waktu kirim',
  diskon: 'Diskon/promo',
  order: 'Pesanan',
  kebijakan: 'Kebijakan/janji',
};

const REASON_LABELS = {
  invented_price: 'Menyebut harga yang tak ada sumbernya',
  invented_account: 'Menyebut nomor rekening/telepon yang tak ada sumbernya',
  stock_claim: 'Menjanjikan stok tanpa data stok',
  payment_claim: 'Menyatakan pembayaran sudah masuk tanpa konfirmasi',
  transfer_claim_unverified: 'Customer mengaku sudah transfer, belum ada bukti yang diperiksa',
  delivery_promise: 'Menjanjikan waktu kirim yang tak ada sumbernya',
  discount_claim: 'Menyebut diskon/promo yang tak ada di pengetahuan',
  tool_no_result: 'Alat pencarian tidak menemukan hasil',
  hedge: 'Balasan memakai bahasa menebak tentang uang/stok/kirim',
  proof_not_attached: 'Customer bilang sudah melampirkan bukti, tetapi tidak ada berkas di pesannya',
  order_claim: 'Menyatakan pesanan sudah diproses padahal tak ada pesanan yang dibuat',
  empty_promise: 'Berjanji mengecek tanpa bertanya ke siapa pun',
  policy_claim: 'Menjanjikan garansi/retur/jaminan yang tak ada di pengetahuan',
};

// ── Topik dari pesan customer ───────────────────────────────────────────────

const CUSTOMER_TOPICS = [
  ['ongkir', /\b(ongkir|ongkos\s+kirim|biaya\s+(?:kirim|pengiriman|antar)|kirim\s+ke|dikirim\s+ke|lalamove|shipping|delivery\s+fee)\b/i],
  ['transfer', /\b(transfer|tf|bayar|pembayaran|bukti\s+(?:transfer|bayar)|rekening|lunas|dp|payment|paid)\b/i],
  ['stok', /\b(stok|stock|ready|tersedia|masih\s+ada|ada\s+(?:tidak|gak|ga|nggak)|kosong|available)\b/i],
  ['waktu_kirim', /\b(kapan\s+(?:sampai|tiba|dikirim|datang)|berapa\s+lama|estimasi|sampai\s+(?:kapan|besok|hari\s+ini)|how\s+long|arrive)\b/i],
  ['diskon', /\b(diskon|potongan|promo|nego|bonus|discount)\b/i],
  ['harga', /\b(harga|berapa|price|how\s+much)\b|\bRp\b/i],
  ['order', /\b(pesan|order|beli|checkout|invoice|proforma|po)\b/i],
];

function detectTopics(text) {
  const value = String(text || '');
  return CUSTOMER_TOPICS.filter(([, pattern]) => pattern.test(value)).map(([topic]) => topic);
}

const TRANSFER_CLAIM = /\b(?:sudah|udah|telah|barusan|baru\s+saja|tadi)\s+(?:di\s*)?(?:transfer|tf|bayar|lunas|kirim\s+(?:uang|dana|bukti))|\b(?:transfer|tf|pembayaran)(?:nya|an)?\s+(?:sudah|udah)\b|\bsudah\s+(?:saya|aku|kami)\s+(?:transfer|bayar)|\bi(?:'ve|\s+have)\s+(?:paid|transferred)\b/i;

/** Customer mengaku sudah membayar. */
function claimsTransfer(text) { return TRANSFER_CLAIM.test(String(text || '')); }

const PROOF_MARKER = /\[Pemeriksaan bukti transfer/i;
/** Pesan customer memuat berkas (foto/file/hasil pemeriksaan bukti). */
const ATTACHMENT_MARKER = /\[(?:Customer mengirim|Pemeriksaan bukti)/i;
const SAYS_PROOF_ATTACHED = /\b(?:ini|nih|berikut|terlampir|sudah\s+(?:saya\s+)?(?:kirim|lampir)\w*)\s+(?:ya\s+)?(?:bukti|struk|screenshot)\w*|\bbukti(?:nya|\s+transfer(?:nya)?)\s+(?:ini|nih|ya|terlampir|di\s+atas)\b/i;
/** Balasan benar-benar MEMINTA/menyebut pengiriman bukti, bukan sekadar menyebut kata "bukti". */
const ASKS_PROOF = /\b(?:kirim(?:kan|lah|ulang)?|lampirkan|unggah|upload|share|sertakan|minta|boleh|mohon|silakan|foto(?:kan)?)\b[^.!?\n]{0,50}\b(?:bukti|struk|screenshot|tangkapan)\b|\b(?:bukti|struk|screenshot)\w*[^.!?\n]{0,30}\b(?:dikirim|difoto|dikirimkan|kirim(?:kan)?)\b/i;
/** Klaim pesanan selesai diproses/dikonfirmasi (lampau), bukan janji ("saya proses ya"). */
const ORDER_DONE = /\b(?:sudah|telah)\s+(?:saya\s+|kami\s+)?(?:proses|diproses|dikonfirmasi|tercatat|dicatat|saya\s+catat|dibuatkan|diteruskan\s+ke\s+gudang|disiapkan)\b|\bpesanan\b[^.!?\n]{0,40}\b(?:sudah|telah)\s+(?:diproses|dikonfirmasi|tercatat|dibuat)\b/i;
/** Kalimat tentang akun (akun broker, akun trading, account), bukan pesanan. */
// Akun dan rebate/komisi yang "sudah tercatat" bukan pesanan (16 Des 2026: "rebate yang sudah tercatat di menu Rebate").
const ACCOUNT_STATUS_SENTENCE = /\b(?:akun|account|rebate|komisi|commission|cashback)\b/i;
const ORDER_WORD = /\b(?:pesanan|order|orderan|barang|pembelian|invoice|nota)\b/i;
/** Menunda tanpa isi; sama maksudnya dengan EMPTY_DELAY_PATTERNS di reply-style. */
const EMPTY_PROMISE = /\b(?:saya|aku|kami)\s+(?:(?:sedang|lagi)\s+)?(?:pastikan|cek|periksa|konfirmasi(?:kan)?|tanyakan)\b[^.!?\n]{0,40}?\b(?:dulu|terlebih\s+dahulu)\b|\b(?:sedang|lagi)\s+(?:saya\s+|kami\s+)?(?:pastikan|cek|periksa|konfirmasi(?:kan)?|tanyakan)\b|\b(?:mohon|harap|silakan)\s+(?:ditunggu|menunggu|tunggu)\b|\bnanti\s+(?:saya|aku|kami)\s+(?:info(?:kan)?|kabari|kabarkan|kasih\s+tahu|hubungi)\b/i;

/** Mengaku meneruskan/menanyakan ke orang dalam ("saya teruskan ke tim", "sudah saya tanyakan ke admin"). */
const FORWARD_CLAIM = /\b(?:saya|kami|aku)\s+(?:akan\s+)?(?:teruskan|sampaikan|tanyakan|konfirmasikan|eskalasikan)\b[^.!?\n]{0,80}?\b(?:ke|kepada)\s+(?:tim|bagian|atasan|admin|management|manajemen|gudang|finance|kasir|pusat|supervisor|owner)\b|\b(?:sudah|telah)\s+(?:saya|kami)\s+(?:teruskan|sampaikan|tanyakan)\s+(?:ke|kepada)\b/i;

/** Customer menyinggung kebijakan toko (garansi, retur, tukar, refund). */
const POLICY_TALK = /\b(?:garansi|bergaransi|warranty|retur|return(?:\s+policy)?|refund|tukar(?:\s+barang)?|uang\s+kembali|pengembalian(?:\s+(?:dana|barang))?)\b/i;
function detectPolicyTopic(text) { return POLICY_TALK.test(String(text || '')); }

/**
 * Klaim kebijakan di balasan: [jenis, regex klaim, regex yang harus ada di sumber].
 * Jenis 'pasti' dan 'jamin' hanya sah bila frasa persisnya ada di sumber.
 */
const POLICY_CLAIMS = [
  ['garansi', /\b(?:bergaransi|garansi|warranty)\b/i, /garansi|warranty/i],
  ['retur', /\b(?:retur|return\s+policy|bisa\s+(?:di)?return|pengembalian\s+barang)\b/i, /retur|return|pengembalian/i],
  ['tukar', /\b(?:tukar\s+(?:barang|ukuran|warna)|bisa\s+(?:di)?tukar|exchange)\b/i, /tukar|exchange/i],
  ['refund', /\b(?:refund|uang\s+(?:anda\s+|kakak\s+)?kembali|pengembalian\s+dana|money[- ]back)\b/i, /refund|uang\s+kembali|pengembalian\s+dana|money[- ]back/i],
  ['jamin', /\b(?:dijamin|menjamin|guarantee[d]?)\b/i, null],
  ['pasti', /\bpasti\s+(?:sampai|tiba|ready|ada|cocok|awet|tahan|berhasil|aman|puas)\b/i, null],
];
const DURATION = /\b(\d+)\s*(hari|minggu|bulan|tahun|day|week|month|year)s?\b/gi;
const norm = (t) => String(t || '').toLowerCase().replace(/\s+/g, ' ');
const NOT_A_CLAIM = /\b(?:belum|tidak|nggak|gak|ga)\s+(?:bisa|dapat|berani)\s+(?:memastikan|pastikan|menjamin|menjanjikan|jawab)|\bcan(?:'|no)?t\s+(?:confirm|guarantee|promise)|\bnot\s+(?:able\s+to|sure)\b/i;
const CONDITIONAL_BEFORE = /\b(?:kalau|jika|bila|apabila|if|seandainya|misalnya|setelah|sesudah)\b/i;

/** Kalimat balasan yang menyatakan kebijakan tanpa sumber; null bila aman. */
function policyClaimIn(sentence, factSource) {
  if (/\?\s*$/.test(sentence)) return null;
  // Mengaku belum tahu / meneruskan ke tim bukan klaim kebijakan.
  if (NOT_A_CLAIM.test(sentence) || EMPTY_PROMISE.test(sentence) || FORWARD_CLAIM.test(sentence)) return null;
  const source = norm(factSource);
  for (const [kind, pattern, grounding] of POLICY_CLAIMS) {
    const m = pattern.exec(sentence);
    if (!m) continue;
    if (CONDITIONAL_BEFORE.test(sentence.slice(0, m.index))) continue;
    const grounded = grounding ? grounding.test(source) : source.includes(norm(m[0]));
    if (!grounded) return { kind, sentence };
    // Durasi yang disebut harus ada di sumber ("garansi 1 tahun" vs sumber "garansi 6 bulan").
    for (const d of sentence.matchAll(DURATION)) {
      if (!source.includes(`${d[1]} ${d[2].toLowerCase()}`)) return { kind, sentence };
    }
  }
  return null;
}

// ── Kalimat ─────────────────────────────────────────────────────────────────

function splitSentences(text) {
  return sentenceSplit.split(text);
}

const RISK_WORDS = /\b(?:harga|rp|stok|stock|ready|tersedia|ongkir|ongkos|kirim|dikirim|pengiriman|transfer|bayar|pembayaran|rekening|diskon|potongan|promo|lunas|sampai|tiba|estimasi|total)\w*/i;

/** Pola klaim per kalimat: [kode, topik, regex, butuh topik customer?]. */
const CLAIM_RULES = [
  ['stock_claim', 'stok',
    /\b(?:stok(?:nya)?\s+(?:masih\s+)?(?:ready|ada|tersedia|aman|banyak|cukup|kosong|habis)|(?:ready|tersedia)\s+(?:stok|kak|ya|nih)|barang(?:nya)?\s+(?:masih\s+)?(?:ready|ada|tersedia|kosong|habis)|masih\s+(?:ada|tersedia)|(?:sedang|lagi)\s+(?:kosong|habis)|in\s+stock|out\s+of\s+stock)\b/i, true],
  // "Kami ready triplek", "Semen Jakarta ready": di toko bangunan "ready" berarti ada stok.
  // Harga dan nama barang di katalog bukan data stok (ESBEJE, 6 dan 8 Nov), dan AI
  // menyebutnya tanpa ditanya, jadi tidak butuh pertanyaan customer.
  ['stock_claim', 'stok', /\bready\b(?!\s+(?:stok|kak|ya|nih)\b)/i, false],
  ['payment_claim', 'transfer',
    /\b(?:(?:pembayaran|transfer(?:an)?|dana|uang)(?:nya)?(?:\s+(?:kakak|kak|anda))?\s+(?:sudah\s+|telah\s+)?(?:kami\s+|saya\s+)?(?:terima|diterima|masuk|terkonfirmasi|lunas|berhasil|valid)|sudah\s+(?:kami\s+|saya\s+)?(?:terima|lunas)|(?:sudah|telah)\s+(?:masuk|lunas|terbayar)|status\s+lunas|payment\s+(?:received|confirmed))\b/i, false],
  ['delivery_promise', 'waktu_kirim',
    /\b(?:sampai|tiba|dikirim(?:kan)?|diantar|diterima|pengiriman)\b[^.!?\n]{0,30}?\b(hari\s+ini|besok|lusa|\d+\s*(?:-\s*\d+\s*)?(?:jam|hari|menit))\b|\bestimasi\b[^.!?\n]{0,30}?\b(\d+\s*(?:-\s*\d+\s*)?(?:jam|hari|menit)|besok|hari\s+ini)\b|\b(\d+\s*(?:jam|menit))\s+(?:sampai|tiba|lagi)\b/i, false],
  ['discount_claim', 'diskon',
    /\b(?:diskon|potongan(?:\s+harga)?|gratis\s+ongkir|free\s+ongkir|bonus|cashback)\b|\b\d+(?:[.,]\d+)?\s*%\s*(?:off|diskon|potongan)\b/i, false],
];

const MONEY_WORD = /\b(?:transfer(?:an)?|bayar|membayar|pembayaran|dana|uang|rekening|lunas|dp|tagihan|invoice|nominal|saldo|mutasi)(?:nya)?\b/i;
const HEDGE = /\b(sepertinya|kayaknya|kelihatannya|kira-kira|kemungkinan|mungkin|biasanya|seingat\s+(?:saya|aku)|setahu\s+(?:saya|aku)|perkiraan\s+(?:saya|aku)|saya\s+rasa|rasanya|probably|i\s+think|i\s+guess)\b/i;

function topicOfSentence(sentence) {
  if (/ongkir|ongkos|kirim|pengiriman|antar/i.test(sentence) && !/transfer|bayar/i.test(sentence)) return 'ongkir';
  if (/transfer|bayar|pembayaran|rekening|lunas/i.test(sentence)) return 'transfer';
  if (/stok|stock|ready|tersedia/i.test(sentence)) return 'stok';
  if (/diskon|potongan|promo/i.test(sentence)) return 'diskon';
  return 'harga';
}

/** Teks di `source` dalam jarak 60 huruf dari kata bertopik yang sama dengan `token`. */
function groundedNear(source, token, nearPattern) {
  const hay = String(source || '').toLowerCase();
  const needle = String(token || '').toLowerCase().replace(/\s+/g, ' ');
  if (!needle) return false;
  let from = 0;
  for (;;) {
    const at = hay.indexOf(needle, from);
    if (at < 0) return false;
    if (nearPattern.test(hay.slice(Math.max(0, at - 60), at + needle.length + 60))) return true;
    from = at + needle.length;
  }
}

// ── Hasil alat ──────────────────────────────────────────────────────────────

const NO_RESULT = new Set(['tidak_ketemu', 'gagal', 'lokasi_tidak_terbaca', 'jalan_ambigu', 'kueri_kosong']);

/** Hasil alat (JSON per panggilan) yang tidak menemukan apa-apa. */
function toolFailures(toolOutputs = []) {
  const out = [];
  for (const raw of toolOutputs || []) {
    let parsed = null;
    try { parsed = JSON.parse(raw); } catch { continue; }
    if (!parsed || typeof parsed !== 'object' || !NO_RESULT.has(parsed.status)) continue;
    const note = String(parsed.pesan || '');
    if (/daftar harga|barang/i.test(note)) out.push({ status: parsed.status, topic: 'harga', missing: parsed.status === 'kueri_kosong' });
    else if (/alamat|kota|kecamatan|lokasi/i.test(note)) out.push({ status: parsed.status, topic: 'ongkir', missing: true });
    else if (/ongkir|lalamove|kendaraan/i.test(note)) out.push({ status: parsed.status, topic: 'ongkir', missing: false });
  }
  return out;
}

// ── Penilaian ───────────────────────────────────────────────────────────────

/**
 * @param {object} input
 * @param {string} input.customerText   pesan customer giliran ini
 * @param {string} [input.rawText]      keluaran mentah model (sebelum kontrak)
 * @param {string} [input.finalText]    balasan setelah kontrak ('' bila dibuang)
 * @param {string} [input.priceSource]  prompt + hasil alat + kata customer (sumber penjaga harga)
 * @param {string} [input.factSource]   prompt + hasil alat saja (tanpa kata customer)
 * @param {string} [input.toolText]     hasil alat saja
 * @param {string[]} [input.toolOutputs]
 * @param {string} [input.quantityText]
 * @param {boolean} [input.departmentAsked]
 * @returns {{ unsure: boolean, topic: string|null, topics: string[], missingInfo: boolean, reasons: {code:string, topic:string, sentence?:string}[] }}
 */
function assess({
  customerText = '', rawText = '', finalText = '', priceSource = '', factSource = '', toolText = '',
  toolOutputs = [], quantityText = '', departmentAsked = false, openQuestion = false, forwardGuard = false, checkPromises = false,
} = {}) {
  const reasons = [];
  const add = (code, topic, sentence) => {
    if (!reasons.some((r) => r.code === code && r.sentence === sentence)) reasons.push({ code, topic, ...(sentence ? { sentence } : {}) });
  };
  const customerTopics = detectTopics(customerText);
  const reply = String(finalText || '');
  const raw = String(rawText || reply);
  // Hasil alat harga menulis "Bukan informasi stok": kata itu bukan data stok dan tidak boleh
  // mematikan penjaga klaim stok (ESBEJE, audit 16 Nov).
  const stockToolText = String(toolText || '').replace(/(?:bukan|tidak\s+(?:ada|memuat|mencantumkan))\s+(?:informasi\s+|data\s+)?(?:stok|stock|ketersediaan)\b/gi, ' ');

  // 1. Angka yang dikarang (dinilai pada keluaran mentah: kontrak sudah membuangnya dari final).
  if (priceSource) {
    for (const hit of findInventedPrices(raw, priceSource, { quantityText })) {
      add('invented_price', /ongkir|ongkos|kirim/i.test(hit.sentence) ? 'ongkir' : 'harga', hit.sentence);
    }
    for (const hit of findInventedAccounts(raw, priceSource)) add('invented_account', 'transfer', hit.sentence);
  }

  // 2. Klaim bertopik yang tak ada sumbernya.
  for (const sentence of splitSentences(reply)) {
    for (const [code, topic, pattern, needsCustomerTopic] of CLAIM_RULES) {
      const m = pattern.exec(sentence);
      if (!m) continue;
      if (needsCustomerTopic && !customerTopics.includes(topic)) continue;
      if (code === 'stock_claim' && (/stok\s*[:=]?\s*\d|\bstock\b[^.\n]{0,20}\d/i.test(factSource) || /stok|stock|tersedia/i.test(stockToolText))) continue;
      // Syarat bukan klaim: "kalau ready saya proses", "setelah ready kami kirim".
      if (code === 'stock_claim' && /\b(?:kalau|jika|bila|apabila|setelah|sesudah|begitu|sampai|menunggu|menanti|pastikan|cek|cek\s+dulu)\b/i.test(sentence.slice(0, m.index))) continue;
      if (code === 'payment_claim' && /lunas|paid|sudah\s+dibayar|terbayar/i.test(toolText)) continue;
      // "Pesannya sudah masuk" / "fotonya sudah masuk" = pesan diterima, bukan uang. Tanpa kata uang
      // di kalimatnya, "sudah masuk" polos bukan klaim pembayaran (ESBEJE 16 Nov: customer "Tes"
      // membuat Finance ditanya soal transfer yang tak pernah ada).
      if (code === 'payment_claim' && /^(?:sudah|telah)\s+masuk\b/i.test(m[0]) && !MONEY_WORD.test(sentence)) continue;
      // "setelah transfer masuk saya proses" menyebut syarat, bukan menyatakan dana sudah masuk.
      if (code === 'payment_claim' && /\b(?:setelah|sesudah|kalau|jika|bila|apabila|begitu|sampai|menunggu|menanti)\b/i.test(sentence.slice(0, m.index))) continue;
      if (code === 'delivery_promise') {
        const token = (m[1] || m[2] || m[3] || '').trim();
        if (token && groundedNear(factSource, token, /kirim|antar|sampai|tiba|estimasi|pengiriman|delivery/)) continue;
      }
      if (code === 'discount_claim') {
        const percent = /(\d+(?:[.,]\d+)?)\s*%/.exec(sentence);
        const term = /gratis\s+ongkir|free\s+ongkir|cashback|bonus|diskon|potongan/i.exec(sentence)?.[0];
        if (percent ? factSource.includes(`${percent[1]}%`) || factSource.includes(`${percent[1]} %`) : (term && new RegExp(term.replace(/\s+/g, '\\s+'), 'i').test(factSource))) continue;
      }
      add(code, topic, sentence);
      break;
    }
  }

  // 2b. Janji kebijakan (garansi/retur/refund/jaminan) tanpa sumber. Hanya bila saklar company menyala.
  if (checkPromises) {
    for (const sentence of splitSentences(reply)) {
      const claim = policyClaimIn(sentence, factSource);
      if (claim) { add('policy_claim', 'kebijakan', sentence); break; }
    }
  }

  // 3. Customer mengaku sudah transfer tetapi tak ada bukti yang diperiksa.
  if (claimsTransfer(customerText) && !PROOF_MARKER.test(customerText) && !departmentAsked) {
    // Meminta bukti = ada kata kerja meminta/mengirim di dekat "bukti". Cuma menyebut "saya cek dulu
    // bukti transfernya" (ESBEJE, simulasi 4 Nov) bukan permintaan: customer tak pernah mengirim apa pun.
    const asksProof = ASKS_PROOF.test(reply) && !reasons.some((r) => r.code === 'payment_claim');
    if (!asksProof) add('transfer_claim_unverified', 'transfer');
  }

  // 3b. Customer menyebut sudah melampirkan bukti ("ini buktinya") padahal tak ada berkas di pesan itu.
  if (SAYS_PROOF_ATTACHED.test(customerText) && !ATTACHMENT_MARKER.test(customerText) && !departmentAsked
      && !reasons.some((r) => r.code === 'transfer_claim_unverified')) {
    const asksResend = ASKS_PROOF.test(reply) && /belum\s+(?:masuk|terlihat|terkirim|kelihatan|ada|diterima)|tidak\s+(?:masuk|terlihat|terkirim|kelihatan)|kirim\s+(?:ulang|lagi)/i.test(reply);
    if (!asksResend) add('proof_not_attached', 'transfer');
  }

  // 3c. "Pesanan sudah diproses" tanpa pesanan yang benar-benar dibuat (proforma/invoice dari alat).
  // Status AKUN ("akun Vantage Kakak sudah tercatat di Bull Babe") bukan pesanan: kalimat yang menyebut akun tanpa kata
  // pesanan/order dilewati (16 Des 2026: status cek akun broker diganti "detail pesanannya saya belum bisa memastikan").
  for (const sentence of splitSentences(reply)) {
    if (ACCOUNT_STATUS_SENTENCE.test(sentence) && !ORDER_WORD.test(sentence)) continue;
    if (ORDER_DONE.test(sentence) && !/proforma|invoice|nomor\s+(?:pesanan|order)|order_id/i.test(toolText)) { add('order_claim', 'order', sentence); break; }
  }

  // 3d. Janji "saya cek dulu" tanpa tindakan nyata giliran ini (tak bertanya ke departemen, tak menunggu alat).
  if (!departmentAsked && !/menunggu_management|\bsent\b|already_asked/i.test(toolText)) {
    // "berapa" saja (mis. "tutup jam berapa") bukan soal harga; jam buka, alamat, dan sapaan tak ikut dijaga.
    const risky = detectTopics(customerText).filter((t) => t !== 'order' && (t !== 'harga' || /\b(?:harga|price)\b|\bRp\b/i.test(customerText)));
    for (const sentence of splitSentences(reply)) {
      if (/\?\s*$/.test(sentence) || !EMPTY_PROMISE.test(sentence)) continue;
      if (RISK_WORDS.test(sentence) || risky.length) { add('empty_promise', RISK_WORDS.test(sentence) ? topicOfSentence(sentence) : risky[0], sentence); break; }
    }
    // "Saya teruskan ke tim" tanpa pertanyaan yang benar-benar terbuka: janji kosong apa pun topiknya
    // (ESBEJE 16 Nov: customer membalas "Baik", AI berjanji meneruskan, tak ada yang ditanyakan).
    if (forwardGuard && !openQuestion && !reasons.some((r) => r.code === 'empty_promise')) {
      const claim = splitSentences(reply).find((sentence) => !/\?\s*$/.test(sentence) && FORWARD_CLAIM.test(sentence));
      if (claim) add('empty_promise', RISK_WORDS.test(claim) ? topicOfSentence(claim) : (risky[0] || customerTopics[0] || 'harga'), claim);
    }
  }

  // 4. Alat tidak menemukan hasil.
  let missingInfo = false;
  // Pencarian harga gagal tetapi balasan memuat harga yang sah (sudah lolos
  // pemeriksaan angka karangan di atas): harga itu berasal dari riwayat toko,
  // jadi pencarian yang gagal bukan alasan untuk membuang jawabannya.
  const groundedPrice = /\bRp\s*\d/i.test(reply) && !reasons.some((r) => r.code === 'invented_price');
  for (const fail of toolFailures(toolOutputs)) {
    if (fail.topic === 'harga' && !fail.missing && groundedPrice) continue;
    add('tool_no_result', fail.topic, fail.status);
    if (fail.missing) missingInfo = true;
  }

  // 5. Model sendiri berhedging di kalimat berisiko.
  for (const sentence of splitSentences(reply)) {
    // Pertanyaan ke customer ("atau mungkin ada patokan terdekatnya?") bukan klaim.
    if (/\?\s*$/.test(sentence)) continue;
    if (HEDGE.test(sentence) && RISK_WORDS.test(sentence)) add('hedge', topicOfSentence(sentence), sentence);
  }

  // Topik utama: yang paling berisiko dulu; sinyal tanpa topik customer ikut customer.
  const order = ['transfer', 'ongkir', 'stok', 'waktu_kirim', 'diskon', 'kebijakan', 'harga', 'order'];
  const topics = [...new Set(reasons.map((r) => r.topic))].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const topic = topics[0] || (reasons.length ? (customerTopics[0] || 'harga') : null);
  return { unsure: reasons.length > 0, topic, topics, missingInfo, reasons };
}

// ── Tindakan ────────────────────────────────────────────────────────────────

const DEPARTMENT_PATTERNS = {
  transfer: [/finance|keuangan|kasir|accounting/i],
  stok: [/gudang|warehouse|stok|inventory/i, /management|manajemen|owner|pimpinan/i],
  ongkir: [/logistik|pengiriman|kurir|delivery/i, /management|manajemen|owner|pimpinan/i],
  waktu_kirim: [/logistik|pengiriman|kurir|delivery/i, /management|manajemen|owner|pimpinan/i],
  diskon: [/management|manajemen|owner|pimpinan/i, /sales|penjualan/i],
  kebijakan: [/management|manajemen|owner|pimpinan/i, /admin|customer\s*service|\bcs\b|sales|penjualan/i],
  default: [/management|manajemen|owner|pimpinan/i, /admin|sales|penjualan/i],
};

/** Nama departemen yang tepat untuk topik, atau null. */
function pickDepartment(topic, departmentNames = []) {
  const patterns = DEPARTMENT_PATTERNS[topic] || DEPARTMENT_PATTERNS.default;
  for (const pattern of patterns) {
    const found = departmentNames.find((name) => pattern.test(name));
    if (found) return found;
  }
  return null;
}

/**
 * Tindakan sesuai konteks:
 *   ask_customer   info yang kurang ada di customer (alamat, nama barang)
 *   ask_department departemen yang tepat ada dan boleh dibangunkan (chat nyata)
 *   handoff        mode 'handoff': chat diserahkan ke manusia
 *   notify_staff   selain itu: staf diberi kartu serah-terima, AI tetap membalas
 */
/**
 * Pesan pendek yang tidak memuat apa pun untuk ditanyakan ke tim. Audit 9 Nov:
 * penjaga mengirim "Customer menanyakan pesanan: 'Ok skip ya'" ke grup Management.
 *  - penutup/pembatalan ("Ok skip ya", "makasih", "ga jadi deh"): balas wajar,
 *    tanpa janji "segera kami get back" dan tanpa membangunkan staf;
 *  - persetujuan saja ("iya", "oke"): tetap beri tahu staf (customer mungkin
 *    setuju order), tapi tidak ditanyakan ke departemen.
 * Topik transfer tidak ikut: "ok"/"ini" di samping bukti transfer tetap diperiksa.
 */
const ACK_WORD = '(?:ok(?:e+|ay)?|siap|sip|baik|ya|iya|yaudah|ya\\s*udah|kak|ka|deh|aja|dulu|noted?|mantap|makasih|terima\\s*kasih|trims|thanks?|thx|nuhun|skip|batal|gak\\s*jadi|ga\\s*jadi|gajadi|nggak\\s*jadi|nanti(?:\\s*aja)?|lain\\s*kali)';
const ACK_ONLY = new RegExp(`^${ACK_WORD}(?:[\\s,.!]+${ACK_WORD})*[\\s.!🙏👍]*$`, 'iu');
const CLOSING_WORD = /\b(?:makasih|terima\s*kasih|trims|thanks?|thx|nuhun|skip|batal|gak\s*jadi|ga\s*jadi|gajadi|nggak\s*jadi|nanti|lain\s*kali)\b/i;
const DEICTIC_ONLY = /^(?:yg|yang)?\s*(?:ini|itu)\s*(?:ya|kak|ka)?[\s?.!]*$/i;
const isAckOnly = (text) => ACK_ONLY.test(String(text || '').trim());
const isClosingOnly = (text) => isAckOnly(text) && CLOSING_WORD.test(String(text || ''));
/** "Yg ini" tanpa teks lain: barangnya tidak ada di pesan, tanya balik ke customer, bukan ke tim. */
const isDeicticOnly = (text) => DEICTIC_ONLY.test(String(text || '').trim());

function chooseAction({ topic, missingInfo = false, departmentNames = [], canAsk = false, mode = 'on', proofCheck = false, proofGiven = false, proofMissing = false, customerText = '', askedCustomerBefore = false }) {
  const paymentTalk = topic === 'transfer' || proofGiven || proofMissing;
  if (!paymentTalk && isClosingOnly(customerText)) return { action: 'acknowledge' };
  if (!paymentTalk && isAckOnly(customerText)) return { action: mode === 'handoff' ? 'handoff' : 'notify_staff' };
  // Tangga K8: customer sudah ditanyai balik sekali untuk topik ini, jangan menanyai lagi; naik ke tim.
  if ((missingInfo || (!paymentTalk && isDeicticOnly(customerText))) && !askedCustomerBefore) return { action: 'ask_customer' };
  // Berkas yang disebut tak pernah masuk: tak ada yang bisa diperiksa Finance, minta kirim ulang.
  if (proofMissing) return { action: 'ask_customer' };
  const department = canAsk ? pickDepartment(topic, departmentNames) : null;
  if (department) return { action: 'ask_department', department };
  // Simulator tidak boleh membangunkan siapa pun, tetapi tetap memperlihatkan tujuannya.
  if (topic === 'transfer' && proofCheck && !proofGiven && mode !== 'handoff') return { action: 'ask_customer' };
  return { action: mode === 'handoff' ? 'handoff' : 'notify_staff' };
}

// ── Kalimat untuk customer ──────────────────────────────────────────────────

const INTRO = {
  id: {
    harga: 'Untuk harga barang ini saya belum bisa memastikan angkanya, Kak.',
    stok: 'Untuk ketersediaan stoknya saya belum bisa memastikan, Kak.',
    ongkir: 'Untuk ongkirnya saya belum bisa memastikan angkanya, Kak.',
    transfer: 'Untuk transferannya saya belum bisa memastikan sudah masuk atau belum, Kak.',
    waktu_kirim: 'Untuk estimasi waktu pengirimannya saya belum bisa memastikan, Kak.',
    diskon: 'Untuk potongan harganya saya belum bisa memastikan, Kak.',
    order: 'Untuk detail pesanannya saya belum bisa memastikan, Kak.',
    kebijakan: 'Untuk ketentuan ini saya belum bisa memastikan, Kak.',
  },
  en: {
    harga: "I can't confirm the price for this item yet.",
    stok: "I can't confirm the stock yet.",
    ongkir: "I can't confirm the shipping cost yet.",
    transfer: "I can't confirm yet whether your transfer has arrived.",
    waktu_kirim: "I can't confirm the delivery time yet.",
    diskon: "I can't confirm the discount yet.",
    order: "I can't confirm the order details yet.",
    kebijakan: "I can't confirm this policy yet.",
  },
};

const FOLLOW = {
  id: {
    ask_department: 'Segera kami get back ke kakak ya, ini sedang kami pastikan dulu ke tim terkait.',
    notify_staff: 'Segera kami get back ke kakak ya, ini sedang kami teruskan ke tim terkait.',
    handoff: 'Segera kami get back ke kakak ya, percakapan ini kami teruskan ke tim.',
    resend_proof: 'Fotonya belum terlihat masuk di sini, Kak. Boleh dikirim ulang bukti transfernya?',
    ask_customer: {
      ongkir: 'Boleh dikirim lokasi atau alamat lengkap tujuan pengirimannya (nama jalan, kecamatan, kota)?',
      transfer: 'Boleh dikirim foto bukti transfernya di sini supaya bisa kami periksa?',
      default: 'Boleh disebutkan nama barang lengkap dengan ukuran atau mereknya?',
    },
  },
  en: {
    ask_department: "I'll check with our team and get back to you here as soon as it's clear.",
    notify_staff: "I'll pass this to our team to confirm, and you'll hear back here.",
    handoff: "I'm handing this conversation to our team; they'll continue here shortly.",
    resend_proof: "The photo hasn't come through on my side. Could you send the transfer receipt again?",
    ask_customer: {
      ongkir: 'Could you send the delivery location or full address (street, district, city)?',
      transfer: 'Could you send a photo of the transfer receipt here so we can check it?',
      default: 'Could you tell me the full item name with size or brand?',
    },
  },
};

const ACK_REPLY = {
  id: 'Baik kak, siap 🙏 Kalau nanti ada yang dibutuhkan lagi, kabari saja ya.',
  en: "Sure, no problem. Just message us here whenever you need anything.",
};

const looksEnglish = (text) => /\b(?:the|how much|price|stock|shipping|do you|can i|please|hello)\b/i.test(text)
  && !/\b(?:mau|ingin|boleh|bisa|tolong|berapa|harga|kak|ada|tidak)\b/i.test(text);

/**
 * Apakah AI sudah bertanya balik ke customer untuk `topic` dan customer sudah menjawab?
 * Salah satu dari 3 pesan AI terakhir berakhir tanda tanya, topiknya sama, dan sesudahnya ada pesan customer
 * (atau pertanyaan itu turn terakhir, jadi pesan customer giliran ini adalah jawabannya).
 */
function askedCustomerBefore({ topic, history = [] } = {}) {
  const turns = Array.isArray(history) ? history : [];
  const assistantIdx = turns.map((t, i) => (t?.role === 'assistant' ? i : -1)).filter((i) => i >= 0).slice(-3);
  for (const idx of assistantIdx) {
    const content = String(turns[idx]?.content ?? turns[idx]?.text ?? '').trim();
    if (!/\?[\s"')\]🙏😊]*$/u.test(content)) continue;
    const question = splitSentences(content).filter((x) => /\?\s*$/.test(x)).pop() || content;
    const sameTopic = topicOfSentence(question) === topic || detectTopics(question).includes(topic);
    if (!sameTopic) continue;
    // Pesan customer giliran ini belum ada di `history`: bila pertanyaan itu turn terakhir, pesan ini jawabannya.
    if (idx === turns.length - 1 || turns.slice(idx + 1).some((t) => t?.role === 'user' || t?.role === 'customer')) return true;
  }
  return false;
}

/** Kalimat menunda yang digantikan oleh tindakan nyata. */
const DELAY_SENTENCE = /\b(?:pastikan|cek|konfirmasi(?:kan)?|tanyakan)\s+(?:dulu|lagi)\b|\b(?:mohon|harap|silakan)\s+(?:ditunggu|menunggu|tunggu)\b|\bnanti\s+(?:saya|aku|kami)\s+(?:info|kabari|kasih\s+tahu|hubungi)/i;

/**
 * Susun balasan akhir: bagian balasan model yang aman + pengakuan wajar +
 * langkah nyata. Kalimat yang memicu ketidakyakinan dan kalimat menunda
 * kosong dibuang; kalimat lain (sapaan, info yang sah) dipertahankan.
 */
function compose({ finalText = '', customerText = '', assessment, plan, holding = null }) {
  const lang = looksEnglish(customerText) ? 'en' : 'id';
  const flagged = new Set(assessment.reasons.map((r) => r.sentence).filter(Boolean));
  const kept = splitSentences(finalText).filter((sentence) => !flagged.has(sentence) && !DELAY_SENTENCE.test(sentence));
  // Customer menutup/membatalkan: buang klaim yang meleset, jangan berjanji menyusul.
  if (plan.action === 'acknowledge') return kept.join('\n') || ACK_REPLY[lang];
  // Departemen sudah menjawab barang yang sama beberapa saat lalu: sampaikan jawabannya, bukan janji baru.
  if (plan.action === 'answered_before' && plan.previous) return [...kept, String(plan.previous).trim().slice(0, 400)].filter(Boolean).join('\n');
  const topic = assessment.topic || 'harga';
  const follow = plan.action === 'ask_customer' && assessment.reasons.some((r) => r.code === 'proof_not_attached')
    ? FOLLOW[lang].resend_proof
    : plan.action === 'ask_customer'
    ? FOLLOW[lang].ask_customer[topic === 'ongkir' ? 'ongkir' : (topic === 'transfer' ? 'transfer' : 'default')]
    : (plan.action === 'ask_department' && holding ? holding : FOLLOW[lang][plan.action]);
  const resend = plan.action === 'ask_customer' && assessment.reasons.some((r) => r.code === 'proof_not_attached');
  const intro = plan.action === 'handoff' || resend ? '' : INTRO[lang][topic] || INTRO[lang].harga;
  return [...kept, intro, follow].filter(Boolean).join('\n');
}

/** Pertanyaan ke departemen: apa yang perlu dipastikan, dengan kutipan customer. */
const isTerse = (text) => String(text || '').trim().split(/\s+/).filter(Boolean).length <= 3;

/**
 * Konteks untuk pesan customer yang terlalu pendek ("Kw1", "Buka harga brp?", "Tes"): beberapa
 * pesan terakhir percakapan (customer dan AI), supaya departemen tahu barang yang dimaksud.
 * ESBEJE 10 dan 18 Nov: Management ditanya "Customer menanyakan harga/produk: 'Kw1'" tanpa barang.
 */
function contextLines(history = [], customerText = '', max = 3) {
  const cut = (t) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 160);
  const lines = (history || [])
    .map((turn) => ({ who: turn?.role === 'assistant' ? 'AI' : 'Customer', text: cut(turn?.content ?? turn?.text) }))
    .filter((l) => l.text && l.text !== cut(customerText));
  return lines.slice(-max).map((l) => `${l.who}: ${l.text}`);
}

function departmentQuestion({ topic, customerText = '', assessment, history = [] }) {
  const quote = String(customerText || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  const label = (TOPIC_LABELS[topic] || 'Pertanyaan').toLowerCase();
  const lead = topic === 'transfer'
    ? `Customer menyebut sudah membayar ("${quote}"). Mohon cek apakah dananya sudah masuk dan jumlahnya sesuai.`
    : `Customer menanyakan ${label}: "${quote}". AI tidak punya datanya dan tidak mau menebak; mohon dipastikan jawabannya.`;
  const detail = assessment?.reasons?.length ? ` (Sinyal: ${assessment.reasons.map((r) => REASON_LABELS[r.code]).filter(Boolean).slice(0, 2).join('; ')}.)` : '';
  const context = isTerse(customerText) ? contextLines(history, customerText) : [];
  const where = context.length ? ` Konteks percakapan sebelumnya: ${context.join(' | ')}.` : '';
  return `${lead}${where}${detail}`;
}

module.exports = {
  MODES, TOPIC_LABELS, REASON_LABELS, PROOF_MARKER,
  looksEnglish, detectPolicyTopic, policyClaimIn, askedCustomerBefore,
  contextLines, isTerse, isAckOnly, isClosingOnly, isDeicticOnly, detectTopics, claimsTransfer, toolFailures, assess, pickDepartment, chooseAction, compose, departmentQuestion,
};
