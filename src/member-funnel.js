'use strict';

/**
 * Funnel member (Bull Babe dan pengirim event member lain) di Agnee.
 *
 * Dua bagian:
 *  1. Tahap member per chat (tabel member_funnel), diisi dari webhook lead
 *     (signup) dan webhook event (processing, connected, rebate, wd). Tahap
 *     hanya maju. Tahap ini juga menggeser tahap pipeline (warm/hot/closing)
 *     kecuali orang sudah memilih tahap pipeline sendiri, dan dibaca AI sebagai
 *     catatan internal.
 *  2. Alat cek_member: membaca status akun, rebate, dan WD dari server member
 *     (GET bertanda tangan HMAC) untuk nomor chat ini saja. Model tidak bisa
 *     memilih nomor lain: alat tidak punya argumen.
 *
 * Konfigurasi alat lewat env (pasangan rute lead lama):
 *   MEMBER_LOOKUP_URL      https://…/wp-json/bb/v1/agnee/member
 *   MEMBER_LOOKUP_SECRET   bawaan = LEAD_WEBHOOK_SECRET
 *   MEMBER_LOOKUP_COMPANY  slug/id company; bawaan = LEAD_WEBHOOK_COMPANY
 */

const crypto = require('node:crypto');
const memberWaFunnel = require('./member-wa-funnel.js');
const memberGuideImage = require('./member-guide-image.js');
const relativeTime = require('./relative-time.js');

const STAGES = ['signup', 'processing', 'connected', 'rebate', 'wd'];
const rank = (stage) => STAGES.indexOf(stage);

const STAGE_LABEL = {
  signup: 'Sign up (belum ada akun broker yang terhubung)',
  processing: 'Processing (akun broker sedang dicek / belum terhubung)',
  connected: 'Connected (akun broker sudah terhubung)',
  rebate: 'Rebate (rebate dari trading sudah masuk)',
  wd: 'WD (sudah pernah mengajukan penarikan)',
};

// Tipe event tanpa tahap eksplisit. 'generic' dan login tidak menggeser tahap.
const STAGE_BY_TYPE = {
  registered: 'signup',
  account_linked: 'connected',
  account_rejected: 'processing',
  withdrawal_processing: 'wd',
  withdrawal_done: 'wd',
  withdrawal_failed: 'wd',
};

const PIPELINE_BY_STAGE = { signup: 'warm', processing: 'hot', connected: 'closing', rebate: 'closing', wd: 'closing' };

// Tahap WordPress yang tidak punya padanan sendiri di tabel member_funnel. broker_signup (4 Des 2026):
// akun Bull Babe jadi, akun broker belum dibuat -> tetap 'signup' di sini; rinciannya disimpan funnel WA.
const STAGE_ALIAS = { broker_signup: 'signup', broker_move: 'signup', broker_check: 'signup', trading: 'connected' };
const knownStage = (stage) => STAGES.includes(stage) || Object.hasOwn(STAGE_ALIAS, stage);

function stageForEvent(type, explicit) {
  if (STAGES.includes(explicit)) return explicit;
  if (Object.hasOwn(STAGE_ALIAS, explicit || '')) return STAGE_ALIAS[explicit];
  return STAGE_BY_TYPE[type] || null;
}

function pipelineFor(stage) {
  return PIPELINE_BY_STAGE[stage] || null;
}

const EVENT_LABEL = {
  registered: 'pendaftaran diterima',
  account_linked: 'akun broker terhubung',
  account_rejected: 'akun broker ditolak (belum bisa dihubungkan)',
  withdrawal_processing: 'WD sedang diproses',
  withdrawal_done: 'WD sudah dibayar',
  withdrawal_failed: 'WD gagal, saldo dikembalikan',
  stage: 'status akun diperbarui',
  welcome_otp: 'sambutan Rosa: masukkan Verification code',
  welcome_password: 'sambutan Rosa: akun Bull Babe jadi, langkah berikutnya daftar broker lalu hubungkan di app',
  welcome_broker: 'sambutan Rosa: pilih broker',
  welcome_connect: 'sambutan Rosa: Connect account',
  welcome_processing: 'sambutan Rosa: akun sedang dicek',
  welcome_connected: 'sambutan Rosa: selamat Connected',
  welcome_first_trade: 'sambutan Rosa: trade pertama kebaca',
  welcome_first_rebate: 'sambutan Rosa: rebate pertama masuk',
  welcome_share_invite: 'sambutan Rosa: ajak teman lewat menu Friends',
  welcome_idle_14: 'sambutan Rosa: sapaan setelah 14 hari tanpa trading',
  generic: 'pemberitahuan akun',
  lead: 'daftar lewat website',
};

