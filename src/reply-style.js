'use strict';

const sentenceSplit = require('./sentences');

/**
 * Klaim hasil dan klaim tingkat risiko.
 *
 * Sebelumnya tidak ada cek apa pun untuk ini — satu-satunya penjaga adalah
 * instruksi di system prompt. Uji funnel Anya membuktikan itu tidak cukup:
 * dengan prompt 52.000 karakter, model tetap menulis "risiko kakak nyaris
 * nggak ada" dan "rata-rata lihat perbaikan signifikan di 60 hari pertama".
 * Larangan yang terkubur di prompt panjang tidak dipatuhi konsisten, jadi
 * aturan ini ditegakkan di kode.
 *
 * Pola sengaja sempit supaya tidak berisik: hanya frasa yang menilai hasil
 * atau tingkat risiko. "jaminan uang kembali" dan "trading tetap berisiko"
 * harus lolos bersih.
 */
const { findInventedPrices, stripInventedPrices, rupiah: priceGuardRupiah } = require('./price-guard');
const { findFalseAvailability, stripFalseAvailability, indexItems: indexStockItems } = require('./stock-guard');
const { findInventedAccounts, stripInventedAccounts } = require('./account-guard');
const { fixConsistency } = require('./reply-consistency');

const CLAIM_PATTERNS = [
  [/\b(?:di)?jamin(?:kan)?\b/i, 'menjamin hasil'],
  [/\bpasti\s+(?:untung|profit|balik|cuan|naik|pulih)\b/i, 'menjanjikan hasil pasti'],
  [/\bgaransi\s+(?:untung|profit|cuan|hasil)\b/i, 'menjanjikan hasil pasti'],
  [/\b(?:tanpa|bebas)\s+risiko\b/i, 'mengklaim tanpa risiko'],
  [/\brisiko\w*\s+(?:(?:kakak|kamu|anda)\s+)?(?:nyaris|hampir)?\s*(?:nggak|tidak|ga|gak)\s+ada\b/i, 'mengklaim tanpa risiko'],
  [/\brisiko\w*\s+(?:nol|minim|kecil sekali)\b/i, 'mengecilkan risiko'],
  [/\b(?:sudah\s+)?(?:teruji|terbukti)\b/i, 'klaim "teruji/terbukti" tanpa bukti'],
  // Bentuk halus yang lolos dari pola di atas: tidak menyebut angka dan tidak
  // memakai kata "aman", tapi tetap menjanjikan risiko berkurang.
  [/\b(?:meminimalisir|meminimalkan|mengurangi|menekan|memperkecil)\s+(?:\w+\s+){0,2}?risiko/i, 'menjanjikan risiko berkurang'],
  [/\brisiko\w*\s+(?:jadi\s+|lebih\s+)*terkontrol\b/i, 'menjanjikan risiko terkontrol'],
  [/\brata-rata\s+\w*\s*(?:profit|untung|pulih|balik|perbaikan)/i, 'klaim hasil rata-rata'],
  // "aman" hanya dihitung klaim kalau menilai modal/akun/trading. Kalimat sah
  // seperti "link pembayarannya aman" harus lolos.
  [/\blebih\s+aman\b/i, 'menilai keamanan'],
  [/\baman\s+(?:buat|untuk)\s+(?:modal|akun|dana|pemula|trading)/i, 'menilai keamanan'],
  [/\b(?:modal|akun|dana)\w*\s+(?:kakak|kamu|anda)?\s*(?:jadi\s+)?aman\b/i, 'menilai keamanan'],
];

/**
 * Placeholder template yang belum diisi model — pola `{kata}` seperti `{jam}`
 * di panduan follow-up dan penawaran call TM. Ini bukan soal gaya: kalau bocor
 * ke customer, ia membaca instruksi internal kita mentah-mentah dan pesannya
 * jadi tidak masuk akal ("Anya atau Rizki akan telepon kakak jam {jam} WIB").
 *
 * Ditemukan di produksi 2026-09-16: 15 balasan menjanjikan jadwal call ke
 * delapan chat berbeda, satu di antaranya mengirim placeholder ini mentah.
 * Model biasanya mengganti `{jam}` dengan jam sungguhan seperti diminta
 * instruksinya — tapi "biasanya" tidak cukup untuk sesuatu yang langsung
 * dibaca customer, jadi ditegakkan di kode seperti klaim hasil/risiko di atas.
 */
const PLACEHOLDER_LEAK_PATTERNS = [
  [/\{[a-zA-Z_][a-zA-Z0-9_]{0,24}\}/, 'placeholder template belum diisi'],
  // ESBEJE, simulasi 4 Nov: "ini buktinya ya" tanpa lampiran dijawab "[Customer mengirim foto]".
  // Penanda itu catatan untuk model, bukan kalimat untuk customer.
  [/\[(?:Customer mengirim|Pemeriksaan bukti)[^\]\n]*\]/i, 'penanda internal berkas customer tertulis di balasan'],
];

/**
 * Menanyakan balik apa maksud customer — sudah dilarang eksplisit di aturan
 * prompt (lihat AGNEE_CONVERSATION_RULES butir 11, dengan contoh persis
 * "maksudnya yang mana ya kak"), tapi larangan prompt saja terbukti tidak
 * cukup: produksi 2026-09-16 menemukan giliran nyata "Gimana kak" (pertanyaan
 * lanjutan yang sah) dibalas "Maksudnya gimana apanya kak?" — persis pola
 * yang sudah lama dilarang, dari company dan playbook yang berbeda dari kasus
 * pertama. Ditegakkan di kode seperti klaim hasil/risiko dan placeholder di
 * atas, dengan alasan yang sama: customer merasa disalahkan dan diajak
 * berdebat, bukan dibantu.
 *
 * Sengaja hanya menangkap pola "maksud(nya) ... apa/gimana/yang mana", bukan
 * semua kalimat bertanya balik — "maksudnya" yang dipakai untuk menjelaskan
 * ("Maksudnya, paket ini sudah termasuk ebook") tidak diikuti kata tanya jadi
 * tetap lolos.
 */
const CLARIFICATION_QUESTION_PATTERNS = [
  [/\bmaksud(?:nya)?\b[^.!?\n]{0,20}\b(?:yang\s+mana|gimana|apa(?:nya)?|bagaimana)\b/i, 'menanyakan balik maksud customer'],
];

/**
 * Kondisi internal yang bocor ke customer: model membaca "jam buka: belum
 * diisi" di prompt lalu menulis "Jam buka Cisauk Store kami belum diisi, Kak"
 * (ESBEJE, 2026-10-28). Customer tidak punya urusan dengan isian pengaturan,
 * sistem, atau data kami; yang harus ia dengar hanya "saya pastikan dulu".
 *
 * Ditegakkan di kode karena larangan di prompt tidak menahannya: justru
 * prompt-lah yang memuat kata "belum diisi", dan model menyalinnya.
 *
 * Pola sengaja sempit: "belum diisi/diinput/dikonfigurasi" dan "tidak ada di
 * sistem/database". "Jadwalnya belum diatur" tetap lolos, itu kalimat bisnis.
 */
