'use strict';

/*
 * Klien tipis Telegram Bot API. fetch bisa disuntik supaya tes tidak butuh jaringan.
 * Token tidak pernah masuk pesan galat atau log: URL dibuat di sini saja dan galat disaring.
 */

const API = 'https://api.telegram.org';

class TelegramApiError extends Error {
  constructor(method, description, code, retryAfter = null) {
    super(`Telegram menolak ${method}: ${description}`);
    this.name = 'TelegramApiError';
    this.telegramCode = code || null;
    this.retryAfter = retryAfter || null; // detik, dari 429 Too Many Requests
  }
}

const PARSE_MODES = { html: 'HTML' };

/** Foto untuk Bot API: file_id/URL apa adanya, atau { buffer, mimeType, filename } untuk diunggah (multipart). */
const isUpload = (photo) => Boolean(photo && typeof photo === 'object' && photo.buffer);

function createClient(token, fetchImpl = fetch) {
  async function call(method, params = {}, uploads = null) {
    let response;
    let body = JSON.stringify(params);
    let headers = { 'content-type': 'application/json' };
    if (uploads && uploads.length) {
      // Multipart: field biasa di-JSON-kan (media, reply_parameters), berkas dirujuk attach://<nama>.
      body = new FormData();
      for (const [key, value] of Object.entries(params)) {
        if (value === undefined || value === null) continue;
        body.append(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
      }
      for (const u of uploads) body.append(u.name, new Blob([u.buffer], { type: u.mimeType }), u.filename || `${u.name}.jpg`);
      headers = {};
    }
    try {
      response = await fetchImpl(`${API}/bot${token}/${method}`, {
        method: 'POST',
        headers,
        body,
        signal: AbortSignal.timeout(uploads ? 60_000 : 20_000),
      });
    } catch (error) {
      // Pesan asli fetch bisa memuat URL (dan token); jangan diteruskan.
      throw new TelegramApiError(method, error?.name === 'TimeoutError' ? 'waktu habis' : 'tidak terjangkau');
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok) {
      throw new TelegramApiError(method, data.description || `HTTP ${response.status}`, data.error_code || response.status, data.parameters?.retry_after);
    }
    return data.result;
  }

  /** Kirim satu foto. photo = file_id / URL https / { buffer, mimeType }. */
  function sendPhotoRich({ chatId, photo, caption, parseMode = null }) {
    const params = { chat_id: chatId, caption: String(caption || ''), ...(parseMode ? { parse_mode: PARSE_MODES[parseMode] } : {}) };
    if (isUpload(photo)) return call('sendPhoto', { ...params, photo: 'attach://p0' }, [{ name: 'p0', ...photo }]);
    return call('sendPhoto', { ...params, photo });
  }

  /** Album 2-10 foto (carousel). Caption hanya di foto pertama. Mengembalikan daftar Message. */
  function sendMediaGroup({ chatId, photos, caption, parseMode = null }) {
    const uploads = [];
    const media = photos.map((photo, index) => {
      const entry = { type: 'photo', media: photo };
      if (isUpload(photo)) {
        uploads.push({ name: `p${index}`, ...photo });
        entry.media = `attach://p${index}`;
      }
      if (index === 0 && caption) Object.assign(entry, { caption: String(caption), ...(parseMode ? { parse_mode: PARSE_MODES[parseMode] } : {}) });
      return entry;
    });
    return call('sendMediaGroup', { chat_id: chatId, media }, uploads);
  }
  return {
    call,
    getMe: () => call('getMe'),
    getChat: (chatId) => call('getChat', { chat_id: chatId }),
    getChatMember: (chatId, userId) => call('getChatMember', { chat_id: chatId, user_id: userId }),
    setWebhook: ({ url, secretToken }) => call('setWebhook', {
      url, secret_token: secretToken, allowed_updates: ['message', 'my_chat_member'], drop_pending_updates: false,
    }),
    deleteWebhook: () => call('deleteWebhook', { drop_pending_updates: false }),
    sendMessage: ({ chatId, text, replyTo = null, parseMode = null, disablePreview = false }) => call('sendMessage', {
      chat_id: chatId,
      // HTML tidak dipotong: memotong di tengah tag membuat Telegram menolak; panjang sudah diperiksa sebelumnya.
      text: parseMode ? String(text) : String(text).slice(0, 4000),
      ...(parseMode ? { parse_mode: PARSE_MODES[parseMode] } : {}),
      ...(disablePreview ? { link_preview_options: { is_disabled: true } } : {}),
      ...(replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {}),
    }),
    sendPhoto: ({ chatId, photo, caption }) => call('sendPhoto', { chat_id: chatId, photo, caption: String(caption || '').slice(0, 1000) }),
    sendPhotoRich,
    sendMediaGroup,
    sendChatAction: (chatId, action = 'typing') => call('sendChatAction', { chat_id: chatId, action }),
    createInviteLink: ({ chatId, ttlHours = 24, now = Date.now() }) => call('createChatInviteLink', {
      chat_id: chatId, member_limit: 1, expire_date: Math.floor(now / 1000) + ttlHours * 3600,
    }),
  };
}

module.exports = { createClient, TelegramApiError, PARSE_MODES };