/* ── Sambutan per langkah ────────────────────────────────────────────── */

// Urutan langkah yang dialami member baru. Tiap langkah punya satu sambutan dari Rosa dan hanya satu kali per member.
// Funnel WA 1 Des: setelah connected ada first_trade, first_rebate, share_invite (urut, tidak mundur).
// idle_14 berdiri sendiri: boleh datang kapan saja setelah member berhenti trading 14 hari, sekali per member,
// dan tidak menghalangi langkah urut (rebate pertama sesudah jeda tetap disambut).
const ORDERED_STEPS = ['otp', 'password', 'broker', 'connect', 'processing', 'connected', 'first_trade', 'first_rebate', 'share_invite'];
const INDEPENDENT_STEPS = ['idle_14'];
const STEPS = [...ORDERED_STEPS, ...INDEPENDENT_STEPS];
const stepRank = (step) => ORDERED_STEPS.indexOf(step);
/** Rantai urutan untuk klaim sambutan: langkah urut memakai ORDERED_STEPS, langkah mandiri hanya dirinya. */
const stepChain = (step) => (INDEPENDENT_STEPS.includes(step) ? [step] : ORDERED_STEPS);
// Penjelasan singkat Bull Babe hanya pantas di langkah pendaftaran, bukan di sapaan member lama.
const INTRO_STEPS = new Set(['otp', 'password', 'broker', 'connect', 'processing', 'connected']);
// Tahap funnel yang dicatat untuk tiap langkah (tahap hanya maju). idle_14 tidak menggeser tahap.
const STAGE_BY_STEP = {
  otp: 'signup', password: 'signup', broker: 'signup', connect: 'signup', processing: 'processing', connected: 'connected',
  first_trade: 'connected', first_rebate: 'rebate', share_invite: 'rebate',
};

