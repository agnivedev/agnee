'use strict';

const { COMMITMENT_MARKERS } = require('./reply-style.js');
const stages = require('./follow-up-stage.js');
const schedulePlan = require('./follow-up-plan.js');

// Jam kirim di follow_up_settings adalah jam lokal company — zona waktunya
// `companies.timezone`, kolom yang sama yang dipakai SLA. Dulu zona ini dipaku
// ke Jakarta di sini, jadi follow-up dan SLA bisa berbeda pendapat soal "jam
// kerja" untuk company yang sama. Jakarta tinggal jadi cadangan.
const BUSINESS_TZ = 'Asia/Jakarta';
const DAY_MS = 24 * 60 * 60 * 1000;

/** Jam (0-23) di zona company, bukan jam server. */
function hourInBusinessTz(now = new Date(), timeZone = BUSINESS_TZ) {
  const format = (zone) => Number(new Intl.DateTimeFormat('en-GB', {
    timeZone: zone, hour: '2-digit', hour12: false,
  }).format(now));
  try {
    return format(timeZone || BUSINESS_TZ);
  } catch {
    // Nama zona yang tidak dikenal Intl tidak boleh menghentikan sweeper.
    return format(BUSINESS_TZ);
  }
}

function withinSendWindow(fromHour, toHour, now = new Date(), timeZone = BUSINESS_TZ) {
  const hour = hourInBusinessTz(now, timeZone);
  // Jendela yang melewati tengah malam (mis. 21→8) tetap ditangani benar.
  return fromHour <= toHour ? hour >= fromHour && hour < toHour : hour >= fromHour || hour < toHour;
}

/**
 * Jarak minimum untuk kirim manual, dalam menit.
 *
 * Supervisor tidak harus menunggu jadwal otomatis — itu gunanya tombol manual.
 * Tapi jarak nol berarti plafon harian bisa dihabiskan dalam hitungan detik:
 * dengan plafon bawaan 5 di hari pertama, satu orang menerima lima pesan
 * beruntun. Itu spam, dan tidak berhenti jadi spam hanya karena manusia yang
 * mengekliknya. Jadi jaraknya diperpendek, bukan dihapus.
 */
const MANUAL_MIN_GAP_MINUTES = 15;

/**
 * Setelan company dengan jarak minimum versi manual: yang berlaku adalah yang
 * lebih kecil antara setelan company dan MANUAL_MIN_GAP_MINUTES.
 */
/**
 * Baris dengan jadwal supervisor (kalau ada) sudah diterapkan: `schedule`
 * dinormalisasi dan `dayCaps` diturunkan darinya, supaya plafon absolut,
 * pemeriksaan ulang di bawah kunci, dan prompt memakai angka yang sama.
 */
function withSchedule(state) {
  const days = schedulePlan.trimDays(schedulePlan.normalizeDays(state.schedule));
  if (!days.length) return { ...state, schedule: null };
  return { ...state, schedule: days, dayCaps: schedulePlan.dayCapsOf(days) };
}

function withManualGap(state) {
  return {
    ...withSchedule(state),
    minGapMinutes: Math.min(state.minGapMinutes ?? MANUAL_MIN_GAP_MINUTES, MANUAL_MIN_GAP_MINUTES),
    // Jadwal per tahap juga tidak menahan tombol manual (itu gunanya tombol
    // manual). Jumlah pesan per tahap, penahanan, dan alasan berhenti tetap
    // berlaku.
    ignoreSchedule: true,
  };
}

/** Penundaan pemeriksaan ulang per alasan, supaya chat yang ditahan tidak mengisi tiap tick. */
const SNOOZE_MINUTES = {
  waiting_department: 30,
  stage_disabled: 6 * 60,
  nothing_worth_sending: 2 * 60,
  // Nomor WhatsApp chat ini terputus: tunggu, jangan hentikan rangkaian.
  wa_not_ready: 30,
  // Tanpa tunda, chat yang belum jatuh tempo memenuhi batch 25 listDueFollowUps
  // tiap putaran dan chat yang sudah jatuh tempo tidak pernah terambil.
  not_yet: 30,
  outside_send_window: 30,
  day_cap_reached: 60,
  clock_skew: 30,
};

