'use strict';

/*
 * Kanal Telegram: pesan masuk (DM dan grup), klaim pembeli -> link undangan VIP, eskalasi,
 * dan posting terjadwal. Semua dependensi disuntik (store, klien Telegram, generateAutoReply,
 * eskalasi), jadi tes berjalan tanpa jaringan dan tanpa server penuh.
 *
 * Isolasi company: bot yang menerima update menentukan company-nya (lewat kunci webhook);
 * tidak ada company bawaan dan chatId selalu `tg:<id chat>` dalam company itu saja.
 */

const posting = require('./telegram-posting.js');
const { EMAIL } = require('./telegram-mayar.js');

const ESCALATION = /\b(refund|uang\s*kembali|gagal\s*bayar|belum\s*masuk|tidak\s*bisa\s*(?:akses|masuk)|ga\s*bisa\s*(?:akses|masuk)|ditagih|dobel|double|link\s*(?:kadaluarsa|expired|error|invalid))\b/i;

const CHANNEL_RULES = [
  'Kamu membalas lewat Telegram.',
  'Kamu asisten AI: jangan mengaku manusia, dan sebut dirimu asisten AI bila ditanya atau di sapaan pertama.',
  'Jawab singkat (maksimal 5 kalimat). Jangan menulis konten seksual eksplisit.',
  'Jangan menjanjikan hasil pernikahan, penghasilan, atau kesembuhan; jangan memberi saran medis.',
  'Jangan meminta password, PIN, OTP, nomor kartu, atau data identitas.',
  'Soal pembayaran, refund, atau akses yang gagal: minta email pembelian dan bilang tim akan membantu; jangan menjanjikan refund.',
  'Jangan mengarang harga, tanggal, atau fitur yang tidak ada di pengetahuanmu.',
].join('\n');

const DEFAULT_GREETING = 'Halo, aku asisten AI. Kalau kamu sudah beli dan mau masuk channel VIP, kirim email yang kamu pakai saat beli, nanti kukirim link masuknya. Ada pertanyaan lain juga boleh.';

const CLAIM_LIMIT = 8; // percobaan klaim per akun Telegram per jam (cegah menebak email)
const GROUP_REPLY_LIMIT = 6; // balasan per grup per menit (cegah putaran)

