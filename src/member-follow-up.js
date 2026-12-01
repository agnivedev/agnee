'use strict';

const crypto = require('node:crypto');
const { withinSendWindow } = require('./follow-up.js');
const funnel = require('./member-wa-funnel.js');

/*
 * Tindak lanjut WhatsApp per tahap funnel member Bull Babe (plan 4.2 + keputusan D5):
 * maksimal 3 pesan per tahap, hanya 08.00-20.00 WIB, jeda acak, berhenti saat member
 * minta STOP (daftar berhenti broadcast) atau saat chat dipegang manusia.
 *
 * Kenapa modul terpisah dari FollowUpScheduler: mesin itu mengurus rangkaian per produk
 * (follow_up_state/plan) untuk semua tenant. Tahap Bull Babe ditentukan oleh event member
 * (connected, rebate) dan jawaban tanya-jawab, bukan oleh produk, jadi digabung ke sana akan
 * menyentuh jalur tenant lain. Di sini dipakai ulang bagian mesin yang sama: jendela kirim
 * (withinSendWindow), pengirim (sendOutbound + catat outbound), penahan manusia, dan daftar
 * berhenti. Hanya aktif untuk satu company lewat MEMBER_FOLLOWUP_ENABLED=1.
 *
 * Isi pesan memakai templat tetap (ID/EN), bukan model: tanpa biaya AI, tanpa risiko
 * mengarang angka, dan bisa dites. Email pasangan tiap tahap dikirim WordPress.
 */

const HOUR = 3600 * 1000;
const TZ = 'Asia/Jakarta';
const WINDOW = { from: 8, to: 20 };
const MAX_PER_STAGE = 3;
// Jarak minimum antar tindak lanjut ke satu chat, lintas tahap.
const CHAT_GAP_MS = 20 * HOUR;
const JITTER_MAX_MS = 45 * 60 * 1000;

/** Tahap macet dan jeda tiap sentuhan, dihitung dari jangkar (pesan terakhir member / masuk tahap / kirim terakhir). */
const STAGES = {
  no_email: { delays: [2 * HOUR, 24 * HOUR, 72 * HOUR] },
  no_broker_signup: { delays: [6 * HOUR, 48 * HOUR, 96 * HOUR] },
  no_account_number: { delays: [24 * HOUR, 72 * HOUR, 120 * HOUR] },
  connected_no_deposit: { delays: [24 * HOUR, 72 * HOUR, 168 * HOUR] },
  deposit_no_trade: { delays: [48 * HOUR, 120 * HOUR, 240 * HOUR] },
  rebate_no_share: { delays: [48 * HOUR, 120 * HOUR, 240 * HOUR] },
};

const STAGE_RANK = { signup: 0, processing: 1, connected: 2, rebate: 3, wd: 4 };
const ts = (v) => (v ? new Date(v).getTime() : 0);

/** Tahap macet chat ini, atau null (tidak ada yang perlu ditindaklanjuti). */
function resolveStage(row = {}) {
  const a = row.answers || {};
  const welcomes = new Set(row.welcomes || []);
  const rank = row.memberStage ? STAGE_RANK[row.memberStage] ?? -1 : -1;
  const memberKnown = row.memberStatus === 'created' || row.memberStatus === 'exists' || rank >= 0;
  if (rank >= STAGE_RANK.rebate || welcomes.has('first_rebate')) return a.sudah_share === 'sudah' ? null : 'rebate_no_share';
  if (rank >= STAGE_RANK.connected) {
    if (welcomes.has('first_trade') || a.sudah_posisi === 'sudah') return null; // sudah trading: tunggu robot rebate
    return a.sudah_deposit === 'sudah' ? 'deposit_no_trade' : 'connected_no_deposit';
  }
  if (rank === STAGE_RANK.processing || row.connectSubmitted) return null; // sedang dicek: WP yang mengabari
  // Chat @lid (nomor tidak terbaca) tidak bisa dibuatkan akun dari chat: tidak ditagih email.
  if (!memberKnown) return row.memberStatus === 'email_taken' || String(row.chatId || '').endsWith('@lid') ? null : 'no_email';
  return a.punya_akun === 'sudah' ? 'no_account_number' : 'no_broker_signup';
}