const APP = 'app.bullbabecapital.com';
const INTRO = {
  id: 'Bull Babe Capital kasih 90% komisi IB balik ke Kakak sebagai rebate tiap Kakak trading lewat akun broker yang terhubung. Kami bukan broker dan tidak pegang dana Kakak.',
  en: 'Bull Babe Capital gives 90% of the IB commission back to you as rebate whenever you trade through a connected broker account. We are not a broker and never hold your funds.',
};
// Satu langkah berikutnya per tahap. Tanpa janji profit, tanpa kata gagal/ditolak, tanpa tautan IB (Rosa mengirimnya bila diminta).
const STEP_TEXT = {
  otp: {
    id: 'Langkah berikutnya: masukkan Verification code 6 angka yang kami kirim ke email Kakak. Belum masuk? Cek folder spam dulu, lalu tekan Resend code.',
    en: 'Next step: enter the 6-digit Verification code we emailed you. Nothing yet? Check your spam folder first, then tap Resend code.',
  },
  // Hanya untuk akun yang dibuat dari chat (member-create, password acak). Pendaftar dari form membuat password
  // sendiri sebelum OTP (bullbabe PR #113, 6 Des 2026), jadi sambutan langkah ini untuk mereka = template T1 (welcomeText).
  password: {
    id: `Langkah berikutnya: buka email dari kami lalu tekan "Atur password", kemudian Login di ${memberWaFunnel.appLink('id', memberWaFunnel.APP_LOGIN)}`,
    en: `Next step: open our email and tap "Set password", then Login at ${memberWaFunnel.appLink('en', memberWaFunnel.APP_LOGIN)}`,
  },
  broker: {
    id: `Langkah berikutnya: pilih broker di web app ${memberWaFunnel.appLink('id')} Kalau Kakak sudah punya akun broker, balas chat ini dan aku bantu arahkan; kalau belum punya, aku kirim link daftarnya.`,
    en: `Next step: pick your broker in the web app ${memberWaFunnel.appLink('en')} If you already have a broker account, reply here and I will guide you; if not, I will send you the sign-up link.`,
  },
  connect: {
    id: `Langkah berikutnya: Connect account di web app ${memberWaFunnel.appLink('id')} Isi email login broker dan nomor akun trading Kakak. Password broker tidak perlu dan jangan dikirim ke siapa pun.`,
    en: `Next step: Connect account in the web app ${memberWaFunnel.appLink('en')} Enter your broker login email and trading account number. We never need your broker password, so never share it.`,
  },
  processing: {
    id: 'Akun broker Kakak sudah kami terima dan sedang kami cek. Kami kabari begitu statusnya Connected. Kakak tidak perlu melakukan apa pun dulu.',
    en: 'We have received your broker account and are checking it. We will let you know once it is Connected. Nothing you need to do for now.',
  },
  connected: {
    // Tahap 3 template alur funnel 4 Des 2026: selamat + tinggal trading seperti biasa.
    id: 'Selamat, akun broker Kakak sudah terhubung (Connected). Sekarang tinggal trading seperti biasa, rebate dari tiap lot kami catat otomatis dan bisa dicek di Dashboard.',
    en: 'Congratulations, your broker account is now connected. Just trade as usual; rebate from every lot is recorded automatically and shows on your Dashboard.',
  },
  // Tanpa sinyal, saran lot, atau dorongan menambah trading (plan 4.2). Angka rebate dibaca Rosa lewat cek_member, bukan di sini.
  first_trade: {
    id: `Trade pertama Kakak sudah kebaca 🎉 Rebate-nya masuk setelah broker mencatat komisinya, biasanya H+1; cek di Dashboard ${APP}. Trading tetap berisiko ya, Kak.`,
    en: `Your first trade has been picked up 🎉 The rebate arrives once the broker records the commission, usually the next day; check it on the Dashboard at ${APP}. Trading is still risky.`,
  },
  first_rebate: {
    id: `Rebate pertama Kakak sudah masuk! Saldonya bisa dicek di Dashboard ${APP}. Belum pernah Login? Pakai Forgot password di halaman Login untuk atur password.`,
    en: `Your first rebate is in! Check the balance on the Dashboard at ${APP}. Never logged in? Use Forgot password on the Login page to set your password.`,
  },
  share_invite: {
    id: `Salin link undangan di menu Friends ${APP} dan kirim ke satu teman yang trading. Tiap teman yang Connected bikin bagian Kakak bisa naik sampai 95% dari komisi IB lewat Network Reward.`,
    en: `Copy your invite link from the Friends menu at ${APP} and send it to one friend who trades. Each friend who gets Connected can raise your share up to 95% of the IB commission through Network Reward.`,
  },
  idle_14: {
    id: `Lama nggak kedengaran nih, Kak. Akun Kakak tetap Connected, dan rebate kembali tercatat kapan pun Kakak trading lagi. Kalau ada yang bikin bingung di app ${APP}, balas chat ini ya.`,
    en: `It's been a while! Your account is still Connected, and rebate is recorded again whenever you trade. If anything in the app at ${APP} is unclear, just reply here.`,
  },
};

function firstName(name) {
  return String(name || '').trim().split(/\s+/)[0].slice(0, 40);
}

/**
 * Teks sambutan untuk satu langkah. `intro` = sertakan penjelasan singkat Bull Babe (hanya pesan pertama ke member).
 * Langkah password: akun dari form (chatCreated false) mendapat template T1 2 langkah (daftar broker lewat
 * link /go/, lalu wizard Hubungkan broker), sama dengan balasan pertama Rosa; `broker` = nama broker, `url` = link /go/.
 * Hanya akun yang dibuat dari chat (password acak) yang masih diminta "Atur password".
 */
function welcomeText({ step, name = '', language = 'id', intro = true, chatCreated = false, broker = '', url = '', brokerKey = null, accountPath = null } = {}) {
  if (!STEP_TEXT[step]) return '';
  const en = language === 'en';
  const lang = en ? 'en' : 'id';
  if (step === 'password' && !chatCreated && (accountPath === 'broker_move' || accountPath === 'broker_check')) {
    // Member bilang sudah punya akun broker: tanpa link daftar baru (jalur 10 Des 2026).
    const b = broker || (en ? 'broker' : 'broker kamu');
    return accountPath === 'broker_move'
      ? memberWaFunnel.moveIbText({ lang, name, brokerKey, broker: b, variant: 'move' })
      : memberWaFunnel.brokerCheckText({ lang, name, broker: b });
  }
  if (step === 'password' && !chatCreated) {
    return memberWaFunnel.brokerSignupText({
      lang,
      name,
      broker: broker || (en ? 'broker' : 'broker pilihan kamu'),
      url: url || `${memberWaFunnel.SITE}/#broker`,
    });
  }
  const first = firstName(name);
  const hi = en ? `Hi${first ? ` ${first}` : ''}, I'm Rosa from Bull Babe Capital.` : `Halo${first ? ` Kak ${first}` : ' Kak'}, aku Rosa dari Bull Babe Capital.`;
  // Sapaan memakai "Kak"; teks langkah sudah memakai "Kakak".
  return [hi, intro && INTRO_STEPS.has(step) ? INTRO[lang] : '', STEP_TEXT[step][lang]].filter(Boolean).join(' ');
}

