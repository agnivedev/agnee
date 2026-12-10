'use strict';

/*
 * Pengirim posting Telegram terjadwal. Dipanggil tiap menit oleh penyapu di telegram-routes.js.
 * Per bot: item kedaluwarsa ditutup, item jatuh tempo dikirim sesuai anggaran laju, isi diperiksa ulang
 * tepat sebelum kirim. Mode dry_run tidak memanggil Telegram sama sekali, hanya mencatat.
 */

const schedule = require('./telegram-schedule.js');

const rulesOf = (bot) => ({ bannedTerms: bot.postBannedTerms || [], setupDisclaimer: bot.setupDisclaimer || null });

function createScheduler({ store, postStore, clientFor, log = { info() {}, warn() {} } }) {
  /** Ubah rujukan media item jadi argumen foto Bot API: file_id tersimpan, URL, atau unggahan berkas. */
  async function resolvePhotos(bot, item) {
    const photos = [];
    for (const ref of item.media || []) {
      if (ref.url) { photos.push({ photo: ref.url, mediaId: null }); continue; }
      const file = await postStore.getMediaFile(bot.companyId, ref.mediaId);
      if (!file) throw Object.assign(new Error('Gambar posting tidak ditemukan'), { permanent: true });
      const cached = file.tgFileId && file.tgBotId === String(bot.botId);
      photos.push({ photo: cached ? file.tgFileId : { buffer: file.data, mimeType: file.mimeType, filename: `${file.id}.${file.mimeType.split('/')[1]}` }, mediaId: cached ? null : file.id });
    }
    return photos;
  }

  async function send(bot, item) {
    const client = clientFor(bot);
    const parseMode = item.parseMode === 'html' ? 'html' : null;
    const photos = await resolvePhotos(bot, item);
    let messages;
    if (!photos.length) {
      messages = [await client.sendMessage({ chatId: bot.postChannelId, text: item.body, parseMode, disablePreview: true })];
    } else if (photos.length === 1) {
      messages = [await client.sendPhotoRich({ chatId: bot.postChannelId, photo: photos[0].photo, caption: item.body, parseMode })];
    } else {
      messages = await client.sendMediaGroup({ chatId: bot.postChannelId, photos: photos.map((p) => p.photo), caption: item.body, parseMode });
    }
    // Catat file_id gambar yang baru diunggah, supaya posting berikutnya tidak mengunggah ulang.
    for (let i = 0; i < photos.length; i += 1) {
      const fileId = messages?.[i]?.photo?.at?.(-1)?.file_id;
      if (photos[i].mediaId && fileId) await postStore.rememberFileId(bot.companyId, photos[i].mediaId, bot.botId, fileId).catch(() => {});
    }
    return messages?.[0]?.message_id || null;
  }

  async function tickBot(bot, at) {
    const results = [];
    await postStore.expireOverdue(bot.companyId, at);
    const due = await postStore.listDue(bot.companyId, at);
    if (!due.length) return results;
    const dryRun = bot.postMode !== 'live';
    const used = dryRun ? 0 : await postStore.messagesLastMinute(bot.companyId, at);
    const picked = schedule.pickDue(due, { ratePerMinute: bot.postRatePerMinute || 15, usedLastMinute: used });
    for (const candidate of picked) {
      const item = await postStore.takePost(bot.companyId, candidate.id);
      if (!item) continue;
      // Pagar terakhir: isi diperiksa lagi tepat sebelum keluar (aturan company bisa berubah sejak disetujui).
      const problems = schedule.contentProblems(item, rulesOf(bot));
      if (problems.length) {
        await postStore.markPostFailed(bot.companyId, item.id, { status: 'draft', nextAttemptAt: null, message: `Isi belum lolos: ${problems.map((p) => p.code).join(', ')}` });
        results.push({ companyId: bot.companyId, id: item.id, status: 'held', problems });
        continue;
      }
      if (dryRun) {
        await postStore.markPostSent(bot.companyId, item.id, { dryRun: true });
        log.info({ companyId: bot.companyId, postId: item.id, kind: item.kind }, 'Posting Telegram dry-run (tidak dikirim)');
        results.push({ companyId: bot.companyId, id: item.id, status: 'dry_run', kind: item.kind });
        continue;
      }
      try {
        const messageId = await send(bot, item);
        await postStore.markPostSent(bot.companyId, item.id, { messageId, dryRun: false });
        if (bot.status === 'error') await store.setStatus(bot.companyId, 'connected').catch(() => {});
        results.push({ companyId: bot.companyId, id: item.id, status: 'posted', kind: item.kind });
      } catch (error) {
        const next = error.permanent
          ? { status: 'failed', nextAttemptAt: null }
          : schedule.afterFailure({ attempts: item.attempts, telegramCode: error.telegramCode, retryAfter: error.retryAfter, now: at });
        await postStore.markPostFailed(bot.companyId, item.id, { ...next, message: error.message });
        await store.setStatus(bot.companyId, 'error', String(error.message).slice(0, 300)).catch(() => {});
        log.warn({ companyId: bot.companyId, postId: item.id, err: error.message }, 'Posting Telegram terjadwal gagal');
        results.push({ companyId: bot.companyId, id: item.id, status: next.status === 'failed' ? 'failed' : 'retry', kind: item.kind });
        if (error.telegramCode === 429) break; // dibatasi Telegram: sisa item menunggu tick berikutnya
      }
    }
    return results;
  }

  /** companyId: hanya bot company itu (tes dan skrip; penyapu produksi memproses semua). */
  async function tick({ at = new Date(), companyId = null } = {}) {
    const results = [];
    for (const bot of await store.listPostingBots()) {
      if (companyId && bot.companyId !== companyId) continue;
      try {
        results.push(...await tickBot(bot, at));
      } catch (error) {
        log.warn({ companyId: bot.companyId, err: error.message }, 'Penyapu posting Telegram terjadwal gagal');
      }
    }
    return results;
  }

  return { tick, tickBot, send };
}

module.exports = { createScheduler, rulesOf };
