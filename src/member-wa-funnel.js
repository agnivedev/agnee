'use strict';

const crypto = require('node:crypto');

/*
 * Funnel WhatsApp Bull Babe (plan 1 Des 2026, bagian 9-10):
 *   iklan/situs -> WA dengan teks prefill "saya mau mendaftar akun <Broker>" /
 *   "I want to register a <Broker> account" -> Rosa tanya-jawab (satu pertanyaan per pesan)
 *   -> akun member dibuat dari chat (member-create.js) -> daftar/pindah IB -> ajukan_connect
 *   -> deposit -> trading -> rebate pertama -> share link.
 *
 * Modul ini murni (tanpa database): daftar broker, deteksi prefill dan bahasa, mesin
 * tanya-jawab (pertanyaan berikutnya + arahan per jawaban), catatan untuk prompt, alat
 * catat_funnel, dan klien event `bb/v1/agnee/event`. Penyimpanan ada di
 * member-wa-funnel-store.js.
 *
 * Konfigurasi (env), mati bawaan:
 *   MEMBER_FUNNEL_WA_ENABLED  harus "1": deteksi prefill, catatan funnel, alat catat_funnel
 *   MEMBER_FUNNEL_COMPANY     slug/id company (bawaan MEMBER_CONNECT_COMPANY / MEMBER_LOOKUP_COMPANY)
 *   MEMBER_EVENT_URL          https://…/wp-json/bb/v1/agnee/event (kosong = event tidak dikirim)
 *   MEMBER_CREATE_URL         https://…/wp-json/bb/v1/agnee/member-create (kosong = alat daftar_member tidak ada)
 *   MEMBER_FUNNEL_SECRET      secret tulis (bawaan MEMBER_CONNECT_SECRET = opsi WP bb_agnee_connect_secret)
 *
 * Nomor WhatsApp selalu dari JID chat, tidak pernah dari argumen model.
 */

const memberGuideImage = require('./member-guide-image.js');
const relativeTime = require('./relative-time.js');

const TIMEOUT_MS = 8000;
const ACCOUNT_PATH_MESSAGE_KEYS = ['broker_signup', 'broker_move', 'broker_move_tim', 'broker_check', 'broker_move_hubungkan', 'akun_tercatat'];

/* ── Broker ──────────────────────────────────────────────────────────── */

// mode: auto = dicek otomatis (proven); guided = terpandu tim; hold = ditunda.
// Link /go/<slug>/ = redirect resmi situs ke link IB (dicek 1 Des 2026, semuanya 302 ke link IB).
/*
 * Isian wizard Hubungkan broker per broker (`number`, `uid`): salinan BBFX_Broker_Fields::rules() di plugin bullbabe
 * (bull-babe-fx-social/includes/class-bbfx-broker-fields.php, dicek 15 Des 2026). number 'required' = nomor akun trading
 * (KVB/Dupoin: UID portal) wajib sebelum akun bisa dicek; tanpa `number` = cukup email login, nomor boleh menyusul.
 * cek_member/member_snapshot belum mengirim aturan ini, jadi salinannya di sini; teks WA = teks email (arahan Hanny 15 Des).
 */
const BROKERS = {
  valetax: { name: 'Valetax', slug: 'valetax', mode: 'auto', aliases: ['valetax', 'valetax indonesia'] },
  exness: { name: 'Exness', slug: 'exness', mode: 'auto', aliases: ['exness', 'exnes'] },
  puprime: { name: 'PU Prime', slug: 'pu-prime', mode: 'auto', number: 'required', aliases: ['pu prime', 'puprime', 'pu-prime', 'pu'] },
  vtmarkets: { name: 'VT Markets', slug: 'vt-markets', mode: 'auto', aliases: ['vt markets', 'vtmarkets', 'vt market', 'vt-markets', 'vt'] },
  vantage: { name: 'Vantage', slug: 'vantage', mode: 'auto', aliases: ['vantage', 'vantage markets', 'vantage fx'] },
  ultima: { name: 'Ultima', slug: 'ultima', mode: 'auto', aliases: ['ultima', 'ultima markets', 'ultimamarkets'] },
  hfm: { name: 'HFM', slug: 'hfm', mode: 'auto', number: 'required', aliases: ['hfm', 'hf markets', 'hfmarkets', 'hotforex', 'hot forex'] },
  kvb: { name: 'KVB', slug: 'kvb', mode: 'guided', number: 'required', uid: true, aliases: ['kvb', 'kvb prime', 'kvb kunlun'] },
  dupoin: { name: 'Dupoin', slug: 'dupoin', mode: 'guided', number: 'required', uid: true, aliases: ['dupoin', 'dupoin futures'] },
  mahadana: { name: 'Mahadana', slug: 'mahadana', mode: 'guided', aliases: ['mahadana', 'mahadana asta berjangka', 'mahadana online'] },
  tmgm: { name: 'TMGM', slug: null, mode: 'hold', aliases: ['tmgm'] },
};

const SITE = 'https://bullbabecapital.com';

/** Broker dari key atau nama tampilan ('Vantage', 'PU Prime'). */
function brokerOf(keyOrName) {
  if (!keyOrName) return null;
  if (BROKERS[keyOrName]) return BROKERS[keyOrName];
  const n = String(keyOrName).toLowerCase().replace(/[^a-z0-9]/g, '');
  return Object.values(BROKERS).find((b) => b.name.toLowerCase().replace(/[^a-z0-9]/g, '') === n) || null;
}

/**
 * Isian wizard Hubungkan broker untuk satu broker, sama dengan email langkah (BBFX_Broker_Fields): nomor akun trading
 * (KVB/Dupoin: UID) wajib hanya untuk broker yang mewajibkannya; broker lain cukup email login, nomor boleh menyusul.
 */
function wizardFields(keyOrName, lang = 'id') {
  const bk = brokerOf(keyOrName);
  const name = bk?.name || String(keyOrName || 'broker');
  if (bk?.number === 'required') {
    const noun = bk.uid ? 'UID' : (lang === 'en' ? 'trading account number' : 'nomor akun trading');
    return lang === 'en'
      ? `your ${name} login email and ${noun} (the ${noun} is required for ${name})`
      : `email login ${name} dan ${noun} (${noun} wajib untuk ${name})`;
  }
  return lang === 'en'
    ? `just your ${name} login email; the trading account number can come later`
    : `cukup email login ${name}; nomor akun trading boleh menyusul`;
}

/**
 * Penyebab umum akun belum terhubung, sama dengan email "belum terhubung" sesudah 72 jam (BB_Notify, 15 Des 2026).
 * Dipakai bila member bertanya kenapa akunnya belum terhubung.
 */
const NOT_CONNECTED_REASONS_ID = 'Bila member bertanya kenapa akunnya belum terhubung dan cek_member tidak menunjukkan Connected untuk broker itu: jelaskan tiga penyebab yang paling sering (sama dengan email Bull Babe): (1) akun broker belum dibuat lewat link Bull Babe, (2) daftar broker pakai email lain dari email akun Bull Babe (bisa dibereskan member sendiri: ubah email akun broker di app menu Broker https://app.bullbabecapital.com/#broker, lalu dicek ulang otomatis; teruskan ke tim hanya bila sesudah itu tetap belum terhubung), atau (3) akunnya masih di bawah IB lain. Minta member cerita mana yang paling cocok (balas di chat ini), lalu bantu sesuai jawabannya (link daftar, wizard Hubungkan broker, atau langkah pindah IB). Jangan menebak penyebabnya, jangan meminta email/nomor akun dikirim ke chat, dan jangan menjanjikan waktu.';

/*
 * Panduan pindah IB statis per broker, salinan manifest situs (bullbabe: plugin/bull-babe-fx-elementor/assets/panduan-ib/
 * manifest.json, dicek 11 Des 2026). Dipakai bila WP tidak mengirim guide_link_url / guide_image_urls (member tak dikenali
 * WP, nomor @lid belum terpetakan, WP belum ter-deploy). Data WP menang bila ada. Broker tanpa entri = tanpa link/gambar.
 */
const GUIDE_ASSET_BASE = `${SITE}/wp-content/plugins/bull-babe-fx-elementor/assets/panduan-ib/`;
const STATIC_GUIDES = {
  vantage: { link: 'https://secure.vtg-mkt-apac.com/profile/transfer-ib-affiliate', images: ['vantage.jpg', 'vantage-2.jpg'] },
  puprime: { link: 'https://myaccount.puprime.pro/profile/transfer-ib-affiliate', images: ['pu-prime.jpg'] },
  // VT Markets (situs PR #133): gambar contoh dari portal satu keluarga, tampilannya bisa sedikit berbeda.
  vtmarkets: { link: 'https://myaccount.idvtmarkets.com/profile/transfer-ib-affiliate', images: ['vt-markets.jpg', 'vt-markets-2.jpg'], similar: true },
  // Valetax (manifest situs, dicek 14 Des 2026): halaman Mitra Saya + gambar "Ganti Mitra". Dulu tak ada di sini, jadi
  // chat @lid yang belum terpetakan ke WP (S1 Hanny 14 Des) tidak mendapat link maupun gambar.
  valetax: { link: 'https://ma.valetax-indonesia.com/user/settings/partner', images: ['valetax.jpg'] },
  // Ultima (keputusan Hanny 14 Des 2026): Transfer IB/CPA, kode IB 33823763. Manifest situs bertentangan (halaman Support + tiket,
  // ultima.jpg = form tiket), tetapi keputusan tetap Transfer IB. URL halaman Transfer IB Ultima tidak ada di sumber lokal, jadi
  // TANPA link halaman (tidak mengarang URL); gambar contoh = portal satu keluarga (VT Markets), tampilan di Ultima bisa sedikit beda.
  ultima: { link: null, images: ['vt-markets.jpg', 'vt-markets-2.jpg'], similar: true },
  // Portal tanpa menu pindah IB sendiri: pindah lewat support broker (manifest situs, bullbabe PR #137, dicek 14 Des 2026).
  // Tanpa kode IB: yang tercatat hanya tempat menghubungi support. Ultima TIDAK dimasukkan: manifest dan MOVE_IB saling
  // bertentangan (lihat PR), menunggu keputusan Hanny.
  exness: { link: 'https://my.extrade.global/pa/support_hub/help_center', images: ['exness.jpg'], support: true },
  hfm: { link: 'https://my.hfmtrade-ind.com/', images: ['hfm.jpg'], support: true },
  kvb: { link: 'https://portal.kvb.co.id/im', images: ['kvb.jpg'], support: true },
  dupoin: { link: 'https://portal.dupoin.co.id/im', images: ['dupoin.jpg'], support: true },
};

/*
 * Gambar "buka akun baru" per broker (jalur akun baru). Fallback statis dipakai bila WP tidak mengirim
 * guide_open_image_urls (chat @lid belum terpetakan, member belum dikenal WP); kiriman WP tetap menang.
 */
const STATIC_OPEN_GUIDES = {
  // Salinan manifest situs `open.images` (bullbabe PR #139, dicek 12 Des 2026); urutan persis manifest.
  vantage: { images: ['vantage-buka.jpg', 'vantage-buka-2.jpg'] },
  puprime: { images: ['pu-prime-buka.jpg', 'pu-prime-buka-2.jpg'] },
  ultima: { images: ['ultima-buka.jpg', 'ultima-buka-2.jpg'] },
  vtmarkets: { images: ['vt-markets-buka.jpg'] },
  valetax: { images: ['valetax-buka.jpg', 'valetax-tetapkan.jpg'] },
  exness: { images: ['exness-buka.jpg', 'exness-buka-2.jpg'] },
};
function openGuideImages(state = {}) {
  const wp = memberGuideImage.imageUrlsFrom({ guide_image_urls: state.wp?.guide_open_image_urls });
  if (wp.length) return wp;
  const fb = STATIC_OPEN_GUIDES[state.broker] || null;
  return fb ? fb.images.map((f) => GUIDE_ASSET_BASE + f).slice(0, memberGuideImage.MAX_IMAGES) : [];
}

/** Link Transfer IB dan daftar gambar untuk broker ini: kiriman WP bila ada, selain itu fallback statis. */
function guideAssets(state = {}) {
  const wp = state.wp || {};
  const fallback = STATIC_GUIDES[state.broker] || null;
  const wpImages = memberGuideImage.imageUrlsFrom(wp);
  return {
    link: memberGuideImage.safeLinkUrl(wp.guide_link_url) || (fallback ? fallback.link : null),
    images: wpImages.length ? wpImages : (fallback ? fallback.images.map((f) => GUIDE_ASSET_BASE + f).slice(0, memberGuideImage.MAX_IMAGES) : []),
  };
}

