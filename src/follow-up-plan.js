'use strict';

/**
 * Jadwal tindak lanjut yang disusun supervisor: per produk, per hari, per slot.
 *
 * Hari dihitung dari tanggal kalender di zona company, bukan 24 jam bergulir:
 * "H+1 jam 10.00" harus berarti besok jam sepuluh, apa pun jam customer
 * terakhir diam. Hari ke-0 (hari yang sama dengan pesan terakhir kita) tidak
 * punya slot; menyapa ulang di hari yang sama itu urusan tombol manual.
 *
 * Fungsi di sini murni supaya bisa dites tanpa database.
 */

const MAX_DAYS = 14;
/** Lebih dari tiga pesan tak berbalas sehari ke satu orang terbaca sebagai spam oleh WhatsApp. */
const MAX_SLOTS = 3;
const MAX_TEXT = 600;

/** Tujuan slot AI. Kuncinya juga kunci i18n `fu.goal.<key>` di web. */
const GOALS = {
  ingatkan: 'Ingatkan dengan ringan apa yang terakhir dibahas, lalu ajukan satu pertanyaan konkret yang mudah dijawab.',
  manfaat: 'Sampaikan satu manfaat produk yang paling relevan dengan kebutuhan customer ini, berdasarkan playbook.',
  testimoni: 'Ceritakan singkat pengalaman atau hasil customer lain, HANYA kalau ada di playbook/fakta. Kalau tidak ada, sampaikan satu manfaat konkret.',
  promo: 'Sampaikan promo atau penawaran yang tertulis di playbook. Kalau playbook tidak menyebut promo, jangan mengarang promo: tanyakan saja kebutuhannya.',
  keberatan: 'Tanyakan dengan sopan apa yang masih membuat ragu, dan tawarkan jawaban untuk keberatan yang paling umum di playbook.',
  closing: 'Ajak mengambil langkah berikutnya (order, bayar, jadwal) dengan satu ajakan yang jelas, tanpa menekan.',
  penutup: 'Ini pesan penutup: berterima kasih, tidak menekan, beri tahu dia boleh chat kapan saja.',
};

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/**
 * Bentuk pasti dari masukan apa pun. Slot tanpa isi yang bisa dikirim (manual
 * tanpa teks) dibuang, hari kosong dipertahankan sebagai hari libur.
 */
function normalizeDays(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_DAYS).map((day) => {
    const slots = Array.isArray(day?.slots) ? day.slots : [];
    return {
      slots: slots.slice(0, MAX_SLOTS).map((slot) => {
        const mode = slot?.mode === 'manual' ? 'manual' : 'ai';
        const goal = Object.hasOwn(GOALS, slot?.goal) ? slot.goal : 'ingatkan';
        return {
          hour: clampInt(slot?.hour, 0, 23, 10),
          minute: clampInt(slot?.minute, 0, 59, 0),
          mode,
          goal,
          text: String(slot?.text ?? '').trim().slice(0, MAX_TEXT),
        };
      })
        .filter((slot) => slot.mode === 'ai' || slot.text)
        // Urut jam: slot ke-n hari itu = slot dengan jam ke-n.
        .sort((a, b) => (a.hour * 60 + a.minute) - (b.hour * 60 + b.minute)),
    };
  });
}

/** Buang hari kosong di ujung; jadwal yang tinggal kosong berarti "pakai cara lama". */
function trimDays(days) {
  const out = [...days];
  while (out.length && !out[out.length - 1].slots.length) out.pop();
  return out;
}

/**
 * Jadwal satu tahap (satu kartu di Pengaturan > Follow-up): paling banyak 3
 * pesan, satu per hari, jam kirim 08.00-20.00. Lebih rapat dari jadwal lama
 * per produk karena tahap ini dipakai semua company, dan 3 pesan tak berbalas
 * sudah batas yang masih terasa sopan.
 */
const MAX_STAGE_MESSAGES = 3;
const STAGE_FIRST_HOUR = 8;
const STAGE_LAST_HOUR = 20;
const PLAN_STAGES = ['inquiry', 'summary', 'proforma', 'payment'];

/**
 * Bentuk pasti jadwal tahap, atau `{error}` kalau melanggar batas (lebih dari
 * 3 pesan, atau dua pesan di hari yang sama). Jam di luar 08-20 digeser ke
 * batas terdekat, bukan ditolak.
 */