/** Jeda acak tapi tetap per chat+tahap+sentuhan, supaya tick berikutnya tidak mengocok ulang. */
function jitterMs(chatId, stageKey, n) {
  const h = crypto.createHash('sha256').update(`${chatId}|${stageKey}|${n}`).digest();
  return Math.floor((h.readUInt32BE(0) / 0xffffffff) * JITTER_MAX_MS);
}

/**
 * Keputusan untuk satu chat: { send, stageKey, attempt, reason }.
 * Tidak memeriksa opt-out dan penahan manusia (itu urusan runner, butuh database).
 */
function decide(row, now = new Date()) {
  const stageKey = resolveStage(row);
  if (!stageKey) return { send: false, reason: 'no_stage' };
  const fu = (row.followUps || {})[stageKey] || { count: 0, at: null };
  const count = Number(fu.count) || 0;
  if (count >= MAX_PER_STAGE) return { send: false, stageKey, reason: 'exhausted' };
  const lastAny = Math.max(0, ...Object.values(row.followUps || {}).map((x) => ts(x?.at)));
  if (lastAny && now.getTime() - lastAny < CHAT_GAP_MS) return { send: false, stageKey, reason: 'chat_gap' };
  const anchor = Math.max(ts(row.lastInboundAt), ts(row.memberStageAt), ts(fu.at));
  if (!anchor) return { send: false, stageKey, reason: 'no_anchor' };
  const due = anchor + STAGES[stageKey].delays[count] + jitterMs(row.chatId, stageKey, count);
  if (now.getTime() < due) return { send: false, stageKey, reason: 'not_due', dueAt: new Date(due) };
  if (!withinSendWindow(WINDOW.from, WINDOW.to, now, TZ)) return { send: false, stageKey, reason: 'outside_window' };
  return { send: true, stageKey, attempt: count + 1 };
}

/* ── Templat ─────────────────────────────────────────────────────────── */