/** Catatan internal untuk prompt. Kosong bila chat ini belum punya tahap member. */
function contextSection(row, { now = new Date(), brokerSignup = false, accountPath = null } = {}) {
  if (!row?.stage || !STAGE_LABEL[row.stage]) return '';
  const when = (at) => {
    const t = at ? new Date(at) : null;
    if (!t || Number.isNaN(t.getTime())) return '';
    const days = Math.floor((now - t) / 86_400_000);
    return days <= 0 ? 'hari ini' : `${days} hari lalu`;
  };
  const lines = [
    '## STATUS MEMBER (catatan internal dari sistem member, jangan dikutip mentah ke customer)',
    // Pendaftar baru (broker_signup): label Processing menyesatkan, akun broker memang belum ada.
    `Tahap member: ${brokerSignup ? 'Sign up (akun Bull Babe sudah jadi, akun broker belum dibuat)' : accountPath ? 'Sign up (akun Bull Babe sudah jadi; member sudah punya akun broker, IB-nya perlu dipindah atau dicek, bukan sedang dicek broker)' : STAGE_LABEL[row.stage]}${when(row.stageAt) ? `, sejak ${when(row.stageAt)}` : ''}.`,
  ];
  if (row.lastEvent && EVENT_LABEL[row.lastEvent]) {
    lines.push(`Kabar terakhir dari sistem: ${EVENT_LABEL[row.lastEvent]}${when(row.lastEventAt) ? ` (${when(row.lastEventAt)})` : ''}. Pesan otomatisnya sudah terkirim di chat ini; jangan diulang.`);
  }
  lines.push('Pakai ini untuk memahami posisi customer. Untuk angka (saldo, rebate, status WD) dan status akun terbaru, panggil cek_member bila alatnya ada; jangan menebak.');
  return lines.join('\n');
}

/* ── Alat cek_member ─────────────────────────────────────────────────── */

const LOOKUP_TIMEOUT_MS = 6000;
const LOOKUP_CACHE_MS = 60_000;

function readConfig(env = process.env) {
  return {
    url: String(env.MEMBER_LOOKUP_URL || '').trim(),
    secret: String(env.MEMBER_LOOKUP_SECRET || env.LEAD_WEBHOOK_SECRET || '').trim(),
    company: String(env.MEMBER_LOOKUP_COMPANY || env.LEAD_WEBHOOK_COMPANY || '').trim(),
  };
}