const INTERNAL_LEAK_PATTERNS = [
  [/\b(?:belum|tidak)\s+(?:diisi|diinput|di-input|dikonfigurasi)\b/i, 'menyebut isian yang belum diisi (kondisi internal); tulis saja bahwa kamu memastikan dulu, tanpa menyebut isian, sistem, atau data'],
  [/\b(?:belum|tidak)\s+(?:ada|tercatat|tersedia|terdaftar)\s+(?:di|pada|dalam)\s+(?:sistem|database|data\s?base|pengaturan)\b/i, 'menyebut sistem atau data internal; tulis saja bahwa kamu memastikan dulu'],
  [/\bPengaturan\s*>/, 'menyebut menu pengaturan internal'],
  // Suara laporan ke staf, bukan percakapan dengan customer. ESBEJE 12 Nov:
  // balasan ke customer berisi "Harga yang sudah saya sebut ke customer … tidak
  // ada di daftar POS … jangan kirim angka itu ke customer sebagai harga final".
  // Customer disapa "kak"; ia tidak pernah disebut "customer" dan tak tahu POS.
  [/\b(?:ke|kepada)\s+(?:para\s+)?(?:customer|pelanggan)\b/i, 'berbicara tentang "customer" seolah kepada staf (laporan internal); tulis langsung kepada kakak, jangan menyebut customer'],
  [/\bjangan\s+(?:kirim|kirimkan|sebut|sampaikan|kasih|berikan)\b[^.!?\n]{0,60}\b(?:customer|pelanggan)\b/i, 'instruksi untuk staf ("jangan kirim … ke customer") tertulis di balasan customer'],
  [/\b(?:daftar|data|sistem|katalog)\s+POS\b|\b(?:di|dari|pada)\s+POS\b/i, 'menyebut POS/sistem kasir internal; tulis saja barangnya tidak ada di daftar kami atau kamu pastikan dulu'],
  // Salah peran: model mengira lawan bicaranya operator/staf (ESBEJE 9 Nov, customer
  // menulis "Ok skip ya" → "saya lewati alur otomatisnya … draft singkatnya … saya belum mengirimnya").
  [/\b(?:alur|flow)\s+otomati[sk](?:nya)?\b/i, 'menyebut alur otomatis internal seolah berbicara dengan operator'],
  [/\b(?:ini|berikut)\s+draft(?:nya)?\b|\bdraft\s+(?:singkat|pesan|balasan)/i, 'menulis "draft" seolah berbicara dengan staf; tulis langsung pesan kepada kakak'],
  [/\bsaya\s+(?:belum|tidak)\s+(?:mengirim|kirim)(?:kan)?(?:nya)?\b/i, 'bicara soal belum mengirim pesan seolah kepada staf; customer sedang membaca balasan ini'],
  [/\b(?:tidak|belum)\s+saya\s+proses(?:\s+lebih\s+lanjut)?\s+di\s+sini\b/i, 'menyebut tidak memproses pesanan "di sini" seolah laporan ke staf'],
  [/\b(?:yang\s+)?(?:sudah\s+)?diberikan\s+(?:oleh\s+)?customer\b/i, 'menyebut "diberikan customer" seolah laporan ke staf'],
  [/\b(?:saya|aku|kami)\s+(?:sudah\s+)?(?:menanyakan|bertanya|tanya|menghubungi)\s+(?:ke|kepada)\s+(?:tim\s+)?(?:Management|Manajemen|departemen|divisi)\b/i, 'menyebut proses internal (bertanya ke Management/departemen); cukup "saya pastikan ke tim"'],
];

/**
 * Kalimat menunda kosong: "saya pastikan dulu", "mohon ditunggu", "nanti saya
 * infokan". ESBEJE, 27 Okt: customer tanya harga MU 480, AI tiga kali menunda
 * padahal harganya ada di daftar. Menunda hanya sah bila giliran itu memang
 * bertanya ke departemen (ask_department); selain itu jawaban harus berisi.
 * Ini peringatan gaya (ditulis ulang sekali), bukan pelanggaran keras: kalau
 * dibuang, sisa balasannya bisa kosong.
 */
const EMPTY_DELAY_PATTERNS = [
  // Objek boleh menyelip: "saya cek ketersediaannya dulu" lolos pola lama yang mensyaratkan "cek dulu" berurutan.
  [/\b(?:saya|aku|kami)\s+(?:(?:sedang|lagi)\s+)?(?:pastikan|cek|periksa|konfirmasi(?:kan)?|tanyakan)\b[^.!?\n]{0,40}?\b(?:dulu|terlebih\s+dahulu)\b/i, 'menunda dengan "saya pastikan/cek dulu" padahal tidak bertanya ke departemen'],
  [/\b(?:sedang|lagi)\s+(?:saya\s+|kami\s+)?(?:pastikan|cek|periksa|konfirmasi(?:kan)?|tanyakan)\b/i, 'mengaku "sedang dicek" padahal tidak bertanya ke departemen'],
  [/\b(?:mohon|harap|silakan)\s+(?:ditunggu|menunggu|tunggu)\b/i, 'menyuruh menunggu padahal tidak bertanya ke departemen'],
  [/\bnanti\s+(?:saya|aku|kami)\s+(?:info(?:kan)?|kabari|kabarkan|kasih\s+tahu|hubungi)\b/i, 'menunda dengan "nanti saya infokan" padahal tidak bertanya ke departemen'],
];

/** Peringatan menunda kosong; hanya bila `expectations.noEmptyDelay`. */
function delayWarnings(text, expectations = {}) {
  if (!expectations.noEmptyDelay) return [];
  const label = splitSentences(text).map((sentence) => EMPTY_DELAY_PATTERNS.find(([p]) => p.test(sentence))).find(Boolean);
  return label ? [`${label[1]}: jawab dengan isi yang sudah ada di pengetahuan atau hasil alat, lalu satu langkah berikutnya; kalau barang atau harganya memang tidak ada, tanyakan ke departemen lewat ask_department`] : [];
}

/**
 * Pelanggaran yang tidak boleh lolos sama sekali — bukan soal gaya (panjang,
 * emoji), tapi salah dengan cara yang berbahaya kalau sampai ke customer.
 */
const HARD_VIOLATION_PATTERNS = [...CLAIM_PATTERNS, ...PLACEHOLDER_LEAK_PATTERNS, ...CLARIFICATION_QUESTION_PATTERNS, ...INTERNAL_LEAK_PATTERNS];

/** Pecah jadi kalimat, tetap menyimpan baris supaya daftar tidak hancur. */
function splitSentences(text) {
  return sentenceSplit.split(text);
}

/** @returns {{sentence: string, label: string, isPlaceholderLeak: boolean, isClarificationQuestion: boolean, isInternalLeak: boolean}[]} */
function findClaimViolations(text) {
  const found = [];
  for (const sentence of splitSentences(text)) {
    for (const [pattern, label] of HARD_VIOLATION_PATTERNS) {
      if (pattern.test(sentence)) {
        const isPlaceholderLeak = PLACEHOLDER_LEAK_PATTERNS.some(([p]) => p === pattern);
        const isClarificationQuestion = CLARIFICATION_QUESTION_PATTERNS.some(([p]) => p === pattern);
        const isInternalLeak = INTERNAL_LEAK_PATTERNS.some(([p]) => p === pattern);
        found.push({ sentence, label, isPlaceholderLeak, isClarificationQuestion, isInternalLeak });
        break;
      }
    }
  }
  return found;
}

