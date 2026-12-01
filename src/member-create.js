'use strict';

const crypto = require('node:crypto');
const funnel = require('./member-wa-funnel.js');
const { looksLikeSecret, isApproval } = require('./member-connect.js');

/*
 * Alat daftar_member: membuat akun member Bull Babe dari chat WhatsApp (pintu b, plan 9),
 * lewat POST bb/v1/agnee/member-create (kontrak bagian 10). Pola keamanannya sama dengan
 * ajukan_connect (member-connect.js):
 *   - Nomor WhatsApp selalu dari JID chat, tidak pernah dari argumen model.
 *   - Dua langkah. preview: KODE memeriksa email dan menyimpan usulan, TIDAK memanggil WP;
 *     Rosa membacakan email itu persis dan meminta YA. submit: tanpa argumen data; kode
 *     menegakkan usulan milik chat ini, belum kedaluwarsa, member membalas pesan BARU setelah
 *     preview, dan balasan itu persetujuan yang jelas. Baru kemudian WP diminta membuat akun.
 *   - idempotency_key tetap per chat+email: kirim ulang (timeout, klik ganda) tidak membuat
 *     akun kedua; WP juga menolak nomor yang sudah member (status exists).
 *   - Password/OTP tidak pernah diminta, diteruskan, atau disimpan.
 */

const PROPOSAL_TTL_MS = 15 * 60 * 1000;
const SUBMIT_PER_DAY = 3;
const PREVIEW_PER_HOUR = 10;
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