/** Alat hanya untuk company yang disebut di konfigurasi (slug atau id). */
function enabledFor(cfg, { companyId, slug } = {}) {
  if (!cfg?.url || !cfg.secret || !cfg.company) return false;
  if (!/^https:\/\//i.test(cfg.url) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(cfg.url)) return false;
  return cfg.company === companyId || (Boolean(slug) && cfg.company === slug);
}

/** "62812…@c.us" → "62812…". Alamat @lid harus dipetakan ke nomor dulu oleh pemanggil. */
function phoneOf(value) {
  const id = String(value || '');
  if (!id || id.endsWith('@g.us') || id.endsWith('@lid')) return '';
  const digits = id.split('@')[0].replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15 ? digits : '';
}

/**
 * Langkah berikutnya saat data member tidak terbaca dari chat (tidak pasti / gagal). Sejak agnee #10 (7 Des) dan arahan Hanny
 * 15 Des 2026: data akun TIDAK dikumpulkan lewat chat; status akun yang sudah tercatat terlihat di web app, akun yang belum
 * tercatat ditambahkan member sendiri di wizard Hubungkan broker.
 */
const SAFE_NEXT = `Jangan meminta email login broker atau nomor akun trading lewat chat. Arahkan member login ke web app ${memberWaFunnel.APP_CONNECT}: akun broker yang sudah tercatat beserta statusnya terlihat di sana, dan akun yang belum tercatat ditambahkan lewat wizard Hubungkan broker (IB-nya dicek otomatis; nomor akun boleh menyusul bila broker memintanya). Jangan menebak status dan jangan sebut alasan data belum terbaca.`;

/** Data sudah dikirim member di percakapan ini (email login broker + nomor akun): jangan diminta lagi (S7, 14 Des 2026). */
const DATA_SENT_NEXT = 'Email login broker dan nomor akun trading SUDAH dikirim member di percakapan ini: JANGAN minta lagi. Jawab jujur dan singkat: statusnya belum terlihat dari chat ini; pengecekan akun berjalan otomatis dan hasilnya muncul di web app Bull Babe (tab Connect). Jangan menjanjikan waktu, jangan menulis "kami cek yah" atau "aku teruskan ke tim", jangan sebut alasan data belum terbaca.';

/** Email dan nomor akun sama-sama pernah ditulis member (boleh di pesan berbeda). */
function credentialsShared(texts) {
  let email = false;
  let account = false;
  for (const t of texts || []) {
    // Teks tombol broker memulai jalur baru: kredensial lama milik broker/tes lain tidak dihitung.
    if (memberWaFunnel.detectPrefill(t)) { email = false; account = false; continue; }
    const d = memberWaFunnel.extractCheckData(t);
    email = email || d.email;
    account = account || Boolean(d.account);
  }
  return email && account;
}

/**
 * Data sudah ada di riwayat tetapi pesan SEKARANG bukan soal status/kredensial (mis. "jelaskan lebih detail, atau telepon saya aja"):
 * hasil cek_member tidak boleh menyeret jawaban kembali ke status akun (retest …2800 19.40 WIB, S9).
 */
const NEUTRAL_NEXT = 'Status akun belum terbaca dari chat ini, tetapi member TIDAK menanyakannya di pesan ini: jangan membahas status akun, email, atau nomor akun, dan jangan meminta data itu. Jawab dulu isi pesan member (jelaskan sesuai yang dia minta, berdasarkan broker dan tahap yang terakhir dibahas), lalu tutup dengan satu pertanyaan relevan.';

const withNext = (result, dataSent, statusAsk = true) => (dataSent && typeof result?.pesan === 'string'
  ? { ...result, pesan: result.pesan.replace(SAFE_NEXT, statusAsk ? DATA_SENT_NEXT : NEUTRAL_NEXT) }
  : result);

const num = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 100) / 100 : null);
const text = (v, max = 60) => (typeof v === 'string' ? v.replace(/[\r\n\t]+/g, ' ').trim().slice(0, max) : '');

/**
 * Bentuk jawaban server member menjadi data ringkas untuk model. Hanya field
 * yang dikenal yang lolos; nomor akun sudah disamarkan oleh server dan
 * disamarkan lagi di sini untuk berjaga-jaga.
 */
/*
 * Hasil cek otomatis terakhir per akun pending (WordPress member_snapshot, 16 Des 2026; semua broker, API + robot roster).
 * Waktu dijadikan kalimat relatif ("sekitar 15 menit lalu") di sini supaya model tidak menghitung jam sendiri.
 * Tanpa field dari server (WordPress lama), tidak ada yang ditambahkan: jalur lama "dicek otomatis" tetap berlaku.
 */
const CHECK_STATES = new Set(['not_found', 'other_partner', 'no_account', 'connected', 'confirm', 'error']);
const CHECK_GUIDE = 'Bila akun punya hasil_cek, sebut status itu apa adanya beserta dicek_terakhir (sudah berupa waktu relatif, tulis seperti itu), lalu SATU langkah sesuai kasus; jangan menebak penyebab lain. JANGAN meminta member mengabari kalau sudah diajukan/dipindah: sistem mendeteksi sendiri begitu broker menyetujui dan member dapat email "terhubung"; jangan menjanjikan kabar lewat WhatsApp.';
function checkFields(a, now) {
  if (a?.status !== 'pending') return {};
  const state = CHECK_STATES.has(a?.last_check_state) ? a.last_check_state : null;
  const ago = state ? relativeTime.agoText(a?.last_check_at, { now }) : null;
  if (!state || !ago) return {};
  const next = relativeTime.inText(a?.next_check_at, { now });
  const out = {
    status_cek: state,
    hasil_cek: memberWaFunnel.CHECK_STATE_TEXT[state].id,
    dicek_terakhir: ago,
    ...(next ? { cek_berikutnya: next } : {}),
  };
  // Waktu mentah untuk pesan siap kirim per bahasa (funnel WA); Symbol tidak ikut JSON ke model.
  out[memberWaFunnel.CHECK_RAW] = { at: Date.parse(a.last_check_at), next: Date.parse(a.next_check_at) || null, now };
  return out;
}

