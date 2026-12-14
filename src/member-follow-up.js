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
  // Pesan yang dipicu WordPress (sambutan step, nudge connect, notifikasi akun) juga dihitung: Rosa tidak
  // menyusul dengan pengingat dalam 20 jam sesudahnya, supaya member tidak menerima dua pesan berdekatan.
  if (row.memberLastEventAt && now.getTime() - ts(row.memberLastEventAt) < CHAT_GAP_MS) return { send: false, stageKey, reason: 'wp_message_gap' };
  const anchor = Math.max(ts(row.lastInboundAt), ts(row.memberStageAt), ts(fu.at));
  if (!anchor) return { send: false, stageKey, reason: 'no_anchor' };
  const due = anchor + STAGES[stageKey].delays[count] + jitterMs(row.chatId, stageKey, count);
  if (now.getTime() < due) return { send: false, stageKey, reason: 'not_due', dueAt: new Date(due) };
  if (!withinSendWindow(WINDOW.from, WINDOW.to, now, TZ)) return { send: false, stageKey, reason: 'outside_window' };
  return { send: true, stageKey, attempt: count + 1 };
}

/* ── Templat ─────────────────────────────────────────────────────────── */

// {broker} {link} {app} (wizard Hubungkan broker) {video}. Tanpa sinyal, janji profit, nominal deposit, kata gagal/ditolak. STOP disebut di sentuhan pertama tiap tahap.
const TEXT = {
  // Arahan Hanny 1 Des: satu jalur, satu aksi per pesan (satu link atau satu balasan yang diminta).
  no_email: {
    id: [
      'Halo Kak, masih mau lanjut daftar akun {broker}? Balas nama lengkap dan email Kakak di sini, sisanya aku bantu. (Balas STOP kalau nggak mau dikabari lagi.)',
      'Kak, tinggal satu langkah: balas nama lengkap sesuai KTP dan email Kakak, nanti akun Bull Babe-nya aku buatkan dari chat ini.',
      'Ini pengingat terakhir dariku, Kak. Kapan pun mau lanjut, cukup balas nama lengkap dan email Kakak di chat ini.',
    ],
    en: [
      'Hi, still want to continue registering your {broker} account? Reply with your full name and email here and I will handle the rest. (Reply STOP if you do not want more reminders.)',
      'Just one step left: reply with your full name (as on your ID) and email, and I will create your Bull Babe account from this chat.',
      'This is my last reminder. Whenever you want to continue, just reply with your full name and email here.',
    ],
  },
  no_broker_signup: {
    id: [
      'Kak, daftar {broker} lewat link ini ya, pakai email yang sama dengan akun Bull Babe: {link} (Balas STOP kalau nggak mau dikabari lagi.)',
      'Sudah selesai daftar {broker}, Kak? Kalau sudah, tinggal hubungkan akunnya di app lewat wizard Hubungkan broker: {app}\nKalau belum, link daftarnya ada di pesanku sebelumnya ya.',
      'Ini pengingat terakhir dariku, Kak. Link daftar {broker}-nya tetap bisa dipakai kapan saja: {link}',
    ],
    en: [
      'Please register at {broker} through this link, using the same email as your Bull Babe account: {link} (Reply STOP if you do not want more reminders.)',
      'Done registering at {broker}? If so, just connect it in the app with the Connect broker wizard: {app}\nIf not yet, the sign-up link is in my previous message.',
      'This is my last reminder. The {broker} sign-up link stays valid anytime: {link}',
    ],
  },
  // Sejak T1 2 langkah (agnee PR #9): akun dihubungkan member sendiri di wizard app, bukan dikirim ke chat.
  // Bantuan lewat chat (ajukan_connect) tetap ada bila member minta dibantu, tapi bukan arahan utama.
  no_account_number: {
    id: [
      'Kak, akun {broker}-nya tinggal dihubungkan ke Bull Babe. Buka app dan ikuti wizard Hubungkan broker ya: {app} (Balas STOP kalau nggak mau dikabari lagi.)',
      'Nomor akun trading {broker} biasanya ada di email dari {broker} sesudah daftar, Kak. Kalau bingung cara menghubungkannya, ada videonya: {video}',
      'Ini pengingat terakhir dariku, Kak. Kapan pun siap, hubungkan akun {broker}-nya di {app}\nKalau mau dibantu, balas chat ini aja.',
    ],
    en: [
      'Your {broker} account just needs to be connected to Bull Babe. Open the app and follow the Connect broker wizard: {app} (Reply STOP if you do not want more reminders.)',
      'Your {broker} trading account number is usually in the email {broker} sent after sign-up. Stuck connecting it? Watch the video: {video}',
      'This is my last reminder. Whenever you are ready, connect your {broker} account at {app}\nIf you want a hand, just reply here.',
    ],
  },
  connected_no_deposit: {
    id: [
      'Kak, akun {broker}-nya sudah Connected. Kalau sudah deposit di {broker}, balas SUDAH DEPOSIT ya. (Balas STOP kalau nggak mau dikabari lagi.)',
      'Rebate mulai tercatat begitu ada trading di akun yang Connected; deposit tetap keputusan Kakak. Kalau sudah deposit, balas SUDAH DEPOSIT.',
      'Ini pengingat terakhir dariku, Kak. Kalau nanti sudah deposit, cukup balas SUDAH DEPOSIT di chat ini.',
    ],
    en: [
      'Your {broker} account is Connected. Once you have deposited at {broker}, reply DEPOSIT DONE. (Reply STOP if you do not want more reminders.)',
      'Rebate starts being recorded once there is trading on the Connected account; depositing is your decision. If you have deposited, reply DEPOSIT DONE.',
      'This is my last reminder. Once you have deposited, just reply DEPOSIT DONE here.',
    ],
  },
  deposit_no_trade: {
    id: [
      'Makasih sudah deposit, Kak. Trade pertama di akun {broker} yang Connected kebaca otomatis, trading sesuai rencana Kakak sendiri. Kalau sudah buka posisi, balas SUDAH TRADING ya. (Balas STOP kalau nggak mau dikabari lagi.)',
      'Kak, pastikan trading-nya di akun {broker} yang Connected, supaya rebate-nya tercatat. Kalau sudah buka posisi, balas SUDAH TRADING.',
      'Ini pengingat terakhir dariku, Kak. Kalau sudah buka posisi, cukup balas SUDAH TRADING di chat ini.',
    ],
    en: [
      'Thanks for depositing. Your first trade on the Connected {broker} account is picked up automatically; trade according to your own plan. Once you have opened a position, reply TRADING DONE. (Reply STOP if you do not want more reminders.)',
      'Make sure you trade on the Connected {broker} account so the rebate is recorded. Once you have opened a position, reply TRADING DONE.',
      'This is my last reminder. Once you have opened a position, just reply TRADING DONE here.',
    ],
  },
  rebate_no_share: {
    id: [
      'Kak, rebate Kakak sudah jalan. Salin link undangan di menu Friends app.bullbabecapital.com dan kirim ke satu teman yang trading: tiap teman yang Connected bikin bagian Kakak bisa naik sampai 95% dari komisi IB. (Balas STOP kalau nggak mau dikabari lagi.)',
      'Kak, link undangan Kakak ada di menu Friends app.bullbabecapital.com. Salin, lalu kirim ke satu teman yang trading.',
      'Ini pengingat terakhir dariku, Kak. Link undangan Kakak tetap ada di menu Friends app.bullbabecapital.com kapan pun mau dibagikan.',
    ],
    en: [
      'Your rebate is up and running. Copy your invite link from the Friends menu at app.bullbabecapital.com and send it to one friend who trades: each friend who gets Connected can raise your share up to 95% of the IB commission. (Reply STOP if you do not want more reminders.)',
      'Your invite link is in the Friends menu at app.bullbabecapital.com. Copy it and send it to one friend who trades.',
      'This is my last reminder. Your invite link stays in the Friends menu at app.bullbabecapital.com whenever you want to share it.',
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
  const bare = (u) => u.replace(/^https:\/\//, '');
  const text = t.replace(/\{broker\}/g, name).replace(/\{link\}/g, link)
    .replace(/\{app\}/g, funnel.appLink(lang)).replace(/\{video\}/g, bare(funnel.CONNECT_VIDEO));
  // Kalimat yang menyebut wizard/app tanpa {app} (mis. "bingung isi wizard Hubungkan broker, ada videonya") tetap membawa link.
  return funnel.withAppLink(text, lang);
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
        // Pagar "chat duluan" (Pengaturan > WhatsApp): tanpa pesan masuk tercatat, tidak ada tindak lanjut.
        if (!row.lastInboundAt && await deps.requireInbound?.(companyId).catch(() => true)) { out.skipped += 1; continue; }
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