const sha = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,24}$/i;
const NAME_RE = /^\p{L}[\p{L}\s.'’-]*$/u;

// Salah ketik yang pernah terjadi (plan 2.1: "@hotmail.comm") dan yang umum di Indonesia.
const DOMAIN_TYPOS = {
  'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gmail.co': 'gmail.com', 'gmail.con': 'gmail.com', 'gmail.comm': 'gmail.com',
  'gmail.cm': 'gmail.com', 'gamil.com': 'gmail.com', 'gnail.com': 'gmail.com', 'gmaill.com': 'gmail.com', 'gmail.om': 'gmail.com',
  'yahoo.co': 'yahoo.com', 'yaho.com': 'yahoo.com', 'yahoo.con': 'yahoo.com', 'yahoo.comm': 'yahoo.com', 'yahoo.co.i': 'yahoo.co.id',
  'hotmail.comm': 'hotmail.com', 'hotmail.co': 'hotmail.com', 'hotmail.con': 'hotmail.com', 'hotmal.com': 'hotmail.com',
  'outlook.co': 'outlook.com', 'outlook.con': 'outlook.com', 'icloud.co': 'icloud.com', 'iclod.com': 'icloud.com',
};

function maskEmail(email) {
  const e = String(email || '');
  const at = e.lastIndexOf('@');
  return at < 0 ? '' : `${e.slice(0, 2)}•••${e.slice(at)}`;
}

/** Rapikan dan periksa email. Hasil { ok, email, suggestion?, pesan? }. */
function checkEmail(raw) {
  const email = String(raw || '').trim().toLowerCase().replace(/^mailto:/, '').replace(/[\s<>()"',;]+/g, '');
  if (!email) return { ok: false, pesan: 'Minta email yang mau dipakai untuk akun Bull Babe.' };
  if (/^\+?\d[\d -]{5,}$/.test(String(raw).trim())) return { ok: false, pesan: 'Yang dikirim tampak nomor, bukan email. Minta email-nya.' };
  if (!EMAIL_RE.test(email) || email.includes('..')) return { ok: false, pesan: 'Email belum terbaca benar. Minta ditulis ulang lengkap.' };
  const domain = email.slice(email.lastIndexOf('@') + 1);
  const fix = DOMAIN_TYPOS[domain];
  return fix ? { ok: true, email, suggestion: `${email.slice(0, email.lastIndexOf('@'))}@${fix}` } : { ok: true, email };
}

const DOWN = { status: 'gagal', kode: 'down', pesan: 'Sistem member tidak menjawab. Jangan klaim akun sudah dibuat dan jangan menebak. Bilang akan dibantu tim (Aku teruskan ke tim ya), atau minta daftar lewat form di bullbabecapital.com.' };

const ERROR_GUIDE = {
  not_enabled: ['tidak_tersedia', 'Pendaftaran lewat chat belum tersedia. Arahkan daftar lewat form di bullbabecapital.com (pilih broker yang sama), atau "Aku teruskan ke tim ya".'],
  bad_email: ['perlu_diperbaiki', 'Email belum valid menurut sistem member. Minta ditulis ulang lengkap.'],
  need_email: ['perlu_diperbaiki', 'Minta email untuk akun Bull Babe.'],
  broker_unknown: ['perlu_diperbaiki', 'Broker belum dikenal sistem. Tanyakan broker mana yang dimaksud dari daftar yang didukung.'],
  member_ambiguous: ['perlu_tim', 'Nomor ini perlu dicek tim. "Aku teruskan ke tim ya"; jangan menyebut detail.'],
  duplicate_other: ['perlu_tim', 'Pendaftaran ini perlu dicek tim. "Aku teruskan ke tim ya"; jangan mencoba berulang.'],
  need_name: ['perlu_diperbaiki', 'Sistem butuh nama lengkap sesuai KTP (huruf saja). Tanyakan nama lengkapnya, lalu bacakan ulang nama dan email (preview) dan minta YA.'],
  create_failed: ['gagal', DOWN.pesan],
  rate_limited: ['batas', 'Sistem sedang sibuk. Minta coba lagi sebentar lagi.'],
  unauthorized: ['gagal', DOWN.pesan],
  stale: ['gagal', DOWN.pesan],
};
function guideFor(code) {
  const g = ERROR_GUIDE[code];
  return g ? { status: g[0], kode: code, pesan: g[1] } : { status: 'gagal', kode: code || 'unknown', pesan: 'Akun belum bisa dibuat otomatis. Jangan klaim sudah dibuat. "Aku teruskan ke tim ya", atau arahkan daftar lewat form di bullbabecapital.com.' };
}

/* ── preview ─────────────────────────────────────────────────────────── */

async function preview(deps, ctx, args = {}) {
  const { store, now = Date.now() } = deps;
  if (!ctx.phone) return { status: 'tidak_terbaca', pesan: 'Nomor WhatsApp chat ini tidak terbaca, jadi akun tidak bisa dibuat dari chat. Minta member menulis nomor WhatsApp-nya atau daftar lewat form di bullbabecapital.com; "Aku teruskan ke tim ya".' };
  if (looksLikeSecret(ctx.text, args.email, args.name)) {
    return { status: 'password', pesan: 'Pesan tampak memuat password atau kode. JANGAN diproses. Ingatkan: Bull Babe tidak pernah meminta password atau OTP; ganti password bila sudah terkirim. Yang dibutuhkan hanya email.' };
  }
  const row = await store.get(ctx.companyId, ctx.chatId);
  if (row?.memberStatus === 'created' || row?.memberStatus === 'exists') {
    return { status: 'sudah_member', pesan: 'Nomor ini sudah punya akun Bull Babe. Jangan membuat akun lagi; lanjutkan dari tahapnya (cek_member).' };
  }
  const c = checkEmail(args.email);
  if (!c.ok) return { status: 'perlu_diperbaiki', pesan: c.pesan };
  const previews = (row?.pendingCreate?.previews || []).filter((t) => now - t < HOUR);
  if (previews.length >= PREVIEW_PER_HOUR) return { status: 'batas', pesan: 'Sudah banyak percobaan dalam satu jam. Minta coba lagi nanti atau daftar lewat form di bullbabecapital.com.' };
  const broker = funnel.brokerKey(args.broker) || row?.broker || ctx.broker || null;
  const name = String(args.name || ctx.name || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 100);
  // WP menolak tanpa nama (need_name): nama sesuai KTP dipakai untuk KYC broker, huruf saja.
  if (name.length < 2 || !NAME_RE.test(name)) {
    return { status: 'perlu_diperbaiki', field: 'name', pesan: 'Tanyakan nama lengkap sesuai KTP (huruf saja) dulu, lalu panggil preview lagi dengan nama dan email.' };
  }
  await store.ensure(ctx.companyId, ctx.chatId, { lang: ctx.lang, broker });
  await store.patch(ctx.companyId, ctx.chatId, {
    pendingCreate: {
      email: c.email, name, broker, at: now, textHash: sha(String(ctx.text || '').trim().toLowerCase()), previews: [...previews, now],
    },
  });
  return {
    status: 'siap_konfirmasi',
    email: c.email,
    nama: name,
    ...(c.suggestion ? { kemungkinan_salah_ketik: c.suggestion } : {}),
    pesan: c.suggestion
      ? `BELUM dibuat (nama: ${name}). Domain email tampak salah ketik (mungkin maksudnya ${c.suggestion}). Tanyakan dengan sopan apakah emailnya ${c.email} atau ${c.suggestion}; kalau dia memilih yang lain, panggil preview lagi dengan email itu.`
      : `BELUM dibuat. Bacakan nama (${name}) dan email ini PERSIS ke member dan tanya satu pertanyaan: sudah benar? balas YA. Baru setelah member membalas setuju di pesan berikutnya, panggil daftar_member mode submit. Jangan menjanjikan apa pun sebelum itu.`,
  };
}

/* ── submit ──────────────────────────────────────────────────────────── */

const brokerUrl = (b) => (typeof b.broker_url === 'string' && /^https:\/\/bullbabecapital\.com\/go\/[a-z0-9-]+\/$/.test(b.broker_url) ? b.broker_url : null);

function resultFor(b, { email, lang }) {
  const app = typeof b.app_url === 'string' && /^https:\/\//.test(b.app_url) ? b.app_url.slice(0, 200) : 'https://app.bullbabecapital.com';
  const first = typeof b.first_name === 'string' ? b.first_name.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 40) : '';
  if (b.status === 'created') {
    return { status: 'dibuat', memberStatus: 'created', nama_depan: first || null, halaman_member: app, link_daftar_broker: brokerUrl(b),
      pesan: `Akun Bull Babe sudah dibuat dengan email ${maskEmail(email)}. Sampaikan: email "atur password" dan panduan sudah dikirim ke email itu (cek folder spam kalau belum ada); app bisa dipakai belakangan, sekarang lanjut di chat ini. Lalu lanjut ke langkah berikutnya di catatan funnel (link daftar broker atau panduan pindah IB).${lang === 'en' ? ' Reply in English.' : ''}` };
  }
  if (b.status === 'exists') {
    return { status: 'sudah_member', memberStatus: 'exists', nama_depan: first || null, tahap: typeof b.stage === 'string' ? b.stage.slice(0, 20) : null, halaman_member: app, link_daftar_broker: brokerUrl(b),
      pesan: 'Nomor WhatsApp ini sudah terdaftar sebagai member (satu WhatsApp satu akun): TIDAK ada akun baru. Sapa dengan nama depannya bila ada, panggil cek_member, dan lanjutkan dari tahap terakhirnya (tahap: no_account = belum ada akun broker, pending = sedang dicek, connected, trading).' };
  }
  if (b.status === 'email_taken') {
    return { status: 'email_dipakai', memberStatus: 'email_taken',
      pesan: 'Email itu sudah dipakai akun lain, jadi TIDAK ada akun yang dibuat dan tidak ada yang diubah. Sistem mengirim tautan masuk ke pemilik email itu. Sampaikan: kalau itu email Kakak, buka tautan di email itu untuk masuk; kalau bukan, kirim email lain. Kalau member bilang itu emailnya tapi tetap tidak bisa masuk, "Aku teruskan ke tim ya". Jangan menyebut data akun lain.' };
  }
  return null;
}

async function submit(deps, ctx) {
  const { cfg, store, fetchImpl, now = Date.now() } = deps;
  if (!ctx.phone) return { status: 'tidak_terbaca', pesan: 'Nomor WhatsApp chat ini tidak terbaca. Arahkan daftar lewat form di bullbabecapital.com atau "Aku teruskan ke tim ya".' };
  const row = await store.get(ctx.companyId, ctx.chatId);
  if (row?.memberStatus === 'created' || row?.memberStatus === 'exists') return { status: 'sudah_member', pesan: 'Akun Bull Babe untuk nomor ini sudah ada. Jangan membuat lagi; lanjutkan dari tahapnya.' };
  const p = row?.pendingCreate;
  if (!p?.email) return { status: 'usulan_tidak_ada', pesan: 'Belum ada email yang dikonfirmasi. Minta email dulu lalu panggil mode preview.' };
  if (now - p.at > PROPOSAL_TTL_MS) {
    await store.patch(ctx.companyId, ctx.chatId, { pendingCreate: { previews: p.previews || [] } });
    return { status: 'usulan_kedaluwarsa', pesan: 'Konfirmasi sudah lewat 15 menit. Bacakan email lagi (mode preview) dan minta YA.' };
  }
  if (looksLikeSecret(ctx.text)) return { status: 'password', pesan: 'Pesan member tampak memuat password atau kode. JANGAN diproses. Ingatkan untuk tidak mengirim password atau OTP.' };
  if (!ctx.text || sha(String(ctx.text).trim().toLowerCase()) === p.textHash) {
    return { status: 'tunggu_konfirmasi', pesan: 'Member belum membalas setelah email dibacakan. Bacakan email itu dan tunggu balasannya; jangan submit di giliran yang sama dengan preview.' };
  }
  if (!isApproval(ctx.text)) {
    return { status: 'belum_setuju', pesan: 'Balasan member belum jelas sebagai persetujuan. Tanyakan lagi singkat: email ini sudah benar? balas YA. Kalau member mengirim email lain, panggil preview dengan email itu.' };
  }
  const submits = (row.createSubmits || []).filter((t) => now - t < DAY);
  if (submits.length >= SUBMIT_PER_DAY) return { status: 'batas', pesan: 'Pendaftaran lewat chat sudah mencapai batas hari ini. Arahkan daftar lewat form di bullbabecapital.com atau "Aku teruskan ke tim ya".' };
  const idem = `bbm-${sha(`${ctx.companyId}|${ctx.chatId}|${p.email}`).slice(0, 40)}`;
  await store.patch(ctx.companyId, ctx.chatId, { createSubmits: [...submits, now] });
  const lang = ctx.lang === 'en' ? 'en' : (row.lang === 'en' ? 'en' : 'id');
  const brokerName = p.broker && funnel.BROKERS[p.broker] ? funnel.BROKERS[p.broker].name : undefined;
  let res;
  try {
    res = await funnel.postSigned(cfg.createUrl, cfg.secret, 'member-create', {
      whatsapp: ctx.phone, email: p.email, name: p.name || '', ...(brokerName ? { broker: brokerName } : {}), lang,
      chat_ref: String(ctx.chatId).slice(0, 80), idempotency_key: idem,
    }, { fetchImpl, now });
  } catch { return DOWN; }
  const b = res.body;
  if (res.httpStatus >= 500 || !b || typeof b !== 'object' || res.httpStatus === 401) return DOWN; // aman diulang: key sama
  // Kontrak WP (bullbabe PR #95): email_taken datang sebagai galat 409, bukan status sukses.
  if (b.ok === false && b.error === 'email_taken') b.status = 'email_taken';
  if (!b.ok && b.status !== 'email_taken') {
    await store.patch(ctx.companyId, ctx.chatId, { pendingCreate: { previews: p.previews || [] }, createResult: { error: String(b.error || 'unknown').slice(0, 40), at: now } });
    return guideFor(b.error);
  }
  const out = resultFor(b, { email: p.email, lang });
  if (!out) return DOWN;
  // Email mentah dibuang; yang tersisa hash + versi tersamar sebagai jejak.
  await store.patch(ctx.companyId, ctx.chatId, {
    memberStatus: out.memberStatus,
    pendingCreate: null,
    createResult: { status: b.status, email_hash: sha(p.email), email: maskEmail(p.email), replayed: Boolean(b.replayed), at: now },
  });
  const { memberStatus, ...visible } = out;
  return visible;
}

async function run(deps, ctx, args = {}) {
  const mode = args.mode === 'submit' ? 'submit' : args.mode === 'preview' ? 'preview' : '';
  if (!mode) return { status: 'perlu_diperbaiki', pesan: 'mode harus preview atau submit.' };
  try {
    return mode === 'preview' ? await preview(deps, ctx, args) : await submit(deps, ctx);
  } catch {
    return DOWN;
  }
}

function toolSpec({ run: runFn }) {
  return {
    name: 'daftar_member',
    description: 'Buat akun member Bull Babe untuk nomor WhatsApp chat ini, dua langkah. mode="preview": kirim email (dan nama bila tahu); TIDAK membuat apa pun, hasilnya email untuk dibacakan ke member. mode="submit": tanpa data, hanya setelah member membalas setuju (YA) di pesan berikutnya. Nomor WhatsApp selalu dari chat ini.',
    parameters: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['preview', 'submit'] },
        email: { type: 'string', description: 'Email member untuk akun Bull Babe (mode preview).' },
        name: { type: 'string', description: 'Nama lengkap sesuai KTP, huruf saja (mode preview, wajib).' },
        broker: { type: 'string', description: 'Broker pilihan member (opsional; bawaan dari percakapan).' },
      },
      required: ['mode'],
      additionalProperties: false,
    },
    run: runFn,
  };
}