// {broker} {link}. Tanpa sinyal, janji profit, nominal deposit, kata gagal/ditolak. STOP disebut di sentuhan pertama tiap tahap.
const TEXT = {
  no_email: {
    id: [
      'Halo Kak, masih mau lanjut daftar akun {broker}? Kirim nama lengkap dan email Kakak aja, sisanya aku bantu step by step di chat ini. (Balas STOP kalau nggak mau dikabari lagi.)',
      'Kak, aku tinggal butuh nama lengkap dan email Kakak buat bikin akun Bull Babe-nya. Habis itu langsung aku kirim langkah daftar {broker}-nya.',
      'Aku tutup dulu ya, Kak. Kalau nanti mau lanjut daftar, cukup balas nama lengkap dan email Kakak di chat ini.',
    ],
    en: [
      'Hi, still want to continue registering your {broker} account? Just send me your full name and email and I will guide you step by step here. (Reply STOP if you do not want more reminders.)',
      'I only need your full name and email to create your Bull Babe account. Right after that I will send the {broker} sign-up steps.',
      'I will pause here for now. Whenever you want to continue, just reply with your full name and email in this chat.',
    ],
  },
  no_broker_signup: {
    id: [
      'Kak, ini link daftar {broker} lewat Bull Babe: {link} Pakai email yang sama dengan akun Bull Babe ya. Bagian mana yang bikin bingung? (Balas STOP kalau nggak mau dikabari lagi.)',
      'Gimana daftar {broker}-nya, Kak? Kalau ada langkah yang macet, kirim aja screenshot atau ceritain di sini, aku bantu.',
      'Aku nggak kirim pengingat lagi ya, Kak. Link daftar {broker}-nya tetap bisa dipakai kapan saja: {link}',
    ],
    en: [
      'Here is the link to register at {broker} through Bull Babe: {link} Please use the same email as your Bull Babe account. Which part feels confusing? (Reply STOP if you do not want more reminders.)',
      'How is the {broker} sign-up going? If a step got stuck, tell me here and I will help.',
      'This is my last reminder. The {broker} sign-up link stays valid anytime: {link}',
    ],
  },
  no_account_number: {
    id: [
      'Kak, kalau akun {broker}-nya sudah jadi, kirim email login {broker} dan nomor akun trading-nya ke sini ya (jangan kirim password). Nomor akunnya biasanya ada di email dari {broker} setelah daftar. (Balas STOP kalau nggak mau dikabari lagi.)',
      'Nomor akun trading {broker} Kakak sudah ketemu? Begitu dikirim, aku ajukan Connect-nya dari chat ini.',
      'Aku nggak kirim pengingat lagi ya, Kak. Kapan pun nomor akun {broker}-nya siap, kirim aja ke sini.',
    ],
    en: [
      'Once your {broker} account is ready, send me your {broker} login email and trading account number here (never your password). The account number is usually in the email {broker} sent after sign-up. (Reply STOP if you do not want more reminders.)',
      'Found your {broker} trading account number yet? As soon as you send it, I will submit the Connect from this chat.',
      'This is my last reminder. Whenever your {broker} account number is ready, just send it here.',
    ],
  },
  connected_no_deposit: {
    id: [
      'Kak, akun {broker}-nya sudah Connected. Kalau sudah deposit di {broker}, balas SUDAH DEPOSIT ya, nanti aku bantu tips biar rebate pertamanya cepat kelihatan. (Balas STOP kalau nggak mau dikabari lagi.)',
      'Sekadar mengingatkan, Kak: rebate mulai tercatat begitu ada trading di akun yang Connected. Deposit dan kapan mulai trading tetap keputusan Kakak. Kalau sudah deposit, balas SUDAH DEPOSIT.',
      'Aku nggak kirim pengingat lagi ya, Kak. Kalau ada pertanyaan soal akun atau rebate, balas chat ini kapan saja.',
    ],
    en: [
      'Your {broker} account is Connected. Once you have deposited at {broker}, reply DEPOSIT DONE and I will share tips so your first rebate shows up quickly. (Reply STOP if you do not want more reminders.)',
      'Just a reminder: rebate starts being recorded once there is trading on the Connected account. Depositing and when to start trading are your decision. If you have deposited, reply DEPOSIT DONE.',
      'This is my last reminder. If you have any questions about your account or rebate, reply here anytime.',
    ],
  },
  deposit_no_trade: {
    id: [
      'Makasih sudah deposit, Kak. Trade pertama di akun {broker} yang Connected akan kebaca otomatis, lalu rebate-nya muncul di app setelah broker mencatat komisi. Trading sesuai rencana Kakak sendiri ya. (Balas STOP kalau nggak mau dikabari lagi.)',
      'Kak, kalau ada yang bikin ragu sebelum buka posisi pertama (misalnya akun mana yang dipakai), tanya aja di sini. Aku nggak kasih sinyal, tapi bantu soal akun dan rebate-nya.',
      'Aku nggak kirim pengingat lagi ya, Kak. Rebate tercatat kapan pun Kakak mulai trading di akun itu.',
    ],
    en: [
      'Thanks for depositing. Your first trade on the Connected {broker} account is picked up automatically, and the rebate appears in the app once the broker records the commission. Trade according to your own plan. (Reply STOP if you do not want more reminders.)',
      'If anything makes you unsure before your first position (for example which account to use), ask me here. I do not give signals, but I can help with your account and rebate.',
      'This is my last reminder. Rebate is recorded whenever you start trading on that account.',
    ],
  },
  rebate_no_share: {
    id: [
      'Kak, rebate Kakak sudah jalan. Mau ajak teman? Link undangannya ada di menu Friends di app; tiap teman yang Connected bikin bagian Kakak bisa naik sampai 95% dari komisi IB lewat Network Reward. (Balas STOP kalau nggak mau dikabari lagi.)',
      'Sekadar info, Kak: rincian Network Reward dan level Babe ada di menu Friends. Kalau bingung cara bagikan link-nya, tanya aku aja.',
      'Aku nggak kirim pengingat lagi ya, Kak. Link undangan Kakak tetap ada di menu Friends kapan pun mau dibagikan.',
    ],
    en: [
      'Your rebate is up and running. Want to invite friends? Your invite link is in the Friends menu of the app; each friend who gets Connected can raise your share up to 95% of the IB commission through Network Reward. (Reply STOP if you do not want more reminders.)',
      'Just so you know: Network Reward and Babe level details are in the Friends menu. If you are not sure how to share your link, ask me.',
      'This is my last reminder. Your invite link stays in the Friends menu whenever you want to share it.',
    ],
  },
};

