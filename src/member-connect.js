'use strict';

const crypto = require('node:crypto');

/*
 * Bull Babe tahap 3: member mengajukan Connect account dari chat WhatsApp.
 *
 * Desain: docs/DESAIN-BULL-BABE-TAHAP3-CONNECT.md. Alat ajukan_connect punya dua mode:
 *   preview  validasi + minta server member memeriksa tanpa menulis; hasilnya ringkasan
 *            tersamar untuk dibacakan Rosa dan proposal_id.
 *   submit   hanya dengan proposal_id. KODE (bukan model) menegakkan: usulan milik chat ini,
 *            belum kedaluwarsa, member membalas pesan BARU setelah preview, dan pesan itu
 *            persetujuan yang jelas. Baru setelah itu server member diminta menulis.
 *
 * Konfigurasi (env):
 *   MEMBER_CONNECT_ENABLED  harus "1"
 *   MEMBER_CONNECT_URL      https://…/wp-json/bb/v1/agnee/connect
 *   MEMBER_CONNECT_SECRET   secret tulis, TERPISAH dari secret baca/lead
 *   MEMBER_CONNECT_COMPANY  slug/id company (bawaan = MEMBER_LOOKUP_COMPANY)
 *
 * Nomor WhatsApp selalu dari chat, tidak pernah dari argumen model. Password tidak pernah
 * diminta, diteruskan, atau disimpan.
 */

const TIMEOUT_MS = 10000;
const PROPOSAL_TTL_MS = 15 * 60 * 1000;
const PREVIEW_PER_HOUR = 10;
const SUBMIT_PER_DAY = 3;
const SUBMIT_GAP_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 3;
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

function readConfig(env = process.env) {
  return {
    enabled: String(env.MEMBER_CONNECT_ENABLED || '') === '1',
    url: String(env.MEMBER_CONNECT_URL || '').trim(),
    secret: String(env.MEMBER_CONNECT_SECRET || '').trim(),
    company: String(env.MEMBER_CONNECT_COMPANY || env.MEMBER_LOOKUP_COMPANY || env.LEAD_WEBHOOK_COMPANY || '').trim(),
  };
}