const GUIDE = [
  '## DAFTAR AKUN MEMBER DARI CHAT (alat daftar_member)',
  '- Nomor yang belum jadi member dibuatkan akun Bull Babe di chat ini. Pastikan dulu dengan cek_member (status tidak_ditemukan) bahwa nomor ini belum member.',
  '- Data: nama lengkap sesuai KTP (dipakai juga untuk KYC broker) dan email. Tanya satu per pesan.',
  '- Dua langkah. (1) mode preview dengan nama dan email member. (2) Bacakan email itu persis, tanya "sudah benar? balas YA". (3) Hanya setelah member membalas setuju di pesan BERIKUTNYA, panggil mode submit. Jangan submit di giliran yang sama dengan preview; sistem akan menolaknya.',
  '- Hasil dibuat: sampaikan email atur password sudah dikirim, lalu lanjut ke langkah broker. sudah_member: jangan membuat akun lagi, lanjutkan dari tahapnya. email_dipakai: jangan menyebut akun lain; sampaikan tautan masuk dikirim ke email itu dan minta email lain bila bukan miliknya.',
  '- Jangan pernah meminta password atau kode OTP. Jangan menulis kata gagal atau ditolak ke member.',
].join('\n');

module.exports = { checkEmail, maskEmail, preview, submit, run, toolSpec, GUIDE, PROPOSAL_TTL_MS, SUBMIT_PER_DAY };