function normBrokerText(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Teks bebas -> kunci broker, atau null. Cocok utuh dengan alias (bukan substring sembarang). */
function brokerKey(text) {
  const t = normBrokerText(text);
  if (!t) return null;
  for (const [key, b] of Object.entries(BROKERS)) {
    if (b.aliases.some((a) => t === a)) return key;
  }
  // "akun valetax mt5", "exness standard": alias sebagai kata utuh di awal.
  for (const [key, b] of Object.entries(BROKERS)) {
    if (b.aliases.some((a) => a.length >= 3 && new RegExp(`(^| )${a}( |$)`).test(t))) return key;
  }
  return null;
}

function goLink(key) {
  const b = BROKERS[key];
  return b?.slug ? `${SITE}/go/${b.slug}/` : null;
}

const GO_LINK_RE = /^https:\/\/bullbabecapital\.com\/go\/[a-z0-9-]+\/$/;
const APP_CONNECT = 'https://app.bullbabecapital.com/#connect';
/*
 * Aturan 14 Des 2026 (Hanny): tiap kali Rosa menyebut "app", "Connect account" atau "wizard Hubungkan broker", link
 * APP_CONNECT WAJIB ada di pesan yang sama, dengan penjelasan singkat bahwa itu WEB app yang dibuka di browser
 * (bukan aplikasi yang diunduh). Tes 14 Des: balasan "buka app lalu Connect account" tanpa link membuat orang mengira
 * itu aplikasi mobile.
 */
const APP_NOTE = {
  id: '(web app yang dibuka di browser seperti Chrome/Safari, login pakai email Bull Babe; bukan aplikasi yang diunduh dari App Store/Play Store)',
  en: '(a web app you open in your browser, like Chrome or Safari, and log in with your Bull Babe email; not an app to download from the App Store or Play Store)',
};
const APP_LOGIN = 'https://app.bullbabecapital.com';
const appLink = (lang = 'id', url = APP_CONNECT) => `${url} ${APP_NOTE[lang === 'en' ? 'en' : 'id']}`;
// Aturan umum (14 Des 2026, Hanny): instruksi Rosa selalu disertai link dan/atau gambar bila ada; tanpa itu jujur + tim.
const LINK_RULE_ID = 'ATURAN LINK DAN GAMBAR: (a) setiap langkah yang menyuruh member ke suatu halaman (dashboard Bull Babe, portal broker, daftar, Transfer IB, deposit, KYC, cari nomor akun) memuat URL langsung ke halaman itu bila URL-nya ada; jangan hanya menyebut nama halaman atau menu. (b) Bila ada gambar panduan untuk langkah itu, sebut satu kalimat singkat bahwa contoh gambarnya menyusul (bukan "di bawah"). (c) Bila tidak ada link atau gambar untuk langkah itu, katakan apa adanya dan tawarkan "Aku teruskan ke tim ya"; jangan mengarang URL. (d) Hanya pakai link yang tertulis di catatan funnel, playbook, atau kiriman sistem (link /go/, Transfer IB, link #connect, video); jangan menebak URL portal broker.';
// Deposit = menyetor ke akun trading di BROKER. Rosa boleh dan harus mengarahkan caranya (14 Des 2026, Hanny); larangan tetap: mendesak, nominal, janji hasil.
const DEPOSIT_RULE_ID = 'ATURAN DEPOSIT: deposit = menyetor ke akun trading di BROKER (bukan ke Bull Babe). Bila member bertanya cara deposit atau isi saldo, jelaskan singkat: login ke portal broker, menu Deposit/Fund, pilih metode yang tersedia, ikuti petunjuk di layar; sertakan link halaman deposit broker itu HANYA bila ada di catatan funnel, playbook, atau kiriman sistem (jangan menebak URL); sebut contoh gambar menyusul HANYA bila gambarnya memang ada; tanpa link/gambar katakan apa adanya dan tawarkan "Aku teruskan ke tim ya". Tanpa nominal, tanpa mendesak setor, tanpa janji profit. Deposit minimal diteruskan ke tim.';
const APP_MENTION_RE = /\bapp\b|wizard Hubungkan broker|Connect (?:account|broker)/i;
/** Teks (pesan atau arahan) yang menyebut app/Connect/wizard tapi tanpa link + "browser": tambahkan link dan penjelasan. */
function withAppLink(text, lang = 'id') {
  const t = String(text ?? '');
  if (!t || !APP_MENTION_RE.test(t)) return t;
  if ((t.includes(APP_CONNECT) || t.includes(APP_LOGIN)) && /browser/i.test(t)) return t;
  return `${t}${t.includes(APP_CONNECT) ? '' : ` Link: ${APP_CONNECT}`} ${APP_NOTE[lang === 'en' ? 'en' : 'id']}`.replace(/\s+$/, '');
}
const CONNECT_VIDEO = 'https://youtu.be/EHt2E3863M4'; // video cara hubungkan akun (YouTube Bull Babe, 4 langkah)

/* ── Tahap dari WordPress (kontrak 4 Des 2026) ───────────────────────── */

// WP mengirim tahap ringkas member di respons event/member-create, di cek_member, dan di sinkron tahap:
// broker_signup (akun Bull Babe jadi, akun broker belum dibuat) | broker_move | broker_check | no_account | pending | connected | trading.
// Tiga jalur akun broker (keputusan Hanny 10 Des 2026): broker_signup = belum punya akun, broker_move = sudah punya
// tapi masih di IB lain, broker_check = sudah punya tapi tidak tahu IB-nya. Ketiganya pra-Connected.
const WP_STAGES = ['broker_signup', 'broker_move', 'broker_check', 'no_account', 'pending', 'connected', 'trading'];
const ACCOUNT_PATH_STAGES = ['broker_signup', 'broker_move', 'broker_check'];

/** Rapikan {stage, broker, broker_url, guide_image_url} dari WP. broker_url hanya link /go/ resmi; selain itu dibuang. */
function wpStageInfo(body) {
  if (!body || typeof body !== 'object') return null;
  const stage = WP_STAGES.includes(body.stage) ? body.stage : null;
  if (!stage) return null;
  const broker = typeof body.broker === 'string' ? brokerKey(body.broker.slice(0, 40)) : null;
  const url = typeof body.broker_url === 'string' && GO_LINK_RE.test(body.broker_url) ? body.broker_url : null;
  // Gambar panduan pindah IB hanya relevan di jalur sudah-punya-akun; URL di luar bullbabecapital.com dibuang.
  const move = ['broker_move', 'broker_check'].includes(stage);
  const images = move ? memberGuideImage.imageUrlsFrom(body) : [];
  const link = move ? memberGuideImage.safeLinkUrl(body.guide_link_url) : null;
  // Gambar "buka akun baru" (12 Des 2026): hanya tahap broker_signup, kiriman WP guide_open_image_urls.
  const open = stage === 'broker_signup' ? memberGuideImage.imageUrlsFrom({ guide_image_urls: body.guide_open_image_urls }) : [];
  const topics = memberGuideImage.topicsFrom(body);
  return {
    stage, ...(broker ? { broker } : {}), ...(url ? { broker_url: url } : {}),
    ...(images.length ? { guide_image_url: images[0], guide_image_urls: images } : {}), ...(link ? { guide_link_url: link } : {}),
    ...(open.length ? { guide_open_image_urls: open } : {}),
    ...(topics ? { guide_topics: topics } : {}),
  };
}

/* ── Prefill dan bahasa ──────────────────────────────────────────────── */

// Teks prefill dikunci di situs (plan 2.2, D2; tiga jalur 10 Des 2026). Toleran terhadap huruf besar, spasi ganda,
// koma/tanda baca, dan "daftar" vs "mendaftar". Jalur: new (belum punya akun), other_ib (punya, masih di IB lain),
// unknown_ib (punya, tidak tahu IB-nya).
const GREET = '(?:halo|hai|hi|min|kak)?[\\s,!]*';
const PREFILL_ID = new RegExp(`^\\s*${GREET}saya\\s+(?:mau|ingin|pengen)\\s+(?:mendaftar|daftar)\\s+akun\\s+(.{2,40}?)\\s*[.!?]*\\s*$`, 'i');
const PREFILL_EN = new RegExp(`^\\s*(?:hi|hello|hey)?[\\s,!]*i\\s+(?:want|would\\s+like|wanna)\\s+to\\s+register\\s+(?:an?\\s+)?(.{2,40}?)\\s+account\\s*[.!?]*\\s*$`, 'i');
const PREFILL_ID_OTHER = new RegExp(`^\\s*${GREET}saya\\s+(?:sudah|udah)\\s+punya\\s+akun\\s+(.{2,40}?)[\\s,;]*(?:tapi|namun)\\s+masih\\s+(?:di|ada\\s+di)\\s+ib\\s+lain\\s*[.!?]*\\s*$`, 'i');
const PREFILL_ID_UNKNOWN = new RegExp(`^\\s*${GREET}saya\\s+(?:sudah|udah)\\s+punya\\s+akun\\s+(.{2,40}?)[\\s,;]*(?:tapi|namun)\\s+(?:tidak|nggak|gak|ga|belum)\\s+tahu\\s+ib(?:\\s*-?\\s*nya)?\\s*[.!?]*\\s*$`, 'i');
const PREFILL_EN_OTHER = new RegExp(`^\\s*(?:hi|hello|hey)?[\\s,!]*i\\s+already\\s+have\\s+(?:an?\\s+)?(.{2,40}?)\\s+account[\\s,;]*but\\s+(?:it\\s+is|it's|its)\\s+still\\s+(?:under|with|in)\\s+another\\s+ib\\s*[.!?]*\\s*$`, 'i');
const PREFILL_EN_UNKNOWN = new RegExp(`^\\s*(?:hi|hello|hey)?[\\s,!]*i\\s+already\\s+have\\s+(?:an?\\s+)?(.{2,40}?)\\s+account[\\s,;]*but\\s+i\\s+(?:do\\s+not|don't|dont)\\s+know\\s+which\\s+ib\\s+(?:it\\s+is|it's|its)\\s+(?:under|with|in)\\s*[.!?]*\\s*$`, 'i');

const PREFILL_PATTERNS = [
  [PREFILL_ID_OTHER, 'id', 'other_ib'], [PREFILL_ID_UNKNOWN, 'id', 'unknown_ib'],
  [PREFILL_EN_OTHER, 'en', 'other_ib'], [PREFILL_EN_UNKNOWN, 'en', 'unknown_ib'],
  [PREFILL_EN, 'en', 'new'], [PREFILL_ID, 'id', 'new'],
];

/**
 * Pesan pertama dari tombol di situs. Hasil { lang, path ('new' | 'other_ib' | 'unknown_ib'), broker (kunci atau null),
 * brokerText } atau null bila bukan teks prefill. Broker yang tidak dikenal tetap prefill (broker ditanya ulang).
 */
function detectPrefill(text) {
  const line = String(text || '').split(/\r?\n/)[0].slice(0, 160);
  for (const [re, lang, path] of PREFILL_PATTERNS) {
    const m = line.match(re);
    if (!m) continue;
    const brokerText = m[1].replace(/\s+/g, ' ').trim();
    return { lang, path, broker: brokerKey(brokerText), brokerText: brokerText.slice(0, 40) };
  }
  return null;
}

const FREE_MOVE_STUCK = /\b(?:nyangkut|nyantol|tersangkut|stuck|masih\s+(?:di|ada\s+di|ikut|under|dibawah|di\s+bawah)\s+(?:ib|mitra|partner)|(?:di|under|with)\s+(?:ib|mitra|partner)\s+(?:lain|orang|sebelumnya)|(?:another|other)\s+(?:ib|partner|introducing))\b/i;
const FREE_MOVE_VERB = /\b(?:pindah\w*|dipindah\w*|alih\w*|transfer\s+ib|move\s*ib|ganti\s+(?:ib|mitra)|switch(?:ing)?|move|moving|transfer)\b/i;

/**
 * Pesan BEBAS (bukan teks tombol) yang menyebut sebuah broker dan membicarakan pindah IB: "saya sudah punya akun PU Prime tapi
 * kayaknya masih nyangkut di ib lain yah?", "pindah ke HFM aja", "akun Vantage masih di IB lain". Hasil bentuk prefill
 * { lang, path:'other_ib', broker, brokerText, free:true } atau null. Dipakai server untuk berpindah broker dan mengaktifkan jalur
 * pindah IB (link + gambar) seperti tombol (retest …2800 14 Des 2026: pesan bebas PU Prime dijawab tanpa link/gambar).
 * Broker yang dipilih = yang disebut paling akhir; alias < 3 huruf diabaikan agar "pu"/"vt" tidak salah tangkap.
 */
function detectFreeMove(text) {
  const raw = String(text || '').split(/\r?\n/).slice(0, 3).join(' ').slice(0, 300);
  if (!raw.trim() || detectPrefill(raw)) return null;
  if (!FREE_MOVE_STUCK.test(raw) && !FREE_MOVE_VERB.test(raw)) return null;
  const t = ` ${normBrokerText(raw)} `;
  let best = null;
  for (const [key, b] of Object.entries(BROKERS)) {
    for (const a of b.aliases) {
      if (a.length < 3) continue;
      const i = t.lastIndexOf(` ${normBrokerText(a)} `);
      if (i >= 0 && (!best || i > best.i)) best = { key, i, a };
    }
  }
  if (!best) return null;
  return { lang: detectLanguage(raw), path: 'other_ib', broker: best.key, brokerText: BROKERS[best.key].name.slice(0, 40), free: true };
}

/**
 * Broker yang disebut di pesan ini (alias >= 3 huruf, sebutan terakhir menang), tanpa syarat kata kerja. Dipakai hanya untuk
 * menjawab status akun broker itu di giliran ini (16 Des 2026: "akun PU Prime saya belum terhubung" di chat yang tersimpan
 * sebagai Vantage); broker funnel yang tersimpan tidak diubah.
 */
function brokerMentioned(text) {
  const raw = String(text || '').slice(0, 300);
  if (!raw.trim()) return null;
  const t = ` ${normBrokerText(raw)} `;
  let best = null;
  for (const [key, b] of Object.entries(BROKERS)) {
    for (const a of b.aliases) {
      if (a.length < 3) continue;
      const i = t.lastIndexOf(` ${normBrokerText(a)} `);
      if (i >= 0 && (!best || i > best.i)) best = { key, i };
    }
  }
  return best ? best.key : null;
}

const EN_WORDS = /\b(i|i'm|im|you|your|want|register|account|how|what|please|thanks|thank|hello|yes|no|already|have|my|is|are|the|do|does|can)\b/gi;
const ID_WORDS = /\b(saya|aku|kak|mau|daftar|akun|bagaimana|gimana|apa|tolong|terima|kasih|sudah|udah|belum|ya|iya|nggak|gak|tidak|bisa|dong|nih|yg|yang)\b/gi;

/** Tebakan kasar bahasa pesan untuk chat tanpa prefill. Ragu = Indonesia. */
function detectLanguage(text) {
  const t = String(text || '');
  const en = (t.match(EN_WORDS) || []).length;
  const id = (t.match(ID_WORDS) || []).length;
  return en >= 2 && en > id * 1.5 ? 'en' : 'id';
}

/**
 * Bahasa pesan hanya bila yakin ('en' atau 'id'), selain itu null (pesan pendek/netral: "ok", "ya", angka). Memakai hitungan
 * kata yang sama dengan detectLanguage; dipakai supaya bahasa chat (state.lang, sumber caption foto dan teks funnel)
 * mengikuti pelanggan yang berganti bahasa di tengah percakapan (T3 15 Des 2026: chat dimulai Indonesia, lanjut Inggris).
 */
function detectLanguageConfident(text) {
  const t = String(text || '');
  const en = (t.match(EN_WORDS) || []).length;
  const id = (t.match(ID_WORDS) || []).length;
  if (en >= 2 && en > id * 1.5) return 'en';
  if (id >= 2 && id > en * 1.5) return 'id';
  return null;
}

/* ── Tanya-jawab (plan 9.2) ──────────────────────────────────────────── */

const ANSWER_VALUES = {
  paham_rebate: ['sudah', 'belum'],
  punya_akun: ['sudah', 'belum'],
  frekuensi: ['harian', 'mingguan', 'jarang', 'baru_mulai'],
  sudah_deposit: ['sudah', 'belum'],
  sudah_posisi: ['sudah', 'belum'],
  sudah_share: ['sudah', 'belum'],
  // Jalur broker_move / broker_check (10 Des 2026): hasil cek IB akun (bull_babe = terbaca di bawah IB Bull Babe,
  // belum = tidak terbaca di bawah Bull Babe, tidak_bisa_dicek) dan apakah member sudah memindahkan IB-nya.
  ib_status: ['bull_babe', 'belum', 'tidak_bisa_dicek'],
  sudah_pindah_ib: ['sudah', 'belum'],
};
const PRE_CONNECT = ['paham_rebate', 'broker_biasa', 'punya_akun', 'frekuensi'];

const STAGE_RANK = { signup: 0, processing: 1, connected: 2, rebate: 3, wd: 4 };

const SIMULATION = {
  id: 'Contoh simulasi: komisi IB $20 per lot, Kakak trading 10 lot sebulan → komisi $200 → Bull Babe kasih 90% = $180 balik ke Kakak, mau trade-nya profit atau loss. Tanpa Bull Babe: $0.',
  en: 'Simulation example: IB commission $20 per lot, you trade 10 lots a month → $200 commission → Bull Babe gives you 90% = $180 back, whether your trades end in profit or loss. Without Bull Babe: $0.',
};
const RISK = {
  id: 'Trading tetap berisiko. Rebate bukan jaminan profit atau pengganti loss.',
  en: 'Trading is still risky. Rebate is not a guarantee of profit or a replacement for losses.',
};

/** Pertanyaan per kunci (Rosa boleh mengubah kalimatnya; isinya satu pertanyaan). */
const QUESTION = {
  // Satu pertanyaan tanpa daftar opsi (arahan Hanny 1 Des: satu langkah per pesan). Daftar broker ada di playbook bila member bertanya.
  broker: { id: 'Mau daftar akun di broker mana, Kak?', en: 'Which broker would you like to open your account with?' },
  paham_rebate: { id: 'Udah pernah denger soal rebate dari komisi IB belum, Kak?', en: 'Have you heard about getting rebate from the IB commission before?' },
  broker_biasa: { id: 'Biasanya Kakak trading di broker apa?', en: 'Which broker do you usually trade with?' },
  punya_akun: { id: 'Kakak udah punya akun {broker}?', en: 'Do you already have a {broker} account?' },
  frekuensi: { id: 'Seberapa sering Kakak trading? Harian, mingguan, atau baru mau mulai?', en: 'How often do you trade? Daily, weekly, or just getting started?' },
  email: { id: 'Biar rebatenya tercatat atas nama Kakak, boleh kirim nama lengkap sesuai KTP dan email yang mau dipakai? Sebaiknya email yang sama dengan akun {broker} nanti.', en: 'So the rebate is recorded under your name, could you send your full name (as on your ID) and the email you want to use? Ideally the same email as your {broker} account.' },
  sudah_deposit: { id: 'Akun Kakak sudah Connected. Udah deposit di {broker}?', en: 'Your account is Connected. Have you made a deposit at {broker} yet?' },
  sudah_posisi: { id: 'Udah buka posisi pertama di akun itu, Kak?', en: 'Have you opened your first position on that account yet?' },
};

function fill(text, vars) {
  return String(text || '').replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
}

/** Arahan per jawaban, dibaca Rosa (instruksi internal, bukan teks untuk dikutip). */
function guidanceFor(state) {
  const a = state.answers || {};
  const out = [];
  const bk = state.broker ? BROKERS[state.broker] : null;
  if (a.paham_rebate === 'belum' && a.edukasi !== 'terkirim') {
    out.push('Member belum paham rebate: jelaskan singkat bedanya (tanpa Bull Babe rebate-nya 0; lewat Bull Babe tiap trade, profit atau loss, tetap dapat 90% dari komisi IB) dengan SATU contoh simulasi dan kalimat risiko, lalu lanjut ke pertanyaan berikutnya. Kirim edukasi ini sekali saja.');
  }
  if (a.broker_biasa) {
    const usual = brokerKey(a.broker_biasa);
    if (a.broker_biasa === 'belum_pernah') out.push('Member belum pernah trading: tekankan mulai dari akun kecil/Cent sesuai kemampuan sendiri dan risikonya; jangan menyebut nominal deposit.');
    else if (usual && state.broker && usual !== state.broker) {
      out.push(`Member biasa trading di ${BROKERS[usual].name}, beda dari pilihan ${bk?.name || 'sekarang'}. Tanyakan mau lanjut ${bk?.name || 'pilihan itu'} atau pakai ${BROKERS[usual].name} lewat Bull Babe (pindah IB bila jalurnya ada di panduan). Keputusan di member; jangan merekomendasikan broker.`);
    } else if (!usual) {
      out.push('Broker yang biasa dipakai member belum didukung Bull Babe. Sebut broker yang didukung, tanpa menilai broker mana pun, dan tanya mau lanjut dengan broker pilihannya.');
    }
  }
  if (a.frekuensi === 'baru_mulai') out.push('Member baru mau mulai: tekankan akun kecil/Cent dan risiko trading. Tanpa saran lot, entry, atau nominal modal.');
  else if (a.frekuensi === 'harian' || a.frekuensi === 'mingguan') out.push('Member trading aktif: tekankan rebate dihitung dari tiap trade di akun yang Connected.');
  if (bk && bk.mode === 'hold') out.push(`${bk.name} sedang ditunda: belum bisa didaftarkan sekarang. Tawarkan broker lain yang didukung tanpa merekomendasikan satu broker, atau "Aku teruskan ke tim ya".`);
  if (bk && bk.mode === 'guided') out.push(`${bk.name} diproses terpandu tim (tidak otomatis): kirim link daftar, arahkan member menambahkan akunnya di wizard Hubungkan broker ${APP_CONNECT} (data akun diisi di sana, bukan dikirim ke chat), lalu "Aku teruskan ke tim ya". Jangan menjanjikan Connected otomatis.`);
  return out;
}

/**
 * Pendaftar baru sesudah OTP: akun Bull Babe sudah jadi, akun broker belum dibuat. Balasan pertama
 * langsung satu aksi (daftar broker lewat link), tanpa pertanyaan edukasi dan tanpa kata Processing.
 *   - WP bilang broker_signup (respons event, cek_member, atau sinkron tahap), atau
 *   - kompatibilitas sebelum WP ter-deploy: teks terkunci pendaftaran + member sudah ada di WP
 *     (tahap pending/no_account, atau cek_member menemukan member) + belum ada nomor akun/bukti.
 * Member yang akunnya dibuat dari chat ini (memberStatus created) tetap memakai alur tanya-jawab lama.
 */
function accountPath(state = {}) {
  const rank = state.memberStage ? STAGE_RANK[state.memberStage] ?? -1 : -1;
  // Selama/sesudah cek IB diputuskan kode (cek_minta / ib_status), nomor akun di cek_member tidak lagi memutus jalur: akun Connected
  // itulah hasil cek (bull_babe), akun pending ber-nomor tidak boleh membuang langkah pindah IB.
  if (rank >= STAGE_RANK.connected || state.connectSubmitted || (state.hasAccountNumber && !state.answers?.ib_status && !state.answers?.cek_minta)) return null;
  if (state.memberStatus === 'created') return null;
  const wp = state.wp?.stage || null;
  if (wp === 'connected' || wp === 'trading') return null;
  // Jalur sudah punya akun (broker_move/broker_check): WP yang menentukan; kalau WP belum ter-deploy atau belum
  // menjawab, kata-kata member sendiri di teks prefill (answers.jalur) dipakai. Ucapan member lebih spesifik dari
  // broker_signup, jadi menang atas tahap broker_signup yang telat.
  if (wp === 'broker_move' || wp === 'broker_check') return wp;
  const own = { other_ib: 'broker_move', unknown_ib: 'broker_check' }[state.answers?.jalur] || null;
  // 11 Des 2026 (tes nomor XL, chat @lid): jalur ini TIDAK boleh bergantung pada WP mengenali member. Nomor @lid yang belum
  // terpetakan, WP belum ter-deploy, atau member belum terdaftar membuat wp/lookup kosong; teks prefill saja sudah cukup.
  if (own) return own;
  if (wp === 'broker_signup') return 'broker_signup';
  if (!state.prefill) return null;
  if (wp === 'pending' || wp === 'no_account') return 'broker_signup';
  if (state.memberStatus === 'exists' || state.lookupFound) return 'broker_signup';
  // Tahap Agnee 'signup' datang dari pendaftaran situs; 'processing' bisa berarti nomor akun sudah diajukan.
  return state.memberStage === 'signup' ? 'broker_signup' : null;
}

/** Pendaftar baru (akun broker belum ada). Tetap ada karena dipakai pemanggil lama. */
function brokerSignupMode(state = {}) {
  return accountPath(state) === 'broker_signup';
}

/** Link daftar broker: dari WP bila ada, selain itu dibangun dari nama broker. */
function brokerSignupUrl(state = {}) {
  if (state.wp?.broker_url && GO_LINK_RE.test(state.wp.broker_url)) return state.wp.broker_url;
  const key = state.broker || state.wp?.broker || null;
  return key ? goLink(key) : null;
}

/**
 * Pesan pertama untuk pendaftar baru: template T1 (marketing/campaign/2026-11-rebate-90/TEMPLATE-ALUR-FUNNEL-20261204.md
 * di repo bullbabe, arahan Hanny 4 Des 2026). Isinya sama dengan email "Akun jadi"; untuk pesan ini aturan
 * "satu link per pesan" diganti: link daftar broker, link wizard Hubungkan broker, dan video bila bingung.
 */
function brokerSignupText({ lang = 'id', name = '', broker = '', url = '' } = {}) {
  const first = String(name || '').trim().split(/\s+/)[0].slice(0, 40);
  const app = appLink(lang);
  const video = CONNECT_VIDEO.replace(/^https:\/\//, '');
  if (lang === 'en') {
    return [
      `Hi${first ? ` ${first}` : ''}, your Bull Babe account is ready. Two steps left:`,
      `1. Open your ${broker} account with this link (same email): ${url}`,
      `2. Open the web app and follow the Connect broker wizard: ${app}`,
      `   In the wizard: ${wizardFields(broker, 'en')}.`,
      '',
      `Stuck? Watch the video: ${video}`,
      'We also sent the full steps to your email. Any questions?',
    ].join('\n');
  }
  return [
    `Halo Kak${first ? ` ${first}` : ''}, akun Bull Babe kamu sudah jadi. Tinggal 2 langkah:`,
    `1. Daftar akun ${broker} lewat link ini (pakai email yang sama): ${url}`,
    `2. Buka web app dan ikuti wizard Hubungkan broker: ${app}`,
    `   Isian wizard: ${wizardFields(broker, 'id')}.`,
    '',
    `Kalau bingung, ada videonya: ${video}`,
    'Langkah lengkapnya juga kami kirim ke email kamu. Masih ada pertanyaan?',
  ].join('\n');
}

/*
 * Jalur pindah IB per broker. Disalin dari tabel Plan B di playbooks/bull-babe-capital/umum.md (test memastikan
 * kode IB-nya sama). null = jalur belum tercatat: Rosa meneruskan ke tim dan TIDAK mengarang jalurnya.
 * Valetax (12 Des 2026): "Ganti Mitra" memindahkan seluruh aktivitas akun ke mitra baru. "Tetapkan Akun" = membuat akun trading BARU di
 * bawah mitra lain (tombol "Buat akun"), jadi hanya untuk akun baru di bawah Bull Babe, bukan untuk pindah IB.
 */
const MOVE_IB = {
  valetax: {
    id: 'buka Pengaturan Akun > Mitra Saya, lalu pakai "Ganti Mitra" ke mitra Bull Babe (kode IB 7583914). Perhatian: Ganti Mitra memindahkan seluruh aktivitas akunmu di Valetax ke mitra baru, bukan satu akun saja',
    en: 'open Account Settings > My Partner, then use "Change Partner" to switch to the Bull Babe partner (IB code 7583914). Note: Change Partner moves all of your Valetax account activity to the new partner, not just one account',
    sameAccount: false,
    linkLabel: { id: 'halaman Mitra Saya (Ganti Mitra)', en: 'My Partner page (Change Partner)' },
  },
  puprime: {
    id: 'buka Profile > Transfer IB/CPA, lalu pindahkan ke kode IB 27136264 (bisa sekali per 72 jam, posisi terbuka ditutup dulu)',
    en: 'open Profile > Transfer IB/CPA and move it to IB code 27136264 (once per 72 hours, close open positions first)',
  },
  vtmarkets: {
    id: 'buka Profile > Transfer IB/CPA, lalu isi kode IB 34904799',
    en: 'open Profile > Transfer IB/CPA and enter IB code 34904799',
  },
  vantage: {
    id: 'buka Profile > Transfer IB/CPA (secure.vantagemarkets.com/profile/transfer-ib-affiliate), lalu isi kode IB 36012709',
    en: 'open Profile > Transfer IB/CPA (secure.vantagemarkets.com/profile/transfer-ib-affiliate) and enter IB code 36012709',
  },
  exness: {
    id: 'portal Exness belum punya menu pindah IB sendiri: buka Pusat Dukungan, tekan Buat laporan atau Mulai chat, lalu minta support memindahkan akunmu ke IB Bull Babe Capital',
    en: 'the Exness portal has no Move IB menu of its own: open the Support Hub, press Create a report or Start chat, then ask support to move your account to the Bull Babe Capital IB',
    sameAccount: false,
    support: true,
    linkLabel: { id: 'halaman Pusat Dukungan Exness', en: 'Exness Support Hub page' },
  },
  hfm: {
    id: 'portal myHF belum punya menu pindah IB sendiri: tekan ikon Hubungi Kami di bagian atas, lalu kirim email ke support HFM atau pakai live chat (tombol merah di kanan bawah) dan minta support memindahkan akunmu ke IB Bull Babe Capital',
    en: 'myHF has no Move IB menu of its own: press the Contact Us icon at the top, then email HFM support or use live chat (the red button at the bottom right) and ask them to move your account to the Bull Babe Capital IB',
    sameAccount: false,
    support: true,
    linkLabel: { id: 'halaman myHF HFM', en: 'HFM myHF page' },
  },
  kvb: {
    id: 'portal KVB belum punya menu pindah IB sendiri: buka Obrolan Langsung, pilih Customer Service, lalu minta support memindahkan akunmu ke IB Bull Babe Capital',
    en: 'the KVB portal has no Move IB menu of its own: open Live Chat, pick Customer Service, then ask them to move your account to the Bull Babe Capital IB',
    sameAccount: false,
    support: true,
    linkLabel: { id: 'halaman Obrolan Langsung KVB', en: 'KVB Live Chat page' },
  },
  dupoin: {
    id: 'portal Dupoin belum punya menu pindah IB sendiri: buka menu Message, pilih Customer Support, lalu minta support memindahkan akunmu ke IB Bull Babe Capital',
    en: 'the Dupoin portal has no Move IB menu of its own: open Message, pick Customer Support, then ask them to move your account to the Bull Babe Capital IB',
    sameAccount: false,
    support: true,
    linkLabel: { id: 'halaman Customer Support Dupoin', en: 'Dupoin Customer Support page' },
  },
  ultima: {
    id: 'buka Profile > Transfer IB/CPA, lalu isi kode IB 33823763. Kalau menu Transfer IB tidak ketemu di portal Ultima, tanya support Ultima lewat Support > Create New Ticket',
    en: 'open Profile > Transfer IB/CPA and enter IB code 33823763. If you cannot find the Transfer IB menu in the Ultima portal, ask Ultima support via Support > Create New Ticket',
  },
};

function moveIbRoute(key, lang = 'id') {
  const r = key ? MOVE_IB[key] : null;
  return r ? r[lang === 'en' ? 'en' : 'id'] : null;
}

const firstName = (name) => String(name || '').trim().split(/\s+/)[0].slice(0, 40);

/**
 * Pesan pertama jalur broker_check: tambahkan akunnya di wizard Hubungkan broker (sistem mengecek IB-nya otomatis),
 * BUKAN mengirim email/nomor akun ke chat (agnee #10, 7 Des; arahan Hanny 15 Des 2026).
 */
function brokerCheckText({ lang = 'id', name = '', broker = '' } = {}) {
  const first = firstName(name);
  if (lang === 'en') {
    return `Hi${first ? ` ${first}` : ''}, thanks for letting me know. The quickest way to check it: open the web app and add your ${broker} account in the Connect broker wizard: ${appLink('en')} In the wizard: ${wizardFields(broker, 'en')}. Our system then checks automatically whether the account is under the Bull Babe IB; if it is not, I will send you the steps to move it. Never share your password or any OTP code.`;
  }
  return `Halo Kak${first ? ` ${first}` : ''}, makasih udah kabarin. Cara paling cepat ngeceknya: buka web app dan tambahkan akun ${broker} kamu di wizard Hubungkan broker: ${appLink('id')} Isian wizard: ${wizardFields(broker, 'id')}. Sistem mengecek otomatis apakah akunnya sudah di bawah IB Bull Babe; kalau belum, nanti aku kirim langkah pindah IB-nya. Jangan kirim password atau kode OTP ke siapa pun ya.`;
}

/*
 * Hasil cek otomatis terakhir (cek_member <- WordPress member_snapshot: last_check_state, 16 Des 2026). Semua broker; kalimat
 * untuk customer, tanpa "gagal"/"ditolak". Rosa menyebut status nyata dan waktunya (relatif), bukan menebak.
 */
/** Menu Broker di web app: ubah email/nomor akun broker; status kembali Pending dan dicek ulang (event account_edited). */
const SITE_APP_BROKER = 'https://app.bullbabecapital.com/#broker';

/** Kunci properti tersembunyi akun_broker berisi waktu cek mentah ({at, next, now} dalam ms). */
const CHECK_RAW = Symbol.for('agnee.memberCheckRaw');

const CHECK_STATE_TEXT = {
  not_found: { id: 'belum ketemu di IB Bull Babe', en: 'not found under the Bull Babe IB yet' },
  other_partner: { id: 'sudah terbaca di broker, tapi masih di bawah IB lain', en: 'found at the broker, but still under another IB' },
  no_account: { id: 'emailnya terbaca di broker, tapi belum ada akun trading aktif', en: 'the email is known at the broker, but there is no active trading account yet' },
  connected: { id: 'sudah terbaca di bawah IB Bull Babe dan sedang diproses', en: 'already found under the Bull Babe IB and being processed' },
  confirm: { id: 'sudah terbaca di bawah IB Bull Babe, tinggal konfirmasi lewat email dari Bull Babe', en: 'already found under the Bull Babe IB; it only needs the confirmation in the email from Bull Babe' },
  error: { id: 'pengecekan terakhir belum selesai dan dicoba lagi otomatis', en: 'the last check did not finish and is retried automatically' },
};

/** Kalimat "sistem mendeteksi sendiri" (pengganti "kabari aku kalau sudah"): WA member tidak dijanjikan, Rosa tidak chat duluan. */
const AUTO_DETECT = {
  id: (broker, { move = true } = {}) => move
    ? `Begitu ${broker} menyetujuinya, sistem mendeteksi sendiri dan Kakak dapat email kalau akunnya sudah terhubung.`
    : 'Begitu akunnya terbaca di IB Bull Babe, sistem mendeteksi sendiri dan Kakak dapat email kalau akunnya sudah terhubung.',
  en: (broker, { move = true } = {}) => move
    ? `As soon as ${broker} approves it, our system detects it automatically and you get an email once the account is connected.`
    : 'As soon as the account shows up under the Bull Babe IB, our system detects it automatically and you get an email once it is connected.',
};

/** Langkah "pindahkan ke IB Bull Babe" berlaku untuk hasil cek ini? (akun di IB lain, atau belum ketemu padahal akunnya sudah ada) */
function checkNeedsMove(state, path) {
  return state === 'other_partner' || (state === 'not_found' && (path === 'broker_move' || path === 'broker_check'));
}

/**
 * Satu langkah sesuai hasil cek terakhir. not_found: jalur member yang menentukan (akun yang sudah ada / di IB lain = pindah IB;
 * daftar lewat link Bull Babe = cek email yang dipakai daftar). Null = tidak ada yang perlu dilakukan member selain menunggu.
 */
function checkNextStep(state, { lang = 'id', broker = '', path = null } = {}) {
  const en = lang === 'en';
  if (checkNeedsMove(state, path)) {
    return en ? `the step is to move it to the Bull Babe IB first` : 'langkahnya pindahkan dulu ke IB Bull Babe';
  }
  if (state === 'not_found') {
    return en
      ? `please check that the email you used to open the ${broker} account is the same one in the app; if not, change the ${broker} account email in the app's Broker menu (${SITE_APP_BROKER}) and it is re-checked automatically`
      : `coba cek lagi email yang dipakai waktu daftar ${broker}: harus sama dengan yang diisi di app; kalau beda, ubah email akun ${broker} di app menu Broker (${SITE_APP_BROKER}) dan sistem cek ulang otomatis`;
  }
  if (state === 'no_account') return en ? `please finish opening a live trading account in the ${broker} portal` : `selesaikan dulu pembukaan akun trading (live) di portal ${broker}`;
  if (state === 'confirm') return en ? 'please open the confirmation email from Bull Babe and tap the link' : 'buka email konfirmasi dari Bull Babe lalu klik link di dalamnya';
  return null;
}

/** Akun broker ini sudah tercatat di Bull Babe (cek_member): jawab statusnya, tanpa meminta email/nomor akun. */
function recordedAccountText({ lang = 'id', name = '', broker = '', status = 'pending', check = null, path = null } = {}) {
  const first = firstName(name);
  const app = appLink(lang);
  // Ada hasil cek otomatis terakhir: sebut status nyata + waktunya, satu langkah sesuai kasus, lalu deteksi otomatis.
  if (status !== 'connected' && check?.state && CHECK_STATE_TEXT[check.state]) {
    const en = lang === 'en';
    const what = CHECK_STATE_TEXT[check.state][en ? 'en' : 'id'];
    const ago = relativeTime.agoText(check.at, { now: check.now, lang });
    const soon = check.next ? relativeTime.inText(check.next, { now: check.now, lang }) : null;
    const when = ago ? (en ? ` (last checked ${ago})` : ` (terakhir dicek ${ago})`) : '';
    const step = checkNextStep(check.state, { lang, broker, path });
    const next = soon ? (en ? ` The next automatic check is ${soon}.` : ` Pengecekan otomatis berikutnya ${soon}.`) : '';
    const head = en ? `Hi${first ? ` ${first}` : ''}, your ${broker} account is recorded at Bull Babe and is ${what}${when}.` : `Halo Kak${first ? ` ${first}` : ''}, akun ${broker} Kakak sudah tercatat di Bull Babe dan ${what}${when}.`;
    const todo = step ? (en ? ` To connect it, ${step}.` : ` Supaya terhubung, ${step}.`) : '';
    return `${head}${todo}${next} ${AUTO_DETECT[en ? 'en' : 'id'](broker, { move: checkNeedsMove(check.state, path) })}`;
  }
  if (lang === 'en') {
    return status === 'connected'
      ? `Hi${first ? ` ${first}` : ''}, your ${broker} account is already connected to Bull Babe, so there is nothing to submit again. Just trade as usual; rebate is recorded automatically and shows in the app: ${app}`
      : `Hi${first ? ` ${first}` : ''}, your ${broker} account is already recorded at Bull Babe and is being checked automatically, so you do not need to send your email or account number again. If the account has moved to the Bull Babe IB or was opened through the Bull Babe link, it usually connects by itself once ${broker} has processed it. You can follow the status in the app: ${app}`;
  }
  return status === 'connected'
    ? `Halo Kak${first ? ` ${first}` : ''}, akun ${broker} kamu sudah terhubung (Connected) di Bull Babe, jadi tidak perlu diajukan lagi. Tinggal trading seperti biasa; rebate tercatat otomatis dan bisa dicek di app: ${app}`
    : `Halo Kak${first ? ` ${first}` : ''}, akun ${broker} kamu sudah tercatat di Bull Babe dan sedang dicek otomatis, jadi tidak perlu kirim email atau nomor akun lagi. Kalau akunnya sudah pindah ke IB Bull Babe atau dibuat lewat link Bull Babe, biasanya terhubung sendiri sesudah ${broker} memprosesnya. Statusnya bisa dilihat di app: ${app}`;
}

/** Minta SATU data yang kurang (email atau nomor akun) di jalur broker_check, sekali saja. */
function brokerCheckMissingText({ lang = 'id', broker = '', missing = 'akun' } = {}) {
  if (lang === 'en') {
    return missing === 'email'
      ? `Thanks! One more thing so I can check your ${broker} account: the email you log in to ${broker} with (never your password or OTP).`
      : `Thanks! One more thing so I can check your ${broker} account: your trading account number (never your password or OTP).`;
  }
  return missing === 'email'
    ? `Makasih Kak! Tinggal satu lagi biar bisa kucek akun ${broker} kamu: email yang kamu pakai login ${broker} (jangan password atau kode OTP ya).`
    : `Makasih Kak! Tinggal satu lagi biar bisa kucek akun ${broker} kamu: nomor akun tradingnya (jangan password atau kode OTP ya).`;
}

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)+/i;
/**
 * Data cek IB di satu pesan member: email login broker dan/atau nomor akun trading (5-10 digit berdiri sendiri; angka
 * seperti nomor HP 62.../08... yang panjang dibuang). Hanya penanda: isi email tidak disimpan.
 */
function extractCheckData(text) {
  const raw = String(text || '');
  const email = EMAIL_RE.test(raw);
  const rest = raw.replace(new RegExp(EMAIL_RE.source, 'gi'), ' ');
  let account = null;
  for (const m of rest.matchAll(/(?<![\d+])(\d{5,10})(?!\d)/g)) {
    const d = m[1];
    if (d.length >= 10 && /^(62|08)/.test(d)) continue;
    account = d;
    break;
  }
  return { email, account };
}

/**
 * Keputusan jalur broker_check begitu pesan member memuat data (ditegakkan di kode, bukan diserahkan ke model):
 * { answers, action } dengan action 'none' (tak ada data), 'ask' (tanya SATU data yang kurang, sekali saja), atau
 * 'check' (cek sekarang). answers membawa penanda cek_email/cek_akun/cek_minta (tanpa isi data).
 */
function brokerCheckPlan({ answers = {}, text = '' } = {}) {
  const d = extractCheckData(text);
  if (!d.email && !d.account) return { answers, action: 'none', accountDigits: null };
  const next = { ...answers };
  if (d.email) next.cek_email = 'ada';
  if (d.account) next.cek_akun = 'ada';
  // Cek memakai cek_member atas nomor chat ini; email/nomor di chat hanya pemicu. Data yang kurang tidak diminta lagi
  // (nomor akun boleh menyusul, 15 Des 2026): satu data saja sudah cukup untuk cek.
  return { answers: next, action: 'check', accountDigits: d.account };
}

const normName = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Akun broker `brokerKey` yang SUDAH tercatat di Bull Babe menurut hasil cek_member: { status: 'pending'|'connected', akun }
 * atau null. Baris pending tanpa email/nomor (tempat kosong dari Sign up) tidak dihitung. Connected menang atas pending.
 */
function recordedAccountFrom(result, brokerKey) {
  const bk = brokerKey ? BROKERS[brokerKey] : null;
  if (!bk || !result || result.status !== 'ok') return null;
  const want = new Set([normName(bk.name), normName(brokerKey)]);
  const mine = (Array.isArray(result.akun_broker) ? result.akun_broker : []).filter((acct) => want.has(normName(acct?.broker)) && String(acct?.akun || '').trim());
  const connected = mine.find((acct) => /^connected/i.test(String(acct?.status || '')));
  if (connected) return { status: 'connected', akun: connected.akun };
  const pending = mine.find((acct) => /^processing/i.test(String(acct?.status || '')));
  if (!pending) return null;
  // Hasil cek otomatis terakhir dari WordPress (16 Des 2026); tanpa itu jalur lama ("dicek otomatis") yang berlaku.
  // Waktu mentah disimpan member-funnel sebagai properti tersembunyi (tidak ikut ke model); kalimat relatif dibuat per bahasa.
  const raw = pending.status_cek && CHECK_STATE_TEXT[pending.status_cek] ? pending[CHECK_RAW] : null;
  const check = raw?.at ? { state: pending.status_cek, at: raw.at, next: raw.next || null, now: raw.now } : null;
  return { status: 'pending', akun: pending.akun, ...(check ? { check } : {}) };
}

/**
 * Hasil cek_member -> ib_status. Connected untuk broker ini = di bawah IB Bull Babe. Member tidak ditemukan atau
 * akun tidak Connected = 'belum'; lookup gagal / tidak tersedia / tidak pasti = 'tidak_bisa_dicek'. Bila member
 * menyebut nomor akun, 4 digit terakhirnya harus cocok dengan akun Connected (nomor di hasil sudah disamarkan).
 */
function decideIbStatus(result, { brokerKey = null, accountDigits = null } = {}) {
  if (!result || typeof result !== 'object') return 'tidak_bisa_dicek';
  if (result.status === 'tidak_ditemukan') return 'belum';
  if (result.status !== 'ok') return 'tidak_bisa_dicek';
  const bk = brokerKey ? BROKERS[brokerKey] : null;
  if (!bk) return 'tidak_bisa_dicek';
  const want = new Set([normName(bk.name), normName(brokerKey)]);
  const mine = (Array.isArray(result.akun_broker) ? result.akun_broker : []).filter((a) => want.has(normName(a?.broker)));
  const connected = mine.filter((a) => /^connected/i.test(String(a?.status || '')));
  if (!connected.length) return 'belum';
  if (!accountDigits) return 'bull_babe';
  const tail = String(accountDigits).slice(-4);
  const ok = connected.some((a) => {
    const d = String(a?.akun || '').replace(/\D/g, '');
    return !d || d.slice(-4) === tail;
  });
  return ok ? 'bull_babe' : 'belum';
}

/**
 * Pesan langkah pindah IB. variant: 'move' (member bilang masih di IB lain), 'belum' (dicek, tidak terbaca di bawah
 * Bull Babe), 'tidak_bisa_dicek' (tidak bisa dicek). Jalur belum tercatat -> teruskan ke tim, tanpa mengarang.
 */
function moveIbText({ lang = 'id', name = '', brokerKey: key = null, broker = '', variant = 'move', guideLink = null } = {}) {
  const first = firstName(name);
  const link = memberGuideImage.safeLinkUrl(guideLink);
  // Alamat portal di dalam teks jalur dibuang bila link resmi dari situs ada (hindari dua alamat berbeda dalam satu pesan).
  const route = link ? moveIbRoute(key, lang)?.replace(/\s*\([a-z0-9.\/-]+\)/i, '') || null : moveIbRoute(key, lang);
  const en = lang === 'en';
  // Janji "akun dan balance tetap sama" tidak berlaku untuk broker yang jalurnya mengganti mitra seluruh akun (Valetax).
  const samePhrase = (l) => (MOVE_IB[key]?.sameAccount === false ? '' : (l === 'en' ? 'Your trading account and balance stay the same. ' : 'Akun trading dan balance-nya tetap sama. '));
  if (!route) {
    return en
      ? `${variant === 'move' ? `Hi${first ? ` ${first}` : ''}, got it.` : 'Okay.'} I do not have a confirmed way to move the IB for ${broker} yet, so I will pass this to the team. Meanwhile, add your ${broker} account in the Connect broker wizard so the team can see it: ${appLink('en')} (never share your password or OTP).`
      : `${variant === 'move' ? `Siap Kak${first ? ` ${first}` : ''}.` : 'Oke Kak.'} Jalur pindah IB ${broker} belum kucek langsung, jadi aku teruskan ke tim ya. Sambil menunggu, tambahkan akun ${broker} kamu di wizard Hubungkan broker biar tim bisa langsung lihat: ${appLink('id')} (jangan kirim password atau OTP ke siapa pun).`;
  }
  if (en) {
    const lead = variant === 'belum'
      ? `Thanks. From what I can check, that ${broker} account is not under the Bull Babe IB yet, so it needs moving first.`
      : variant === 'tidak_bisa_dicek'
        ? `Thanks. I cannot see which IB that ${broker} account is under from here, so to be sure the step is to move it to Bull Babe (if it is already under Bull Babe, you can skip this).`
        : `Hi${first ? ` ${first}` : ''}, got it. Your existing ${broker} account just needs to be moved to the Bull Babe IB.`;
    const help = link ? `Open the ${MOVE_IB[key]?.linkLabel?.en || 'Transfer IB page'} here: ${link}` : `If you get stuck on a step, reply here or ask ${broker} support.`;
    return `${lead} ${samePhrase('en')}To do it, ${route}.\n\n${help}\n\nOnce it is done, add the account in the Connect broker wizard if you have not yet: ${appLink('en')} ${AUTO_DETECT.en(broker)}`;
  }
  const lead = variant === 'belum'
    ? `Makasih Kak. Dari yang bisa kucek, akun ${broker} itu belum tercatat di bawah IB Bull Babe, jadi perlu dipindah dulu.`
    : variant === 'tidak_bisa_dicek'
      ? `Makasih Kak. Aku belum bisa lihat akun ${broker} itu ada di bawah IB mana dari sini, jadi biar pasti langkahnya pindahin IB ke Bull Babe (kalau ternyata udah di Bull Babe, langkah ini boleh dilewati).`
      : `Siap Kak${first ? ` ${first}` : ''}, akun ${broker} yang udah kamu punya tinggal dipindah ke IB Bull Babe.`;
  const help = link ? `Buka ${MOVE_IB[key]?.linkLabel?.id || 'halaman Transfer IB'} di sini: ${link}` : `Kalau bingung di salah satu langkah, balas aku di sini atau tanya support ${broker} ya.`;
  return `${lead} ${samePhrase('id')}Caranya: ${route}.\n\n${help}\n\nKalau udah selesai, tambahkan akunnya di wizard Hubungkan broker kalau belum: ${appLink('id')} ${AUTO_DETECT.id(broker)}`;
}

/** Pertanyaan berisiko (uang, saldo, dana, WD, keamanan akun): "aku teruskan ke tim" tidak dibuang pagar link. */
const RISKY_ASK = /\b(?:saldo|balance|dana|duit|uang|modal|wd|withdraw\w*|tarik\s+dana|profit|hilang|aman(?:\s+nggak|\s+gak|\s+ga)?|rugi|loss|equity|posisi\s+terbuka)\b/i;
const MOVE_TALK = /\b(?:pindah\w*|dipindah\w*|transfer\s+ib|move\s*ib|ganti\s+mitra|mitra\s+saya|change\s+partner|my\s+partner|support|moved?)\b/i;

/**
 * Link panduan pindah IB yang HARUS ikut balasan giliran ini: langkah sekarang = instruksi pindah IB dan ada link
 * (WP atau fallback statis). Model kadang menulis ulang pesan tanpa link (balasan VT Markets, retest …2800 14 Des 2026).
 * Hasil { link, line } atau null.
 */
function requiredGuideLink(state = {}) {
  const key = state.broker;
  if (!key || !BROKERS[key]) return null;
  const lang = state.lang === 'en' ? 'en' : 'id';
  if (!ACCOUNT_PATH_STAGES.includes(accountPath(state)) || nextStep(state).key !== 'broker_move') return null;
  const link = memberGuideImage.safeLinkUrl(guideAssets(state).link);
  if (!link) return null;
  const label = MOVE_IB[key]?.linkLabel?.[lang] || (lang === 'en' ? 'Transfer IB page' : 'halaman Transfer IB');
  return { broker: key, link, line: lang === 'en' ? `Open the ${label} here: ${link}` : `Buka ${label} di sini: ${link}`, message: nextStep(state).message };
}

const NO_LINK_CLAIM = /\b(?:belum|tidak|nggak|gak|ga|tak)\s+(?:punya|ada|memiliki|bisa\s+(?:kasih|kirim|berikan))\s+(?:link|tautan|url)\b|\b(?:link|tautan)\w*\s+(?:langsung\s+)?(?:belum|tidak|nggak|gak)\s+(?:ada|tersedia|punya)\b|\b(?:aku|saya|kami)\s+(?:akan\s+|bisa\s+)?(?:teruskan|sampaikan|forward|oper)\w*\b[^.!?\n]{0,40}\b(?:tim|team|support|staf|staff)\b/i;

/** Buang kalimat yang mengaku belum punya link / akan meneruskan ke tim. Mengembalikan teks asli bila tak ada. */
function dropNoLinkClaims(text) {
  const lines = String(text || '').split('\n');
  let changed = false;
  const out = lines.map((line) => {
    // Kutip penutup ikut kalimatnya ("... Capital.” Kalau ..."): dulu tanda kutip terbuang bersama kalimat sesudahnya.
    const parts = line.match(/[^.!?]+[.!?]*["\u201d\u2019'*_]*\s*/g) || [line];
    const kept = parts.filter((p) => !NO_LINK_CLAIM.test(p));
    if (kept.length === parts.length) return line;
    changed = true;
    return kept.join('').trim();
  }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return changed ? out : text;
}

/**
 * Pagar: balasan yang menjelaskan langkah pindah IB tetapi tanpa link panduan diberi satu baris link. Tidak menambah bila
 * link sudah ada di balasan, sudah pernah dikirim di percakapan ini, atau balasan bukan soal pindah IB.
 */
function ensureGuideLink({ text, required, history = [], customerText = '' } = {}) {
  const out = String(text || '');
  if (!required?.link || !out.trim()) return { text: out, added: false };
  // Broker ini PUNYA link panduan: klaim "belum punya link" / "aku teruskan ke tim" salah dan dibuang (retest …2800, PU Prime).
  // Hanya bila member bertanya soal jalur pindah IB dan bukan soal uang/saldo/akun (16 Des 2026: "Aku teruskan ke tim ya"
  // untuk pertanyaan berisiko adalah jawaban yang benar, dan isian alasan transfer terpotong di tanda kutip).
  const aboutMove = Boolean(detectPrefill(customerText) || detectFreeMove(customerText)) || MOVE_TALK.test(String(customerText || ''));
  const cleaned = aboutMove && !RISKY_ASK.test(String(customerText || '')) ? dropNoLinkClaims(out) : out;
  if (cleaned !== out) {
    const r = ensureGuideLink({ text: cleaned || required.message || '', required, history, customerText });
    return { ...r, added: true };
  }
  if (out.includes(required.link)) return { text: out, added: false };
  // Member sedang bertanya soal broker LAIN: link panduan broker funnel tidak ditempel (16 Des 2026: jawaban soal PU Prime
  // berakhir dengan link Transfer IB Vantage).
  const spoken = brokerMentioned(customerText);
  if (required.broker && spoken && spoken !== required.broker) return { text: out, added: false };
  if ((history || []).some((h) => h?.role === 'assistant' && String(h?.content ?? '').includes(required.link))) return { text: out, added: false };
  // Member baru menekan tombol "sudah punya akun X, tapi masih di IB lain" dan pesan siap kirim belum pernah terkirim: pesan itu
  // yang dikirim (kode), bukan tiruan model dari balasan lama di riwayat (retest …2800: "belum kucek langsung / aku teruskan ke tim").
  if (required.message && detectPrefill(customerText)?.path === 'other_ib') return { text: required.message, added: true, replaced: true };
  if (!MOVE_TALK.test(out)) return { text: out, added: false };
  return { text: `${out.trimEnd()}\n\n${required.line}`, added: true };
}

/** Pesan sesudah IB dipindah (atau sudah terbaca di bawah Bull Babe): arahkan ke wizard Hubungkan broker. */
function moveDoneText({ lang = 'id', broker = '', already = false } = {}) {
  const app = appLink(lang);
  const video = CONNECT_VIDEO.replace(/^https:\/\//, '');
  if (lang === 'en') {
    return `${already ? `Good news, that ${broker} account already shows under the Bull Babe IB.` : 'Great!'} One step left: open the web app and follow the Connect broker wizard: ${app} In the wizard: ${wizardFields(broker, 'en')} (never your password). Stuck? Watch the video: ${video}`;
  }
  return `${already ? `Kabar baik Kak, akun ${broker} itu sudah terbaca di bawah IB Bull Babe.` : 'Mantap Kak!'} Tinggal 1 langkah: buka web app dan ikuti wizard Hubungkan broker di ${app} Isian wizard: ${wizardFields(broker, 'id')} (jangan password). Kalau bingung, ada videonya: ${video}`;
}

/**
 * Gambar panduan pindah IB yang perlu dikirim bersama balasan giliran ini, atau null. Syaratnya: langkah sekarang
 * = instruksi pindah IB (key broker_move, jalur ada), WP memberi guide_image_url, dan gambar broker ini belum pernah
 * dikirim ke chat ini (answers.guide_image_sent = kunci broker yang sudah dikirim).
 */
function guideImagePlan(state = {}) {
  const key = state.broker;
  const bk = key ? BROKERS[key] : null;
  const lang = state.lang === 'en' ? 'en' : 'id';
  // Akun baru (broker_signup): contoh halaman buka akun, sekali per broker per chat, penanda terpisah (guide_open_sent).
  // Langkah yang mengirim link daftar broker: broker_signup (WP mengenali member) atau daftar_broker (alur tanya-jawab,
  // chat belum terpetakan ke WP): gambar buka akun ikut pesan yang membawa link itu.
  const stepKey = bk && state.answers?.guide_open_sent !== key ? nextStep(state).key : null;
  if (stepKey === 'broker_signup' || stepKey === 'daftar_broker') {
    const open = openGuideImages(state);
    if (open.length) return { urls: open, brokerKey: key, id: `ib-open:${key}`, kind: 'open', marker: 'guide_open_sent', filenameBase: `buka-akun-${key}`, title: `Buka akun ${bk.name}`, caption: memberGuideImage.captionText({ lang, broker: bk.name, kind: 'open' }), restCaption: memberGuideImage.restCaptionText({ lang, kind: 'open', broker: bk.name }) };
  }
  const urls = guideAssets(state).images;
  if (!urls.length || !bk || state.answers?.guide_image_sent === key) return null;
  if (!ACCOUNT_PATH_STAGES.includes(accountPath(state)) || nextStep(state).key !== 'broker_move') return null;
  return { urls, brokerKey: key, id: `ib-move:${key}`, kind: 'move', marker: 'guide_image_sent', filenameBase: `pindah-ib-${key}`, title: `Pindah IB ${bk.name}`, caption: memberGuideImage.captionText({ lang, broker: bk.name, similar: Boolean(STATIC_GUIDES[key]?.similar), support: Boolean(STATIC_GUIDES[key]?.support) }), restCaption: memberGuideImage.restCaptionText({ lang, kind: 'move', broker: bk.name }) };
}

/* ── Link dan gambar per topik (PR situs #140, 14 Des 2026) ───────────── */

// Pemicu topik: pesan member atau langkah funnel yang memang membuat Rosa menjelaskan topik itu.
const TOPIC_TRIGGERS = {
  account_number: { text: /nomor akun|no\.? ?akun|account (?:number|id)|id akun|akun trading.*(?:mana|cari|lihat)|where.*account/i, steps: ['nomor_akun', 'broker_check'] },
  kyc: { text: /\bkyc\b|verifikasi (?:identitas|akun|dokumen|ktp)|identity verification|verify my (?:id|identity)/i, steps: [] },
  deposit: { text: /deposit|setor|isi saldo|top ?up|fund (?:my|the) account|cara (?:isi|masuk(?:in)? )dana/i, steps: ['belum_deposit'] },
  withdraw: { text: /withdraw|\bwd\b|tarik (?:dana|rebate|saldo)|cairkan|cashout|cash out/i, steps: [] },
  broker: { text: /menu broker|status (?:akun|connect)|\bprocessing\b|kartu broker/i, steps: [] },
  friends: { text: /friends|ajak teman|referral|bagikan link|share link/i, steps: ['share'] },
  ganti_akun: { text: /ganti akun|lepas akun|disconnect|ganti mt|mt4.*mt5|change account/i, steps: [] },
  connect: { text: /connect account|hubungkan (?:akun|broker)|wizard/i, steps: ['hubungkan', 'broker_move_hubungkan'] },
};
const TOPIC_MARKER = 'guide_topic_sent';

/** Link topik dari WP yang tidak kosong, untuk catatan prompt dan teks (tidak pernah dari tebakan). */
function topicLinks(state = {}) {
  const t = state.wp?.guide_topics || {};
  return {
    portal: t.portal_url || null,
    account_number: t.account_number?.link || null,
    kyc: t.kyc?.link || null,
    deposit: t.deposit?.link || null,
    app: t.app?.url || null,
  };
}

/**
 * Gambar per topik yang perlu ikut balasan giliran ini (array, bisa kosong). Hanya saat Rosa memang menjelaskan topik itu
 * (pesan member memicu topik, atau langkah funnel = topik itu), WP memberi gambarnya (daftar kosong = tidak kirim,
 * tanpa fallback statis), dan topik itu belum pernah terkirim untuk broker ini di chat ini
 * (answers.guide_topic_sent = { topik: [kunci broker atau "app"] }). Maksimal 2 topik per giliran.
 */
function topicImagePlans(state = {}, text = '') {
  const topics = state.wp?.guide_topics;
  if (!topics) return [];
  const lang = state.lang === 'en' ? 'en' : 'id';
  const stepKey = nextStep(state).key;
  const sent = state.answers?.[TOPIC_MARKER] || {};
  const bk = state.broker ? BROKERS[state.broker] : null;
  const plans = [];
  for (const [topic, trig] of Object.entries(TOPIC_TRIGGERS)) {
    const isApp = memberGuideImage.APP_TOPICS.includes(topic);
    const urls = isApp ? (topics.app?.[topic] || []) : (topics[topic]?.images || []);
    if (!urls.length || (!isApp && !bk)) continue;
    const scope = isApp ? 'app' : state.broker;
    if ((sent[topic] || []).includes(scope)) continue;
    if (!(trig.text.test(String(text || '')) || trig.steps.includes(stepKey))) continue;
    plans.push({
      urls, brokerKey: scope, id: `topic:${topic}:${scope}`, kind: 'topic', topic, marker: TOPIC_MARKER,
      filenameBase: `panduan-${topic}-${scope}`, title: `Panduan ${topic}${bk && !isApp ? ` ${bk.name}` : ''}`,
      caption: memberGuideImage.topicCaption({ lang, topic, broker: bk?.name || '' }),
      restCaption: memberGuideImage.restCaptionText({ lang, kind: 'topic', topic }),
    });
    if (plans.length >= 2) break;
  }
  return plans;
}

/** Catatan prompt: link topik yang ada dan gambar yang ikut terkirim giliran ini; kosong bila tak ada. */
function topicNote(state = {}, plans = []) {
  const l = topicLinks(state);
  const parts = [];
  if (l.portal) parts.push(`login portal broker ${l.portal}`);
  if (l.account_number) parts.push(`halaman nomor akun ${l.account_number}`);
  if (l.kyc) parts.push(`halaman KYC ${l.kyc}`);
  if (l.deposit) parts.push(`halaman deposit ${l.deposit}`);
  if (l.app) parts.push(`web app ${l.app}`);
  const lines = [];
  if (parts.length) lines.push(`- Link halaman dari sistem (pakai HANYA yang relevan dengan topik yang sedang dijelaskan, jangan tebak link lain): ${parts.join('; ')}.`);
  if (plans.length) lines.push(`- Contoh gambar untuk topik ${plans.map((p) => p.topic).join(', ')} dikirim otomatis sebagai gambar terpisah sesudah balasan ini: sebut satu kalimat singkat bahwa contoh gambarnya menyusul (jangan "di bawah"); topik lain TIDAK ada gambarnya, jangan menjanjikannya.`);
  return lines.join('\n');
}

/**
 * Foto buka akun yang ikut sambutan pendaftar baru (popup situs): { key, urls, caption } atau { skip: alasan }.
 * Hanya lead accountStatus 'new' tanpa step; broker harus dikenal dan punya foto (WP guide_open_image_urls bila ada di
 * lead.guide_open_image_urls, selain itu STATIC_OPEN_GUIDES); maksimal 2 foto; sekali per broker per chat
 * (answers.guide_open_sent, penanda yang sama dengan gambar buka akun dari AI). Tanpa foto = tidak kirim, tanpa tebakan.
 */
function welcomeOpenGuidePlan(lead = {}, answers = {}) {
  if (lead.step || lead.accountStatus !== 'new') return { skip: 'not_applicable' };
  const key = lead.broker ? brokerKey(lead.broker) : null;
  if (!key) return { skip: 'no_broker' };
  if (answers?.guide_open_sent === key) return { skip: 'already_sent' };
  const urls = openGuideImages({ broker: key, wp: lead.guide_open_image_urls ? { guide_open_image_urls: lead.guide_open_image_urls } : null }).slice(0, 2);
  if (!urls.length) return { skip: 'no_images' };
  const lang = lead.language === 'en' ? 'en' : 'id';
  return { key, urls, caption: memberGuideImage.captionText({ lang, kind: 'welcome_open', broker: BROKERS[key].name, appLink: APP_CONNECT }), restCaption: memberGuideImage.restCaptionText({ lang, kind: 'welcome_open', broker: BROKERS[key].name }) };
}

/**
 * Penanda bersama gambar buka akun (answers.guide_open_sent) lintas alamat chat yang sama: lead webhook memakai
 * nomor@c.us, sedangkan AI memakai chat @lid yang sama (UAT T2 14 Des 2026: penanda di baris c.us tak terbaca jalur AI,
 * foto terkirim dua kali). chatIds = semua alamat chat orang ini (c.us + @lid). Penanda dipasang SEBELUM kirim (klaim)
 * dan dilepas bila tak ada foto yang terkirim, supaya balasan AI yang menyusul beberapa detik kemudian sudah melihatnya.
 * Mengembalikan true bila klaim berhasil (belum ada penanda untuk broker ini di alamat mana pun).
 */
async function claimOpenGuide(store, companyId, chatIds, key, init = {}) {
  const ids = [...new Set(chatIds.filter(Boolean))];
  for (const id of ids) {
    const row = await store.get(companyId, id);
    if (row?.answers?.guide_open_sent === key) return false;
  }
  for (const id of ids) {
    await store.ensure(companyId, id, init);
    const row = await store.get(companyId, id);
    await store.patch(companyId, id, { answers: { ...(row?.answers || {}), guide_open_sent: key } });
  }
  return true;
}

async function releaseOpenGuide(store, companyId, chatIds, key) {
  for (const id of [...new Set(chatIds.filter(Boolean))]) {
    const row = await store.get(companyId, id);
    if (row?.answers?.guide_open_sent !== key) continue;
    const answers = { ...row.answers };
    delete answers.guide_open_sent;
    await store.patch(companyId, id, { answers });
  }
}

/**
 * Jalur utama Connect = wizard di web app. ajukan_connect dari chat hanya jalan terakhir: dipakai bila member sudah
 * menulis datanya sendiri di chat atau bilang tidak bisa memakai wizard. Rosa tidak memancing data dikirim ke chat.
 */
const CHAT_CONNECT_LAST_RESORT = 'Hanya bila member sendiri sudah menulis email login brokernya di chat atau bilang tidak bisa membuka wizard (sudah dicoba), dan alat ajukan_connect ada: ajukan dari chat dengan data yang sudah ditulis (nomor akun boleh menyusul bila broker mengizinkan); jangan meminta data tambahan selain yang wajib. Kalau alatnya tidak ada: arahkan ke wizard di app dan "Aku teruskan ke tim ya", jangan menjanjikan "kami cek" tanpa tindak lanjut.';

/** Akun broker sudah tercatat (Processing/Connected): status, tanpa meminta email/nomor; pindah IB bila masih di IB lain. */
function recordedAccountStep(accountPathNow, state, { lang, bk, guidance }) {
  const rec = state.recordedAccount;
  const a = state.answers || {};
  // Akun ber-nomor membuat accountPath() null; jalur yang diucapkan member (atau tahap WP) tetap menentukan langkahnya.
  const wpPath = ['broker_move', 'broker_check'].includes(state.wp?.stage) ? state.wp.stage : null;
  const path = accountPathNow || wpPath || { other_ib: 'broker_move', unknown_ib: 'broker_check' }[a.jalur] || null;
  const connected = rec.status === 'connected';
  const check = connected ? null : (rec.check || null);
  // Pindah IB masih perlu: member bilang di IB lain dan belum pindah, atau cek terakhir melihat akunnya di IB lain / belum ketemu
  // padahal ia sudah punya akun. Langkah pindah IB broker itu dikirim (akunnya tidak perlu didaftarkan ulang).
  const moveNeeded = !connected && a.sudah_pindah_ib !== 'sudah' && moveIbRoute(state.broker, lang)
    && (check ? checkNeedsMove(check.state, path) : path === 'broker_move');
  const en = lang === 'en';
  const note = en
    ? `Your ${bk.name} account is already recorded at Bull Babe, so there is no need to enter it again.`
    : `Akun ${bk.name} Kakak sudah tercatat di Bull Babe, jadi tidak perlu diisi ulang.`;
  const status = check
    ? recordedAccountText({ lang, name: state.firstName, broker: bk.name, status: rec.status, check: { ...check, next: null }, path }).split(/(?<=\.)\s/)[0]
    : null;
  const moveSteps = moveNeeded
    ? moveIbText({ lang, name: state.firstName, brokerKey: state.broker, broker: bk.name, variant: 'move', guideLink: guideAssets(state).link }).replace(/\n\n[^\n]*(?:wizard|Connect broker)[^\n]*$/, '')
    : null;
  const message = moveSteps
    ? [status, moveSteps, `${note} ${AUTO_DETECT[en ? 'en' : 'id'](bk.name, { move: true })}`].filter(Boolean).join('\n\n')
    : recordedAccountText({ lang, name: state.firstName, broker: bk.name, status: rec.status, check, path });
  const checkLine = check
    ? `Hasil cek otomatis terakhir untuk ${bk.name}: ${CHECK_STATE_TEXT[check.state].id}, terakhir dicek ${relativeTime.agoText(check.at, { now: check.now })}${check.next ? `, pengecekan berikutnya ${relativeTime.inText(check.next, { now: check.now })}` : ''}. Sebut status itu apa adanya beserta waktunya (relatif, seperti tertulis; jangan dipertegas jadi jam/menit pasti), lalu SATU langkah sesuai kasus${checkNextStep(check.state, { lang: 'id', broker: bk.name, path }) ? ` (${checkNextStep(check.state, { lang: 'id', broker: bk.name, path })})` : ' (tidak ada yang perlu dilakukan member selain menunggu)'}. Jangan menebak penyebab lain.`
    : `Jawab statusnya: sudah tercatat dan dicek otomatis; kalau sudah pindah IB atau dibuat lewat link Bull Babe, biasanya terhubung sendiri sesudah broker memprosesnya. Jangan menjanjikan menit, jam, atau hari tertentu, dan jangan bilang sudah Connected.`;
  return {
    key: 'akun_tercatat',
    message,
    guidance: [
      ...guidance,
      `Akun ${bk.name} member ini SUDAH tercatat di Bull Babe (cek_member: ${connected ? 'Connected' : 'Processing, dicek otomatis'}${rec.akun ? `, ${rec.akun}` : ''}). JANGAN meminta email login broker atau nomor akun trading, JANGAN mengarahkan ke wizard untuk menambahkannya lagi, dan JANGAN memanggil ajukan_connect untuk ${bk.name}.`,
      connected
        ? 'Jawab bahwa akunnya sudah Connected; lanjutkan ke langkah berikutnya (trading seperti biasa, rebate tercatat otomatis).'
        : `${checkLine}${moveNeeded ? ` Langkah pindah IB ${bk.name} di pesan di atas dikirim (akunnya tidak perlu didaftarkan ulang).` : ''}`,
      connected ? '' : 'JANGAN menulis "kabari aku kalau sudah diajukan/dipindah": sistem mendeteksi sendiri begitu broker menyetujui dan member dapat email "terhubung". Jangan menjanjikan kabar lewat WhatsApp.',
      'Kalau pesan itu sudah terkirim di chat ini, jangan kirim ulang: jawab pertanyaan member singkat sesuai status di atas.',
    ].filter(Boolean),
  };
}

/** Langkah jalur sudah-punya-akun (broker_move / broker_check) sesuai jawaban yang sudah tercatat. */
function existingAccountStep(path, state, { lang, bk, guidance }) {
  const a = state.answers || {};
  const key = state.broker;
  // Broker "terpandu tim" (KVB, Dupoin) yang jalur pindah IB-nya tercatat: arahan umum "kirim link daftar ... lalu Aku teruskan ke tim ya"
  // bertentangan dengan pesan pindah IB dan membuat model memilih "teruskan ke tim" (retest …2800, 14 Des 2026).
  if (moveIbRoute(key, lang)) guidance = guidance.filter((g) => !/diproses terpandu tim/.test(g));
  const common = [
    ...guidance,
    `Member SUDAH punya akun ${bk.name} (dia sendiri yang bilang lewat teks pendaftaran). Jangan kirim link daftar baru dan jangan minta dia membuka akun baru. Status "belum ada akun broker" (pending TANPA email/nomor) di cek_member hanyalah tempat kosong dari Sign up di situs, bukan kebenaran akun ${bk.name} miliknya: abaikan untuk jalur ini. Akun ${bk.name} yang tampil Processing atau Connected (dengan email/nomor tersamar) SUDAH tercatat: jawab statusnya dan jangan minta email/nomor akun lagi.`,
    `Jangan meminta email login broker atau nomor akun trading dikirim ke chat: data akun diisi member sendiri di wizard Hubungkan broker ${APP_CONNECT}. Bila member sudah menulisnya sendiri di chat, jangan minta ulang dan jangan minta yang kurang.`,
    'Jangan pernah minta password atau kode OTP broker. Jangan menyebut Processing. Jangan menjanjikan Move IB pasti disetujui broker, dan jangan mengarang langkah atau kode IB di luar yang tertulis di pesan.',
  ];
  const doneStep = (already) => ({
    key: 'broker_move_hubungkan',
    message: moveDoneText({ lang, broker: bk.name, already }),
    guidance: [...common, `IB akun ${bk.name} ${already ? 'terbaca di bawah Bull Babe' : 'sudah dipindah'}. Langkah berikutnya SATU: wizard Hubungkan broker ${APP_CONNECT} (isian wizard: ${wizardFields(bk.name, 'id')}). Kirim pesan di atas apa adanya bila belum terkirim. ${CHAT_CONNECT_LAST_RESORT}`],
    action: 'ajukan_connect',
  });
  const moveStep = (variant) => {
    if (a.sudah_pindah_ib === 'sudah') return doneStep(false);
    const route = moveIbRoute(key, lang);
    return {
      key: route ? 'broker_move' : 'broker_move_tim',
      message: moveIbText({ lang, name: state.firstName, brokerKey: key, broker: bk.name, variant, guideLink: guideAssets(state).link }),
      guidance: [
        ...common,
        route
          ? `Balasan di tahap ini: langkah pindah IB ${bk.name} dari pesan di atas (kirim apa adanya, tanpa tambahan pertanyaan). JANGAN meminta member mengabari kalau sudah diajukan/dipindah: sistem mendeteksi sendiri (API broker atau robot) begitu broker menyetujui, dan member dapat email \"terhubung\"; jangan menjanjikan kabar lewat WhatsApp. Bila member sendiri bilang sudah dipindah, panggil catat_funnel sudah_pindah_ib=sudah.`
          : `Jalur pindah IB ${bk.name} BELUM tercatat: katakan jujur bahwa kamu teruskan ke tim dan arahkan member menambahkan akunnya di wizard Hubungkan broker (pesan di atas), jangan meminta email/nomor akun dikirim ke chat, jangan mengarang jalur, jangan menawarkan link daftar baru kecuali member sendiri minta akun baru.`,
        key === 'valetax'
          ? `${bk.name}: tulis menu persis "Ganti Mitra" seperti di pesan di atas. JANGAN menulis "Tetapkan Akun" (itu membuat akun trading BARU, bukan pindah IB) dan JANGAN menjanjikan "akun/balance tetap sama": Ganti Mitra memindahkan seluruh aktivitas akun ke mitra baru. Kalimat "Akun trading dan balance tetap sama" dari contoh/tabel playbook TIDAK berlaku untuk ${bk.name}.`
          : (MOVE_IB[key]?.support
            ? `${bk.name}: portalnya tidak punya menu pindah IB sendiri. Jalurnya = minta support ${bk.name} memindahkan akun ke IB Bull Babe Capital, persis seperti di pesan di atas (lengkap dengan link). JANGAN menulis "belum kucek langsung", JANGAN mengganti langkah ini dengan "aku teruskan ke tim", jangan menulis "Ganti Mitra" atau "Transfer IB/CPA", dan JANGAN menjanjikan "akun/balance tetap sama".`
            : ''),
        'Kalau pesan itu sudah terkirim di chat ini, jangan kirim ulang: jawab pertanyaan member singkat dan arahkan ke langkah yang belum.',
        route ? 'Jangan memakai kalimat lama dari contoh Plan B ("ini jalur cepatnya ... pilih Sudah, tapi di bawah IB lain"): pesan di atas yang berlaku, lengkap dengan link Transfer IB dan link app.' : '',
      ].filter(Boolean),
    };
  };
  if (path === 'broker_move') return moveStep('move');
  // broker_check: cek IB dulu. Begitu pesan member memuat email dan/atau nomor akun, KODE yang memutuskan dan mengisi
  // ib_status (memberWaFunnelContext); model tidak boleh menjanjikan "kami cek" lalu diam (tes live 11 Des 2026).
  if (!a.ib_status) {
    return {
      key: 'broker_check',
      message: brokerCheckText({ lang, name: state.firstName, broker: bk.name }),
      guidance: [
        ...common,
        `Member tidak tahu akun ${bk.name}-nya di bawah IB mana. Balasan di tahap ini: arahkan ke wizard Hubungkan broker (pesan di atas, kirim apa adanya); sistem mengecek IB-nya otomatis begitu akun ditambahkan. JANGAN meminta email login atau nomor akun dikirim ke chat.`,
        `Bila member tetap menulis email dan/atau nomor akunnya di chat, sistem langsung mengecek dan hasilnya jadi langkah berikutnya di balasan yang sama. Jangan menulis janji menunda ("kami cek", "aku cek dulu") tanpa hasil, jangan memanggil catat_funnel ib_status sendiri, dan jangan menebak IB dari jawaban member soal IB broker, nomor akun, atau email.`,
      ],
    };
  }
  if (a.ib_status === 'bull_babe') return doneStep(true);
  return moveStep(a.ib_status === 'belum' ? 'belum' : 'tidak_bisa_dicek');
}

/**
 * Langkah berikutnya untuk chat ini. state: { broker, lang, answers, memberKnown, memberStage, hasPhone, connectSubmitted }.
 * Hasil { key, question?, guidance[] , action? }.
 */
function nextStep(state = {}) {
  const lang = state.lang === 'en' ? 'en' : 'id';
  const step = nextStepRaw(state);
  if (step.message) step.message = withAppLink(step.message, lang);
  if (Array.isArray(step.guidance)) step.guidance = step.guidance.map((g) => withAppLink(g, lang));
  return step;
}
function nextStepRaw(state = {}) {
  const lang = state.lang === 'en' ? 'en' : 'id';
  const a = state.answers || {};
  const bk = state.broker ? BROKERS[state.broker] : null;
  const vars = { broker: bk?.name || (lang === 'en' ? 'the broker' : 'broker itu') };
  const q = (key) => fill(QUESTION[key][lang], vars);
  const guidance = guidanceFor(state);
  const stage = state.memberStage || null;
  const rank = stage ? STAGE_RANK[stage] ?? -1 : -1;

  if (rank >= STAGE_RANK.rebate) {
    if (a.sudah_share !== 'sudah') {
      return { key: 'share', guidance: [...guidance, 'Rebate sudah masuk. Ajak share link undangan dari menu Friends di app: teman yang Connected membuat bagian member bisa naik sampai 95% dari komisi IB lewat Network Reward. Rincian angka per level ada di menu Friends. Catat sudah_share bila member bilang sudah membagikan.'] };
    }
    return { key: 'done', guidance };
  }
  if (rank >= STAGE_RANK.connected) {
    // WP sudah membaca trade pertama (tahap trading): tidak ditanya deposit/posisi lagi.
    if ((state.wp?.stage || a.wp?.stage) === 'trading') {
      return { key: 'tunggu_trade', guidance: [...guidance, 'Trade pertama member sudah kebaca sistem. Rebate muncul di menu Rebate app setelah broker mencatat komisi; jangan menjanjikan jam pasti.'] };
    }
    // Jawaban "belum" tidak ditanyakan ulang di chat: Rosa memberi arahan, pengingat berikutnya urusan tindak lanjut per tahap.
    if (!a.sudah_deposit) return { key: 'sudah_deposit', question: q('sudah_deposit'), guidance: [...guidance, 'Pesan edukasi "tanpa vs lewat Bull Babe" boleh sekali bila belum pernah dikirim.'] };
    if (a.sudah_deposit === 'belum') {
      return { key: 'belum_deposit', guidance: [...guidance, 'Member belum deposit: JANGAN menanyakan deposit lagi di chat ini. Sampaikan bahwa deposit di broker itu keputusan member (jangan menyebut nominal, jangan mendesak) dan, bila member bertanya caranya, arahkan sesuai ATURAN DEPOSIT (link/gambar hanya bila ada, selain itu "Aku teruskan ke tim ya"); rebate mulai tercatat begitu ada trading di akun yang Connected, dan kalau sudah deposit cukup balas SUDAH DEPOSIT.'] };
    }
    if (!a.sudah_posisi) return { key: 'sudah_posisi', question: q('sudah_posisi'), guidance: [...guidance, 'Tanpa sinyal, entry, lot, atau arah market. "Trading sesuai rencana Kakak sendiri."'] };
    if (a.sudah_posisi === 'belum') {
      return { key: 'belum_posisi', guidance: [...guidance, 'Member belum buka posisi: JANGAN menanyakan posisi lagi. Sampaikan bahwa trade pertama di akun yang Connected akan kebaca otomatis dan rebate-nya muncul di app setelah broker mencatat komisi; trading sesuai rencana Kakak sendiri. Tanpa sinyal, entry, lot, arah market, atau dorongan menambah trading.'] };
    }
    return { key: 'tunggu_trade', guidance: [...guidance, 'Sudah buka posisi: trade pertama dibaca sistem otomatis (berkala); rebate muncul di app setelah broker mencatat komisi. Jangan menjanjikan jam pasti.'] };
  }
  // Broker ditunda (TMGM) belum bisa didaftarkan: minta pilih broker lain dulu.
  if (!bk || bk.mode === 'hold') return { key: 'broker', question: q('broker'), guidance };
  const path = accountPath(state);
  // Akun broker ini sudah tercatat di Bull Babe (cek_member: Processing/Connected dengan email/nomor): status dulu, tanpa
  // meminta data (15 Des 2026). Masih di IB lain dan belum dipindah: langkah pindah IB tetap dikirim, tanpa daftar ulang.
  if (state.recordedAccount) return recordedAccountStep(path, state, { lang, bk, guidance });
  if (path === 'broker_move' || path === 'broker_check') return existingAccountStep(path, state, { lang, bk, guidance });
  if (path === 'broker_signup') {
    const url = brokerSignupUrl(state);
    if (a.punya_akun !== 'sudah') {
      return {
        key: 'broker_signup',
        message: url ? brokerSignupText({ lang, name: state.firstName, broker: bk.name, url }) : null,
        guidance: [
          ...guidance,
          `Pendaftar baru: akun Bull Babe SUDAH jadi, akun ${bk.name} BELUM dibuat. Jangan pernah menyebut "Processing", "sedang dicek", atau "masih diproses" untuk akun broker member ini; status pending di cek_member hanya tempat kosong, bukan akun yang sedang dicek.`,
          url
            ? `Balasan pertama di tahap ini memakai template T1 (pengecualian aturan satu link per pesan): link daftar ${bk.name} ${url} pakai email yang sama, link wizard Hubungkan broker ${APP_CONNECT}, video ${CONNECT_VIDEO} kalau bingung, dan kalimat bahwa langkah lengkapnya juga dikirim ke email. Tanpa pertanyaan edukasi atau tanya-jawab sebelumnya, tanpa janji angka, tanpa kalimat "jangan bingung".`
            : `${bk.name} belum punya link daftar: "Aku teruskan ke tim ya".`,
          'Kalau pesan itu sudah terkirim di chat ini, jangan kirim ulang kecuali diminta: jawab pertanyaan member singkat dan arahkan ke langkah yang belum (daftar broker, lalu wizard Hubungkan broker). Begitu member bilang sudah daftar, panggil catat_funnel punya_akun=sudah.',
        ],
      };
    }
    return {
      key: 'hubungkan',
      guidance: [...guidance, `Member sudah daftar akun ${bk.name}. Langkah berikutnya: buka app dan ikuti wizard Hubungkan broker di ${APP_CONNECT} (isian wizard: ${wizardFields(bk.name, 'id')}; jangan pernah minta password). Kalau bingung: video ${CONNECT_VIDEO}. ${CHAT_CONNECT_LAST_RESORT}`],
      action: 'ajukan_connect',
    };
  }
  for (const key of PRE_CONNECT) {
    if (a[key] === undefined || a[key] === null || a[key] === '') return { key, question: q(key), guidance };
  }
  if (!state.memberKnown) {
    if (!state.hasPhone) {
      return { key: 'no_phone', guidance: [...guidance, 'Nomor WhatsApp chat ini tidak terbaca, jadi akun belum bisa dibuat dari chat. Minta member menulis nomor WhatsApp-nya atau daftar lewat form di bullbabecapital.com, dan "Aku teruskan ke tim ya".'] };
    }
    return { key: 'email', question: q('email'), guidance: [...guidance, 'Setelah member mengirim nama dan email, panggil daftar_member mode preview; bacakan nama dan email itu persis dan minta balas YA. Baru setelah YA di pesan berikutnya, panggil mode submit.'], action: 'daftar_member' };
  }
  if (rank >= STAGE_RANK.processing || state.connectSubmitted) {
    return { key: 'processing', guidance: [...guidance, 'Akun sudah diajukan dan sedang dicek. Jangan bilang Connected sebelum sistem mengabari; jawab status dari cek_member.'] };
  }
  // Sejak T1 2 langkah (agnee PR #9): connect lewat wizard di app, bukan nomor akun dikirim ke chat.
  if (a.punya_akun === 'belum') {
    return {
      key: 'daftar_broker',
      guidance: [...guidance, `Pesan ini berisi SATU link saja: ${goLink(state.broker) || '(broker ini belum punya link, teruskan ke tim)'}, dengan satu kalimat "daftar pakai email yang sama dengan akun Bull Babe", lalu satu aksi: "kalau sudah jadi, kabari aku ya, nanti aku tunjukkan cara hubungkannya". Jangan meminta nomor akun trading dikirim ke chat. Jangan menempelkan langkah panjang atau link lain; langkah rinci dari playbook hanya bila member bertanya. Bila member bilang sudah selesai daftar, catat punya_akun=sudah.`],
    };
  }
  return {
    key: 'nomor_akun',
    guidance: [...guidance, `Member sudah punya akun ${bk.name}. Langkah berikutnya SATU: buka app dan ikuti wizard Hubungkan broker di ${APP_CONNECT} (isian wizard: ${wizardFields(bk.name, 'id')}; jangan pernah minta password). Kalau bingung: video ${CONNECT_VIDEO}. Jangan meminta email atau nomor akun dikirim ke chat. ${CHAT_CONNECT_LAST_RESORT} Panduan pindah IB ${bk.name} dari playbook dikirim hanya bila akunnya ternyata di bawah IB lain, sebagai pesan tersendiri yang diakhiri satu aksi (bila jalurnya belum tercatat: "Aku teruskan ke tim ya").`],
    action: 'ajukan_connect',
  };
}

/**
 * Kalimat yang WAJIB disampaikan sebelum pertanyaan berikutnya, karena jawaban yang BARU dicatat:
 * pesan edukasi (sekali per chat) dan satu kalimat tanggapan untuk broker yang belum didukung.
 * prev = jawaban sebelum dicatat, next = sesudah.
 */
function preambleFor(prev = {}, next = {}, lang = 'id', brokerKeyChosen = null) {
  const en = lang === 'en';
  const chosen = brokerKeyChosen && BROKERS[brokerKeyChosen] && BROKERS[brokerKeyChosen].mode !== 'hold' ? BROKERS[brokerKeyChosen].name : '';
  const out = [];
  if (next.paham_rebate === 'belum' && prev.paham_rebate !== 'belum' && next.edukasi !== 'terkirim') {
    out.push(en ? EDUCATION.en : EDUCATION.id);
  }
  if (next.broker_biasa && next.broker_biasa !== prev.broker_biasa && next.broker_biasa !== 'belum_pernah' && !brokerKey(next.broker_biasa)) {
    out.push(en
      ? `${next.broker_biasa} is not supported by Bull Babe yet, so we will continue with ${chosen || 'a supported broker'}.`
      : `${next.broker_biasa} belum didukung Bull Babe, Kak, jadi kita lanjut ${chosen ? `daftar ${chosen}` : 'dengan broker yang didukung'} ya.`);
  }
  return out;
}

const EDUCATION = {
  id: [
    'Gini bedanya, Kak 👇',
    'Tanpa Bull Babe: komisi IB dari tiap trade Kakak nggak balik ke Kakak, rebate-nya 0.',
    'Lewat Bull Babe: 90% dari komisi IB itu balik ke Kakak, trade-nya profit atau loss.',
    SIMULATION.id,
    RISK.id,
  ].join('\n'),
  en: [
    'Here is the difference 👇',
    'Without Bull Babe: the IB commission from each of your trades never comes back to you, rebate 0.',
    'With Bull Babe: 90% of that IB commission comes back to you, whether the trade ends in profit or loss.',
    SIMULATION.en,
    RISK.en,
  ].join('\n'),
};

const ANSWER_LABEL = {
  paham_rebate: 'paham rebate', broker_biasa: 'broker yang biasa dipakai', punya_akun: 'punya akun broker pilihan',
  frekuensi: 'frekuensi trading', sudah_deposit: 'sudah deposit', sudah_posisi: 'sudah buka posisi', sudah_share: 'sudah share link',
};

/*
 * Anti-dobel (15 Des 2026): sambutan 2 langkah terkirim 19.18, balasan AI 19.33 mengulang langkah yang sama (#connect 3x).
 * Dibaca dari riwayat percakapan (giliran assistant), jadi sambutan dari WP/teks bawaan ikut terhitung.
 */
const REPEAT_MARKERS = [
  { key: 'signup', re: /bullbabecapital\.com\/go\/[a-z0-9-]+/i, label: 'link daftar broker (/go/...)' },
  { key: 'connect', re: /app\.bullbabecapital\.com/i, label: 'link wizard Hubungkan broker (app.bullbabecapital.com/#connect)' },
  { key: 'video', re: /EHt2E3863M4/, label: 'video cara hubungkan akun' },
  { key: 'move', re: /transfer[- ]ib|ganti mitra|kode ib/i, label: 'langkah pindah IB' },
];

/** Penanda langkah yang sudah dikirim (giliran assistant di riwayat): ['signup', 'connect', ...]. */
function sentMarkers(history = []) {
  const said = (Array.isArray(history) ? history : [])
    .filter((turn) => turn && (turn.role === 'assistant' || turn.role === 'ai' || turn.role === 'agent'))
    .map((turn) => String(turn.content ?? turn.text ?? ''))
    .join('\n');
  return REPEAT_MARKERS.filter((m) => m.re.test(said)).map((m) => m.key);
}

/** Catatan prompt bila langkah funnel sudah terkirim di percakapan ini, atau ''. */
function repeatNote(history = []) {
  const keys = sentMarkers(history);
  if (!keys.length) return '';
  const labels = REPEAT_MARKERS.filter((m) => keys.includes(m.key)).map((m) => m.label);
  return [
    '## SUDAH TERKIRIM DI CHAT INI (jangan diulang)',
    `- Sudah kamu kirim di percakapan ini: ${labels.join('; ')}.`,
    '- JANGAN mengulang blok langkah, daftar langkah bernomor, atau pesan template yang sama. Jawab pertanyaan terakhir member saja, singkat (1-3 kalimat), lalu satu aksi jelas.',
    '- Link di atas jangan ditempel ulang; rujuk saja ("link yang tadi aku kirim"). Tempel ulang HANYA bila member sendiri meminta linknya lagi atau bilang tidak menemukannya. Aturan "wajib sertakan link app" tidak berlaku untuk link yang sudah terkirim di chat ini.',
  ].join('\n');
}

/** Catatan internal untuk prompt. */
function contextSection(state = {}) {
  const lang = state.lang === 'en' ? 'en' : 'id';
  const bk = state.broker ? BROKERS[state.broker] : null;
  const step = nextStep(state);
  const a = state.answers || {};
  const known = Object.entries(a).filter(([k, v]) => ANSWER_LABEL[k] && v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${ANSWER_LABEL[k]}: ${String(v).replace(/_/g, ' ')}`);
  const lines = ['## FUNNEL WHATSAPP BULL BABE (catatan internal, jangan dikutip mentah)'];
  if (lang === 'en') lines.push('BAHASA: member menulis dalam bahasa Inggris. Balas SELURUHNYA dalam bahasa Inggris (full English), termasuk sapaan, langkah, dan kalimat risiko. Jangan mencampur bahasa Indonesia. Sapa dengan nama depan atau tanpa sapaan, bukan "Kak".');
  if (state.prefill) lines.push(`Member datang dari tombol Daftar di situs (teks prefill) untuk broker ${bk ? bk.name : `"${state.prefillBrokerText || '?'}" (belum dikenal, tanyakan broker mana)`}. Jangan bertanya ulang broker pilihannya.`);
  else if (bk) lines.push(`Broker pilihan member: ${bk.name}.`);
  if (step.message && ACCOUNT_PATH_MESSAGE_KEYS.includes(step.key)) {
    lines.push(`${state.isFirstMessage ? `Ini pesan pertama dari ${step.key === 'broker_signup' ? 'pendaftar baru' : 'pendaftar yang sudah punya akun broker'}. Kirim` : 'Bila pesan ini belum terkirim di chat ini, kirim'} pesan ini apa adanya (link dan baris persis, tanpa tambahan pertanyaan): "${step.message}"`);
  } else if (state.isFirstMessage && state.prefill) lines.push('Ini pesan pertama: sapa satu kalimat ("Halo Kak, Rosa dari Bull Babe 🐂"), sebut dia mau daftar akun broker itu, lalu ajukan pertanyaan berikutnya. Jangan langsung mengirim link.');
  { const gp = guideImagePlan(state); if (gp) lines.push(`- Contoh halaman ${gp.kind === 'open' ? 'buka akun baru' : 'pindah IB'} dikirim otomatis sebagai gambar terpisah sesudah pesan ini (keterangan ada di gambar pertama). Sebut satu kalimat singkat bahwa contoh gambarnya menyusul (jangan "di bawah"), dan jangan memanggil kirim_gambar untuk jalur ini.`); }
  if (known.length) lines.push(`Jawaban yang sudah tercatat: ${known.join('; ')}. Jangan menanyakan ulang.`);
  if (state.memberKnown) lines.push('Nomor ini sudah terdaftar sebagai member: jangan membuat akun lagi; pakai cek_member untuk status dan lanjutkan dari tahap terakhirnya.');
  if (step.question) lines.push(`Pertanyaan berikutnya (SATU pertanyaan saja di pesan ini, kalimat boleh disesuaikan): "${step.question}"`);
  else lines.push(`Langkah sekarang: ${step.key.replace(/_/g, ' ')}.`);
  for (const g of step.guidance || []) lines.push(`- ${g}`);
  lines.push('- Setiap kali member menjawab salah satu pertanyaan di atas, panggil catat_funnel dengan jawabannya (nilai baku). Kalau member bertanya hal lain, jawab dulu pertanyaannya, lalu kembali ke pertanyaan berikutnya.');
  lines.push(step.key === 'broker_signup'
    ? '- Pesan template pendaftar baru di atas adalah pengecualian aturan satu link per pesan. Pesan lain tetap SATU langkah per pesan: satu link ATAU satu pertanyaan.'
    : '- SATU langkah per pesan: satu link ATAU satu pertanyaan, paling banyak dua pilihan. Jangan mengirim beberapa link atau daftar opsi sekaligus. Tiap pesan berakhir dengan satu aksi jelas untuk member.');
  lines.push(`- ATURAN LINK APP: setiap kali kamu menyebut "app", "Connect account" atau "wizard Hubungkan broker", WAJIB sertakan link ${APP_CONNECT} di pesan yang sama dan jelaskan singkat bahwa itu web app yang dibuka di browser (Chrome/Safari, login pakai email Bull Babe), bukan aplikasi yang diunduh. Jangan bilang "buka app" tanpa link dan jangan menyebut "download" atau "install".`);
  lines.push(`- ${LINK_RULE_ID}`);
  lines.push(`- ${DEPOSIT_RULE_ID}`);
  lines.push(`- ${NOT_CONNECTED_REASONS_ID.replace('wizard Hubungkan broker,', `wizard Hubungkan broker di ${appLink('id')},`)}`);
  lines.push('- Semua dijawab AI 24 jam; jangan menulis pesan "di luar jam kerja". Tanpa sinyal, entry, saran lot/modal, janji profit, kata "gagal"/"ditolak", dan jangan pernah minta password/OTP broker.');
  return lines.join('\n');
}

/* ── Alat catat_funnel ───────────────────────────────────────────────── */

/** Rapikan argumen model menjadi jawaban baku. Nilai di luar daftar dibuang. */
function cleanAnswers(args = {}) {
  const out = {};
  for (const [k, allowed] of Object.entries(ANSWER_VALUES)) {
    if (allowed.includes(args[k])) out[k] = args[k];
  }
  if (typeof args.broker_biasa === 'string' && args.broker_biasa.trim()) {
    const raw = args.broker_biasa.trim().slice(0, 40);
    const key = brokerKey(raw);
    out.broker_biasa = /^(belum|belum pernah|belum_pernah|tidak ada|none|never)$/i.test(raw) ? 'belum_pernah' : (key ? BROKERS[key].name : raw.replace(/[\r\n\t]+/g, ' '));
  }
  let broker = null;
  if (typeof args.broker_pilihan === 'string' && args.broker_pilihan.trim()) broker = brokerKey(args.broker_pilihan);
  return { answers: out, broker };
}

function toolSpec({ run }) {
  return {
    name: 'catat_funnel',
    description: 'Catat jawaban member di funnel pendaftaran (satu atau beberapa sekaligus). Panggil setiap kali member menjawab pertanyaan funnel. Hasilnya pertanyaan berikutnya dan arahan.',
    parameters: {
      type: 'object',
      properties: {
        broker_pilihan: { type: 'string', description: 'Broker yang mau didaftarkan member (bila baru disebut).' },
        paham_rebate: { type: 'string', enum: ANSWER_VALUES.paham_rebate },
        broker_biasa: { type: 'string', description: 'Broker yang biasa dipakai trading; "belum_pernah" bila belum pernah trading.' },
        punya_akun: { type: 'string', enum: ANSWER_VALUES.punya_akun, description: 'Sudah punya akun di broker pilihan (atau sudah selesai daftar lewat link).' },
        frekuensi: { type: 'string', enum: ANSWER_VALUES.frekuensi },
        sudah_deposit: { type: 'string', enum: ANSWER_VALUES.sudah_deposit },
        sudah_posisi: { type: 'string', enum: ANSWER_VALUES.sudah_posisi },
        sudah_share: { type: 'string', enum: ANSWER_VALUES.sudah_share },
        ib_status: { type: 'string', enum: ANSWER_VALUES.ib_status, description: 'Jalur sudah punya akun tapi tidak tahu IB: hasil cek akun (bull_babe = terbaca di bawah IB Bull Babe, belum = tidak terbaca, tidak_bisa_dicek).' },
        sudah_pindah_ib: { type: 'string', enum: ANSWER_VALUES.sudah_pindah_ib, description: 'Member bilang sudah memindahkan IB akun brokernya ke Bull Babe.' },
      },
      additionalProperties: false,
    },
    run,
  };
}

/* ── Event ke WordPress ──────────────────────────────────────────────── */

function readConfig(env = process.env) {
  const connectUrl = String(env.MEMBER_CONNECT_URL || '').trim();
  const derive = (name) => (/\/agnee\/connect\/?$/.test(connectUrl) ? connectUrl.replace(/\/connect\/?$/, `/${name}`) : '');
  return {
    enabled: String(env.MEMBER_FUNNEL_WA_ENABLED || '') === '1',
    company: String(env.MEMBER_FUNNEL_COMPANY || env.MEMBER_CONNECT_COMPANY || env.MEMBER_LOOKUP_COMPANY || env.LEAD_WEBHOOK_COMPANY || '').trim(),
    eventUrl: String(env.MEMBER_EVENT_URL || derive('event')).trim(),
    createUrl: String(env.MEMBER_CREATE_URL || derive('member-create')).trim(),
    secret: String(env.MEMBER_FUNNEL_SECRET || env.MEMBER_CONNECT_SECRET || '').trim(),
    followUp: String(env.MEMBER_FOLLOWUP_ENABLED || '') === '1',
  };
}

const safeUrl = (u) => /^https:\/\//i.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(u);

function enabledFor(cfg, { companyId, slug } = {}) {
  if (!cfg?.enabled || !cfg.company) return false;
  return cfg.company === companyId || (Boolean(slug) && cfg.company === slug);
}
const eventsReady = (cfg) => Boolean(cfg?.eventUrl && cfg.secret && safeUrl(cfg.eventUrl));
const createReady = (cfg) => Boolean(cfg?.createUrl && cfg.secret && safeUrl(cfg.createUrl));

const sha = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');

/** Kontrak bagian 10: HMAC-SHA256(secret, "{ts}.POST.<nama>." + sha256(body mentah)). */
function sign(secret, ts, name, bodyText) {
  return 'sha256=' + crypto.createHmac('sha256', secret).update(`${ts}.POST.${name}.${sha(bodyText)}`).digest('hex');
}

async function postSigned(url, secret, name, payload, { fetchImpl = fetch, now = Date.now(), timeoutMs = TIMEOUT_MS } = {}) {
  const bodyText = JSON.stringify(payload);
  const ts = String(now);
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', 'x-agnive-timestamp': ts, 'x-agnive-signature': sign(secret, ts, name, bodyText) },
    body: bodyText,
    signal: AbortSignal.timeout(timeoutMs),
  });
  let body = null;
  try { body = await res.json(); } catch { body = null; }
  return { httpStatus: res.status, body };
}

const EVENT_TYPES = ['chat_started', 'qualified', 'deposit_reported'];

/**
 * Kirim satu event. Tidak pernah melempar. Hasil { ok, wp }: ok true hanya bila WP menjawab ok;
 * wp = tahap member dari respons (wpStageInfo) atau null.
 */
async function sendEventDetail(cfg, { type, phone, chatId, data = {} }, opts = {}) {
  if (!eventsReady(cfg) || !EVENT_TYPES.includes(type) || !phone) return { ok: false, wp: null };
  try {
    const res = await postSigned(cfg.eventUrl, cfg.secret, 'event', {
      whatsapp: phone, type, data, chat_ref: String(chatId || '').slice(0, 80),
    }, opts);
    // Kontrak WP (bullbabe PR #95): {ok:true, status:'recorded', member, stage}; sejak 4 Des juga broker + broker_url.
    const ok = res.httpStatus < 300 && res.body?.ok === true;
    return { ok, wp: ok ? wpStageInfo(res.body) : null };
  } catch {
    return { ok: false, wp: null };
  }
}

/** Kirim satu event. Tidak pernah melempar; hasil true hanya bila WP menjawab ok. */
async function sendEvent(cfg, event, opts = {}) {
  return (await sendEventDetail(cfg, event, opts)).ok;
}

/**
 * Broker yang boleh diisi dari teks chat: hanya bila belum ada broker tercatat (form situs / WP / jawaban sebelumnya).
 * Teks chat tidak pernah menimpa broker yang sudah ada.
 */
function brokerFromChat(existing, fromText) {
  return existing || fromText || null;
}

/**
 * Broker untuk pesan prefill (teks terkunci tombol situs: "saya sudah punya akun X ..." / "saya mau mendaftar akun X").
 * Broker dari WP/form situs (answers.wp.broker) tidak pernah ditimpa. Selain itu, member yang MENEKAN tombol broker lain
 * di chat yang sama berpindah broker (chat uji …2800, 14 Des 2026: broker tersangkut di PU Prime, jawaban Valetax tanpa
 * link/gambar dan "jelaskan detail" menjelaskan PU Prime). Hasil: { broker, switched }.
 */
function brokerFromPrefill(row = {}, prefill = null) {
  const existing = row?.broker || null;
  const fromText = prefill?.broker || null;
  if (!fromText || fromText === existing) return { broker: existing || fromText, switched: false };
  if (!existing) return { broker: fromText, switched: false };
  if (row?.answers?.wp?.broker) return { broker: existing, switched: false };
  return { broker: fromText, switched: true };
}

/** Jawaban per-broker yang tidak berlaku lagi setelah member berpindah broker. */
const PER_BROKER_ANSWERS = ['ib_status', 'cek_minta', 'cek_email', 'cek_akun', 'sudah_pindah_ib'];

/**
 * Data event chat_started. Broker hanya dikirim bila datang dari WordPress (answers.wp.broker, pilihan di form daftar).
 * Broker hasil tebakan teks chat tidak dikirim: WP menyimpannya ke bb_wa_funnel.broker dan menimpa pilihan form.
 */
function chatStartedData(state = {}) {
  const key = brokerKey(String(state.answers?.wp?.broker || ''));
  return { broker: key ? BROKERS[key].name : undefined, prefill: Boolean(state.prefill), lang: state.lang || undefined };
}

/** Data event qualified: jawaban baku + broker. */
function qualifiedData(state) {
  const a = state.answers || {};
  const answers = {};
  for (const k of Object.keys(ANSWER_LABEL)) if (a[k]) answers[k] = a[k];
  return { broker: state.broker ? BROKERS[state.broker].name : undefined, answers };
}

function preConnectComplete(state) {
  const a = state.answers || {};
  return Boolean(state.broker) && PRE_CONNECT.every((k) => a[k]);
}

const GUIDE = [
  '## FUNNEL PENDAFTARAN LEWAT CHAT (alat catat_funnel)',
  '- Ikuti "Pertanyaan berikutnya" di catatan funnel: satu pertanyaan per pesan, casual. Jawaban member dicatat dengan catat_funnel, lalu ikuti arahan yang kembali.',
  `- ATURAN LINK APP: setiap kali menyebut "app", "Connect account" atau "wizard Hubungkan broker", sertakan ${APP_CONNECT} di pesan yang sama dan jelaskan singkat bahwa itu web app yang dibuka di browser (Chrome/Safari, login pakai email Bull Babe), bukan aplikasi yang diunduh dari App Store/Play Store. Jangan bilang "buka app" tanpa link; jangan sebut "download" atau "install".`,
  `- ${LINK_RULE_ID}`,
  `- ${DEPOSIT_RULE_ID}`,
  `- Urutan sebelum connect: paham rebate? → biasa trading di broker apa? → sudah punya akun broker pilihan? → seberapa sering trading? → email untuk akun Bull Babe (daftar_member) → link daftar atau panduan pindah IB → hubungkan akun di wizard Hubungkan broker ${APP_CONNECT} (video youtu.be/EHt2E3863M4).`,
  '- Nomor akun trading TIDAK diminta lewat chat (kecuali broker terpandu tim yang arahannya menyebut lain). ajukan_connect hanya cadangan bila member sendiri minta dibantu lewat chat atau wizard tidak bisa dipakai.',
  '- Sesudah Connected: sudah deposit? → sudah buka posisi pertama? Deposit dilaporkan member sendiri: catat sudah_deposit=sudah bila member bilang sudah deposit (termasuk balasan "SUDAH DEPOSIT").',
  '- Jangan menanyakan ulang yang sudah tercatat. Kalau member menjawab beberapa sekaligus, catat semuanya dan lompat ke pertanyaan yang belum.',
  '- Tiga jalur akun broker dari tombol situs: belum punya akun (broker_signup, template 2 langkah), sudah punya tapi masih di IB lain (broker_move: langkah pindah IB broker itu, lalu wizard Hubungkan broker), sudah punya tapi tidak tahu IB-nya (broker_check: minta email login broker dan nomor akun, cek lewat cek_member, lalu wizard Hubungkan bila sudah di bawah Bull Babe atau langkah pindah IB bila belum / tidak bisa dicek). Dua jalur terakhir tidak pernah memakai link daftar baru. Jangan pernah minta password atau OTP broker.',
  '- Pengecualian: pendaftar baru yang akun Bull Babe-nya sudah jadi lewat situs (langkah broker signup di catatan funnel) TIDAK melewati tanya-jawab. Balasan pertama langsung template 2 langkah (link daftar broker, wizard Hubungkan broker, video); pertanyaan dijawab sesudahnya.',
].map((g) => withAppLink(g, 'id')).join('\n');

module.exports = {
  BROKERS, SITE, brokerKey, goLink, detectPrefill, detectFreeMove, detectLanguage, detectLanguageConfident,
  ANSWER_VALUES, PRE_CONNECT, QUESTION, SIMULATION, RISK, nextStep, guidanceFor, contextSection,
  WP_STAGES, ACCOUNT_PATH_STAGES, wpStageInfo, accountPath, MOVE_IB, moveIbRoute, moveIbText, guideImagePlan, welcomeOpenGuidePlan, claimOpenGuide, releaseOpenGuide, topicImagePlans, topicLinks, topicNote, TOPIC_TRIGGERS, TOPIC_MARKER, guideAssets, STATIC_GUIDES, STATIC_OPEN_GUIDES, openGuideImages, appLink, withAppLink, APP_NOTE, APP_LOGIN, LINK_RULE_ID, DEPOSIT_RULE_ID, moveDoneText, brokerCheckText, brokerCheckMissingText, recordedAccountText, recordedAccountFrom, wizardFields, brokerOf, NOT_CONNECTED_REASONS_ID, CHECK_STATE_TEXT, CHECK_RAW, brokerMentioned, AUTO_DETECT, checkNextStep, checkNeedsMove, sentMarkers, repeatNote, extractCheckData, brokerCheckPlan, decideIbStatus, brokerSignupMode, brokerSignupUrl, brokerSignupText, APP_CONNECT, CONNECT_VIDEO, sendEventDetail,
  cleanAnswers, preambleFor, EDUCATION, toolSpec, GUIDE,
  requiredGuideLink, ensureGuideLink, brokerFromChat, brokerFromPrefill, PER_BROKER_ANSWERS, chatStartedData, readConfig, enabledFor, eventsReady, createReady, sign, postSigned, sendEvent, qualifiedData, preConnectComplete, EVENT_TYPES,
};