function normalizeStageDays(raw) {
  const days = trimDays(normalizeDays(raw));
  const total = days.reduce((sum, day) => sum + day.slots.length, 0);
  if (total > MAX_STAGE_MESSAGES) return { error: `Paling banyak ${MAX_STAGE_MESSAGES} pesan per tahap.` };
  if (days.some((day) => day.slots.length > 1)) return { error: 'Satu tahap paling banyak satu pesan per hari.' };
  return {
    days: days.map((day) => ({
      slots: day.slots.map((slot) => {
        const hour = Math.min(STAGE_LAST_HOUR, Math.max(STAGE_FIRST_HOUR, slot.hour));
        return { ...slot, hour, minute: hour === STAGE_LAST_HOUR ? 0 : slot.minute };
      }),
    })),
  };
}

/**
 * Jadwal yang berlaku untuk satu chat, dari semua baris jadwal company yang
 * relevan (produk chat itu atau umum). Urutan:
 *   (tahap, produk) -> (tahap, umum) -> baris lama tanpa tahap (produk, lalu
 *   umum) -> null = jadwal bawaan tahap (offsetsHours + plafon harian).
 *
 * @param {{stage: string|null, productId: string|null, days: object[]}[]} plans
 * @returns {object[]|null} days
 */
function pickSchedule(plans, { stage = null, productId = null } = {}) {
  const usable = (Array.isArray(plans) ? plans : []).filter((p) => Array.isArray(p?.days) && p.days.length);
  const find = (s, pid) => usable.find((p) => (p.stage ?? null) === s && (p.productId ?? null) === pid);
  const order = [
    ...(stage ? [[stage, productId], [stage, null]] : []),
    [null, productId],
    [null, null],
  ];
  for (const [s, pid] of order) {
    const hit = find(s, pid);
    if (hit) return hit.days;
  }
  return null;
}

function dayCapsOf(days) {
  return days.map((day) => day.slots.length);
}

function localParts(date, timeZone) {
  const fmt = (zone) => new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(date);
  let parts;
  try { parts = fmt(timeZone || 'Asia/Jakarta'); } catch { parts = fmt('Asia/Jakarta'); }
  const get = (type) => Number(parts.find((p) => p.type === type)?.value);
  return { y: get('year'), m: get('month'), d: get('day'), hour: get('hour') % 24, minute: get('minute') };
}

/** Selisih tanggal kalender (zona company) antara awal rangkaian dan sekarang. */
function calendarDaysSince(start, now, timeZone) {
  const a = localParts(new Date(start), timeZone);
  const b = localParts(now, timeZone);
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86_400_000);
}

function minutesOfDay(now, timeZone) {
  const p = localParts(now, timeZone);
  return p.hour * 60 + p.minute;
}

/**
 * Hari dan slot yang berlaku sekarang. dayIndex 0 = H+1.
 *
 * @returns {{dayIndex: number, slot?: object, notYet?: boolean, exhausted?: boolean}}
 */
function locateSlot(days, { sequenceStartedAt, sentPerDay = [], timezone, ignoreSchedule = false }, now) {
  let dayIndex = calendarDaysSince(sequenceStartedAt, now, timezone) - 1;
  if (dayIndex < 0) {
    if (!ignoreSchedule) return { dayIndex, notYet: true };
    // Tombol manual di hari yang sama memakai slot pertama H+1.
    dayIndex = 0;
  }
  if (dayIndex >= days.length) return { dayIndex, exhausted: true };
  const slots = days[dayIndex].slots;
  const sentToday = sentPerDay[dayIndex] || 0;
  const slot = slots[sentToday];
  if (!slot) return { dayIndex, dayFull: true };
  if (!ignoreSchedule && minutesOfDay(now, timezone) < slot.hour * 60 + slot.minute) {
    return { dayIndex, slot, notYet: true };
  }
  return { dayIndex, slot, attemptInDay: sentToday + 1 };
}