function messageFor(row, stageKey, attempt) {
  const lang = row.lang === 'en' ? 'en' : 'id';
  const t = TEXT[stageKey]?.[lang]?.[attempt - 1];
  if (!t) return null;
  const bk = row.broker ? funnel.BROKERS[row.broker] : null;
  const name = bk?.name || (lang === 'en' ? 'the broker' : 'broker');
  const link = funnel.goLink(row.broker) || `${funnel.SITE}/#broker`;
  return t.replace(/\{broker\}/g, name).replace(/\{link\}/g, link);
}

/* ── Runner ──────────────────────────────────────────────────────────── */

/**
 * deps: {
 *   store                 member-wa-funnel-store
 *   resolveCompanyId()    -> companyId atau null
 *   optedOut(companyId, chatId) -> bool (gagal baca = anggap berhenti)
 *   isHumanHandled(companyId, chatId) -> bool
 *   sendMessage(companyId, chatId, text)
 *   logger
 * }
 */
function createRunner(deps, { intervalMs = 10 * 60 * 1000, maxPerTick = 10 } = {}) {
  let timer = null;
  let running = false;
  async function tick(now = new Date()) {
    if (running) return { skipped: 'running' };
    running = true;
    const out = { sent: 0, skipped: 0 };
    try {
      const companyId = await deps.resolveCompanyId();
      if (!companyId) return { skipped: 'no_company' };
      if (!withinSendWindow(WINDOW.from, WINDOW.to, now, TZ)) return { skipped: 'outside_window' };
      const rows = await deps.store.listFollowUpCandidates(companyId, 300);
      for (const row of rows) {
        if (out.sent >= maxPerTick) break;
        const d = decide(row, now);
        if (!d.send) { out.skipped += 1; continue; }
        if (await deps.optedOut(companyId, row.chatId).catch(() => true)) { out.skipped += 1; continue; }
        if (await deps.isHumanHandled(companyId, row.chatId).catch(() => true)) { out.skipped += 1; continue; }
        const text = messageFor(row, d.stageKey, d.attempt);
        if (!text) { out.skipped += 1; continue; }
        // Dipesan dulu, baru kirim: kalau kirim melempar setelah pesan sebenarnya keluar, tidak ada ulangan.
        if (!await deps.store.claimFollowUp(companyId, row.chatId, d.stageKey, d.attempt - 1, now)) { out.skipped += 1; continue; }
        try {
          await deps.sendMessage(companyId, row.chatId, text);
          out.sent += 1;
          deps.logger?.info?.({ companyId, stage: d.stageKey, attempt: d.attempt }, 'Tindak lanjut funnel member terkirim');
        } catch (err) {
          deps.logger?.warn?.({ companyId, stage: d.stageKey, reason: String(err?.message || '').replace(/\d{6,}/g, '***').slice(0, 120) }, 'Tindak lanjut funnel member tidak terkirim (tidak diulang)');
        }
      }
    } finally {
      running = false;
    }
    return out;
  }
  return {
    tick,
    start() {
      if (timer) return;
      timer = setInterval(() => { tick().catch((err) => deps.logger?.warn?.({ err }, 'Tick tindak lanjut funnel member')); }, intervalMs);
      timer.unref?.();
    },
    stop() { if (timer) clearInterval(timer); timer = null; },
  };
}

module.exports = { STAGES, MAX_PER_STAGE, CHAT_GAP_MS, WINDOW, resolveStage, decide, jitterMs, messageFor, createRunner, TEXT };
