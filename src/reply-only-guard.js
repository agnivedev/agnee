'use strict';

/**
 * Penjaga "hanya balas jika customer chat dulu" (reply-only), per company.
 *
 * Satu titik: `check()` dipanggil di lapisan kirim WhatsApp (`sendOutbound` dan
 * rute kirim langsung di server.js), jadi tidak ada jalur otomatis, manual,
 * MCP, broadcast, follow-up, atau pengingat yang bisa melewatinya. Bila
 * setelan company nyala dan kontak tujuan belum pernah mengirim satu pesan pun,
 * kirim ditolak dengan error `reply_only_blocked`.
 *
 * - Grup (@g.us) dikecualikan: bukan kontak individual (grup departemen internal).
 * - Gagal membaca database = TUTUP (diblokir) untuk company yang nyala. Lebih baik
 *   satu pesan tertunda daripada pesan ke orang asing yang memicu ban.
 * - Kontak yang sudah terbukti pernah chat di-cache (fakta itu tidak bisa
 *   berbalik). Hasil "belum" tidak di-cache: satu pesan masuk langsung membuka.
 */

const BLOCK_CODE = 'reply_only_blocked';

function maskChat(chatId) {
  const id = String(chatId || '').split('@')[0];
  return id.length > 4 ? `…${id.slice(-4)}` : '…';
}

function isReplyOnlyBlock(error) {
  return Boolean(error && error.code === BLOCK_CODE);
}

function createReplyOnlyGuard({ database, logger = console, cacheLimit = 5000 }) {
  const chatted = new Set(); // `${companyId}|${chatId}`

  async function check(companyId, chatId, source = null) {
    if (!companyId || !chatId || String(chatId).endsWith('@g.us')) return;
    if (!database?.enabled || typeof database.getReplyOnly !== 'function') return;
    let on;
    try {
      on = await database.getReplyOnly(companyId);
    } catch (error) {
      // Setelan tak terbaca: tidak bisa membuktikan company ini bebas aturan.
      logger.warn?.({ err: error?.message, companyId }, 'reply-only: setelan tak terbaca, kirim ditahan');
      throw blockedError('setting_unreadable');
    }
    if (!on) return;
    const key = `${companyId}|${chatId}`;
    if (chatted.has(key)) return;
    let ok = false;
    try {
      ok = await database.hasContactChatted(companyId, chatId);
    } catch (error) {
      logger.warn?.({ err: error?.message, companyId, chat: maskChat(chatId) }, 'reply-only: riwayat chat tak terbaca, kirim ditahan');
      throw blockedError('history_unreadable');
    }
    if (ok) {
      if (chatted.size >= cacheLimit) chatted.clear();
      chatted.add(key);
      return;
    }
    let first = true;
    try {
      ({ first } = await database.recordOutboundBlock(companyId, { chatId, source }));
    } catch (error) {
      logger.warn?.({ err: error?.message }, 'reply-only: jejak blokir tak tercatat');
    }
    // Log hanya pada percobaan pertama per chat; selebihnya cukup menaikkan attempts.
    if (first) logger.warn?.({ companyId, chat: maskChat(chatId), source, reason: BLOCK_CODE }, 'Pesan keluar diblokir: kontak belum pernah chat');
    throw blockedError('never_chatted');
  }

  return { check };
}

function blockedError(detail) {
  const error = new Error('Pesan tidak dikirim: company ini hanya membalas kontak yang chat lebih dulu, dan kontak ini belum pernah mengirim pesan.');
  error.code = BLOCK_CODE;
  error.statusCode = 409;
  error.detail = detail;
  return error;
}

module.exports = { createReplyOnlyGuard, isReplyOnlyBlock, BLOCK_CODE, maskChat };
