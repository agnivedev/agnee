'use strict';

/**
 * Alert biaya AI per perusahaan.
 *
 * Paket Company dan Lifetime menjanjikan pesan AI "tanpa batas", dan satu-satunya
 * pengaman biaya adalah janji pemakaian wajar. Modul ini tidak memotong
 * layanan siapa pun — janji kita justru tidak pernah memutus tiba-tiba. Ia hanya
 * memastikan staf TAHU lebih dulu ketika satu tenant membakar biaya model yang
 * mendekati (atau melewati) pendapatan dari paketnya, sebelum tagihan penyedia
 * model datang.
 *
 * Semua angka untuk manusia dalam Rupiah. OpenRouter menagih dalam USD dan itu
 * yang tersimpan di ai_usage_logs; konversinya memakai satu kurs yang bisa
 * diatur (USD_IDR_RATE), jadi angka Rp di sini adalah perkiraan, bukan tagihan.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** Selama masih di atas ambang, ingatkan lagi tiap sekian hari — bukan tiap jam. */
const REMINDER_DAYS = 7;

const DEFAULT_USD_IDR_RATE = 16_500;
// Setara kira-kira US$3 dan US$100 pada kurs bawaan.
const DEFAULT_THRESHOLDS_IDR = { personal: 50_000, company: 1_650_000 };

const rupiahFormat = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });

/** Angka positif dari env, atau cadangannya — nilai rusak tidak boleh mematikan alert diam-diam. */
function positiveNumber(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function formatRupiah(value) {
  return `Rp ${rupiahFormat.format(Math.round(Number(value) || 0))}`;
}

function toRupiah(costUsd, rate) {
  return (Number(costUsd) || 0) * rate;
}

/**
 * Ambang per paket. Lifetime berbagi ambang Company: ia memang berisi semua
 * yang ada di Company, jadi biayanya setara, bukan lebih murah.
 */
function thresholdFor(plan, thresholds) {
  return plan === 'personal' || plan === 'starter' ? thresholds.personal : thresholds.company;
}

/**
 * Memilih tenant yang perlu dikabari dan yang perlu "dipersenjatai ulang".
 *
 * - Di atas ambang dan belum pernah dikabari, atau terakhir dikabari sudah
 *   REMINDER_DAYS lalu: kabari.
 * - Sudah di bawah ambang tetapi masih tercatat pernah dikabari: reset, supaya
 *   lonjakan berikutnya dikabari lagi tanpa menunggu pengingat.
 * - Tenant yang sudah ditangguhkan/ditutup dilewati: biayanya tidak bertambah
 *   dan tidak ada yang perlu diputuskan.
 *
 * @returns {{alerts: object[], rearm: string[]}}
 */
function evaluate(rows, { rate, thresholds, now = new Date() }) {
  const alerts = [];
  const rearm = [];
  for (const row of rows) {
    if (row.status && row.status !== 'active') continue;
    const costIdr = toRupiah(row.costUsd30d, rate);
    const thresholdIdr = thresholdFor(row.plan, thresholds);
    const over = costIdr >= thresholdIdr;
    const notifiedAt = row.notifiedAt ? new Date(row.notifiedAt) : null;
    if (over) {
      if (!notifiedAt || now - notifiedAt >= REMINDER_DAYS * DAY_MS) {
        alerts.push({ ...row, costIdr, thresholdIdr, firstTime: !notifiedAt });
      }
    } else if (notifiedAt) {
      rearm.push(row.id);
    }
  }
  alerts.sort((a, b) => b.costIdr / b.thresholdIdr - a.costIdr / a.thresholdIdr);
  return { alerts, rearm };
}

/** Maksimal tenant yang dirinci di WhatsApp; sisanya diringkas supaya pesan tetap bisa dibaca di ponsel. */
const WHATSAPP_MAX_TENANTS = 5;

/** Nama tenant dikendalikan pelanggan; tanda format WhatsApp di dalamnya bukan untuk dieksekusi. */
const stripWhatsappFormatting = (value) => String(value).replace(/[*_~`]/g, '');

/**
 * Satu ringkasan per putaran, bukan satu pesan per tenant, dalam dua bentuk:
 * `subject`+`text` untuk email dan `whatsapp` untuk chat. Isinya sama, hanya
 * dipadatkan untuk WhatsApp.
 */
function buildAlertMessage(alerts, { consoleUrl }) {
  const count = alerts.length;
  const subject = count === 1
    ? `[Agnee] Biaya AI tinggi: ${alerts[0].name}`
    : `[Agnee] Biaya AI tinggi: ${count} perusahaan melewati ambang`;
  const lines = [
    'Biaya AI 30 hari terakhir melewati ambang untuk perusahaan berikut.',
    'Layanan mereka TIDAK dihentikan. Ini hanya kabar supaya kamu bisa memutuskan lebih dulu.',
    '',
  ];
  for (const row of alerts) {
    const percent = Math.round((row.costIdr / row.thresholdIdr) * 100);
    lines.push(
      `${row.name} (${row.slug})`,
      `  Paket       : ${row.plan}`,
      `  Biaya 30 hr : ${formatRupiah(row.costIdr)}  (${percent}% dari ambang ${formatRupiah(row.thresholdIdr)})`,
      `  Panggilan AI: ${row.calls30d ?? 0}`,
      row.firstTime ? '  Status      : baru melewati ambang' : '  Status      : masih di atas ambang (pengingat mingguan)',
      '',
    );
  }
  lines.push(
    `Buka konsol: ${consoleUrl}`,
    '',
    'Angka Rupiah adalah perkiraan dari biaya USD penyedia model dengan kurs yang diatur di server (USD_IDR_RATE).',
  );

  const shown = alerts.slice(0, WHATSAPP_MAX_TENANTS).map((row) => {
    const percent = Math.round((row.costIdr / row.thresholdIdr) * 100);
    return `- ${stripWhatsappFormatting(row.name)} (${row.plan}): ${formatRupiah(row.costIdr)}, ${percent}% dari ambang ${formatRupiah(row.thresholdIdr)}`;
  });
  const extra = alerts.length - shown.length;
  const whatsapp = [
    '*Agnee: biaya AI tinggi*',
    ...shown,
    ...(extra > 0 ? [`(+${extra} perusahaan lainnya)`] : []),
    '',
    'Layanan tidak dihentikan. Biaya AI 30 hari, perkiraan dalam Rupiah.',
    consoleUrl,
  ].join('\n');

  return { subject, text: lines.join('\n'), whatsapp };
}

/**
 * Pengirim email lewat SMTP. Library-nya dimuat malas supaya proses yang tidak
 * memakai alert (test, mode demo) tidak membayar biaya muat apa pun.
 *
 * `transport` boleh disuntik untuk test; produksi membuatnya dari SMTP_*.
 */
function createMailer(env = process.env, { transport = null } = {}) {
  const to = String(env.COST_ALERT_EMAIL_TO || '').trim();
  const host = String(env.SMTP_HOST || '').trim();
  const from = String(env.SMTP_FROM || env.SMTP_USER || '').trim();
  const configured = Boolean(to && from && (transport || host));
  // Bisa mengirim ke alamat mana pun (email transaksional, mis. reset password),
  // tidak terikat COST_ALERT_EMAIL_TO.
  const smtpReady = Boolean(from && (transport || host));
  let cached = transport;

  async function getTransport() {
    if (cached) return cached;
    const nodemailer = require('nodemailer');
    const port = Number(env.SMTP_PORT) || 587;
    cached = nodemailer.createTransport({
      host,
      port,
      // 465 memakai TLS sejak awal; port lain (587) naik ke TLS lewat STARTTLS.
      secure: port === 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS || '' } : undefined,
    });
    return cached;
  }

  return {
    name: 'email',
    configured,
    smtpReady,
    to,
    async send({ subject, text, to: recipient }) {
      const target = recipient || to;
      if (!(recipient ? smtpReady : configured)) throw new Error('Email belum dikonfigurasi (SMTP_HOST/SMTP_FROM)');
      const sender = await getTransport();
      await sender.sendMail({ from, to: target, subject, text });
    },
  };
}

/**
 * Kanal WhatsApp: mengirim ringkasan dari nomor SATU company (COST_ALERT_WA_COMPANY)
 * ke nomor staf (COST_ALERT_WA_TO, dipisah koma). Memakai jalur kirim yang sama
 * dengan balasan biasa, jadi nomor pengirim harus sedang tersambung.
 *
 * Dianggap berhasil kalau minimal satu penerima menerima; kalau semua gagal,
 * melempar supaya monitor mencoba lagi putaran berikutnya. Sebagian gagal
 * tidak melempar — itu akan mengirim ulang ke penerima yang SUDAH menerima.
 *
 * @param {object} options
 * @param options.env
 * @param options.resolveCompanyId async (slugOrId) => companyId | null
 * @param options.sendText         async (companyId, chatId, text) => void
 * @param options.toChatId         (nomorMentah) => chatId; melempar kalau nomor tidak sah
 */
function createWhatsappChannel({ env = process.env, resolveCompanyId, sendText, toChatId, logger = console }) {
  const company = String(env.COST_ALERT_WA_COMPANY || '').trim();
  const recipients = String(env.COST_ALERT_WA_TO || '')
    .split(',').map((item) => item.trim()).filter(Boolean);
  const configured = Boolean(company && recipients.length);

  return {
    name: 'whatsapp',
    configured,
    recipients,
    async send({ whatsapp }) {
      if (!configured) throw new Error('Alert WhatsApp belum dikonfigurasi');
      const companyId = await resolveCompanyId(company);
      if (!companyId) throw new Error(`Company pengirim alert WhatsApp tidak ditemukan: ${company}`);

      let delivered = 0;
      let lastError = null;
      for (const raw of recipients) {
        try {
          await sendText(companyId, toChatId(raw), whatsapp);
          delivered += 1;
        } catch (error) {
          lastError = error;
          logger.warn?.({ err: error, recipient: `…${String(raw).slice(-4)}` }, 'Alert WhatsApp ke satu penerima gagal');
        }
      }
      if (delivered === 0) throw lastError || new Error('Alert WhatsApp tidak terkirim ke siapa pun');
      return { delivered, total: recipients.length };
    },
  };
}

// ── Saldo penyedia model (OpenRouter) ─────────────────────────────────────────
// 10–11 Nov 2026 saldo habis: semua model menolak ("requires more credits",
// "Prompt tokens limit exceeded"), AI semua tenant diam > 24 jam, dan tidak
// ada yang tahu karena pemantau di atas hanya menghitung biaya per tenant.

const DEFAULT_LOW_BALANCE_USD = 10;
const BALANCE_REMINDER_MS = 6 * 60 * 60 * 1000;

/** Galat dari penyedia yang berarti saldo/kredit habis, bukan model rusak. */
function isCreditError(message) {
  return /requires more credits|add more credits|insufficient (?:credits|balance)|payment required|\b402\b/i.test(String(message || ''));
}

/** Sisa saldo dalam USD dari respons /api/v1/credits, atau null bila tak terbaca. */
const BALANCE_READ_FAILURE_ALERT = 3;

function remainingUsd(balance) {
  const total = Number(balance?.totalCredits);
  const used = Number(balance?.totalUsage);
  if (balance == null || !Number.isFinite(total) || !Number.isFinite(used)) return null;
  return total - used;
}

function buildBalanceMessage({ remaining, thresholdUsd, failure = null, rate = DEFAULT_USD_IDR_RATE, topUpUrl = 'https://openrouter.ai/settings/credits' }) {
  const empty = (remaining != null && remaining <= 0) || Boolean(failure);
  const amount = remaining == null ? 'tidak terbaca' : `US$${remaining.toFixed(2)} (~${formatRupiah(Math.max(remaining, 0) * rate)})`;
  const unreadable = remaining == null && /tidak terbaca/i.test(String(failure || ''));
  const head = unreadable
    ? 'Saldo OpenRouter tidak terbaca, cek kunci API dan saldo'
    : empty ? 'Saldo OpenRouter HABIS, AI tidak bisa membalas customer' : 'Saldo OpenRouter menipis';
  const body = [
    `Sisa saldo: ${amount}. Ambang peringatan: US$${thresholdUsd}.`,
    ...(failure ? [`Galat terakhir: ${String(failure).slice(0, 200)}`] : []),
    '',
    `Isi saldo: ${topUpUrl}`,
    'Selama saldo habis, chat customer yang tidak terbalas diteruskan ke nomor serah-terima tiap company supaya dibalas manual.',
  ];
  return {
    subject: `[Agnee] ${head}`,
    text: [`${head}.`, ...body].join('\n'),
    whatsapp: [`*Agnee: ${head.toLowerCase()}*`, ...body].join('\n'),
  };
}

// ── Saldo cadangan (Classai Router) ──────────────────────────────────────────
// Cadangan saat saldo OpenRouter habis (src/anthropic-fallback.js). Saldonya
// dipantau terpisah: cadangan yang ikut kosong berarti AI tetap diam.

/** 1 miliar kredit Classai = Rp150.000. */
const CLASSAI_IDR_PER_CREDIT = 150_000 / 1e9;
/** Ambang bawaan 100 juta kredit (Rp15.000, ± 700–1.000 balasan AI). */
const DEFAULT_LOW_FALLBACK_CREDITS = 100_000_000;
/** Saat cadangan sedang dipakai, saldo dibaca paling sering sekali per 5 menit. */
const FALLBACK_READ_MIN_MS = 5 * 60 * 1000;

function formatCredits(credits) {
  const n = Number(credits) || 0;
  if (n >= 1e9) return `${(n / 1e9).toFixed(2).replace('.', ',')} miliar kredit`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace('.', ',')} jt kredit`;
  return `${Math.round(n).toLocaleString('id-ID')} kredit`;
}

function buildFallbackBalanceMessage({ credits, thresholdCredits, unreadable = null, inUse = false, topUpUrl = 'https://router.classai.id/dashboard/billing' }) {
  const empty = credits != null && credits <= 0;
  const head = unreadable
    ? 'Saldo cadangan AI (Classai) tidak terbaca'
    : empty ? 'Saldo cadangan AI (Classai) HABIS' : 'Saldo cadangan AI (Classai) menipis';
  const amount = credits == null ? 'tidak terbaca' : `${formatCredits(credits)} (~${formatRupiah(Math.max(credits, 0) * CLASSAI_IDR_PER_CREDIT)})`;
  const body = [
    `Sisa saldo: ${amount}. Ambang peringatan: ${formatCredits(thresholdCredits)}.`,
    ...(unreadable ? [`Galat terakhir: ${String(unreadable).slice(0, 200)}`] : []),
    inUse
      ? 'Cadangan SEDANG DIPAKAI karena saldo OpenRouter habis: bila saldo ini habis, AI semua company diam.'
      : 'Cadangan dipakai saat saldo OpenRouter habis; bila keduanya kosong, AI semua company diam.',
    '',
    `Isi saldo: ${topUpUrl}`,
  ];
  return {
    subject: `[Agnee] ${head}`,
    text: [`${head}.`, ...body].join('\n'),
    whatsapp: [`*Agnee: ${head.toLowerCase()}*`, ...body].join('\n'),
  };
}

class CostAlertMonitor {
  /**
   * @param {object} options
   * @param options.database   butuh listCostAlertCandidates / markCostAlertNotified / clearCostAlerts
   * @param options.channels   kanal pengirim ({name, configured, send(message)}), mis. createMailer dan createWhatsappChannel
   * @param options.rate       kurs USD→IDR
   * @param options.thresholds { personal, company } dalam Rupiah
   * @param options.consoleUrl alamat konsol platform untuk tautan di email
   */
  constructor({ database, channels = [], logger = console, rate, thresholds, consoleUrl, intervalMs = 60 * 60 * 1000, fetchBalance = null, lowBalanceUsd = DEFAULT_LOW_BALANCE_USD, fetchFallbackBalance = null, lowFallbackCredits = DEFAULT_LOW_FALLBACK_CREDITS, now = () => Date.now() }) {
    this.database = database;
    this.channels = channels;
    this.logger = logger;
    this.rate = rate;
    this.thresholds = thresholds;
    this.consoleUrl = consoleUrl;
    this.intervalMs = intervalMs;
    this.running = false;
    this.timer = null;
    this.warnedUnconfigured = false;
    this.fetchBalance = fetchBalance;
    this.lowBalanceUsd = lowBalanceUsd;
    this.clock = now;
    this.balanceAlertedAt = null;
    this.balanceChecking = null;
    this.fetchFallbackBalance = fetchFallbackBalance;
    this.lowFallbackCredits = lowFallbackCredits;
    this.fallbackAlertedAt = null;
    this.fallbackChecking = null;
    this.fallbackReadAt = null;
    this.fallbackReadFailures = 0;
  }

  /**
   * Baca saldo cadangan (Classai); kabari bila di bawah ambang. `inUse` = dipanggil
   * karena cadangan baru saja menjawab (saldo OpenRouter habis): dibaca paling
   * sering sekali per 5 menit. Tidak pernah melempar.
   */
  async checkFallbackBalance({ inUse = false } = {}) {
    if (!this.fetchFallbackBalance) return { skipped: 'no_fetcher' };
    if (this.fallbackChecking) return this.fallbackChecking;
    if (inUse && this.fallbackReadAt != null && this.clock() - this.fallbackReadAt < FALLBACK_READ_MIN_MS) return { skipped: 'recent' };
    this.fallbackChecking = (async () => {
      try {
        this.fallbackReadAt = this.clock();
        let readError = null;
        const raw = await this.fetchFallbackBalance().catch((error) => { readError = error; return null; });
        const credits = Number.isFinite(Number(raw?.credits)) && raw?.credits != null ? Number(raw.credits) : null;
        let unreadable = null;
        if (credits == null) {
          this.fallbackReadFailures += 1;
          if (this.fallbackReadFailures === 1) this.logger.warn?.({ err: readError }, 'Saldo Classai tidak terbaca');
          if (this.fallbackReadFailures >= BALANCE_READ_FAILURE_ALERT) {
            unreadable = `Saldo Classai tidak terbaca ${this.fallbackReadFailures} kali berturut-turut${readError?.message ? ` (${String(readError.message).slice(0, 120)})` : ''}`;
          }
        } else {
          this.fallbackReadFailures = 0;
        }
        const low = (credits != null && credits < this.lowFallbackCredits) || Boolean(unreadable);
        if (!low) {
          if (credits != null) this.fallbackAlertedAt = null;
          return { low: false, credits };
        }
        if (this.fallbackAlertedAt != null && this.clock() - this.fallbackAlertedAt < BALANCE_REMINDER_MS) return { low: true, credits, sent: false, reason: 'cooldown' };
        this.logger.warn?.({ credits, inUse }, 'Saldo Classai (cadangan AI) rendah/habis');
        const active = this.channels.filter((channel) => channel.configured);
        if (!active.length) return { low: true, credits, sent: false, reason: 'not_configured' };
        const message = buildFallbackBalanceMessage({ credits, thresholdCredits: this.lowFallbackCredits, unreadable, inUse });
        const outcomes = await Promise.allSettled(active.map((channel) => channel.send(message)));
        const delivered = outcomes.filter((o) => o.status === 'fulfilled').length;
        if (delivered) this.fallbackAlertedAt = this.clock();
        return { low: true, credits, sent: delivered > 0 };
      } catch (error) {
        this.logger.warn?.({ err: error }, 'Pemeriksaan saldo Classai gagal');
        return { error: true };
      } finally {
        this.fallbackChecking = null;
      }
    })();
    return this.fallbackChecking;
  }

  /**
   * Baca saldo penyedia model; kabari bila di bawah ambang (atau ada galat
   * kredit). Paling sering sekali per BALANCE_REMINDER_MS selama masih rendah.
   * Tidak pernah melempar.
   */
  async checkBalance({ failure = null } = {}) {
    if (!this.fetchBalance) return { skipped: 'no_fetcher' };
    if (this.balanceChecking) return this.balanceChecking;
    this.balanceChecking = (async () => {
      try {
        let readError = null;
        const remaining = remainingUsd(await this.fetchBalance().catch((error) => { readError = error; return null; }));
        // Saldo tak terbaca dulu dianggap "tidak rendah": bila kunci/endpoint
        // saldo bermasalah, alarm tidak pernah menyala (audit 3 Des 2026).
        // Sekarang dicatat, dan 3 kali beruntun diperlakukan sebagai alert.
        if (remaining == null && !failure) {
          this.balanceReadFailures = (this.balanceReadFailures || 0) + 1;
          if (this.balanceReadFailures === 1 || this.balanceReadFailures === BALANCE_READ_FAILURE_ALERT) {
            this.logger.warn?.({ err: readError, attempts: this.balanceReadFailures }, 'Saldo OpenRouter tidak terbaca');
          }
          if (this.balanceReadFailures >= BALANCE_READ_FAILURE_ALERT) {
            failure = `Saldo OpenRouter tidak terbaca ${this.balanceReadFailures} kali berturut-turut${readError?.message ? ` (${String(readError.message).slice(0, 120)})` : ''}`;
          }
        } else if (remaining != null) {
          this.balanceReadFailures = 0;
        }
        const low = (remaining != null && remaining < this.lowBalanceUsd) || Boolean(failure);
        if (!low) {
          this.balanceAlertedAt = null;
          return { low: false, remaining };
        }
        if (this.balanceAlertedAt != null && this.clock() - this.balanceAlertedAt < BALANCE_REMINDER_MS) return { low: true, remaining, sent: false, reason: 'cooldown' };
        this.logger.warn?.({ remaining, failure: failure ? String(failure).slice(0, 200) : null }, 'Saldo OpenRouter rendah/habis');
        const active = this.channels.filter((channel) => channel.configured);
        if (!active.length) return { low: true, remaining, sent: false, reason: 'not_configured' };
        const message = buildBalanceMessage({ remaining, thresholdUsd: this.lowBalanceUsd, failure, rate: this.rate });
        const outcomes = await Promise.allSettled(active.map((channel) => channel.send(message)));
        const delivered = outcomes.filter((o) => o.status === 'fulfilled').length;
        if (delivered) this.balanceAlertedAt = this.clock();
        return { low: true, remaining, sent: delivered > 0 };
      } catch (error) {
        this.logger.warn?.({ err: error }, 'Pemeriksaan saldo OpenRouter gagal');
        return { error: true };
      } finally {
        this.balanceChecking = null;
      }
    })();
    return this.balanceChecking;
  }

  /** Panggilan model gagal karena kredit: periksa saldo sekarang, jangan tunggu putaran berikutnya. */
  reportCreditFailure(message) {
    if (!isCreditError(message)) return null;
    return this.checkBalance({ failure: message });
  }

  start({ firstDelayMs = 60_000 } = {}) {
    if (this.timer) return;
    this.timer = setInterval(() => { this.check().catch(() => {}); }, this.intervalMs);
    this.timer.unref?.();
    setTimeout(() => { this.check().catch(() => {}); }, firstDelayMs).unref?.();
    this.logger.info?.({
      intervalMs: this.intervalMs,
      channels: this.channels.map((channel) => ({ name: channel.name, configured: channel.configured })),
    }, 'Pemantau biaya AI dimulai');
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * Satu putaran. Tidak pernah melempar: pemantau yang gagal tidak boleh
   * menjatuhkan proses yang melayani customer.
   */
  async check(now = new Date()) {
    if (this.running) return { skipped: 'already_running' };
    this.running = true;
    try {
      // Saldo penyedia diperiksa terpisah: gagalnya tidak menghentikan alert per
      // tenant. Dulu di luar try: satu lemparan di sini membiarkan `running`
      // true selamanya dan pemantau biaya mati diam-diam (audit 4 Des 2026).
      await this.checkBalance().catch((error) => this.logger.warn?.({ err: error }, 'Cek saldo OpenRouter gagal'));
      await this.checkFallbackBalance().catch((error) => this.logger.warn?.({ err: error }, 'Cek saldo Classai gagal'));
      const rows = await this.database.listCostAlertCandidates();
      const { alerts, rearm } = evaluate(rows, { rate: this.rate, thresholds: this.thresholds, now });

      if (rearm.length) await this.database.clearCostAlerts(rearm);
      if (!alerts.length) return { alerts: 0, rearmed: rearm.length };

      const active = this.channels.filter((channel) => channel.configured);
      if (!active.length) {
        // Tidak ditandai terkabari: begitu satu kanal dipasang, putaran
        // berikutnya langsung mengirim. Lencana di konsol tetap menampilkannya.
        if (!this.warnedUnconfigured) {
          this.warnedUnconfigured = true;
          this.logger.warn?.({ tenants: alerts.map((a) => a.slug) },
            'Biaya AI melewati ambang tetapi belum ada kanal alert (email: COST_ALERT_EMAIL_TO + SMTP_HOST + SMTP_FROM; WhatsApp: COST_ALERT_WA_COMPANY + COST_ALERT_WA_TO)');
        }
        return { alerts: alerts.length, sent: false, reason: 'not_configured', rearmed: rearm.length };
      }

      const message = buildAlertMessage(alerts, { consoleUrl: this.consoleUrl });
      const outcomes = await Promise.allSettled(active.map((channel) => channel.send(message)));
      const delivered = [];
      const failed = [];
      outcomes.forEach((outcome, index) => {
        const name = active[index].name;
        if (outcome.status === 'fulfilled') delivered.push(name);
        else {
          failed.push(name);
          this.logger.warn?.({ err: outcome.reason, channel: name }, 'Alert biaya AI gagal terkirim lewat satu kanal');
        }
      });

      // Terkabari lewat SATU kanal sudah cukup untuk menandai. Menunggu semua
      // kanal berarti satu kanal yang mati terus mengulang pesan ke kanal
      // yang sehat setiap jam.
      if (!delivered.length) {
        return { alerts: alerts.length, sent: false, reason: 'send_failed', failed, rearmed: rearm.length };
      }
      await this.database.markCostAlertNotified(alerts.map((a) => a.id));
      this.logger.info?.({ tenants: alerts.map((a) => a.slug), delivered, failed }, 'Alert biaya AI terkirim');
      return { alerts: alerts.length, sent: true, delivered, failed, rearmed: rearm.length };
    } catch (error) {
      this.logger.warn?.({ err: error }, 'Pemeriksaan biaya AI gagal');
      return { error: true };
    } finally {
      this.running = false;
    }
  }
}

module.exports = {
  CostAlertMonitor, positiveNumber, isCreditError, remainingUsd, buildBalanceMessage, DEFAULT_LOW_BALANCE_USD, BALANCE_REMINDER_MS,
  buildFallbackBalanceMessage, DEFAULT_LOW_FALLBACK_CREDITS, FALLBACK_READ_MIN_MS, formatCredits, createMailer, createWhatsappChannel, evaluate, buildAlertMessage, thresholdFor, toRupiah, formatRupiah,
  REMINDER_DAYS, DEFAULT_USD_IDR_RATE, DEFAULT_THRESHOLDS_IDR,
};