function shapeResult(body, { now = Date.now() } = {}) {
  if (!body || typeof body !== 'object' || body.ok !== true) return { status: 'gagal', pesan: `Data member belum terbaca. Jangan menebak. ${SAFE_NEXT}` };
  if (!body.found) {
    // Alasannya (nomor dipakai beberapa member) hanya untuk sistem: field `rahasia` tidak dikirim ke model
    // (internal-leak-guard). 7 Des: Rosa menyalin alasan lama ke customer dan mengabaikan email yang dikirim.
    return body.reason === 'multiple'
      ? { status: 'tidak_pasti', pesan: `Data akun untuk nomor ini belum bisa dipastikan dari chat. Jangan sebut data akun. ${SAFE_NEXT}`, rahasia: 'Nomor WhatsApp ini terdaftar di lebih dari satu member.' }
      : { status: 'tidak_ditemukan', pesan: 'Nomor WhatsApp chat ini belum terdaftar sebagai member. Bisa jadi customer daftar dengan nomor lain atau belum daftar.' };
  }
  const m = body.member || {};
  // Server sudah menyamarkan (4 digit terakhir, atau 2 huruf + domain untuk email broker). Selain itu disamarkan di sini.
  const mask = (s) => {
    const d = text(String(s ?? ''), 60);
    if (!d) return '';
    if (/^[^@\s]{0,2}•+@[^@\s]+$/.test(d)) return d;
    if (d.includes('@')) return `•••${d.slice(d.lastIndexOf('@'))}`;
    return `•••${d.slice(-4)}`;
  };
  const accounts = (Array.isArray(m.accounts) ? m.accounts : []).slice(0, 10).map((a) => ({
    broker: text(a?.broker, 40),
    // Status dalam kalimat aman untuk customer (playbook melarang "gagal"/"ditolak"); kode mentah tidak sampai ke model.
    // Sign up di situs membuat baris akun pending tanpa nomor: itu tempat kosong, bukan akun yang sedang dicek.
    status: a?.status === 'pending' && !mask(a?.account) ? ACCOUNT_STATUS.placeholder : (ACCOUNT_STATUS[a?.status] || 'status belum jelas, perlu dicek tim'),
    akun: mask(a?.account),
    terhubung_sejak: text(a?.connected_at, 10) || null,
    catatan: text(a?.note, 160) || null,
    ...checkFields(a, now),
  }));
  const r = m.rebate || {};
  const w = m.wd || {};
  const last = w.last && typeof w.last === 'object' ? w.last : null;
  const stage = ['broker_signup', 'broker_move', 'broker_check', 'no_account', 'pending', 'connected', 'trading'].includes(m.stage) ? m.stage : null;
  const brokerUrl = typeof m.broker_url === 'string' && /^https:\/\/bullbabecapital\.com\/go\/[a-z0-9-]+\/$/.test(m.broker_url) ? m.broker_url : null;
  // Akun Processing/Connected yang punya email/nomor = sudah tercatat: jangan diminta lagi lewat chat (15 Des 2026).
  const recorded = accounts.filter((a) => a.akun && (a.status === ACCOUNT_STATUS.pending || a.status === ACCOUNT_STATUS.connected));
  const shaped = {
    status: 'ok',
    ...(recorded.length ? { arahan_akun: `Akun broker ${[...new Set(recorded.map((a) => a.broker))].join(', ')} SUDAH tercatat. Jawab statusnya dari akun_broker; JANGAN meminta email login atau nomor akun lagi untuk broker itu, jangan mengarahkan ke wizard untuk menambahkannya ulang, dan jangan ajukan_connect untuk broker itu. Processing = dicek otomatis; kalau akunnya sudah pindah IB atau dibuat lewat link Bull Babe, biasanya terhubung sendiri sesudah broker memprosesnya. Jangan menjanjikan menit, jam, atau hari tertentu untuk terhubungnya. ${CHECK_GUIDE}` } : {}),
    ...(stage ? { tahap: stage } : {}),
    ...(stage === 'broker_signup' ? { arahan_tahap: 'Akun Bull Babe sudah jadi, akun broker belum dibuat. Jangan sebut Processing; langkahnya daftar akun broker lewat link daftar (satu link), lalu hubungkan.' } : {}),
    ...((stage === 'broker_move' || stage === 'broker_check') && !recorded.length ? { arahan_tahap: 'Member bilang sudah punya akun broker (masih di IB lain / tidak tahu IB-nya). Jangan sebut Processing dan jangan kirim link daftar baru; langkahnya pindah IB (atau cek IB dulu), lalu hubungkan.' } : {}),
    ...(brokerUrl ? { link_daftar_broker: brokerUrl } : {}),
    nama_depan: text(m.first_name, 40) || null,
    bergabung: text(m.joined, 10) || null,
    akun_broker: accounts,
    rebate: {
      total_usd: num(r.total_usd),
      saldo_bisa_ditarik_usd: num(r.available_usd),
      periode_berjalan: text(r.period, 7) || null,
      periode_berjalan_usd: num(r.period_usd),
    },
    wd: {
      terakhir: last ? {
        status: ['queued', 'processing', 'done', 'failed', 'cancelled'].includes(last.status) ? last.status : 'processing',
        usd: num(last.amount_usd),
        idr: Number.isInteger(last.amount_idr) ? last.amount_idr : null,
        diajukan: text(last.created_at, 10) || null,
        diperbarui: text(last.updated_at, 10) || null,
      } : null,
      jadwal: text(w.schedule, 120) || null,
    },
    halaman_member: text(m.app_url, 200) || null,
  };
  // URL gambar dan link panduan pindah IB untuk kode (bukan model): tidak enumerable, jadi tidak ikut ke hasil alat cek_member.
  const onMove = stage === 'broker_move' || stage === 'broker_check';
  const guideImages = onMove ? memberGuideImage.imageUrlsFrom(m) : [];
  const guideLink = onMove ? memberGuideImage.safeLinkUrl(m.guide_link_url) : null;
  if (guideImages.length) {
    Object.defineProperty(shaped, 'guideImageUrl', { value: guideImages[0], enumerable: false });
    Object.defineProperty(shaped, 'guideImageUrls', { value: guideImages, enumerable: false });
  }
  if (guideLink) Object.defineProperty(shaped, 'guideLinkUrl', { value: guideLink, enumerable: false });
  const openImages = stage === 'broker_signup' ? memberGuideImage.imageUrlsFrom({ guide_image_urls: m.guide_open_image_urls }) : [];
  if (openImages.length) Object.defineProperty(shaped, 'guideOpenImageUrls', { value: openImages, enumerable: false });
  const topics = memberGuideImage.topicsFrom(m);
  if (topics) Object.defineProperty(shaped, 'guideTopics', { value: topics, enumerable: false });
  return shaped;
}