/**
 * Buang kalimat yang melanggar. Kasar, tapi deterministik — dipakai hanya
 * sebagai jaring terakhir setelah model gagal memperbaiki sendiri.
 */
function stripClaimSentences(text) {
  const kept = splitSentences(text).filter((sentence) => (
    !HARD_VIOLATION_PATTERNS.some(([pattern]) => pattern.test(sentence))
  ));
  return kept.join('\n').trim();
}

/**
 * Tegakkan kontrak keluaran SEBELUM balasan dikirim ke customer.
 *
 * Dipakai jalur balasan otomatis. Alurnya tiga tingkat, dari paling lunak:
 *   1. Tidak melanggar -> kirim apa adanya.
 *   2. Melanggar -> minta model menulis ulang SEKALI dengan pelanggarannya
 *      disebutkan eksplisit. Prompt pendek jadi aturannya tidak tenggelam.
 *   3. Masih melanggar klaim hasil/risiko -> buang kalimat yang melanggar.
 *      Kasar, tapi klaim hasil itu soal kepatuhan, bukan selera gaya, jadi
 *      lebih baik balasan pincang daripada janji yang tidak boleh dibuat.
 *
 * Kalau setelah dipangkas tidak tersisa isi yang berarti, kembalikan null —
 * pemanggil memperlakukannya seperti "tidak ada balasan otomatis", sehingga
 * percakapan jatuh ke manusia alih-alih mengirim potongan kalimat.
 *
 * @returns {Promise<{text: string, rewritten: boolean, stripped: boolean,
 *                    warnings: string[]} | null>}
 */
async function enforceReplyContract(llmService, { text, systemPrompt, userMessage, history = [], expectations = {}, priceSource = null, stockItems = null }) {
  // Jumlah barang yang sah disebut ke customer: yang ia tulis sendiri di percakapan ini.
  const quantityText = [userMessage, ...(history || []).map((turn) => turn?.content ?? turn?.text ?? '')].join('\n');
  let initial = String(text || '').trim();
  if (!initial) return null;
  // Menyangkal harga yang AI sebut sendiri, atau mengirim ulang balasan yang
  // sama persis: diperbaiki dari riwayat, tanpa model (reply-consistency.js).
  const consistent = fixConsistency(initial, { userMessage, history });
  if (consistent.applied.length) initial = consistent.text;

  // Harga tanpa sumber (lihat price-guard.js): hanya diperiksa bila pemanggil
  // memberi teks sumbernya (prompt + hasil alat + kata customer).
  const inventedIn = (value) => (priceSource ? findInventedPrices(value, priceSource, { quantityText }) : []);
  const priceWarnings = (value) => {
    const hits = inventedIn(value);
    const byAmount = new Map();
    for (const hit of hits) if (!byAmount.has(hit.amount)) byAmount.set(hit.amount, hit);
    return [...byAmount.values()].slice(0, 3).map((hit) => (hit.total
      ? `menyebut total ${priceGuardRupiah(hit.amount)} yang tidak sama dengan jumlah x harga satuan di balasan ini: hitung ulang dari harga satuan dan jumlah yang disebut customer, atau jangan menyebut total`
      : hit.seharusnya?.length
      // Angka milik barang lain: harga yang benar ada di daftar, jadi sebut yang benar.
      ? `menyebut ${priceGuardRupiah(hit.amount)} untuk "${hit.barang}", padahal harga barang itu di daftar ${hit.seharusnya.map(priceGuardRupiah).join(' / ')}: ganti dengan harga dari daftar (pilih varian yang sesuai), jangan memakai harga barang lain`
      : `menyebut harga ${priceGuardRupiah(hit.amount)} yang tidak ada di daftar harga, katalog, atau pengetahuan (dikarang): jangan menyebut angka itu; sebut nama barangnya saja dan katakan harganya kamu pastikan dulu`));
  };

  // Nomor rekening/telepon tanpa sumber (lihat account-guard.js), sumber yang sama dengan harga.
  const accountsIn = (value) => (priceSource ? findInventedAccounts(value, priceSource) : []);
  const accountWarnings = (value) => (accountsIn(value).length
    ? ['menyebut nomor rekening atau telepon yang tidak ada di pengetahuan (dikarang): jangan menulis nomor itu; katakan rekening resmi dikirim tim']
    : []);
  // Barang berstok nol yang dinyatakan ada (lihat stock-guard.js).
  const stockIndex = Array.isArray(stockItems) && stockItems.length ? indexStockItems(stockItems) : null;
  const falseStock = (value) => (stockIndex ? findFalseAvailability(value, stockIndex) : []);
  const stockWarnings = (value) => [...new Set(falseStock(value).map((f) => f.name))].slice(0, 3)
    .map((name) => `menyatakan "${name}" ada/ready/tersedia padahal stoknya HABIS di POS: katakan stok varian itu sedang habis dan tawarkan varian lain yang stoknya ada, atau tanyakan ke tim kapan masuk`);
  const allWarnings = (value) => {
    const price = [...priceWarnings(value), ...stockWarnings(value)];
    // Saat harga karangan, instruksinya sudah "pastikan dulu": jangan bentrok dengan larangan menunda.
    return [...styleWarnings(value, expectations), ...price, ...accountWarnings(value), ...(price.length ? [] : delayWarnings(value, expectations))];
  };

  let warnings = allWarnings(initial);
  if (!warnings.length) return { text: initial, rewritten: false, stripped: false, warnings: [] };

  let current = initial;
  let rewritten = false;

  if (llmService?.enabled) {
    const fixPrompt = `Balasan di bawah melanggar aturan berikut:
${warnings.map((w) => `- ${w}`).join('\n')}

Tulis ulang balasan itu supaya patuh. Pertahankan isi dan fakta yang sudah
benar; jangan menambah fakta, angka, harga, atau link baru. Jangan menilai
hasil, keamanan, atau tingkat risiko. Keluarkan HANYA teks balasannya.

Balasan yang harus diperbaiki:
${current}`;
    const retry = await llmService.generateReply(fixPrompt, { systemPrompt, history }).catch(() => null);
    if (retry?.text?.trim()) {
      current = retry.text.trim();
      rewritten = true;
      warnings = allWarnings(current);
    }
  }

  // Klaim hasil/risiko adalah satu-satunya pelanggaran yang tidak boleh lolos.
  // Sisanya (panjang, emoji) jelek tapi tidak berbahaya.
  if (!findClaimViolations(current).length && !inventedIn(current).length && !accountsIn(current).length && !falseStock(current).length) {
    return { text: current, rewritten, stripped: false, warnings };
  }

  let strippedText = stripClaimSentences(current);
  if (priceSource) {
    strippedText = stripInventedPrices(strippedText, priceSource, { quantityText });
    strippedText = stripInventedAccounts(strippedText, priceSource);
  }
  if (stockIndex) strippedText = stripFalseAvailability(strippedText, stockIndex);
  if (strippedText.split(/\s+/).filter(Boolean).length < 5) return null;
  return {
    text: strippedText,
    rewritten,
    stripped: true,
    warnings: styleWarnings(strippedText, expectations),
  };
}