/**
 * Memutuskan apakah satu chat boleh dikirimi follow-up sekarang.
 *
 * Angka di dayCaps adalah PLAFON, bukan kuota yang harus dihabiskan: fungsi ini
 * hanya menjawab "boleh atau tidak", dan pemanggilnya masih bisa memutuskan
 * tidak mengirim kalau tidak ada yang layak disampaikan.
 *
 * @returns {{send: boolean, dayIndex?: number, attemptInDay?: number,
 *            stop?: string, skip?: string}}
 *   stop = rangkaian selesai permanen; skip = belum waktunya, coba lagi nanti.
 */
function decide(state, now = new Date()) {
  const { sequenceStartedAt, sentPerDay = [], dayCaps, minGapMinutes, lastSentAt,
    sendFromHour, sendToHour, timezone, plan = null, ignoreSchedule = false } = state;

  if (Array.isArray(state.schedule) && state.schedule.length) return decideBySchedule(state, now);

  const dayIndex = Math.floor((now - new Date(sequenceStartedAt)) / DAY_MS);
  if (dayIndex < 0) return { send: false, skip: 'clock_skew' };
  // Tahap funnel (lihat follow-up-stage.js). Tanpa `plan` keputusan ini sama
  // persis dengan sebelum ada tahap: hanya plafon harian.
  if (plan?.stop) return { send: false, stop: plan.stop };
  // Pengingat tunggal yang ditunda customer ("minggu depan") boleh jatuh
  // sesudah hari terakhir plafon; plafon absolut di draft() tetap berlaku.
  if (dayIndex >= dayCaps.length && !plan?.beyondCaps) return { send: false, stop: 'exhausted' };
  if (plan?.hold) return { send: false, skip: 'waiting_department' };
  if (plan?.disabled) return { send: false, skip: 'stage_disabled' };
  // Penundaan yang diminta customer juga menahan tombol manual.
  if (plan?.deferUntil && now < new Date(plan.deferUntil)) {
    return { send: false, skip: 'deferred', retryAt: new Date(plan.deferUntil) };
  }
  if (plan?.offsetsHours) {
    const step = state.sentTotal || 0;
    if (step >= plan.offsetsHours.length) return { send: false, stop: 'exhausted' };
    const dueAt = new Date(new Date(sequenceStartedAt).getTime() + plan.offsetsHours[step] * 3_600_000);
    if (!ignoreSchedule && now < dueAt) return { send: false, skip: 'not_yet', retryAt: dueAt };
  }

  if (lastSentAt && now - new Date(lastSentAt) < minGapMinutes * 60_000) {
    return { send: false, skip: 'gap_not_elapsed' };
  }
  if (!withinSendWindow(sendFromHour, sendToHour, now, timezone)) {
    return { send: false, skip: 'outside_send_window' };
  }

  const sentToday = sentPerDay[dayIndex] || 0;
  if (dayIndex < dayCaps.length && sentToday >= dayCaps[dayIndex]) return { send: false, skip: 'day_cap_reached' };

  return {
    send: true, dayIndex, attemptInDay: sentToday + 1,
    ...(plan?.offsetsHours ? { step: (state.sentTotal || 0) + 1, totalSteps: plan.offsetsHours.length } : {}),
  };
}

/**
 * Keputusan untuk company yang punya jadwal sendiri. Hari dan jam dari jadwal;
 * tahap funnel hanya menyumbang berhenti/tahan/tunda, bukan jadwalnya, karena
 * supervisor sudah memilih kapan pesan keluar.
 */
function decideBySchedule(state, now) {
  const { schedule, sentPerDay = [], minGapMinutes, lastSentAt, sendFromHour, sendToHour,
    timezone, plan = null, ignoreSchedule = false } = state;
  if (plan?.stop) return { send: false, stop: plan.stop };
  const where = schedulePlan.locateSlot(schedule, { ...state, sentPerDay }, now);
  if (where.exhausted) return { send: false, stop: 'exhausted' };
  if (plan?.hold) return { send: false, skip: 'waiting_department' };
  if (plan?.disabled) return { send: false, skip: 'stage_disabled' };
  if (plan?.deferUntil && now < new Date(plan.deferUntil)) {
    return { send: false, skip: 'deferred', retryAt: new Date(plan.deferUntil) };
  }
  if (where.dayFull) return { send: false, skip: 'day_cap_reached' };
  if (where.notYet) return { send: false, skip: 'not_yet' };
  if (lastSentAt && now - new Date(lastSentAt) < minGapMinutes * 60_000) {
    return { send: false, skip: 'gap_not_elapsed' };
  }
  if (!ignoreSchedule && !withinSendWindow(sendFromHour, sendToHour, now, timezone)) {
    return { send: false, skip: 'outside_send_window' };
  }
  return {
    send: true, dayIndex: where.dayIndex, attemptInDay: where.attemptInDay ?? ((sentPerDay[where.dayIndex] || 0) + 1),
    slot: where.slot,
  };
}