const ACCOUNT_STATUS = {
  placeholder: 'belum ada akun broker: member perlu daftar akun broker dulu lewat link daftar, lalu hubungkan (bukan sedang dicek)',
  pending: 'Processing (sedang dicek)',
  connected: 'Connected (sudah terhubung)',
  rejected: 'belum bisa terhubung otomatis, perlu langkah tambahan',
  left: 'sudah tidak di bawah IB, rebate baru berhenti',
};

/** GET bertanda tangan: HMAC-SHA256 atas `${timestamp}.${query}`, sama dengan tarik lead. */
async function lookup(cfg, phone, { fetchImpl = fetch, now = Date.now() } = {}) {
  const query = `whatsapp=${encodeURIComponent(phone)}`;
  const ts = String(now);
  const signature = 'sha256=' + crypto.createHmac('sha256', cfg.secret).update(`${ts}.${query}`).digest('hex');
  const url = `${cfg.url}${cfg.url.includes('?') ? '&' : '?'}${query}`;
  const res = await fetchImpl(url, {
    method: 'GET',
    headers: { accept: 'application/json', 'x-agnive-timestamp': ts, 'x-agnive-signature': signature },
    signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
  });
  if (!res.ok) return { ok: false, httpStatus: res.status };
  return res.json();
}

const cache = new Map(); // `${companyId}|${phone}` -> { at, result }