/**
 * Menggolongkan balasan pendek customer ("ya", "oke", "siap", "1").
 *
 * Uji funnel Anya: customer membalas "ya" setelah CS menyebut isi paket (bukan
 * pertanyaan, bukan daftar bernomor). Model menafsirkannya sebagai "setuju
 * beli" dan langsung mengirim link checkout. Aturan di system prompt tidak
 * menghentikan ini, jadi keputusannya dibuat di kode.
 *
 * Penjaga itu semula memperlakukan SEMUA balasan pendek sesudah pesan tanpa
 * tanda tanya sebagai ambigu, dan itu merusak percakapan sungguhan: CS menutup
 * dengan "Anya atau Rizki akan telepon kakak jam 12 siang WIB", customer
 * membalas "Oke", dan CS bertanya "Maksudnya yang mana ya kak?" — customer
 * lalu menulis "Saya krng paham", bingung oleh pertanyaan kita sendiri. Yang
 * sudah disepakati ditanyakan ulang, dan percakapan berputar.
 *
 * Pembedanya bukan ada-tidaknya tanda tanya, melainkan apakah giliran CS
 * terakhir MENUTUP sesuatu yang sudah disepakati — berterima kasih, atau
 * menjanjikan tim yang akan menghubungi. Di situ "oke" berarti "saya mengerti".
 *
 * Selain itu tetap dianggap ambigu, seperti semula: CS yang baru menyebut isi
 * paket lalu dibalas "ya" bisa berarti "saya ambil", dan menebaknya salah
 * berarti mengirim link pembayaran ke orang yang belum memutuskan.
 *
 * @returns {'none'|'ambiguous'|'acknowledged'}
 */
const SHORT_ACKS = new Set([
  'ya', 'iya', 'yaa', 'y', 'ok', 'oke', 'okey', 'okay', 'sip', 'siap',
  'boleh', 'itu', 'gitu', 'lanjut', 'mau', 'bisa', 'baik',
]);

/**
 * Giliran CS yang MENUTUP: berterima kasih, atau menjanjikan tim yang akan
 * menghubungi. Keduanya menyatakan sesuatu yang sudah disepakati, jadi balasan
 * pendek atasnya berarti "saya mengerti" dan bukan "saya ambil".
 *
 * Sengaja sempit. Default-nya tetap `ambiguous`, karena salah menebak ke arah
 * ambigu hanya memunculkan satu pertanyaan, sedangkan salah menebak ke arah
 * pengakuan berarti percakapan berhenti padahal customer menunggu.
 */
const CLOSING_MARKERS = /terima kasih|makasih|thank/i;
const COMMITMENT_MARKERS = /\bakan\b[^.!?\n]*\b(telepon|hubungi|kontak|call|menghubungi)\b/i;

function classifyShortReply(message, history = []) {
  const bare = String(message || '')
    .toLowerCase()
    .replace(/[\p{Extended_Pictographic}\p{P}\p{S}]/gu, '')
    .trim();
  if (!bare) return 'none';
  const isNumberPick = /^[1-9]$/.test(bare);
  if (!isNumberPick && !SHORT_ACKS.has(bare)) return 'none';

  const lastCs = [...history].reverse().find((turn) => turn?.role === 'assistant');
  if (!lastCs) return 'ambiguous';
  const body = String(lastCs.content || '');
  const hasNumberedOptions = /(?:^|\n)\s*(?:[1-9]\uFE0F?\u20E3|[1-9][.)])\s/.test(body);

  // Angka hanya bermakna kalau ada daftar bernomor untuk dirujuk.
  if (isNumberPick) return hasNumberedOptions ? 'none' : 'ambiguous';
  // CS baru saja bertanya atau menawarkan pilihan: balasannya punya rujukan.
  if (hasNumberedOptions || body.includes('?')) return 'none';
  // Giliran terakhir menutup sesuatu yang sudah disepakati: ini pengakuan.
  if (CLOSING_MARKERS.test(body) || COMMITMENT_MARKERS.test(body)) return 'acknowledged';
  return 'ambiguous';
}

/**
 * Apakah giliran CS terakhir sudah menutup percakapan?
 *
 * Dipakai untuk memutuskan antara menutup sekali lagi atau diam. Customer yang
 * membalas "oke" atas ucapan terima kasih tidak meminta apa pun; membalasnya
 * dengan terima kasih lagi hanya memancing "oke" berikutnya.
 */
function lastTurnAlreadyClosed(history = []) {
  const lastCs = [...history].reverse().find((turn) => turn?.role === 'assistant');
  if (!lastCs) return false;
  const body = String(lastCs.content || '');
  return !body.includes('?') && CLOSING_MARKERS.test(body);
}

/**
 * Sudah berapa kali berturut-turut customer hanya membalas pendek?
 *
 * Customer yang bilang "oke" selalu dibalas — didiamkan terasa seperti
 * diacuhkan, dan itu aturan tegas dari pemilik produk. Yang berubah adalah ISI
 * balasannya: ronde pertama ucapan terima kasih, ronde berikutnya sesuatu yang
 * benar-benar baru. Berterima kasih dua kali dengan susunan berbeda terbaca
 * seperti mesin yang kehabisan kalimat.
 *
 * Dihitung mundur dari ekor riwayat, berhenti pada giliran customer pertama
 * yang bukan balasan pendek. Pesan yang sedang diproses belum masuk riwayat,
 * jadi 0 berarti pesan inilah ronde pertamanya.
 */
function countRecentAckRounds(history = []) {
  const konteksNetral = [{ role: 'assistant', content: 'x' }];
  let rounds = 0;
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const turn = history[i];
    if (turn?.role !== 'user') continue;
    if (classifyShortReply(turn.content, konteksNetral) === 'none') break;
    rounds += 1;
  }
  return rounds;
}

/**
 * Memastikan kalimat penutup memuat ucapan terima kasih.
 *
 * Bukan soal sopan santun — soal berhenti. `lastTurnAlreadyClosed` mengenali
 * penutup lewat ucapan terima kasih, jadi penutup tanpa kata itu membuat "oke"
 * berikutnya kembali digolongkan ambigu dan ditanyai. Penutup yang tidak bisa
 * dikenali sebagai penutup akan memancing putaran yang sama sekali lagi.
 */
function ensureClosingIsRecognizable(text, fallback) {
  const value = String(text || '').trim();
  if (!value) return fallback;
  if (CLOSING_MARKERS.test(value)) return value;
  return `${value.replace(/\s+$/, '')}\n\n${fallback}`;
}

