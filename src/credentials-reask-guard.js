'use strict';

/**
 * Customer sudah mengirim email login broker DAN nomor akun trading, tetapi balasan meminta lagi atau berjanji
 * "kami cek yah / aku teruskan ke tim". Bull Babe 14 Des 2026 (S7): "email saya X, nomor akun Y" lalu "akunnya
 * apakah sudah bisa" dijawab "kirim email login broker dan nomor akun lagi" (loop). Akar: hasil cek_member untuk chat
 * @lid tanpa nomor selalu membawa arahan "minta email dan nomor akun" walau datanya sudah ada (member-funnel SAFE_NEXT).
 * Arahan itu kini sadar-data (DATA_SENT_NEXT); ini pagar akhir bila model tetap meminta ulang.
 *
 * Murni (tanpa I/O). Hanya berlaku bila percakapan memang soal akun broker, supaya "email + nomor pesanan" di
 * company lain tidak ikut tersentuh.
 */

const memberWaFunnel = require('./member-wa-funnel');

const BROKER_CONTEXT = /\b(?:broker|mt4|mt5|akun\s+trading|trading\s+account|ib\s+bull\s+babe|rebate)\b/i;
const ASKS_CREDENTIALS = /\b(?:kirim(?:kan|lah|ulang)?|minta|boleh|mohon|silakan|tulis(?:kan)?|sebut(?:kan)?|share|send|please)\b[^.!?\n]{0,60}\b(?:email|e-mail|nomor\s+akun|no\.?\s*akun|account\s+(?:id|number))\b|\b(?:email|nomor\s+akun)\b[^.!?\n]{0,40}\b(?:dan|&|serta)\b[^.!?\n]{0,25}\b(?:nomor\s+akun|email|akun\s+trading)\b[^.!?\n]{0,30}\b(?:lagi|ulang)\b/i;
const EMPTY_CHECK = /\b(?:kami|saya|aku)\s+(?:akan\s+)?cek(?:\s+(?:dulu|ya|yah))?\b|\bkami\s+cek\s+yah?\b|\b(?:saya|aku)\s+(?:akan\s+)?teruskan\s+ke\s+tim\b/i;

const FALLBACK = 'Email dan nomor akunnya sudah saya terima ya kak. Statusnya belum bisa saya lihat dari chat ini; pengecekannya berjalan otomatis dan hasilnya akan terlihat di aplikasinya. Kalau ada yang mau ditanyakan lagi, kabari saya ya 🙏';

function credentialsShared(texts) {
  let email = false;
  let account = false;
  for (const t of texts || []) {
    // Teks terkunci tombol broker ("sudah punya akun X ...") memulai jalur baru: kredensial sebelumnya milik broker/tes lain.
    if (memberWaFunnel.detectPrefill(t)) { email = false; account = false; continue; }
    const d = memberWaFunnel.extractCheckData(t);
    email = email || d.email;
    account = account || Boolean(d.account);
  }
  return email && account;
}

// Pesan TERBARU memang soal status akun / kredensial (bukan tombol, bukan topik lain).
const STATUS_ASK = /\b(?:status(?:nya)?|apakah[^.?!\n]{0,30}\bakun|akun(?:nya)?[^.?!\n]{0,20}\b(?:sudah|belum|bisa|jadi)|sudah\s+(?:bisa|jadi|connected|terhubung|masuk|selesai|dicek|kelihatan|terbaca)|belum\s+(?:bisa|jadi|terhubung|kelihatan)|connected|terhubung|kok\s+belum|hasil\s+(?:cek|pengecekan)\w*)\b/i;

function latestIsAboutStatus(customerText) {
  const t = String(customerText || '');
  if (memberWaFunnel.detectPrefill(t)) return false;
  const d = memberWaFunnel.extractCheckData(t);
  return d.email || Boolean(d.account) || STATUS_ASK.test(t);
}

/**
 * @param {{text:string, history?:{role:string,content:string}[], customerText?:string, split:(s:string)=>string[]}} p
 * @returns {{text:string, dropped:{code:string,sentence:string}[]}}
 */
function scrubReask({ text, history = [], customerText = '', split }) {
  const original = String(text || '');
  if (!original.trim()) return { text: original, dropped: [] };
  const userTexts = [...(history || []).filter((h) => h?.role !== 'assistant').map((h) => String(h?.content ?? '')), String(customerText || '')];
  if (!latestIsAboutStatus(customerText)) return { text: original, dropped: [] };
  if (!credentialsShared(userTexts)) return { text: original, dropped: [] };
  if (!BROKER_CONTEXT.test(`${userTexts.join('\n')}\n${original}`)) return { text: original, dropped: [] };
  const dropped = [];
  const lines = original.split('\n').map((line) => {
    const parts = split(line);
    const kept = parts.filter((sentence) => {
      if (ASKS_CREDENTIALS.test(sentence)) { dropped.push({ code: 'reask_credentials', sentence }); return false; }
      if (EMPTY_CHECK.test(sentence) && !/\?\s*$/.test(sentence)) { dropped.push({ code: 'empty_check_promise', sentence }); return false; }
      return true;
    });
    return kept.length === parts.length ? line : (kept.length ? kept.join(' ') : null);
  });
  if (!dropped.length) return { text: original, dropped };
  const out = lines.filter((l) => l !== null).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  // Hanya penutup/sapaan yang tersisa: jawaban jujur menggantikannya.
  const substantive = out.replace(/\p{Extended_Pictographic}/gu, '').replace(/\b(?:siap|oke|ok|baik|makasih|terima\s+kasih|ya|yah|kak|kakak|sip)\b/gi, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return { text: substantive.length >= 60 ? `${out}\n\n${FALLBACK}` : FALLBACK, dropped };
}

module.exports = { credentialsShared, latestIsAboutStatus, scrubReask, FALLBACK };