/**
 * Menyusun prompt untuk satu follow-up.
 *
 * Dua batasan yang paling menentukan hasilnya: jangan mengulang follow-up
 * sebelumnya (itu yang membuat follow-up terasa seperti nagih), dan jangan
 * menyebut fakta yang tidak ada di playbook.
 */
/** Apakah kita sudah pernah mengirim link ke chat ini (checkout/pembayaran)? */
function checkoutAlreadySent(recentOutbound = [], paymentLink = '') {
  return recentOutbound.some((row) => {
    const body = String(row?.body || '');
    if (paymentLink && body.includes(paymentLink)) return true;
    return /\b(?:checkout|pembayaran|bayar)\b/i.test(body) && /https?:\/\//.test(body);
  });
}

/**
 * Apakah balasan KITA yang terakhir menjanjikan telepon yang belum
 * ditindaklanjuti?
 *
 * `recentOutbound` hanya diminta untuk chat yang sudah diam (prasyarat
 * scheduler), jadi elemen terakhirnya selalu balasan kita paling baru sebelum
 * keheningan itu — kalau balasan itu berisi janji call, orang tersebut sedang
 * menunggu telepon, bukan menunggu follow-up generik.
 *
 * Regex-nya sama persis dengan yang menutup giliran CS di `reply-style.js`
 * (`COMMITMENT_MARKERS`) — satu sumber kebenaran untuk "ini janji call",
 * dipakai baik untuk membaca balasan customer maupun balasan kita sendiri.
 */
function callPromisePending(recentOutbound = []) {
  const last = recentOutbound[recentOutbound.length - 1];
  return Boolean(last && COMMITMENT_MARKERS.test(String(last.body || '')));
}