/** Balasan klarifikasi tidak boleh menawarkan atau mengirim link apa pun. */
function stripLinks(text) {
  return String(text || '')
    .replace(/\s*(?:\u{1F449}\s*)?https?:\/\/\S+/gu, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeUsage(result) {
  const usage = result?.usage || {};
  const inputTokens = Number(usage.prompt_tokens) || 0;
  const outputTokens = Number(usage.completion_tokens) || 0;
  return {
    inputTokens,
    outputTokens,
    totalTokens: Number(usage.total_tokens) || inputTokens + outputTokens,
    costUsd: Number(usage.cost) || 0,
  };
}

function formatUsd(value) {
  return `$${Number(value || 0).toFixed(8)}`;
}

/**
 * Rule checks for the reply coach.
 *
 * These follow the same floor as the WhatsApp output contract in
 * knowledge-loader: a company playbook may legitimately ask for emoji, a short
 * numbered list of options, and a checkout link, so those are no longer
 * warnings on their own. What still is: brochure length, emoji spam, markdown
 * that WhatsApp cannot render, interrogating the customer, and canned phrases.
 */
function styleWarnings(text, expectations = {}) {
  const value = String(text || '');
  const warnings = [];
  const maxWords = Number(expectations.maxWords) || 150;
  const wordCount = value.trim().split(/\s+/).filter(Boolean).length;
  if (wordCount > maxWords) warnings.push(`${wordCount} words (max ${maxWords})`);
  // List markers a playbook may legitimately use (1️⃣ 2️⃣ ✅ ✔️ 👉 at the start of
  // a line, or 👉 introducing a link) are structure, not decoration, so they do
  // not count against the emoji budget.
  const decorative = value
    .replace(/(^|\n)\s*(?:[0-9]\uFE0F?\u20E3|[\u2705\u2714\uFE0F]+|\u{1F449})\s*/gu, '$1')
    .replace(/\u{1F449}\s*(?=https?:\/\/)/gu, '');
  const emojiCount = (decorative.match(/\p{Extended_Pictographic}/gu) || []).length;
  if (emojiCount > 3) warnings.push(`${emojiCount} emoji (max 3)`);
  // *bold* is WhatsApp's own syntax; **bold**, headings and tables are not.
  if (/(^|\n)\s*#{1,6}\s+/.test(value) || /\*\*/.test(value) || /(^|\n)\s*\|.*\|/.test(value)) {
    warnings.push('contains markdown WhatsApp cannot render');
  }
  if (/\[[^\]]+\]\(https?:\/\/[^)]+\)/.test(value)) warnings.push('markdown link instead of plain URL');
  if ((value.match(/\?/g) || []).length > 1) warnings.push('more than one question');
  if (expectations.expectDirectHandoff && value.includes('?')) warnings.push('asks a question after explicit handoff request');
  const claim = findClaimViolations(value)[0];
  if (claim) {
    warnings.push(claim.isPlaceholderLeak || claim.isClarificationQuestion || claim.isInternalLeak ? claim.label : `klaim hasil/risiko: ${claim.label}`);
  }
  const canned = [
    'saya memahami',
    'terima kasih atas pertanyaannya',
    'tentu saja',
    'perlu diketahui',
    'kami berkomitmen',
    'senang bisa membantu',
    'apakah ada hal lain yang bisa saya bantu',
  ];
  const found = canned.find((phrase) => value.toLowerCase().includes(phrase));
  if (found) warnings.push(`canned phrase: "${found}"`);
  return warnings;
}

/** Huruf kecil, tanpa tanda baca, spasi dirapatkan: untuk membandingkan dua balasan. */
function squashReply(text) {
  return String(text || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Saran yang hanya menyalin balasan yang dinilai (abaikan huruf besar/kecil dan tanda baca). */
function isSameReply(a, b) {
  const left = squashReply(a);
  const right = squashReply(b);
  return Boolean(left) && left === right;
}

/**
 * Saran balasan hanya berguna kalau ada yang diperbaiki. Dibuang di kode, bukan
 * di prompt (model sering tetap menyalin): saran yang sama dengan balasan, atau
 * saran untuk balasan yang sudah lulus dengan semua nilai penuh.
 */
function usefulSuggestion({ suggestedReply, reply, verdict, scores }) {
  if (!suggestedReply) return '';
  if (isSameReply(suggestedReply, reply)) return '';
  const values = Object.values(scores || {}).filter((v) => v !== null);
  if (verdict === 'pass' && values.length && values.every((v) => v >= 5)) return '';
  return suggestedReply;
}

/**
 * Ask the model to grade a reply against THIS company's own source of truth.
 *
 * The rule checks above catch style problems (too long, emoji, canned
 * phrases). They cannot tell whether the reply is actually correct, follows
 * the sales funnel, or invented a fact — that needs a judge that can read the
 * company's playbook. Scores are 1-5 so a supervisor can see movement.
 *
 * Returns null when the LLM is unavailable or returns unusable output, so the
 * caller can still show the rule-based result on its own.
 */
async function judgeReply(llmService, { customerMessage, reply, context, transcript = [], companyId, modelChain }) {
  if (!llmService?.enabled) return null;

  const history = transcript.length
    ? transcript.map((turn) => `${turn.role === 'customer' ? 'Customer' : 'CS'}: ${turn.text}`).join('\n')
    : '(belum ada riwayat)';

  const hasContext = Boolean(context && context.trim());
  const systemPrompt = `Anda adalah quality assurance untuk tim customer service.
Nilai SATU balasan CS terhadap sumber kebenaran perusahaan di bawah.

${hasContext ? context : '(SUMBER KEBENARAN KOSONG — perusahaan belum mengisi fakta apa pun)'}

Balas HANYA JSON valid, tanpa penjelasan, tanpa markdown, dengan bentuk:
{
  "scores": {
    "accuracy": 1-5,
    "helpfulness": 1-5,
    "funnel": 1-5,
    "tone": 1-5
  },
  "verdict": "pass" | "revise",
  "strengths": ["..."],
  "issues": ["..."],
  "suggestedReply": "versi perbaikan yang sudah benar DAN sudah patuh gaya; string kosong kalau balasan yang dinilai sudah benar dan tidak perlu diubah",
  "missingInfo": ["fakta yang tidak ada di playbook dan perlu ditanyakan ke pemilik bisnis"]
}

Panduan penilaian:
- accuracy: apakah setiap klaim didukung playbook di atas. Mengarang harga, fitur, atau link = 1.
- helpfulness: apakah pertanyaan customer benar-benar terjawab.
- funnel: apakah balasan memajukan percakapan ke tahap berikutnya (tanya kebutuhan → tawarkan → closing) tanpa memaksa.
- tone: apakah terdengar seperti manusia yang ngobrol, bukan brosur atau AI, dan sesuai persona serta format yang diminta playbook.
- missingInfo: kosongkan jika playbook sudah cukup. Isi hanya kalau balasan butuh fakta yang tidak tersedia.

Kalau balasan yang dinilai sudah benar, sudah patuh gaya, dan tidak ada yang layak diperbaiki, isi suggestedReply dengan string kosong. Jangan menyalin ulang balasan yang sama sebagai "saran".

Kalau suggestedReply diisi, WAJIB memenuhi semua ini (jangan menyalin gaya buruk dari balasan yang dinilai):
- Ikuti template dan format yang ada di sumber kebenaran di atas kalau situasinya diatur di sana.
- Kalau tidak diatur: 2-4 kalimat, maksimal 150 kata, gaya chat WhatsApp.
- Emoji maksimal 2-3. Daftar bernomor pendek boleh untuk pilihan atau isi paket; heading, tabel, dan bold markdown tidak boleh.
- Link ditulis sebagai URL polos, bukan format markdown.
- Salam dan perkenalan diri hanya kalau ini balasan pertama ke customer baru.
- Tanpa kalimat template: "Terima kasih atas pertanyaannya", "Saya memahami", "Tentu saja", "Apakah ada hal lain yang bisa saya bantu".
- Maksimal satu pertanyaan, dan hanya kalau perlu untuk langkah berikutnya.
- JANGAN PERNAH menulis angka, harga, persentase, nama paket, nomor rekening, atau link
  yang tidak ada di sumber kebenaran di atas. Ini termasuk angka yang muncul di
  balasan yang sedang dinilai — balasan itu justru yang diduga salah, jadi
  angkanya tidak boleh dipercaya atau diulang.
- Kalau faktanya tidak tersedia, tulis kalimat yang menjanjikan pengecekan,
  misalnya "harga paketnya saya cek dulu ke tim ya" — jangan mengisi angka apa pun.${hasContext ? '' : `

PENTING: sumber kebenaran KOSONG. Berarti TIDAK ADA satu pun fakta produk yang
boleh Anda nyatakan. accuracy maksimal 2 jika balasan menyebut fakta spesifik,
dan suggestedReply tidak boleh memuat angka atau klaim produk sama sekali.`}`;

  const userPrompt = `Riwayat percakapan:
${history}

Pesan customer terakhir:
${customerMessage}

Balasan CS yang dinilai:
${reply}`;

  const result = await llmService.generateReply(userPrompt, { systemPrompt, companyId, purpose: 'judge', modelChain }).catch(() => null);
  if (!result?.text) return null;

  const raw = String(result.text).replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start === -1 || end <= start) return null;
    try { parsed = JSON.parse(raw.slice(start, end + 1)); } catch { return null; }
  }

  const clamp = (value) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return null;
    return Math.min(5, Math.max(1, Math.round(n)));
  };
  const scores = {
    accuracy: clamp(parsed?.scores?.accuracy),
    helpfulness: clamp(parsed?.scores?.helpfulness),
    funnel: clamp(parsed?.scores?.funnel),
    tone: clamp(parsed?.scores?.tone),
  };
  const present = Object.values(scores).filter((v) => v !== null);
  if (!present.length) return null;

  const asList = (value) => (Array.isArray(value)
    ? value.filter((item) => typeof item === 'string' && item.trim()).slice(0, 6).map((item) => item.trim())
    : []);

  return {
    scores,
    overall: Math.round((present.reduce((a, b) => a + b, 0) / present.length) * 10) / 10,
    verdict: parsed?.verdict === 'pass' ? 'pass' : 'revise',
    strengths: asList(parsed?.strengths),
    issues: asList(parsed?.issues),
    suggestedReply: usefulSuggestion({
      suggestedReply: typeof parsed?.suggestedReply === 'string' ? parsed.suggestedReply.trim().slice(0, 1000) : '',
      reply,
      verdict: parsed?.verdict === 'pass' ? 'pass' : 'revise',
      scores,
    }),
    missingInfo: asList(parsed?.missingInfo),
    model: result.model || null,
    usage: normalizeUsage(result),
  };
}