/** Sekali per menit per nomor; kegagalan tidak di-cache. */
async function check(cfg, { companyId, phone, dataSent = false, statusAsk = true }, opts = {}) {
  // Simulasi saja (dryRun supervisor): snapshot WordPress buatan menggantikan lookup. Tanpa cache, tanpa panggilan ke server
  // member; aturan produksi (akun uji/owner tidak dibaca cek_member) tidak berubah.
  if (opts.snapshot) return withNext(shapeResult(opts.snapshot, { now: opts.now ?? Date.now() }), dataSent, statusAsk);
  if (!phone) return withNext({ status: 'gagal', pesan: `Data member belum terbaca dari chat ini. ${SAFE_NEXT}`, rahasia: 'Nomor chat tidak terbaca (alamat @lid tanpa pemetaan nomor).' }, dataSent, statusAsk);
  const key = `${companyId}|${phone}`;
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && now - hit.at < LOOKUP_CACHE_MS) return withNext(hit.result, dataSent, statusAsk);
  let result;
  try {
    result = shapeResult(await lookup(cfg, phone, opts));
  } catch {
    result = { status: 'gagal', pesan: `Data member belum terbaca. Jangan menebak. ${SAFE_NEXT}`, rahasia: 'Server member tidak menjawab.' };
  }
  if (result.status !== 'gagal') {
    cache.set(key, { at: now, result });
    if (cache.size > 2000) cache.delete(cache.keys().next().value);
  }
  return withNext(result, dataSent, statusAsk);
}

function toolSpec({ run }) {
  return {
    name: 'cek_member',
    description: 'Baca data member untuk nomor WhatsApp chat ini: status tiap akun broker (pending/connected/left/rejected), rebate (total, saldo yang bisa ditarik), dan WD terakhir. Tanpa argumen; hanya nomor chat ini yang bisa dicek.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    run,
  };
}

const GUIDE = [
  '## CEK DATA MEMBER (alat cek_member)',
  '- Kamu SEKARANG BISA membaca data member untuk nomor WhatsApp chat ini lewat cek_member. Aturan lama di playbook bahwa kamu tidak bisa melihat status akun, saldo, atau WD tidak berlaku lagi untuk nomor chat ini: cek dulu, jangan menyuruh member membuka app untuk melihat statusnya.',
  '- Pertanyaan soal status akun broker, sudah terhubung atau belum, rebate, saldo, atau WD: panggil cek_member dulu, lalu jawab dari hasilnya.',
  '- Angka dolar dan rupiah ditulis persis dari hasil alat. Jangan menghitung atau membulatkan sendiri.',
  '- WD berstatus queued/processing: sebut jadwal pembayaran dari hasil (wd.jadwal) dan bahwa WD-nya sedang antre/diproses. done = sudah dibayar; failed = saldo dikembalikan, bisa diajukan lagi.',
  '- Status akun di hasil alat sudah dalam kalimat yang aman; pakai kalimat itu. Jangan menulis kata rejected, gagal, atau ditolak.',
  '- Akun yang belum terhubung: jelaskan catatan dari hasil dengan bahasa sederhana dan tawarkan bantu langkahnya di chat ini.',
  '- Jangan menyuruh customer mengecek sendiri hal yang baru saja kamu cek. Halaman member hanya untuk langkah yang memang harus dia lakukan di app.',
  '- Nomor akun selalu disamarkan seperti di hasil alat. Jangan menanyakan password.',
  '- status tidak_ditemukan: tanyakan apakah daftar dengan nomor WhatsApp lain. Kamu TIDAK bisa mengecek nomor lain: minta dia chat dari nomor yang terdaftar, atau tim yang mengecek. Jangan mengarang status.',
  '- status gagal atau tidak_pasti: jangan menebak; bilang akan dicek tim atau arahkan ke Support di app.',
].join('\n');

module.exports = {
  STAGES, STAGE_ALIAS, knownStage, STEPS, ORDERED_STEPS, INDEPENDENT_STEPS, stepRank, stepChain, STAGE_BY_STEP, welcomeText, rank, stageForEvent, pipelineFor, contextSection,
  readConfig, enabledFor, phoneOf, shapeResult, lookup, check, toolSpec, GUIDE, SAFE_NEXT, DATA_SENT_NEXT, NEUTRAL_NEXT, credentialsShared,
  _cache: cache,
};