function createChannel({ store, clientFor, generateAutoReply, recordInbound, recordOutbound, escalate, log = console, now = () => Date.now() }) {
  const claimAttempts = new Map();
  const groupReplies = new Map();

  function bump(map, key, windowMs, limit) {
    const t = now();
    const hits = (map.get(key) || []).filter((at) => t - at < windowMs);
    if (hits.length >= limit) { map.set(key, hits); return false; }
    hits.push(t); map.set(key, hits);
    if (map.size > 5000) for (const [k, v] of map) if (!v.some((at) => t - at < windowMs)) map.delete(k);
    return true;
  }

  const isMention = (msg, bot) => {
    const handle = `@${bot.botUsername}`.toLowerCase();
    const text = msg.text || '';
    for (const e of msg.entities || []) {
      if (e.type === 'mention' && text.slice(e.offset, e.offset + e.length).toLowerCase() === handle) return true;
      if (e.type === 'text_mention' && e.user?.id === bot.botId) return true;
    }
    return false;
  };
  const isReplyToBot = (msg, bot) => msg.reply_to_message?.from?.id === bot.botId;
  const stripMention = (text, bot) => text.replace(new RegExp(`@${bot.botUsername}`, 'ig'), '').trim();

  async function send(bot, client, chat, text, { replyTo = null, author = 'ai', inReplyTo = null } = {}) {
    const sent = await client.sendMessage({ chatId: chat.id, text, replyTo });
    await recordOutbound({ companyId: bot.companyId, chatId: `tg:${chat.id}`, messageId: sent?.message_id ? `tg:${bot.botId}:${sent.message_id}` : null, author, body: text, inReplyTo })
      .catch((error) => log.warn?.({ err: error }, 'Balasan Telegram tidak tercatat'));
    return sent;
  }

  /** Alur klaim: email pembelian -> link undangan sekali pakai. Mengembalikan teks balasan. */
  async function claim(bot, client, msg, email) {
    const user = msg.from;
    if (!bot.vipChannelId) return { text: 'Channel VIP belum diatur. Tim kami akan membantu secepatnya.', escalate: 'Channel VIP belum diatur untuk bot ini' };
    if (!bump(claimAttempts, `${bot.companyId}:${user.id}`, 3_600_000, CLAIM_LIMIT)) {
      return { text: 'Percobaannya sudah terlalu banyak. Coba lagi satu jam lagi, atau tim kami akan membantu.', escalate: 'Terlalu banyak percobaan klaim email' };
    }
    const result = await store.claimBuyer(bot.companyId, email, user.id, `tg:${msg.chat.id}`);
    if (result.status === 'not_found') {
      return { text: 'Emailnya belum ketemu di data pembayaran. Pakai email yang sama dengan saat beli, atau tunggu 1-2 menit lalu coba lagi.' };
    }
    if (result.status === 'taken') {
      return { text: 'Email ini sudah dipakai untuk masuk dari akun Telegram lain. Kalau itu bukan kamu, tim kami akan membantu.', escalate: 'Email pembeli sudah diklaim akun Telegram lain' };
    }
    if (result.status === 'limit') {
      return { text: 'Link untuk email ini sudah beberapa kali dikirim. Tim kami akan membantu kamu masuk.', escalate: 'Batas link undangan tercapai' };
    }
    try {
      const invite = await client.createInviteLink({ chatId: bot.vipChannelId, ttlHours: bot.vipInviteTtlHours || 24, now: now() });
      const hours = bot.vipInviteTtlHours || 24;
      return { text: `Pembayaranmu terkonfirmasi. Ini link masuk VIP (sekali pakai, berlaku ${hours} jam):\n${invite.invite_link}` };
    } catch (error) {
      await store.releaseClaim(bot.companyId, email, user.id, { wasFirst: result.status === 'claimed' }).catch(() => {});
      log.warn?.({ err: error?.message, companyId: bot.companyId }, 'Link undangan VIP gagal dibuat');
      return { text: 'Pembayaranmu terkonfirmasi, tapi link masuknya belum bisa dibuat. Tim kami akan mengirimnya manual.', escalate: 'Gagal membuat link undangan VIP (cek bot admin di channel dan izin undang)' };
    }
  }

  /** @returns {Promise<string>} 'ignored' | 'duplicate' | 'handled' */
  /** Bot dijadikan admin, diubah izinnya, atau dikeluarkan dari channel/grup. Tidak bergantung saklar bot. */
  async function handleMembership(bot, change) {
    const chat = change?.chat;
    if (!chat || !['channel', 'group', 'supergroup'].includes(chat.type)) return 'ignored';
    const member = change.new_chat_member || {};
    if (member.status === 'administrator' || member.status === 'member') {
      const admin = member.status === 'administrator';
      await store.rememberChat(bot.companyId, bot.botId, {
        id: chat.id, type: chat.type, title: chat.title || null, username: chat.username || null,
        // Di grup biasa bot anggota bisa mengirim; di channel hanya admin dengan izin post.
        canPost: admin ? (chat.type === 'channel' ? member.can_post_messages === true : true) : chat.type !== 'channel',
        canInvite: admin && member.can_invite_users === true,
      });
      return 'membership';
    }
    await store.forgetChat(bot.companyId, bot.botId, chat.id);
    return 'membership';
  }

  async function handleUpdate(bot, update) {
    if (update?.my_chat_member) return handleMembership(bot, update.my_chat_member);
    const msg = update?.message;
    if (!bot.enabled || !msg || typeof msg.text !== 'string' || !msg.chat || !msg.from || msg.from.is_bot) return 'ignored';
    const isPrivate = msg.chat.type === 'private';
    const isGroup = msg.chat.type === 'group' || msg.chat.type === 'supergroup';
    if (!isPrivate && !isGroup) return 'ignored';
    if (isPrivate && !bot.dmEnabled) return 'ignored';
    if (isGroup && !bot.groupEnabled) return 'ignored';
    if (isGroup && !(isMention(msg, bot) || isReplyToBot(msg, bot))) return 'ignored';

    const chatId = `tg:${msg.chat.id}`;
    const body = isGroup ? stripMention(msg.text, bot) : msg.text.trim();
    if (!body) return 'ignored';
    const fresh = await recordInbound({
      companyId: bot.companyId, chatId, provider: 'telegram',
      waMessageId: `tg:${bot.botId}:${update.update_id ?? msg.message_id}`,
      body, timestamp: msg.date || Math.floor(now() / 1000),
    });
    if (fresh === false) return 'duplicate';

    const client = clientFor(bot);
    const name = [msg.from.first_name, msg.from.last_name].filter(Boolean).join(' ') || msg.from.username || null;
    const reply = (text, replyTo = null) => send(bot, client, msg.chat, text, { replyTo, inReplyTo: body });
    const escalateTo = (reason) => escalate({ companyId: bot.companyId, chatId, name, username: msg.from.username || null, text: body, reason })
      .catch((error) => log.warn?.({ err: error }, 'Eskalasi Telegram gagal'));

    if (isPrivate && /^\/start\b/i.test(body)) { await reply(bot.greeting || DEFAULT_GREETING); return 'handled'; }

    if (isPrivate) {
      const email = body.match(EMAIL)?.[0]?.toLowerCase();
      if (email) {
        const out = await claim(bot, client, msg, email);
        await reply(out.text);
        if (out.escalate) await escalateTo(out.escalate);
        return 'handled';
      }
      if (ESCALATION.test(body)) {
        await reply('Baik, aku teruskan ke tim kami. Tolong kirim juga email yang kamu pakai saat beli supaya cepat dicek. Tim akan menghubungimu di sini.');
        await escalateTo('Pelanggan menyebut masalah pembayaran/akses/refund');
        return 'handled';
      }
    }
    if (isGroup && !bump(groupReplies, `${bot.companyId}:${msg.chat.id}`, 60_000, GROUP_REPLY_LIMIT)) return 'ignored';

    client.sendChatAction(msg.chat.id).catch(() => {});
    const text = await generateAutoReply({
      from: chatId, body, type: 'text', hasMedia: false, timestamp: msg.date,
      id: { _serialized: `tg:${bot.botId}:${msg.message_id}` },
      notifyName: name,
    }, bot.companyId, { provider: 'telegram', connectionId: null, senderName: name, channelRules: CHANNEL_RULES });
    if (!text) return 'handled'; // AI mati, kuota habis, atau chat dipegang manusia
    await reply(text, isGroup ? msg.message_id : null);
    return 'handled';
  }

  /** Satu putaran posting: tiap bot yang jamnya tiba memposting satu item. */
  async function postingTick({ at = new Date() } = {}) {
    const results = [];
    await store.requeueStuck?.().catch(() => {});
    for (const bot of await store.listPostingBots()) {
      const { hour, slot } = posting.localSlot(at, bot.postTimezone);
      if (!bot.postHours.includes(hour) || bot.lastPostSlot === slot) continue;
      const mix = { tips: bot.mixTips, ebook: bot.mixEbook, affiliate: bot.mixAffiliate };
      const stock = await store.stockByKind(bot.companyId);
      const kind = posting.pickKind(mix, await store.recentPostedKinds(bot.companyId, posting.WINDOW), stock);
      if (!kind) { results.push({ companyId: bot.companyId, status: 'empty' }); continue; }
      if (!(await store.claimPostSlot(bot.companyId, slot))) continue;
      const item = await store.takeNext(bot.companyId, kind);
      if (!item) continue;
      const client = clientFor(bot);
      try {
        const text = posting.formatPost({ kind: item.kind, body: item.body, linkUrl: item.linkUrl });
        const sent = item.photoUrl
          ? await client.sendPhoto({ chatId: bot.postChannelId, photo: item.photoUrl, caption: text })
          : await client.sendMessage({ chatId: bot.postChannelId, text });
        await store.markPosted(bot.companyId, item.id, sent?.message_id || null);
        if (bot.status === 'error') await store.setStatus(bot.companyId, 'connected').catch(() => {});
        results.push({ companyId: bot.companyId, status: 'posted', kind, id: item.id });
      } catch (error) {
        await store.markFailed(bot.companyId, item.id, error.message, item.attempts);
        await store.setStatus(bot.companyId, 'error', String(error.message).slice(0, 300)).catch(() => {});
        results.push({ companyId: bot.companyId, status: 'failed', kind, id: item.id });
      }
    }
    return results;
  }

  return { handleUpdate, postingTick };
}

module.exports = { createChannel, CHANNEL_RULES, ESCALATION, DEFAULT_GREETING };