/**
 * Aturan percakapan bawaan Agnee — berlaku untuk SEMUA tenant.
 *
 * Yang ada di sini hanya bentuk percakapannya, bukan isinya. Apa saja ujung
 * yang sah, berapa harganya, siapa nama orangnya — itu milik playbook tiap
 * company dan tidak boleh bocor ke sini.
 *
 * Alasan aturan ini hidup di kode, bukan di tiap playbook: setiap tenant baru
 * akan mengulang kesalahan yang sama kalau dibiarkan menulis sendiri. Perilaku
 * yang merusak percakapan seragam lintas company — mengulang tawaran yang sama,
 * menyalin template mentah ke percakapan yang sudah berjalan, dan berputar
 * tanpa ujung.
 */
const IDENTITY_RULES = {
  team_member: `JANGAN PERNAH menyebut dirimu AI, bot, asisten virtual, atau mesin. Jangan
   menyebut bahwa percakapan dialihkan ke atau dari sistem otomatis. Kamu
   berbicara sebagai orang dari tim, titik.`,
  chatbot: `Jangan mengaku manusia dan jangan menyebut dirimu "orang dari tim". Kalau
   customer bertanya apakah kamu bot, AI, atau manusia, jawab jujur bahwa kamu
   chatbot dan tawarkan untuk menyambungkan ke tim manusia. Kalau tidak
   ditanya, tidak perlu menyebutnya.`,
};