/** Teks slot manual dengan variabelnya terisi. Nama kosong jadi "Kak". */
function fillTemplate(text, { nama = '', produk = '' } = {}) {
  // Nama profil WhatsApp sering berhias ("~ Budi ~", "Sari 🌸"); yang dipakai
  // hanya huruf yang terbaca, sama seperti sapaan broadcast.
  const bersih = String(nama || '').replace(/[^\p{L}\p{N}\s.'-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
  const sapaan = /\p{L}/u.test(bersih) ? bersih : 'Kak';
  return String(text || '')
    .replace(/\{nama\}/gi, sapaan)
    .replace(/\{produk\}/gi, String(produk || '').trim() || 'produk kami')
    .trim();
}

/** Baris tambahan untuk prompt follow-up AI. */
function slotInstruction(slot) {
  if (!slot || slot.mode !== 'ai') return '';
  const lines = [`TUJUAN PESAN INI (dari jadwal supervisor): ${GOALS[slot.goal] || GOALS.ingatkan}`];
  if (slot.text) lines.push(`Arahan supervisor untuk pesan ini: ${slot.text}`);
  return lines.join('\n');
}

const AI_FILL_SYSTEM_PROMPT = `Kamu menyusun jadwal follow-up WhatsApp untuk calon customer yang berhenti membalas.
Baca playbook yang diberikan. Susun urutan tujuan pesan dari hari ke hari yang terasa wajar:
mulai dari mengingatkan, lalu memberi nilai (manfaat/testimoni/promo dari playbook), menjawab keberatan,
mengajak closing, dan diakhiri penutup yang sopan. Jangan memakai promo atau testimoni kalau playbook tidak menyebutnya.

Keluarkan HANYA JSON:
{"days":[{"slots":[{"hour":10,"goal":"ingatkan","text":"arahan singkat untuk AI, maks 20 kata"}]}]}
goal wajib salah satu: ${Object.keys(GOALS).join(', ')}.
Jam antara 8 dan 20. Slot dalam satu hari berjarak minimal 4 jam.`;

function buildAiFillPrompt({ dayCount, perDay, productName, docs }) {
  const playbook = docs
    .filter((doc) => String(doc.contentMd || '').trim())
    .map((doc) => `## ${doc.kind}\n${String(doc.contentMd).slice(0, 3000)}`)
    .join('\n\n') || '(playbook kosong)';
  return [
    `Produk: ${productName || 'umum (semua produk)'}`,
    `Jumlah hari: ${dayCount}. Slot per hari: ${perDay}.`,
    '',
    'Playbook:',
    playbook,
  ].join('\n');
}

function extractJson(text) {
  const raw = String(text || '');
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(raw.slice(start, end + 1)); } catch { return null; }
}

/**
 * Keluaran model jadi jadwal yang pasti bentuknya, dengan jumlah hari dan slot
 * persis seperti yang diminta. Semua slot bermode AI: jadwal ini draf yang
 * dibaca supervisor sebelum disimpan.
 */
function parseAiFill(text, { dayCount, perDay }) {
  const parsed = extractJson(text);
  const modelDays = Array.isArray(parsed?.days) ? parsed.days : [];
  const defaultHours = [[10], [10, 16], [9, 13, 18]][perDay - 1] || [10];
  const order = Object.keys(GOALS);
  const days = [];
  for (let d = 0; d < dayCount; d += 1) {
    const slots = [];
    for (let s = 0; s < perDay; s += 1) {
      const fromModel = modelDays[d]?.slots?.[s] || {};
      const isLast = d === dayCount - 1 && s === perDay - 1;
      const fallbackGoal = isLast ? 'penutup' : order[Math.min(d, order.length - 2)];
      slots.push({
        hour: clampInt(fromModel.hour, 8, 20, defaultHours[s]),
        minute: 0,
        mode: 'ai',
        goal: Object.hasOwn(GOALS, fromModel.goal) ? fromModel.goal : fallbackGoal,
        text: String(fromModel.text || '').trim().slice(0, 200),
      });
    }
    days.push({ slots });
  }
  return normalizeDays(days);
}

module.exports = {
  MAX_DAYS, MAX_SLOTS, GOALS, MAX_STAGE_MESSAGES, STAGE_FIRST_HOUR, STAGE_LAST_HOUR, PLAN_STAGES,
  normalizeStageDays, pickSchedule, normalizeDays, trimDays, dayCapsOf, calendarDaysSince,
  locateSlot, fillTemplate, slotInstruction, AI_FILL_SYSTEM_PROMPT, buildAiFillPrompt, parseAiFill,
};
