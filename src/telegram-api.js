'use strict';

/*
 * Klien tipis Telegram Bot API. fetch bisa disuntik supaya tes tidak butuh jaringan.
 * Token tidak pernah masuk pesan galat atau log: URL dibuat di sini saja dan galat disaring.
 */

const API = 'https://api.telegram.org';

class TelegramApiError extends Error {
  constructor(method, description, code) {
    super(`Telegram menolak ${method}: ${description}`);
    this.name = 'TelegramApiError';
    this.telegramCode = code || null;
  }
}

function createClient(token, fetchImpl = fetch) {
  async function call(method, params = {}) {
    let response;
    try {
      response = await fetchImpl(`${API}/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(params),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (error) {
      // Pesan asli fetch bisa memuat URL (dan token); jangan diteruskan.
      throw new TelegramApiError(method, error?.name === 'TimeoutError' ? 'waktu habis' : 'tidak terjangkau');
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok) throw new TelegramApiError(method, data.description || `HTTP ${response.status}`, data.error_code);
    return data.result;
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
    sendMessage: ({ chatId, text, replyTo = null }) => call('sendMessage', {
      chat_id: chatId,
      text: String(text).slice(0, 4000),
      ...(replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {}),
    }),
    sendPhoto: ({ chatId, photo, caption }) => call('sendPhoto', { chat_id: chatId, photo, caption: String(caption || '').slice(0, 1000) }),
    sendChatAction: (chatId, action = 'typing') => call('sendChatAction', { chat_id: chatId, action }),
    createInviteLink: ({ chatId, ttlHours = 24, now = Date.now() }) => call('createChatInviteLink', {
      chat_id: chatId, member_limit: 1, expire_date: Math.floor(now / 1000) + ttlHours * 3600,
    }),
  };
}

module.exports = { createClient, TelegramApiError };
