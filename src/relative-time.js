'use strict';

/*
 * Waktu relatif yang sengaja tidak pasti untuk kalimat ke customer (16 Des 2026, Rosa):
 * "sekitar 15 menit lalu", "sekitar 2 jam lalu", "kemarin sekitar jam 20". Jam ditulis dalam zona waktu company
 * (bawaan Asia/Jakarta). Tanpa detik dan tanpa janji: cocok untuk "terakhir dicek ..." dan "dicek lagi ...".
 */

function parse(value) {
  if (value === null || value === undefined || value === '') return null;
  const t = value instanceof Date ? value.getTime() : (typeof value === 'number' ? value : Date.parse(String(value)));
  return Number.isFinite(t) ? t : null;
}

/** Tanggal kalender (YYYY-MM-DD) dan jam (0-23) di zona waktu tertentu. */
function localParts(ms, timeZone) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
  const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

function dayDiff(a, b) {
  return Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);
}

/** Menit dibulatkan supaya tidak terdengar presisi: < 10 apa adanya, sesudahnya ke kelipatan 5. */
function roundMinutes(m) {
  return m < 10 ? Math.max(1, m) : Math.round(m / 5) * 5;
}

function hourText(hour, lang) {
  if (lang === 'en') {
    const h = hour % 12 === 0 ? 12 : hour % 12;
    return `${h} ${hour < 12 ? 'am' : 'pm'}`;
  }
  return `jam ${hour}`;
}

/** "sekitar 15 menit lalu" / "about 15 minutes ago". Null bila waktunya tidak terbaca. */
function agoText(value, { now = Date.now(), lang = 'id', timeZone = 'Asia/Jakarta' } = {}) {
  const t = parse(value);
  if (t === null) return null;
  const en = lang === 'en';
  const diff = Math.max(0, Math.floor((now - t) / 1000));
  if (diff < 120) return en ? 'just now' : 'baru saja';
  if (diff < 3600) {
    const m = roundMinutes(Math.round(diff / 60));
    if (m >= 60) return en ? 'about an hour ago' : 'sekitar 1 jam lalu';
    return en ? `about ${m} minutes ago` : `sekitar ${m} menit lalu`;
  }
  const then = localParts(t, timeZone);
  const today = localParts(now, timeZone);
  const days = dayDiff(today.day, then.day);
  if (days <= 0) {
    const h = Math.max(1, Math.round(diff / 3600));
    if (en) return h === 1 ? 'about an hour ago' : `about ${h} hours ago`;
    return `sekitar ${h} jam lalu`;
  }
  if (days === 1) return en ? `yesterday around ${hourText(then.hour, 'en')}` : `kemarin sekitar ${hourText(then.hour, 'id')}`;
  return en ? `${days} days ago` : `${days} hari lalu`;
}

/** "sekitar 5 menit lagi" / "in about 5 minutes". Waktu yang sudah lewat = "sebentar lagi". */
function inText(value, { now = Date.now(), lang = 'id' } = {}) {
  const t = parse(value);
  if (t === null) return null;
  const en = lang === 'en';
  const diff = Math.floor((t - now) / 1000);
  if (diff <= 90) return en ? 'shortly' : 'sebentar lagi';
  if (diff < 3600) {
    const m = roundMinutes(Math.round(diff / 60));
    if (m >= 60) return en ? 'in about an hour' : 'sekitar 1 jam lagi';
    return en ? `in about ${m} minutes` : `sekitar ${m} menit lagi`;
  }
  const h = Math.round(diff / 3600);
  if (en) return h === 1 ? 'in about an hour' : `in about ${h} hours`;
  return `sekitar ${h} jam lagi`;
}

module.exports = { agoText, inText };
