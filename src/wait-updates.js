'use strict';

/**
 * Kabar tunggu ke customer saat tim lambat menjawab (P2 / F1, keputusan K8).
 *
 * Tim bertanya ke departemen, customer menunggu. Tanpa kabar, customer
 * dibiarkan menebak (audit ESBEJE: "bot yang diam"). Modul ini murni: jadwal
 * jatuh tempo dalam MENIT JAM BUKA, kalimat dari template tetap id/en (bukan
 * LLM), dan kalimat khusus di luar jam kerja ("besok jam X").
 */

const sla = require('./sla');
const reminderSchedule = require('./reminder-schedule');

/** Bawaan saat saklar dinyalakan (menit jam kerja). */
const DEFAULT_MINUTES = [5, 60];

const DAY_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const DAY_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Kabar ke-(sentCount+1) jatuh tempo: menit jam-buka sejak dibuat cukup, dan sekarang jam buka. */
function isDue({ createdMs, sentCount = 0, minutes, nowMs, zone = 'Asia/Jakarta', windows = reminderSchedule.defaultWindows() }) {
  if (!Array.isArray(minutes) || sentCount >= minutes.length || !Number.isFinite(createdMs)) return false;
  if (!reminderSchedule.inWorkHours(nowMs, zone, windows)) return false;
  return reminderSchedule.workMinutes(createdMs, nowMs, zone, windows) >= minutes[sentCount];
}

/** Potongan barang/topik ≤ 60 karakter dari pesan customer, atau null bila tidak jelas. */
function topicPhrase(customerText) {
  const text = String(customerText || '').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const words = text.split(' ');
  const trailing = /\b(?:berapa|brp|ya|dong|deh|kak|kakak|nih|sih|gak|ga|nggak|tidak)\b[\s?!.]*$/i;
  const cleanup = (value) => String(value).replace(/[?!.,]+/g, ' ').replace(trailing, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const after = /\b(?:harga|stok|stock|ongkir|ongkos\s+kirim|ready|ada|tersedia|price|stock\s+of)\s+(?!(?:berapa|brp|ya|kak|dong)\b)(.+)$/i.exec(text);
  if (after) {
    const phrase = cleanup(after[1]);
    if (phrase.length >= 3) return phrase;
  }
  // Barang di depan kata topik ("MU 480 harganya berapa").
  const before = /^(.+?)\s+(?:harga(?:nya)?|stok(?:nya)?|ready|ada)\b/i.exec(text);
  if (before) {
    const phrase = cleanup(before[1]);
    if (phrase.length >= 3 && phrase.split(' ').length <= 5) return phrase;
  }
  if (words.length <= 6) {
    const phrase = cleanup(text);
    if (phrase.length >= 4 && /[a-z0-9]{3,}/i.test(phrase)) return phrase;
  }
  return null;
}

/** Awal jam kerja berikutnya sesudah `nowMs`. */
function nextOpening({ nowMs, zone = 'Asia/Jakarta', windows = reminderSchedule.defaultWindows(), lang = 'id' }) {
  let day = sla.tanggalLokal(nowMs, zone);
  const today = day;
  const names = lang === 'en' ? DAY_EN : DAY_ID;
  for (let i = 0; i < 14; i += 1) {
    const idx = (sla.hariPekan(day) + 6) % 7; // 0 = Senin
    for (const [a] of windows[idx] || []) {
      const start = sla.instanUntukLokal(day, Math.floor(a / 60), a % 60, zone);
      if (start <= nowMs) continue;
      const hh = Math.floor(a / 60);
      const mm = String(a % 60).padStart(2, '0');
      const tomorrow = i === 1 || (day.tahun === sla.besok(today).tahun && day.bulan === sla.besok(today).bulan && day.tanggal === sla.besok(today).tanggal);
      return {
        dayLabel: names[sla.hariPekan(day)],
        time: lang === 'en' ? `${hh}:${mm}` : `${String(hh).padStart(2, '0')}.${mm}`,
        tomorrow,
      };
    }
    day = sla.besok(day);
  }
  return { dayLabel: names[1], time: lang === 'en' ? '9:00' : '09.00', tomorrow: false };
}

/** Kalimat di luar jam kerja: kapan tim menjawab. `we` = true memakai "kami" (identitas chatbot perusahaan), selain itu "aku". */
function offHoursHolding({ opening, lang = 'id', we = false }) {
  const who = we ? 'kami' : 'aku';
  if (lang === 'en') {
    return `Our team is outside working hours now. We'll get back to you ${opening.tomorrow ? 'tomorrow' : `on ${opening.dayLabel}`} from ${opening.time}.`;
  }
  return opening.tomorrow
    ? `Tim kami sudah di luar jam kerja, Kak. Jawabannya ${who} kabari besok (${opening.dayLabel}) mulai jam ${opening.time} ya.`
    : `Tim kami sudah di luar jam kerja, Kak. Jawabannya ${who} kabari ${opening.dayLabel} mulai jam ${opening.time} ya.`;
}

/** Template tetap kabar tunggu ke-`index` (0, 1, 2+). */
function message({ index = 0, topic = null, lang = 'id' }) {
  const t = topic ? String(topic).trim() : null;
  if (lang === 'en') {
    const what = t || 'your question';
    if (index <= 0) return `We're still checking ${what} with our team, we'll update you here shortly.`;
    if (index === 1) return `Sorry for the wait. We're still coordinating with our team on ${what} and will update you as soon as it's confirmed.`;
    return "Thanks for waiting. Our team is still on it and will get back to you here.";
  }
  if (index <= 0) {
    return t
      ? `Soal ${t} lagi aku cek sama tim ya Kak, sebentar lagi aku kabari di sini.`
      : 'Pertanyaan kakak lagi aku cek sama tim ya Kak, sebentar lagi aku kabari di sini.';
  }
  if (index === 1) {
    return t
      ? `Mohon maaf menunggu ya Kak, kami masih berkoordinasi dengan tim soal ${t}. Begitu ada kepastian langsung kami kabari.`
      : 'Mohon maaf menunggu ya Kak, kami masih berkoordinasi dengan tim untuk pertanyaan kakak. Begitu ada kepastian langsung kami kabari.';
  }
  return 'Terima kasih sudah menunggu, Kak. Tim kami masih menindaklanjuti dan akan segera mengabari di sini.';
}

/** Validasi menit kabar tunggu: 1–3 angka, tiap 5–480, naik ketat. Mengembalikan pesan galat atau null. */
function validateMinutes(minutes) {
  if (!Array.isArray(minutes) || minutes.length < 1 || minutes.length > 3) return 'Isi 1 sampai 3 angka menit.';
  if (!minutes.every((n) => Number.isInteger(n) && n >= 5 && n <= 480)) return 'Tiap menit kabar tunggu harus antara 5 dan 480.';
  for (let i = 1; i < minutes.length; i += 1) if (minutes[i] <= minutes[i - 1]) return 'Menit kabar tunggu harus naik, mis. 15 lalu 60.';
  return null;
}

module.exports = { DEFAULT_MINUTES, isDue, topicPhrase, nextOpening, offHoursHolding, message, validateMinutes };