function buildFollowUpPrompt({ dayIndex, attemptInDay, dayCaps, previousSends, playbookMd,
  recentOutbound = [], checkoutSent = false, callPending = false, plan = null, step = null, totalSteps = null,
  retryNote = '', slot = null }) {
  const isLast = plan?.offsetsHours && step
    ? step === totalSteps
    : dayIndex === dayCaps.length - 1 && attemptInDay === dayCaps[dayIndex];
  const brief = stages.stageBrief(plan, { step: step || 1, totalSteps: totalSteps || 1 });
  const previous = previousSends.length
    ? previousSends.map((s, i) => `${i + 1}. (hari ${s.dayIndex + 1}) ${s.body}`).join('\n')
    : '(belum ada)';

  // Tanpa ini, follow-up tidak tahu apa pun tentang percakapannya dan hanya
  // bisa mengulang penawaran umum. Dengan konteks, ia bisa menanyakan hal yang
  // konkret — dan pertanyaan konkret jauh lebih mudah dibalas customer.
  const lastSaid = recentOutbound.length
    ? recentOutbound.map((row) => `- ${row.body}`).join('\n')
    : '(tidak ada catatan)';

  // callPending mengalahkan checkoutSent: orang yang sudah setuju jadwal call
  // sedang menunggu telepon, bukan menunggu link checkout. Menawarkan checkout
  // di atas janji call yang menggantung bikin percakapan terbaca tidak
  // membaca dirinya sendiri.
  const pendingAction = callPending
    ? `\nKAMI SUDAH MENJANJIKAN CALL ke orang ini dan dia belum membalas. Jangan
menawarkan checkout, link, atau produk apa pun di follow-up ini — dia sedang
menunggu telepon, bukan penawaran baru. Tanyakan langsung dan singkat: apakah
sudah sempat terhubung dengan panggilannya, atau apakah jadwalnya perlu
digeser. JANGAN mengulang kalimat janji call yang sama.\n`
    : checkoutSent && !brief
      ? `\nLink checkout SUDAH dikirim ke orang ini dan dia belum membalas. Untuk
follow-up pertama, cukup tanyakan kabarnya secara langsung dan singkat —
misalnya menanyakan apakah sudah sempat checkout, atau apakah ada yang masih
mengganjal sebelum lanjut bayar. Pertanyaan pendek yang konkret lebih mudah
dibalas daripada penawaran yang diulang. JANGAN mengirim ulang link yang sama
kecuali dia menanyakannya.\n`
      : '';

  // Janji call mengalahkan tahap funnel: orang yang menunggu telepon tidak
  // ditagih rincian atau pembayaran.
  const stageBlock = brief && !callPending ? `\n${brief}\n` : '';
  // Tujuan dari jadwal supervisor. Janji call tetap menang: orang yang
  // menunggu telepon tidak dikirimi promo hanya karena jadwalnya bilang promo.
  const slotText = callPending ? '' : schedulePlan.slotInstruction(slot);
  const slotBlock = slotText ? `\n${slotText}\n` : '';
  const position = plan?.offsetsHours && step
    ? `Ini follow-up ke-${step} dari paling banyak ${totalSteps} untuk posisi ini (hari ke-${dayIndex + 1}).`
    : `Ini follow-up ke-${previousSends.length + 1} secara keseluruhan, hari ke-${dayIndex + 1} dari ${dayCaps.length}, percobaan ke-${attemptInDay} di hari ini.`;

  return `Tulis SATU pesan follow-up WhatsApp untuk customer yang belum membalas.

Yang terakhir KAMI sampaikan ke orang ini:
${lastSaid}
${pendingAction}${stageBlock}${slotBlock}
${position}${isLast ? '\nINI FOLLOW-UP TERAKHIR — tutup dengan hormat, jangan menekan, beri tahu dia boleh chat kapan saja.' : ''}

Follow-up yang SUDAH pernah dikirim ke orang ini:
${previous}

${playbookMd ? `Panduan follow-up dari pemilik bisnis:\n${playbookMd}\n` : ''}
Aturan wajib:
- Jangan mengulang isi atau sudut pandang follow-up yang sudah dikirim di atas. Kalau tidak ada lagi yang bernilai untuk disampaikan, balas persis: SKIP
- Kalau ada langkah yang jelas sedang menggantung (checkout belum selesai, pertanyaan kita belum dijawab), menanyakannya langsung dan singkat sudah cukup bernilai — tidak perlu dibungkus penawaran baru.
- Kalau tidak ada yang menggantung, bawa satu hal yang berguna untuk dia (wawasan, pengingat konkret), bukan sekadar "halo kak masih di sana?"
- Jangan menuntut jawaban, jangan membuat rasa bersalah, jangan mendesak.
- Jangan menyebut angka, harga, atau klaim yang tidak ada di panduan/fakta. Angka dan nomor dokumen hanya yang tertulis di DATA TERSIMPAN atau yang sudah kami sampaikan di atas, ditulis persis; jangan menjumlah, mengurangi, atau membulatkan.
- Satu pesan, satu ajakan. Jangan menggabungkan dua pertanyaan.
- Jangan memperkenalkan diri lagi (nama, nama toko, "saya ... dari ..."): percakapan ini sudah berjalan. Sapa langsung, mis. "Kak, ...".
- Jangan mengarang waktu ("minggu lalu", "kemarin", "tadi pagi"). Sebut waktu hanya kalau tertulis di bagian WAKTU.
- Patuhi aturan percakapan dan playbook di system prompt (persona, sapaan, gaya bahasa).
- Maksimal ${brief ? 50 : 45} kata, satu paragraf, bahasa Indonesia sehari-hari.
- Keluarkan HANYA teks pesannya, tanpa tanda kutip atau penjelasan.${retryNote ? `\n\nPERHATIAN: draf sebelumnya ditolak karena ${retryNote}. Tulis ulang tanpa kesalahan itu.` : ''}`;
}

/**
 * Scheduler follow-up. Dijalankan di proses app (satu container), memindai
 * chat yang jatuh tempo setiap tick.
 *
 * Sengaja tidak memakai cron eksternal: sisa sistem ini juga menghindarinya
 * (kedaluwarsa trial dihitung lazy), dan menambah worker terpisah berarti
 * menambah satu hal lagi yang bisa mati tanpa terlihat.
 */