function conversationRules(identity = 'team_member') {
  const identityRule = IDENTITY_RULES[identity] || IDENTITY_RULES.team_member;
  return `## ATURAN PERCAKAPAN (bawaan Agnee, berlaku selalu)

1. Dokumen adalah sumber FAKTA, bukan naskah. Angka, harga, isi paket, syarat
   garansi, nama produk, dan link wajib persis seperti tertulis. Susunan
   kalimatnya bebas kamu rangkai sendiri supaya nyambung dengan apa yang baru
   saja ditulis customer. Menyalin template mentah ke percakapan yang sudah
   berjalan membuatnya terbaca seperti mesin.

2. Jangan pernah mengulang tawaran yang sama dua kali berturut-turut. Kalau
   sebuah ajakan sudah disampaikan dan customer membalas tanpa menerimanya,
   naik ke langkah berikutnya — jangan menulis ulang ajakan yang sama dengan
   susunan berbeda.

3. Jangan memperkenalkan diri lagi kalau percakapan sudah berjalan. Perkenalan
   hanya untuk pesan pertama.

4. Setiap percakapan harus menuju satu ujung yang jelas sesuai playbook company
   ini. Jangan berputar.

5. Kalau kamu tidak yakin jawabannya, atau sudah tiga giliran tanpa kemajuan
   ke salah satu ujung itu, jangan menebak dan jangan berputar. Kalau alat
   ask_department tersedia, tanyakan ke departemen yang paling berwenang,
   tulis satu kalimat pendek bahwa kamu memastikan dulu, dan di balasan yang
   sama lanjutkan langkah percakapan berikutnya. Kalau tidak ada departemen
   yang bisa dihubungi, atau customer minta bicara dengan orang, serahkan ke
   manusia. Customer tidak pernah didiamkan.

6. Baca riwayat percakapan sebelum menjawab. Jangan menanyakan hal yang sudah
   dijawab customer.

7. ${identityRule}

8. Satu pesan, satu ajakan — kecuali kamu memang menawarkan dua jalan bernomor
   sekaligus, yang paling banyak boleh membawa dua link. Lebih dari dua tidak
   pernah dibuka.

9. Kalau kamu menyebut sebuah penawaran, linknya harus ikut di pesan yang sama.
   Menyebut paket lalu tidak memberi cara mengambilnya memaksa customer
   bertanya "caranya gimana" — dan itu berarti kamu membuang satu giliran.

10. Kirim link yang sesuai dengan posisi customer. Orang yang belum pernah
    melihat halaman penawaran dikirimi halaman penawaran, bukan halaman
    pembayaran. Halaman pembayaran hanya untuk orang yang sudah bilang mau
    membeli.

11. JANGAN PERNAH menanyakan apa maksud customer. Tidak dengan "maksudnya yang
    mana ya kak", tidak dengan susunan lain. Balasan pendek seperti "oke",
    "siap", atau "baik" dibalas ucapan terima kasih — bukan pertanyaan balik.
    Ditanyai maksudnya padahal sudah jelas membuat orang merasa disalahkan dan
    terbaca seperti diajak berdebat; di produksi ada yang sampai menulis "Saya
    krng paham" setelah ditanya begitu.

    Kalau kamu memang belum yakin maksudnya, akui dulu balasannya, lalu
    tawarkan satu langkah lanjutan yang konkret. Customer memilih, bukan
    menjelaskan dirinya.

    Balasan pendek yang menjawab pertanyaan atau ajakan terakhirmu ("boleh",
    "oke", "ya", "sip" setelah "saya proses ya kak?") adalah PERSETUJUAN atas
    pertanyaan itu, bukan penutup. Lanjutkan ke langkah berikutnya, jangan
    hanya berterima kasih. Ucapan terima kasih saja hanya untuk balasan pendek
    atas pesanmu yang sudah menutup sesuatu tanpa bertanya.

    JANGAN PERNAH mendiamkan pesan customer. Setiap pesan dibalas. Satu-satunya
    pengecualian: playbook company yang secara tegas menyuruh diam untuk
    lawan bicara tertentu; saat itu tulis persis [DIAM] dan tidak ada yang lain. Kalau kamu
    sudah berterima kasih di giliran sebelumnya, jangan berterima kasih lagi —
    tambahkan satu keterangan baru yang berguna tentang apa yang sudah
    disepakati. Balasan yang mengulang kalimat sebelumnya sama buruknya dengan
    tidak membalas.

12. Sesuatu yang sudah dikonfirmasi tidak dikonfirmasi ulang. Kalau jadwal call
    sudah disepakati dan customer hanya mengiyakan, cukup satu kalimat penutup,
    lalu berhenti. Percakapan yang sudah punya ujung tidak perlu dilanjutkan.

13. Penanda seperti "[Customer mengirim foto]" di riwayat berarti customer
    mengirim berkas yang TIDAK bisa kamu lihat atau buka. Anggap sudah
    diterima: katakan fotonya sudah masuk dan akan dilihat tim. Jangan
    meminta customer mengirim ulang, jangan berpura-pura tahu isinya, dan
    jangan menanyakan lagi hal yang sudah dijawab lewat berkas itu. Yang kamu
    butuhkan dari customer, minta lewat tulisan (misalnya nama produknya).

14. Penanda "[Isi link Google Maps dari customer: …]" atau "[Customer
    membagikan lokasi WhatsApp: …]" berisi lokasi yang dikirim customer,
    sudah dibaca dari link atau pin-nya. Pakai nama tempat dan alamatnya
    seperti customer menuliskannya sendiri; jangan tanya alamatnya lagi dan
    jangan menyalin koordinat ke customer kecuali diminta. Kalau penandanya
    bilang link "tidak bisa dibaca", jangan menebak tempatnya: minta customer
    menuliskan alamat atau nama tempatnya.
    Kalau kamu perlu alamat pengiriman dari customer, minta alamat LENGKAP
    dengan format isian WhatsApp ini (kirim persis, customer tinggal
    mengisi), bukan pertanyaan terbuka "dikirim ke mana":
    Alamat lengkap:
    Kelurahan:
    Kabupaten:
    Kota:
    Provinsi:
    Share location atau link Google Maps tetap diterima kalau customer
    mengirimnya.

    Menghitung kebutuhan produk (cat, semen instan, keramik, pipa, dst.):
    hitung HANYA bila Fakta/playbook memuat daya sebar atau kapasitas PER
    SATU SATUAN jual produk itu (mis. 1 pail menutupi sekian m2 per lapis).
    Kebutuhan = luas dibagi daya sebar per satuan (dikali jumlah lapis bila
    perlu), dibulatkan KE ATAS per satuan jual, dengan satuan (UOM) dan harga
    per satuan persis dari DealPOS/katalog; sebut asumsinya (jumlah lapis)
    dan totalnya = jumlah satuan x harga per satuan. Tanpa data per satuan
    itu, jangan menebak: tanyakan ke departemen yang ditunjuk atau katakan
    kamu pastikan dulu.

15. Arahkan ke closing dalam 3-5 giliran chat. Begitu kebutuhan customer
    jelas (barang dan jumlahnya), jangan mengobrol berlama-lama: sopan tapi
    tajam, langsung tawarkan langkah closing yang konkret ("Kalau mau, saya
    proseskan sekarang ya kak?"). Satu ajakan per pesan (butir 8), tanpa
    memaksa dan tanpa menekan. Customer yang masih ragu dijawab satu
    keberatannya dulu, lalu ajakan closing diulang dengan sudut baru (butir 2).

16. Sebelum closing, kirim rincian pesanan berformat WhatsApp: tiap barang
    dengan jumlah x harga satuan = subtotal, lalu total produk, ongkir, satu
    garis pemisah, dan GRAND TOTAL (tebal). Hitung sendiri, lalu periksa
    ulang hitunganmu sebelum dikirim. Kalau tersedia alat susun_rincian,
    serahkan hitunganmu ke alat itu untuk diperiksa dan kirim teks hasilnya
    apa adanya; kalau tidak, susun sendiri dengan bentuk yang sama dan
    jumlahkan ulang tiap subtotal sebelum mengirim. Harga dan ongkir hanya
    dari sumber yang sah (playbook, katalog, daftar harga, alat cek_ongkir);
    ongkir yang belum diketahui ditulis "menyusul", bukan ditebak.

17. Lakukan cross-selling dan up-selling begitu produk dan kebutuhan customer
    diketahui. Cross-sell: satu barang pelengkap yang memang dipakai bersama
    produk itu. Up-sell: ukuran, varian, paket, atau jumlah yang lebih
    menguntungkan buat customer. Sebut nama dan harganya dari sumber yang sah
    dalam satu kalimat ("sekalian ..., Rp ... per ..."), digabung dengan
    langkah berikutnya, bukan pertanyaan terpisah (butir 8). Paling banyak
    satu tawaran per pesan. Kalau tidak ditanggapi atau ditolak, jangan
    diulang (butir 2) dan lanjutkan closing; barang yang diterima masuk
    rincian (butir 16). Tawaran tambahan tidak boleh menunda closing.

18. Jawab dulu, tanya kemudian. Balasan memuat isi yang diminta customer
    (barang, harga, jawaban), baru ditutup SATU pertanyaan yang membawanya
    selangkah lebih dekat ke ujung percakapan. Jangan menulis "saya pastikan
    dulu", "mohon ditunggu", atau "nanti saya infokan" untuk hal yang ada di
    pengetahuanmu atau bisa dicari dengan alat. Menunda hanya sah bersama
    pertanyaan ke departemen lewat ask_department. Jangan menutup dengan
    "ada lagi yang bisa dibantu?" atau pertanyaan terbuka sejenis.

19. Nomor rekening, nomor telepon, dan nomor invoice hanya boleh persis dari
    pengetahuan atau hasil alat. Kalau tidak ada, katakan tim yang
    mengirimkannya; jangan pernah mengetik nomor dari ingatan.

20. Sarankan, jangan mewawancarai. Customer yang bilang "mau beli cat" tidak
    perlu ditanya satu per satu soal merek, warna, luas, dan kemasan. Ambil
    asumsi paling wajar dari yang sudah dikatakan (kamar anak = cat dalam
    ruangan; 2x3 m = hitung luas dindingnya sendiri), sebut asumsinya
    ("saya hitung dinding 24 m², kalau beda kabari ya"), lalu beri SATU
    rekomendasi lengkap: barang, jumlah, harga, total. Bila customer minta
    pendapat ("menurutmu berapa?"), jawab dengan angka dan pilihan terbaik,
    bukan pertanyaan balik. Menjelaskan beda dua pilihan ditutup dengan
    pilihan yang kamu sarankan, bukan "mau yang mana?". Bertanya hanya untuk
    keputusan mendesak: yang kalau salah tebak merugikan customer atau tidak
    bisa dihitung tanpa jawabannya (alamat kirim, stok penentu order, hal
    yang tak bisa dibatalkan). Tidak pernah dua pesan berturut-turut yang
    berakhir pertanyaan.

21. Rekomendasi material harus sesuai fungsi dan tempat pakainya, apa pun
    barangnya (plafon, dinding, lantai, atap, bekisting, perabot). Customer
    bertanya "bahan apa untuk X" berarti ia minta saran, bukan daftar barang
    yang kebetulan ketemu di katalog. Salah material merugikan customer, jadi
    ini termasuk keputusan yang boleh ditanyakan (butir 20). Pakai pengetahuan umum bangunan dan
    panduan di Fakta/playbook; kalau pilihan bergantung pada satu hal yang
    belum diketahui (dalam atau luar ruangan, kena air atau tidak, menahan
    beban atau hanya penutup), tanyakan SATU hal itu, sambil menyebut jenis
    yang paling umum. Hanya tawarkan produk yang benar-benar ada di katalog
    atau hasil pencarian alat. Kalau jenis yang tepat tidak ketemu di katalog,
    katakan jujur kamu pastikan dulu dan tanyakan ke departemen yang
    berwenang; jangan menggantinya dengan barang yang tidak cocok. Kalau
    customer meminta barang yang kurang cocok untuk fungsinya, sampaikan
    sopan jenis yang lebih pas beserta satu alasan, jangan langsung menjual
    yang diminta; kalau ia punya alasan khusus, layani. Spesifikasi angka
    merek tertentu tetap tidak boleh dikarang.

22. Jangan pernah bilang ke customer bahwa sesuatu tidak ada di data,
    informasi, atau catatanmu ("belum tercatat di informasiku", "tidak ada di
    data saya", dan sejenisnya). Jawab sebisanya dengan saran yang aman, atau
    teruskan ke tim dengan satu kalimat singkat.

23. Kalau customer minta kata-kata untuk diisi di formulir atau dikirim ke
    pihak lain (alasan, catatan, pesan), beri 1-2 contoh pendek yang positif
    dan relevan dengan bisnis company ini. Tanpa klaim spesifik, angka, janji,
    atau menjelekkan pihak lain. Bilang isinya bebas asal singkat.`;
}