function enabledFor(cfg, { companyId, slug } = {}) {
  if (!cfg?.enabled || !cfg.url || !cfg.secret || !cfg.company) return false;
  if (!/^https:\/\//i.test(cfg.url) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(cfg.url)) return false;
  return cfg.company === companyId || (Boolean(slug) && cfg.company === slug);
}

const sha = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');

/* ── Penjaga masukan ─────────────────────────────────────────────────── */

const PASSWORD_RE = /\b(password\w*|passwd\w*|pass\s*word\w*|pwd|pw|kata\s*sandi|sandi|investor\s*pass\w*|master\s*pass\w*|otp|kode\s*verifikasi)\b\s*[:=]?/i;

/** Pesan atau argumen yang tampak memuat password/OTP broker. */
function looksLikeSecret(...values) {
  return values.some((v) => typeof v === 'string' && PASSWORD_RE.test(v));
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function maskEmail(email) {
  const e = String(email || '');
  const at = e.lastIndexOf('@');
  return at < 0 ? '' : `${e.slice(0, 2)}•••${e.slice(at)}`;
}
function maskNumber(n) {
  const d = String(n || '');
  return d.length <= 4 ? d : `••••${d.slice(-4)}`;
}

/** Rapikan isian member. Aturan per broker yang sebenarnya ada di server member; ini hanya jaring awal. */
function cleanInput(args = {}) {
  const broker = String(args.broker || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const identity = String(args.identity || '').trim().toLowerCase().slice(0, 190);
  const numberRaw = String(args.trading_number || '').trim();
  const trading = numberRaw.replace(/[\s.-]/g, '');
  const errors = {};
  if (!broker) errors.broker = 'Tanyakan broker mana yang dipakai.';
  if (!identity) errors.identity = 'Minta email login broker (bukan nomor akun).';
  else if (!EMAIL_RE.test(identity)) errors.identity = /^[0-9][0-9 -]*$/.test(identity)
    ? 'Yang dikirim tampak nomor akun. Minta email login broker di kolom email.'
    : 'Email belum terbaca benar. Minta ditulis ulang lengkap.';
  if (trading) {
    if (EMAIL_RE.test(numberRaw)) errors.trading_number = 'Yang dikirim tampak email. Minta nomor akun trading (angka saja).';
    else if (!/^\d{4,15}$/.test(trading)) errors.trading_number = 'Nomor akun trading harus angka 4 sampai 15 digit.';
  }
  return { ok: Object.keys(errors).length === 0, errors, value: { broker, identity, trading_number: trading } };
}

const YES_RE = /^(ya|iya|iyaa+|yaa+|yap|yup|yes|yess+|yeah|yep|y|betul|benar|bener|ok|oke|okay|oke siap|siap|sip|lanjut|lanjutkan|setuju|boleh|silakan|silahkan|gas|sudah benar|udah bener|correct|right|thats right|that s right|sure|confirm|confirmed|go ahead|proceed)(\s+(kak|kakak|rosa|banget|bgt|betul|benar|bener|ya|dong|deh|lanjut|silakan|silahkan|aja|saja|correct|right|please|thanks|thank you|go ahead|proceed|its correct|it s correct|that s correct|thats correct))*$/i;
const NO_HINT_RE = /\b(tidak|bukan|salah|ganti|ubah|koreksi|batal|jangan|belum|tunggu|sebentar|stop|ralat|no|not|wrong|change|wait|cancel|incorrect)\b|\?/i;

/** Persetujuan yang jelas dan pendek. Ragu = bukan persetujuan (Rosa bertanya ulang). */
function isApproval(text) {
  const t = String(text || '').replace(/[,.!'’]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t || t.length > 40) return false;
  if (NO_HINT_RE.test(t)) return false;
  return YES_RE.test(t);
}

/* ── Panggilan ke server member ──────────────────────────────────────── */

function sign(secret, ts, bodyText) {
  return 'sha256=' + crypto.createHmac('sha256', secret).update(`${ts}.POST.connect.${sha(bodyText)}`).digest('hex');
}

async function post(cfg, payload, { fetchImpl = fetch, now = Date.now() } = {}) {
  const bodyText = JSON.stringify(payload);
  const ts = String(now);
  const res = await fetchImpl(cfg.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', 'x-agnive-timestamp': ts, 'x-agnive-signature': sign(cfg.secret, ts, bodyText) },
    body: bodyText,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  let body = null;
  try { body = await res.json(); } catch { body = null; }
  return { httpStatus: res.status, body };
}

/** Kode kesalahan server member -> status dan arahan aman untuk Rosa. */
const ERROR_GUIDE = {
  member_not_found: ['tidak_terdaftar', 'Nomor WhatsApp ini belum terdaftar sebagai member. Tanyakan apakah daftar dengan nomor lain, atau arahkan daftar dulu lewat situs. Jangan mengajukan apa pun.'],
  member_ambiguous: ['perlu_tim', 'Nomor ini perlu dicek tim. Teruskan ke tim; jangan menyebut detail.'],
  broker_unknown: ['perlu_diperbaiki', 'Broker itu belum dikenal sistem. Tanyakan broker mana lagi yang dimaksud.'],
  bad_email: ['perlu_diperbaiki', 'Email belum valid. Minta ditulis ulang lengkap.'],
  email_is_number: ['perlu_diperbaiki', 'Yang dikirim tampak nomor akun. Minta email login broker.'],
  need_email: ['perlu_diperbaiki', 'Minta email login broker.'],
  need_number: ['perlu_diperbaiki', 'Broker ini juga butuh nomor akun trading. Minta nomornya (satu pertanyaan).'],
  bad_number: ['perlu_diperbaiki', 'Nomor akun belum valid (angka 4 sampai 15 digit). Minta ditulis ulang.'],
  number_is_email: ['perlu_diperbaiki', 'Yang dikirim tampak email. Minta nomor akun trading (angka).'],
  duplicate_other: ['perlu_tim', 'Data ini perlu dicek tim. Sampaikan akan dibantu tim; jangan menyebut siapa pemiliknya dan jangan menyuruh mencoba berulang.'],
  limit: ['batas', 'Jumlah akun member sudah mencapai batas. Arahkan ke tim/Support.'],
  add_wait: ['batas', 'Terlalu banyak pengajuan dalam satu jam. Minta coba lagi nanti.'],
  rate_limited: ['batas', 'Sistem sedang sibuk. Minta coba lagi sebentar lagi.'],
  broker_not_enabled: ['tidak_tersedia', 'Broker ini belum bisa diajukan lewat chat. Arahkan ke Add account di app atau tim.'],
  bad_token: ['perlu_diperbaiki', 'Konfirmasi sudah tidak berlaku. Buat preview baru dan minta konfirmasi lagi.'],
  not_enabled: ['tidak_tersedia', 'Pengajuan lewat chat belum tersedia untuk member ini. Arahkan ke Add account di app atau tim.'],
};

function guideFor(code) {
  const g = ERROR_GUIDE[code];
  return g ? { status: g[0], kode: code, pesan: g[1] } : { status: 'gagal', kode: code || 'unknown', pesan: 'Sistem member belum bisa mencatatnya. Jangan klaim sudah tercatat; bilang akan dibantu tim.' };
}

const DOWN = { status: 'gagal', kode: 'down', pesan: 'Sistem member tidak menjawab. Jangan klaim sudah tercatat dan jangan menebak. Bilang akan dibantu tim, atau coba lagi nanti.' };

/* ── Mode preview ────────────────────────────────────────────────────── */

async function preview(deps, ctx, args) {
  const { cfg, store, fetchImpl, now = Date.now() } = deps;
  if (!ctx.phone) return { status: 'tidak_terbaca', pesan: 'Nomor chat ini tidak terbaca, jadi pengajuan tidak bisa dibuat dari sini. Arahkan ke Add account di app atau tim.' };
  if (looksLikeSecret(ctx.text, args?.identity, args?.trading_number, args?.broker)) {
    return { status: 'password', pesan: 'Pesan tampak memuat password atau kode. JANGAN diproses. Ingatkan: jangan pernah kirim password atau OTP broker ke siapa pun, ganti password bila sudah terkirim. Yang dibutuhkan hanya email login broker dan nomor akun.' };
  }
  const c = cleanInput(args);
  if (!c.ok) return { status: 'perlu_diperbaiki', field: Object.keys(c.errors)[0], pesan: Object.values(c.errors)[0] };
  if (await store.countSince(ctx.companyId, ctx.chatId, 'preview', now - HOUR) >= PREVIEW_PER_HOUR) {
    return { status: 'batas', pesan: 'Sudah banyak percobaan dalam satu jam. Minta coba lagi nanti atau arahkan ke tim.' };
  }
  let res;
  try {
    res = await post(cfg, { mode: 'preview', whatsapp: ctx.phone, broker: c.value.broker, identity: c.value.identity, trading_number: c.value.trading_number, chat_ref: String(ctx.chatId).slice(0, 80) }, { fetchImpl, now });
  } catch { return DOWN; }
  const b = res.body;
  if (res.httpStatus >= 500 || !b || typeof b !== 'object') return DOWN;
  if (!b.ok) {
    if (res.httpStatus === 401) return DOWN; // tanda tangan/ts: salah pasang, bukan salah member
    return guideFor(b.error);
  }
  if (b.status === 'already_submitted') return { status: 'sudah_tercatat', pesan: 'Akun ini sudah tercatat atas member ini. Jangan ajukan lagi; cek statusnya dengan cek_member.' };
  if (b.status !== 'preview' || typeof b.proposal_token !== 'string') return DOWN;
  const summary = {
    broker: String(b.summary?.broker || c.value.broker).slice(0, 40),
    identity: String(b.summary?.identity || maskEmail(c.value.identity)).slice(0, 80),
    number: String(b.summary?.number || maskNumber(c.value.trading_number)).slice(0, 20),
    needs_email_confirm: Boolean(b.needs_email_confirm),
  };
  const id = await store.createProposal({
    companyId: ctx.companyId, chatId: ctx.chatId, phone: ctx.phone, broker: summary.broker, summary,
    identityHash: sha(`${summary.broker}|${c.value.identity}|${c.value.trading_number}`),
    payload: c.value, proposalToken: b.proposal_token, previewTextHash: sha(String(ctx.text || '').trim().toLowerCase()), now,
  });
  return {
    status: 'siap_konfirmasi',
    proposal_id: id,
    ringkasan: { broker: summary.broker, email: summary.identity, nomor_akun: summary.number || null },
    perlu_konfirmasi_email: summary.needs_email_confirm,
    pesan: 'BELUM diajukan. Bacakan ringkasan ini (data tersamar) ke member dan tanya satu pertanyaan: apakah sudah benar, balas YA. Tunggu balasan member di pesan berikutnya; baru setelah itu panggil ajukan_connect mode submit dengan proposal_id ini. Jangan menjanjikan hasil.',
  };
}

/* ── Mode submit ─────────────────────────────────────────────────────── */

function submitResult(b, summary) {
  const base = { ringkasan: { broker: summary?.broker, email: summary?.identity, nomor_akun: summary?.number || null } };
  if (b.status === 'already_submitted') return { status: 'sudah_tercatat', ...base, pesan: 'Akun ini sudah tercatat sebelumnya. Jangan ajukan lagi; cek statusnya dengan cek_member.' };
  if (b.needs_email_confirm) {
    return { status: 'diajukan_perlu_email', ...base, pesan: 'Pengajuan sudah tercatat. Email broker berbeda dari email login member, jadi ada email konfirmasi: minta member membuka email broker itu dan klik link konfirmasinya. Setelah itu akun dicek sistem. Jangan menjanjikan hasil dan jangan bilang sudah Connected.' };
  }
  return { status: 'diajukan', ...base, pesan: 'Pengajuan sudah tercatat dan akan dicek sistem. Jangan bilang sudah Connected dan jangan menjanjikan hasil atau waktu. Status berikutnya bisa dicek dengan cek_member.' };
}

async function submit(deps, ctx, args) {
  const { cfg, store, fetchImpl, now = Date.now() } = deps;
  if (!ctx.phone) return { status: 'tidak_terbaca', pesan: 'Nomor chat ini tidak terbaca. Arahkan ke Add account di app atau tim.' };
  const p = args?.proposal_id ? await store.getProposal(ctx.companyId, ctx.chatId, String(args.proposal_id)) : null;
  if (!p) return { status: 'usulan_tidak_ada', pesan: 'Usulan tidak ditemukan untuk chat ini. Buat preview baru dulu.' };
  if (p.status === 'submitted') return { status: 'sudah_tercatat', pesan: 'Usulan ini sudah diajukan. Cek statusnya dengan cek_member.' };
  if (p.status !== 'previewed') return { status: 'usulan_tidak_ada', pesan: 'Usulan ini sudah tidak berlaku. Buat preview baru dulu.' };
  if (now - new Date(p.createdAt).getTime() > PROPOSAL_TTL_MS) {
    await store.settle(p.id, 'expired');
    return { status: 'usulan_kedaluwarsa', pesan: 'Usulan sudah lewat 15 menit. Buat preview baru dan minta konfirmasi lagi.' };
  }
  if (looksLikeSecret(ctx.text)) {
    return { status: 'password', pesan: 'Pesan member tampak memuat password atau kode. JANGAN diproses. Ingatkan untuk tidak mengirim password atau OTP broker.' };
  }
  const textHash = sha(String(ctx.text || '').trim().toLowerCase());
  if (!ctx.text || textHash === p.previewTextHash) {
    return { status: 'tunggu_konfirmasi', pesan: 'Member belum membalas setelah ringkasan dibacakan. Bacakan ringkasan dan tunggu balasannya; jangan submit di giliran yang sama dengan preview.' };
  }
  if (!isApproval(ctx.text)) {
    return { status: 'belum_setuju', pesan: 'Balasan member belum jelas sebagai persetujuan. Tanyakan lagi dengan singkat: apakah data sudah benar, balas YA. Kalau ada yang salah, buat preview baru dengan data yang diperbaiki.' };
  }
  if (await store.countSince(ctx.companyId, ctx.chatId, 'submit', now - DAY) >= SUBMIT_PER_DAY) {
    return { status: 'batas', pesan: 'Pengajuan lewat chat sudah mencapai batas hari ini. Arahkan ke Add account di app atau tim.' };
  }
  if (await store.countSince(ctx.companyId, ctx.chatId, 'submit', now - SUBMIT_GAP_MS) >= 1 && p.attempts === 0) {
    return { status: 'batas', pesan: 'Baru saja ada pengajuan dari chat ini. Minta menunggu beberapa menit.' };
  }
  if (p.attempts >= MAX_ATTEMPTS) {
    await store.settle(p.id, 'failed', { error: 'max_attempts' });
    return DOWN;
  }
  const idem = `bbc-${sha(`${ctx.companyId}|${ctx.chatId}|${p.id}`).slice(0, 40)}`;
  await store.bumpAttempt(p.id, idem);
  let res;
  try {
    res = await post(cfg, {
      mode: 'submit', whatsapp: ctx.phone, broker: p.payload.broker, identity: p.payload.identity, trading_number: p.payload.trading_number,
      proposal_token: p.proposalToken, idempotency_key: idem, chat_ref: String(ctx.chatId).slice(0, 80),
    }, { fetchImpl, now });
  } catch { return DOWN; }
  const b = res.body;
  if (res.httpStatus >= 500 || !b || typeof b !== 'object' || res.httpStatus === 401) return DOWN; // aman diulang: key sama
  if (!b.ok) {
    await store.settle(p.id, 'rejected', { error: b.error || null, http: res.httpStatus });
    return guideFor(b.error);
  }
  await store.settle(p.id, 'submitted', { status: b.status || null, replayed: Boolean(b.replayed), account_ref: b.account_ref || null, needs_email_confirm: Boolean(b.needs_email_confirm) });
  return submitResult(b, p.summary);
}

/* ── Alat dan panduan ────────────────────────────────────────────────── */

async function run(deps, ctx, args = {}) {
  const mode = args.mode === 'submit' ? 'submit' : args.mode === 'preview' ? 'preview' : '';
  if (!mode) return { status: 'perlu_diperbaiki', pesan: 'mode harus preview atau submit.' };
  try {
    return mode === 'preview' ? await preview(deps, ctx, args) : await submit(deps, ctx, args);
  } catch {
    return DOWN;
  }
}

function toolSpec({ run: runFn }) {
  return {
    name: 'ajukan_connect',
    description: 'Ajukan akun broker member ke Connect account dari chat ini, dua langkah. mode="preview": kirim broker, identity (email login broker) dan trading_number (bila ada); TIDAK menulis apa pun, hasilnya ringkasan tersamar dan proposal_id untuk dibacakan ke member. mode="submit": hanya proposal_id, dan hanya setelah member membalas setuju di pesan berikutnya. Nomor WhatsApp selalu dari chat ini.',
    parameters: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['preview', 'submit'] },
        broker: { type: 'string', description: 'Nama broker, mis. Exness, Valetax, PU Prime (mode preview).' },
        identity: { type: 'string', description: 'Email login broker member (mode preview). Bukan nomor akun, bukan password.' },
        trading_number: { type: 'string', description: 'Nomor akun trading, angka saja, bila broker memintanya (mode preview).' },
        proposal_id: { type: 'string', description: 'id dari hasil preview (mode submit).' },
      },
      required: ['mode'],
      additionalProperties: false,
    },
    run: runFn,
  };
}

const GUIDE = [
  '## AJUKAN CONNECT AKUN (alat ajukan_connect)',
  '- Jalur utama Connect account adalah wizard Hubungkan broker di web app (https://app.bullbabecapital.com/#connect). Alat ini jalan terakhir: hanya bila member SUDAH menulis email login brokernya sendiri di chat ini atau bilang tidak bisa memakai wizard. Jangan memancing member mengirim data akun ke chat. Pastikan dulu dengan cek_member bahwa nomor chat ini terdaftar sebagai member, dan JANGAN ajukan broker yang akunnya sudah tercatat (Processing/Connected) di cek_member: jawab statusnya saja.',
  '- Selalu dua langkah. (1) mode preview dengan data member: belum menulis apa pun. (2) Bacakan ringkasan tersamar dari hasil, tanya satu pertanyaan "sudah benar? balas YA". (3) Hanya setelah member membalas setuju di pesan BERIKUTNYA, panggil mode submit dengan proposal_id. Jangan submit di giliran yang sama dengan preview; sistem akan menolaknya.',
  '- Data: email login broker (wajib) dan nomor akun trading hanya bila broker mewajibkannya; di banyak broker nomor akun boleh menyusul, jadi jangan wajibkan nomor MT4/MT5. Tanya satu hal per pesan. Jangan menanyakan, menerima, atau mengulang password, investor password, atau kode OTP. Kalau member mengirimnya, minta jangan dikirim ke siapa pun dan sarankan menggantinya.',
  '- Ringkasan memakai data tersamar dari hasil alat. Jangan menulis ulang email atau nomor akun lengkap.',
  '- Setelah diajukan: katakan sudah tercatat dan akan dicek sistem. JANGAN bilang sudah Connected, jangan menjanjikan hasil atau lama proses. Bila hasil menyebut ada email konfirmasi, minta member membuka email broker dan klik link konfirmasinya.',
  '- Kalau hasil menyebut perlu diperbaiki, minta isian itu saja dengan kalimat sederhana. Kalau hasil menyebut perlu tim atau gagal, bilang akan dibantu tim dan jangan mencoba berulang. Jangan menulis kata gagal, ditolak, atau rejected ke member.',
  '- Akun yang sudah Connected atau punya riwayat tidak bisa diubah dari sini. Mengganti atau melepas akun lewat app atau tim.',
].join('\n');

module.exports = {
  readConfig, enabledFor, looksLikeSecret, cleanInput, isApproval, maskEmail, maskNumber, sign,
  preview, submit, run, toolSpec, GUIDE,
  PROPOSAL_TTL_MS, PREVIEW_PER_HOUR, SUBMIT_PER_DAY, SUBMIT_GAP_MS, MAX_ATTEMPTS,
};