class FollowUpScheduler {
  /**
   * @param deps.sendMessage async (companyId, chatId, text) => void
   * @param deps.isHumanHandled async (companyId, chatId) => boolean
   * @param deps.generate async (companyId, chatId, prompt) => string|null
   */
  constructor({
    database, logger, deps, intervalMs = 5 * 60_000, batchSize = 25,
    maxPerCompanyPerTick = 3, sendSpacingMs = 1500,
  }) {
    this.database = database;
    this.logger = logger || console;
    this.deps = deps;
    this.intervalMs = intervalMs;
    this.batchSize = batchSize;
    this.maxPerCompanyPerTick = maxPerCompanyPerTick;
    this.sendSpacingMs = sendSpacingMs;
    this.timer = null;
    this.running = false;
  }

  /** Overridable so tests do not have to wait out the spacing delay. */
  sleep(ms) {
    return new Promise((resolve) => { setTimeout(resolve, ms).unref?.(); });
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.tick().catch((error) => this.logger.warn?.({ err: error }, 'Penjadwal follow-up gagal'));
    }, this.intervalMs);
    this.timer.unref?.();
    this.logger.info?.({ intervalMs: this.intervalMs }, 'Follow-up scheduler started');
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * Satu putaran. Dilindungi flag supaya tick yang lambat tidak menumpuk.
   *
   * Dua rem di sini melindungi NOMOR-nya, bukan tiap chat. `minGapMinutes`
   * hanya menjaga jarak antar pesan ke satu customer; tanpa rem ini, 25 chat
   * yang jatuh tempo bersamaan tetap keluar beruntun dalam hitungan detik dari
   * satu nomor WhatsApp, dan ledakan seperti itulah yang membuat nomor
   * ditandai. Chat yang kena rem tidak hilang — tick berikutnya mengambilnya
   * lagi, karena `listDueFollowUps` tetap mengembalikannya.
   */
  async tick(now = new Date()) {
    if (this.running) return { skipped: 'already_running' };
    this.running = true;
    const result = { sent: 0, stopped: 0, skipped: 0, throttled: 0 };
    const sentPerCompany = new Map();
    try {
      const due = await this.database.listDueFollowUps(this.batchSize);
      for (const row of due) {
        if ((sentPerCompany.get(row.companyId) || 0) >= this.maxPerCompanyPerTick) {
          result.throttled += 1;
          continue;
        }
        try {
          const outcome = await this.processOne(row, now);
          if (outcome.sent) {
            result.sent += 1;
            sentPerCompany.set(row.companyId, (sentPerCompany.get(row.companyId) || 0) + 1);
            if (this.sendSpacingMs > 0) await this.sleep(this.sendSpacingMs);
          } else if (outcome.stopped) result.stopped += 1;
          else result.skipped += 1;
        } catch (err) {
          result.skipped += 1;
          this.logger.warn?.({ err, chatId: row.chatId, companyId: row.companyId },
            'Follow-up failed for one chat');
        }
      }
      if (result.throttled > 0) {
        this.logger.info?.({ throttled: result.throttled, maxPerCompanyPerTick: this.maxPerCompanyPerTick },
          'Tindak lanjut direm agar tidak meledak dari satu nomor; sisanya menunggu tick berikutnya');
      }
    } finally {
      this.running = false;
    }
    return result;
  }

  /**
   * Tahap funnel chat ini dari data tersimpan, atau null kalau database tidak
   * menyediakannya (keputusan lalu sama dengan sebelum ada tahap).
   */
  async loadPlan(row, now = new Date()) {
    if (!this.database.getFollowUpFunnelFacts) return null;
    const facts = await this.database.getFollowUpFunnelFacts(row.chatId, row.companyId, {
      sinceDays: stages.FUNNEL_LOOKBACK_DAYS, anchor: row.sequenceStartedAt,
    });
    if (!facts) return null;
    return stages.resolveStage(facts, {
      toggles: stages.normalizeStageToggles(row.stages), now, anchor: row.sequenceStartedAt, timezone: row.timezone,
    });
  }

  /**
   * Keputusan lengkap untuk satu chat: plafon/jam/jarak dulu (murah), baru
   * tahap funnel (butuh database) kalau yang murah sudah mengizinkan. Dipakai
   * jalur otomatis, draft manual, dan kirim manual, supaya ketiganya tidak
   * bisa berbeda pendapat.
   *
   * @returns {{verdict: object, plan: object|null}}
   */
  async evaluate(row, now = new Date()) {
    // Company yang menyimpan jadwal di Pengaturan > Follow-up: jadwalnya
    // bergantung pada tahap chat, jadi tahap dibaca DULU (follow-up-plan.js
    // pickSchedule). Company tanpa jadwal tersimpan (termasuk semua company
    // live per 7 Des 2026) tetap lewat jalur lama di bawah, persis sama.
    if (Array.isArray(row.schedulePlans) && row.schedulePlans.length && !row.schedule) {
      const plan = await this.loadPlan(row, now);
      const effective = withSchedule({
        ...row,
        schedule: schedulePlan.pickSchedule(row.schedulePlans, { stage: plan?.stage || null, productId: row.productId || null }),
      });
      return { verdict: decide({ ...effective, plan }, now), plan, row: effective };
    }
    row = withSchedule(row);
    const pre = decide(row, now);
    // "Habis" karena lewat hari terakhir plafon masih perlu melihat tahapnya:
    // pengingat yang ditunda customer boleh jatuh sesudahnya.
    if (!pre.send && pre.stop !== 'exhausted') return { verdict: pre, plan: null, row };
    const plan = await this.loadPlan(row, now);
    if (!plan) return { verdict: pre, plan: null, row };
    return { verdict: decide({ ...row, plan }, now), plan, row };
  }

  /** Chat yang ditahan tidak perlu diperiksa ulang tiap tick sampai waktunya. */
  async snooze(row, reason, retryAt, now = new Date()) {
    const until = retryAt || (SNOOZE_MINUTES[reason] ? new Date(now.getTime() + SNOOZE_MINUTES[reason] * 60_000) : null);
    if (!until || !this.database.snoozeFollowUp) return;
    await this.database.snoozeFollowUp(row.chatId, row.companyId, until).catch(() => {});
  }

  /**
   * Menyusun satu follow-up TANPA mengirimnya, sekaligus menegakkan semua
   * batas. Dipakai jalur otomatis maupun jalur kirim manual, supaya keduanya
   * tidak bisa menyimpang: kalau plafon habis, tombol manual pun menolak.
   *
   * @returns {{ok: true, text, dayIndex, attemptInDay, stage} |
   *           {ok: false, reason: string, stopped?: boolean}}
   */
  async draft(row, now = new Date()) {
    const evaluated = await this.evaluate(row, now);
    const { verdict, plan } = evaluated;
    // Baris dengan jadwal yang benar-benar dipakai (bisa berbeda per tahap):
    // plafon absolut di bawah dihitung dari jadwal yang sama.
    row = evaluated.row || withSchedule(row);

    if (verdict.stop) {
      await this.database.stopFollowUpSequence(row.chatId, row.companyId, verdict.stop);
      return { ok: false, reason: verdict.stop, stopped: true, stage: plan?.stage };
    }
    if (!verdict.send) {
      await this.snooze(row, verdict.skip, verdict.retryAt, now);
      return { ok: false, reason: verdict.skip, stage: plan?.stage, retryAt: verdict.retryAt };
    }

    // Agent sudah mengambil alih chat ini: mesin tidak boleh menyerobot.
    if (await this.deps.isHumanHandled(row.companyId, row.chatId)) {
      await this.database.stopFollowUpSequence(row.chatId, row.companyId, 'human_takeover');
      return { ok: false, reason: 'human_takeover', stopped: true };
    }

    // Plafon absolut, dihitung dari baris yang benar-benar ada di
    // follow_up_sends — bukan dari penghitung di follow_up_state. Kalau
    // penghitung itu rusak lagi, batas ini tetap berlaku.
    const alreadySent = await this.database.countFollowUpSends?.(row.chatId, row.companyId)
      ?? null;
    const hardCeiling = row.dayCaps.reduce((total, cap) => total + cap, 0);
    if (alreadySent !== null && alreadySent >= hardCeiling) {
      await this.database.stopFollowUpSequence(row.chatId, row.companyId, 'exhausted');
      return { ok: false, reason: 'exhausted', stopped: true };
    }

    // Slot tulis-sendiri: teks supervisor dikirim apa adanya. Tidak lewat
    // model, jadi tidak memotong kuota AI dan tidak bisa mengarang.
    if (verdict.slot?.mode === 'manual') {
      const names = await this.database.getContactNamesFor?.(row.companyId, [row.chatId]).catch(() => ({})) ?? {};
      const text = schedulePlan.fillTemplate(verdict.slot.text, { nama: names?.[row.chatId], produk: row.productName });
      if (!text) return { ok: false, reason: 'nothing_worth_sending' };
      return {
        ok: true, text, dayIndex: verdict.dayIndex, attemptInDay: verdict.attemptInDay,
        minGapMinutes: row.minGapMinutes, dayCap: row.dayCaps[verdict.dayIndex], stage: plan?.stage || null,
      };
    }

    const [previousSends, doc, recentOutbound, company] = await Promise.all([
      this.database.listFollowUpSends(row.chatId, row.companyId),
      // Aturan follow-up milik produk yang sedang dibahas, kalau ada; kalau
      // tidak, yang umum.
      (this.database.getPlaybookDocForChat
        ? this.database.getPlaybookDocForChat('followup', row.chatId, row.companyId)
        : this.database.getPlaybookDoc('followup', row.companyId)).catch(() => null),
      this.database.listOutboundRepliesForChat?.(row.companyId, row.chatId, 5).catch(() => []) ?? [],
      this.database.getCompanyConfig?.(row.companyId).catch(() => null) ?? null,
    ]);

    const promptFor = (retryNote = '') => buildFollowUpPrompt({
      dayIndex: verdict.dayIndex,
      attemptInDay: verdict.attemptInDay,
      dayCaps: row.dayCaps,
      previousSends,
      playbookMd: doc?.contentMd || '',
      recentOutbound,
      checkoutSent: checkoutAlreadySent(recentOutbound, company?.paymentLink || ''),
      callPending: callPromisePending(recentOutbound),
      plan,
      step: verdict.step,
      totalSteps: verdict.totalSteps,
      retryNote,
      slot: verdict.slot || null,
    });

    // Teks model diperiksa sebelum keluar: angka/nomor dokumen yang tidak ada
    // di data, atau kalimat yang hampir sama dengan follow-up sebelumnya,
    // ditolak dan model diberi satu kesempatan lagi. Gagal dua kali = diam.
    const allowed = stages.allowedFigures(plan, recentOutbound);
    const problemWith = (candidate) => stages.checkFigures(candidate, allowed)
      || stages.checkWording(candidate, plan)
      || (stages.repeatsPrevious(candidate, previousSends) ? 'terlalu mirip follow-up yang sudah dikirim' : null);

    let text = await this.deps.generate(row.companyId, row.chatId, promptFor());
    let problem = text && text.trim().toUpperCase() !== 'SKIP' ? problemWith(text) : null;
    if (problem) {
      this.logger.info?.({ chatId: row.chatId, companyId: row.companyId, problem }, 'Draf tindak lanjut ditolak, ditulis ulang sekali');
      text = await this.deps.generate(row.companyId, row.chatId, promptFor(problem));
      problem = text && text.trim().toUpperCase() !== 'SKIP' ? problemWith(text) : null;
    }
    // Generator boleh menolak: kalau tidak ada lagi yang layak dikirim, diam
    // lebih baik daripada mengisi plafon dengan pesan kosong.
    if (!text || text.trim().toUpperCase() === 'SKIP' || problem) {
      if (problem) {
        this.logger.warn?.({ chatId: row.chatId, companyId: row.companyId, problem }, 'Tindak lanjut tidak dikirim: draf kedua juga ditolak');
      }
      await this.snooze(row, 'nothing_worth_sending', null, now);
      return { ok: false, reason: 'nothing_worth_sending', stage: plan?.stage };
    }
    // Gap dan plafon yang BARU SAJA dipakai decide() ikut dibawa ke send(), yang
    // memeriksanya ulang di bawah kunci baris: pemanggil manual memakai jarak
    // yang dipersingkat, jadi send() tidak boleh menebak angkanya sendiri.
    return {
      ok: true, text: text.trim(), dayIndex: verdict.dayIndex, attemptInDay: verdict.attemptInDay,
      minGapMinutes: row.minGapMinutes, dayCap: row.dayCaps[verdict.dayIndex], stage: plan?.stage || null,
    };
  }

  /**
   * Mengirim teks yang sudah disetujui. Percobaannya dicatat LEBIH DULU.
   *
   * Urutan ini bukan selera. `sendTextForUi` mengirim pesan ke WhatsApp lalu
   * menserialisasi hasilnya di dalam `pupPage.evaluate`; kalau serialisasi itu
   * gagal — dan di produksi ia memang gagal berulang kali — pesannya SUDAH
   * terkirim tetapi pemanggilnya melempar. Dengan urutan lama (kirim dulu,
   * catat kemudian), percobaan itu tidak pernah tercatat, tick berikutnya
   * melihat plafon masih kosong, dan follow-up yang sama dikirim ulang setiap
   * lima menit tanpa henti. Itu benar-benar terjadi: satu customer menerima
   * pesan identik 20 kali.
   *
   * Asimetrinya besar. Percobaan yang tercatat tapi gagal terkirim merugikan
   * satu pesan yang hilang. Percobaan yang terkirim tapi tidak tercatat
   * merugikan pesan berulang tanpa batas ke customer sungguhan — dan reputasi
   * nomor WhatsApp-nya. Jadi kalau harus salah, salah ke arah diam.
   */
  /**
   * Pengiriman yang gagal MENGHENTIKAN rangkaian, bukan menjadwalkan ulang.
   *
   * Insiden 2026-09-14 terjadi persis karena kegagalan diperlakukan sebagai
   * "coba lagi nanti": pesannya sebenarnya terkirim, kegagalannya ada di
   * langkah sesudahnya, dan percobaan ulang tiap lima menit sampai ke customer
   * sebagai pesan berulang. Sebuah tindak lanjut yang hilang tidak merugikan
   * siapa pun; tindak lanjut berulang merugikan customer dan reputasi nomor
   * WhatsApp-nya. Jadi pada keraguan, berhenti.
   *
   * Aturan ini ada di sini, bukan di pemanggilnya, supaya jalur otomatis dan
   * jalur kirim manual tidak bisa menyimpang.
   */
  async send(row, { text, dayIndex, attemptInDay, minGapMinutes, dayCap, stage = null }) {
    const recorded = await this.database.recordFollowUpSend({
      chatId: row.chatId, dayIndex, attemptInDay, body: text, minGapMinutes, dayCap, stage,
    }, row.companyId);
    // Gerbang sudah tertutup oleh jalur lain selama kita menunggu LLM. Tidak
    // ada yang dikirim dan rangkaiannya dibiarkan hidup: ini bukan kegagalan.
    if (recorded?.refused) return { sent: false, refused: recorded.refused };
    try {
      await this.deps.sendMessage(row.companyId, row.chatId, text);
    } catch (error) {
      await this.database.stopFollowUpSequence(row.chatId, row.companyId, 'undeliverable')
        .catch(() => {});
      this.logger.warn?.({ err: error, chatId: row.chatId, companyId: row.companyId },
        'Pengiriman tindak lanjut gagal; rangkaian dihentikan alih-alih diulang');
      throw error;
    }
    return { sent: true };
  }

  async processOne(row, now = new Date()) {
    // Nomor terputus = pasti tidak terkirim. Dicek sebelum menyusun (hemat
    // panggilan model) dan ditunda, bukan dihentikan: dulu galat kirim 409
    // mematikan rangkaian permanen sebagai `undeliverable` (audit 3 Des 2026).
    if (this.deps.notReady) {
      const notReady = await this.deps.notReady(row.companyId, row.chatId).catch(() => null);
      if (notReady) {
        await this.snooze(row, 'wa_not_ready', null, now);
        return { skipped: 'wa_not_ready' };
      }
    }
    const prepared = await this.draft(row, now);
    if (!prepared.ok) {
      return prepared.stopped ? { stopped: prepared.reason } : { skipped: prepared.reason };
    }

    let outcome;
    try {
      outcome = await this.send(row, prepared);
    } catch {
      // `send` sudah menghentikan rangkaian dan mencatat alasannya.
      return { stopped: 'undeliverable' };
    }
    if (outcome?.refused) return { skipped: outcome.refused };
    return { sent: true, dayIndex: prepared.dayIndex, stage: prepared.stage };
  }
}

module.exports = {
  FollowUpScheduler, decide, buildFollowUpPrompt, checkoutAlreadySent, callPromisePending,
  withinSendWindow, withManualGap, withSchedule, BUSINESS_TZ, MANUAL_MIN_GAP_MINUTES, SNOOZE_MINUTES,
};