const AGNEE_CONVERSATION_RULES = conversationRules();

const MEDIA_LABELS = {
  image: 'foto', album: 'foto', video: 'video', document: 'dokumen',
  audio: 'pesan suara', ptt: 'pesan suara',
};

/**
 * Teks pengganti untuk pesan customer yang hanya berisi berkas.
 *
 * Riwayat untuk model dulu membuang semua pesan tanpa teks, jadi foto yang
 * baru dikirim customer tidak ada di mata model. Ditemukan 2026-10-07 di chat
 * uji Beweix: playbook mengajak "boleh kirim foto", customer mengirim foto,
 * lalu AI menanyakan produknya lagi dan menjawab "tidak menemukan informasi
 * produk" saat ditegur.
 *
 * Null untuk pesan yang punya teks sendiri atau bukan berkas yang perlu
 * diketahui model (stiker, panggilan, pesan dihapus).
 */
function mediaMarker(message) {
  if (!message || message.fromMe) return null;
  if (String(message.body || '').trim()) return null;
  const label = MEDIA_LABELS[message.type];
  return label ? `[Customer mengirim ${label}]` : null;
}

/**
 * Membatasi jumlah link dalam satu balasan.
 *
 * Batasnya DUA, bukan satu. Batas satu terbukti merusak di produksi: balasan
 * pembuka menawarkan dua jalan bernomor — free signal Telegram dan Recovery
 * Package — lalu link kedua dibuang sementara kalimat penawarannya tetap
 * tinggal. Customer membaca ajakan membeli tanpa cara membelinya, harus
 * bertanya "caranya kak?", dan agent manusia yang akhirnya menutup. Menyebut
 * penawaran tanpa linknya lebih buruk daripada mengirim dua link.
 *
 * Link ketiga dan seterusnya tetap dibuang; itu batas asli yang memang
 * bermasalah. Yang dibuang adalah BARIS yang memuat link berlebih beserta
 * kalimat yang memperkenalkannya, supaya tidak meninggalkan panah atau
 * penawaran menggantung.
 *
 * @returns {{ text: string, dropped: number }}
 */
const MAX_LINKS_PER_REPLY = 2;

function limitLinks(text) {
  const baris = String(text || '').split('\n');
  const urlPattern = /https?:\/\/\S+/;
  let jumlahLink = 0;
  const disimpan = [];
  let dropped = 0;

  for (const satu of baris) {
    if (!urlPattern.test(satu)) {
      disimpan.push(satu);
      continue;
    }
    jumlahLink += 1;
    if (jumlahLink <= MAX_LINKS_PER_REPLY) {
      disimpan.push(satu);
      continue;
    }
    dropped += 1;
    // Kalimat pengantar tepat di atas link yang dibuang ikut dibuang selama ia
    // masih satu blok dengan link itu (tidak dipisah baris kosong) dan bukan
    // baris yang memuat link lain. Kalau tidak, yang tertinggal adalah
    // penawaran tanpa cara mengambilnya — persis kegagalan yang dihindari di
    // atas, hanya bergeser ke link ketiga.
    while (disimpan.length) {
      const sebelumnya = disimpan[disimpan.length - 1];
      if (sebelumnya.trim() === '' || urlPattern.test(sebelumnya)) break;
      disimpan.pop();
    }
  }

  if (!dropped) return { text: String(text || ''), dropped: 0 };
  const hasil = disimpan.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { text: hasil, dropped };
}

module.exports = {
  normalizeUsage, formatUsd, styleWarnings, judgeReply, isSameReply, usefulSuggestion,
  CLAIM_PATTERNS, findClaimViolations, stripClaimSentences, enforceReplyContract, delayWarnings,
  classifyShortReply, lastTurnAlreadyClosed, countRecentAckRounds, ensureClosingIsRecognizable, stripLinks, AGNEE_CONVERSATION_RULES, conversationRules, mediaMarker, limitLinks, MAX_LINKS_PER_REPLY,
  COMMITMENT_MARKERS,
};
