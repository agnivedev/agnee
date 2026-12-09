'use strict';

/*
 * Rute kanal Telegram: webhook publik (Telegram dan Mayar) + pengaturan per company (hanya supervisor).
 * Dipasang dari server.js dengan dependensi yang sudah ada (database, generateAutoReply, eskalasi).
 */

const { createStore } = require('./telegram-store.js');
const { createClient } = require('./telegram-api.js');
const { createChannel } = require('./telegram-channel.js');
const posting = require('./telegram-posting.js');
const { parsePayment } = require('./telegram-mayar.js');
const { registerTelegramPosts } = require('./telegram-posts-routes.js');

const CHANNEL_REF = /^(-?\d{5,20}|@[A-Za-z][A-Za-z0-9_]{4,31})$/;
const TICK_MS = 60_000;

function registerTelegram(app, deps) {
  const { database, config, isSupervisor, generateAutoReply, escalate, safeEqual, publicErrorMessage, catatAudit, fetchImpl = fetch } = deps;
  const ready = () => database.enabled && database.connected && database.pool;
  let storeCache = null;
  const store = () => (storeCache ||= createStore(database.pool, database.credentialsEncryptionKey));
  const clientFor = (bot) => createClient(bot.token, fetchImpl);

  let channelCache = null;
  const getChannel = () => (channelCache ||= createChannel({
    store: store(),
    clientFor,
    generateAutoReply,
    escalate,
    log: app.log,
    recordInbound: (row) => database.recordInboundMessage(row.companyId, {
      chatId: row.chatId, provider: row.provider, waMessageId: row.waMessageId, body: row.body, messageType: 'text', timestamp: row.timestamp,
    }),
    recordOutbound: (row) => database.recordOutboundReply({ chatId: row.chatId, messageId: row.messageId, author: row.author, body: row.body, inReplyTo: row.inReplyTo }, row.companyId),
  }));

  const webhookUrl = (bot) => `${config.appBaseUrl}/webhook/telegram/${bot.webhookKey}`;
  const mayarUrl = (bot) => `${config.appBaseUrl}/webhook/telegram-mayar/${bot.mayarWebhookKey}`;
  const view = (bot, extra = {}) => ({
    connected: true, botUsername: bot.botUsername, enabled: bot.enabled, dmEnabled: bot.dmEnabled, groupEnabled: bot.groupEnabled,
    vipChannelId: bot.vipChannelId, vipInviteTtlHours: bot.vipInviteTtlHours, mayarProductMatch: bot.mayarProductMatch,
    postEnabled: bot.postEnabled, postChannelId: bot.postChannelId, postHours: bot.postHours, postTimezone: bot.postTimezone,
    mix: { tips: bot.mixTips, ebook: bot.mixEbook, affiliate: bot.mixAffiliate }, greeting: bot.greeting,
    status: bot.status, lastError: bot.lastError, mayarWebhookUrl: mayarUrl(bot), postMode: bot.postMode,
    postRatePerMinute: bot.postRatePerMinute, postBannedTerms: bot.postBannedTerms, setupDisclaimer: bot.setupDisclaimer,
    webhookEnabled: bot.webhookEnabled, ...extra,
  });
  const gate = (request, reply) => {
    if (!isSupervisor(request.agneeSession)) { reply.code(403).send({ error: 'Hanya supervisor yang dapat mengatur Telegram.', code: 'forbidden' }); return false; }
    if (!ready()) { reply.code(503).send({ error: 'Database tidak tersedia.', code: 'unavailable' }); return false; }
    return true;
  };

  // ── Webhook Telegram: kunci di path memilih bot (dan company), header rahasia memastikan pengirimnya Telegram ──
  app.post('/webhook/telegram/:key', async (request, reply) => {
    if (!ready()) return reply.code(503).send('unavailable');
    const bot = await store().getBotByWebhookKey(request.params.key).catch(() => null);
    const supplied = request.headers['x-telegram-bot-api-secret-token'];
    if (!bot || typeof supplied !== 'string' || !safeEqual(supplied, bot.webhookSecret)) return reply.code(403).send('forbidden');
    // Jawab cepat; Telegram mengulang update yang tidak dijawab 200.
    getChannel().handleUpdate(bot, request.body).catch((error) => app.log.warn({ err: error?.message, companyId: bot.companyId }, 'Update Telegram gagal diproses'));
    return reply.send('ok');
  });

  // ── Webhook Mayar: pembayaran sukses -> pembeli boleh klaim link VIP ──
  app.post('/webhook/telegram-mayar/:key', async (request, reply) => {
    if (!ready()) return reply.code(503).send('unavailable');
    const bot = await store().getBotByMayarKey(request.params.key).catch(() => null);
    if (!bot) return reply.code(403).send('forbidden');
    const parsed = parsePayment(request.body, { productMatch: bot.mayarProductMatch });
    if (!parsed.ok) return reply.send({ ok: true, ignored: parsed.reason });
    const fresh = await store().recordBuyer(bot.companyId, parsed.buyer);
    if (fresh) app.log.info({ companyId: bot.companyId }, 'Pembayaran Mayar tercatat untuk akses VIP Telegram');
    return reply.send({ ok: true, recorded: fresh });
  });

  // ── Pengaturan ──
  app.get('/v1/telegram/chats', async (request, reply) => {
    if (!gate(request, reply)) return;
    const bot = await store().getBot(request.agneeSession.companyId);
    if (!bot) return reply.code(409).send({ error: 'Hubungkan bot Telegram dulu.', code: 'not_connected' });
    return { chats: await store().listChats(bot.companyId, bot.botId) };
  });
  app.get('/v1/telegram', async (request, reply) => {
    if (!gate(request, reply)) return;
    const bot = await store().getBot(request.agneeSession.companyId);
    if (!bot) return { connected: false };
    return view(bot, { queue: await store().stockByKind(bot.companyId), chats: await store().listChats(bot.companyId, bot.botId) });
  });

  app.post('/v1/telegram/connect', {
    schema: { body: { type: 'object', required: ['botToken'], additionalProperties: false, properties: { botToken: { type: 'string', pattern: '^\\d{5,15}:[A-Za-z0-9_-]{30,60}$' }, webhook: { type: 'boolean' } } } },
  }, async (request, reply) => {
    if (!gate(request, reply)) return;
    const companyId = request.agneeSession.companyId;
    const token = request.body.botToken;
    try {
      const me = await createClient(token, fetchImpl).getMe();
      const other = await database.pool.query('SELECT company_id FROM telegram_bots WHERE bot_id = $1', [me.id]);
      if (other.rows[0] && other.rows[0].company_id !== companyId) return reply.code(409).send({ error: 'Bot ini sudah dipakai company lain.', code: 'bot_taken' });
      await store().upsertBot(companyId, { token, botId: me.id, botUsername: me.username });
      // webhook:false = bot hanya memposting. Token yang juga dibaca alat lain lewat getUpdates tetap jalan,
      // karena setWebhook membuat getUpdates ditolak Telegram.
      const withWebhook = request.body.webhook !== false;
      await store().updateSettings(companyId, { webhookEnabled: withWebhook });
      const bot = await store().getBot(companyId);
      if (withWebhook) await clientFor(bot).setWebhook({ url: webhookUrl(bot), secretToken: bot.webhookSecret });
      await catatAudit(request, 'integration.connected', { entityType: 'integration', entityId: 'telegram', metadata: { integration: 'telegram' } });
      return reply.code(201).send(view(bot));
    } catch (error) {
      return reply.code(422).send({ error: publicErrorMessage(error), code: 'connect_failed' });
    }
  });

  app.patch('/v1/telegram', {
    schema: {
      body: {
        type: 'object', additionalProperties: false, minProperties: 1,
        properties: {
          enabled: { type: 'boolean' }, dmEnabled: { type: 'boolean' }, groupEnabled: { type: 'boolean' },
          vipChannelId: { type: ['string', 'null'], maxLength: 40 }, vipInviteTtlHours: { type: 'integer', minimum: 1, maximum: 168 },
          mayarProductMatch: { type: 'array', maxItems: 20, items: { type: 'string', minLength: 1, maxLength: 80 } },
          postEnabled: { type: 'boolean' }, postChannelId: { type: ['string', 'null'], maxLength: 40 },
          postHours: { type: 'array', minItems: 1, maxItems: 24, items: { type: 'integer', minimum: 0, maximum: 23 } },
          postTimezone: { type: 'string', maxLength: 60 }, greeting: { type: ['string', 'null'], maxLength: 600 },
          mix: { type: 'object', additionalProperties: false, required: ['tips', 'ebook', 'affiliate'], properties: { tips: { type: 'integer' }, ebook: { type: 'integer' }, affiliate: { type: 'integer' } } },
          postMode: { type: 'string', enum: ['dry_run', 'live'] },
          postRatePerMinute: { type: 'integer', minimum: 1, maximum: 20 },
          postBannedTerms: { type: 'array', maxItems: 50, items: { type: 'string', minLength: 1, maxLength: 60 } },
          setupDisclaimer: { type: ['string', 'null'], maxLength: 300 },
        },
      },
    },
  }, async (request, reply) => {
    if (!gate(request, reply)) return;
    const companyId = request.agneeSession.companyId;
    const bot = await store().getBot(companyId);
    if (!bot) return reply.code(409).send({ error: 'Hubungkan bot Telegram dulu.', code: 'not_connected' });
    const { mix, ...rest } = request.body;
    for (const key of ['vipChannelId', 'postChannelId']) {
      if (rest[key] && !CHANNEL_REF.test(rest[key])) return reply.code(422).send({ error: 'ID channel harus angka (mis. -100123…) atau @namachannel.', code: 'channel_format' });
    }
    if (rest.postTimezone) {
      try { new Intl.DateTimeFormat('en', { timeZone: rest.postTimezone }); } catch { return reply.code(422).send({ error: 'Zona waktu tidak dikenal.', code: 'timezone' }); }
    }
    if (mix) {
      if (!posting.validateMix(mix)) return reply.code(422).send({ error: 'Bauran harus bilangan bulat dan jumlahnya 100.', code: 'mix' });
      Object.assign(rest, { mixTips: mix.tips, mixEbook: mix.ebook, mixAffiliate: mix.affiliate });
    }
    if (rest.mayarProductMatch) rest.mayarProductMatch = rest.mayarProductMatch.map((m) => m.toLowerCase().trim()).filter(Boolean);
    if (rest.postBannedTerms) rest.postBannedTerms = [...new Set(rest.postBannedTerms.map((m) => m.toLowerCase().trim()).filter(Boolean))];
    if (rest.setupDisclaimer !== undefined) rest.setupDisclaimer = rest.setupDisclaimer?.trim() || null;
    if (rest.postMode === 'live' && !(rest.postChannelId || bot.postChannelId)) return reply.code(422).send({ error: 'Isi ID channel posting dulu.', code: 'post_channel_missing' });
    // Channel diperiksa sebelum disimpan: bot harus admin dengan izin undang (VIP) atau kirim pesan (posting).
    try {
      if (rest.vipChannelId) await assertBotAdmin(bot, rest.vipChannelId, 'can_invite_users');
      if (rest.postEnabled || rest.postChannelId) {
        const target = rest.postChannelId || bot.postChannelId;
        if (rest.postEnabled && !target) return reply.code(422).send({ error: 'Isi ID channel posting dulu.', code: 'post_channel_missing' });
        if (target) await assertBotAdmin(bot, target, 'can_post_messages');
      }
    } catch (error) {
      return reply.code(422).send({ error: publicErrorMessage(error), code: 'channel_check' });
    }
    await store().updateSettings(companyId, rest);
    if (rest.postMode && rest.postMode !== bot.postMode) {
      // Pindah dry-run <-> live: tindakan yang akibatnya keluar dari Agnee, dicatat di jejak audit.
      await catatAudit(request, 'telegram.post_mode', { entityType: 'integration', entityId: 'telegram', metadata: { from: bot.postMode, to: rest.postMode } });
    }
    const saved = await store().getBot(companyId);
    return view(saved, { queue: await store().stockByKind(companyId), chats: await store().listChats(companyId, saved.botId) });
  });

  async function assertBotAdmin(bot, chatRef, permission) {
    const client = clientFor(bot);
    const member = await client.getChatMember(chatRef, bot.botId);
    let admin = member.status === 'creator' || (member.status === 'administrator' && member[permission] !== false);
    if (!admin && permission === 'can_post_messages' && (member.status === 'member' || (member.status === 'restricted' && member.can_send_messages))) {
      // Di grup (bukan channel) anggota biasa boleh mengirim pesan; channel tetap wajib admin.
      const chat = await client.getChat(chatRef);
      admin = chat.type === 'group' || chat.type === 'supergroup';
    }
    if (!admin) throw new Error(`Bot belum jadi admin di ${chatRef} dengan izin yang dibutuhkan (${permission}).`);
  }

  app.delete('/v1/telegram', async (request, reply) => {
    if (!gate(request, reply)) return;
    const companyId = request.agneeSession.companyId;
    const bot = await store().getBot(companyId);
    if (!bot) return { ok: true, removed: false };
    if (bot.webhookEnabled) await clientFor(bot).deleteWebhook().catch(() => {});
    const removed = await store().deleteBot(companyId);
    await catatAudit(request, 'integration.disconnected', { entityType: 'integration', entityId: 'telegram', metadata: { integration: 'telegram' } });
    return { ok: true, removed };
  });

  // ── Antrean konten ──
  app.get('/v1/telegram/queue', async (request, reply) => {
    if (!gate(request, reply)) return;
    return { items: await store().listQueue(request.agneeSession.companyId, { status: request.query.status || null }) };
  });

  app.post('/v1/telegram/queue', {
    schema: {
      body: {
        type: 'object', required: ['items'], additionalProperties: false,
        properties: {
          items: {
            type: 'array', minItems: 1, maxItems: 200,
            items: {
              type: 'object', required: ['kind', 'body'], additionalProperties: false,
              properties: { kind: { type: 'string' }, body: { type: 'string', maxLength: 4000 }, linkUrl: { type: ['string', 'null'], maxLength: 500 }, photoUrl: { type: ['string', 'null'], maxLength: 500 } },
            },
          },
        },
      },
    },
  }, async (request, reply) => {
    if (!gate(request, reply)) return;
    const companyId = request.agneeSession.companyId;
    const errors = request.body.items.map((item, index) => ({ index, code: posting.queueItemProblem(item), error: posting.validateQueueItem(item) })).filter((e) => e.error);
    if (errors.length) return reply.code(422).send({ error: 'Ada item yang tidak valid.', code: 'queue_item', details: errors });
    const ids = [];
    for (const item of request.body.items) ids.push(await store().addItem(companyId, item));
    return reply.code(201).send({ ok: true, added: ids.length });
  });

  app.delete('/v1/telegram/queue/:id', async (request, reply) => {
    if (!gate(request, reply)) return;
    if (!/^[0-9a-f-]{36}$/i.test(request.params.id)) return reply.code(404).send({ error: 'Tidak ditemukan.', code: 'not_found' });
    const removed = await store().deleteItem(request.agneeSession.companyId, request.params.id);
    return removed ? { ok: true } : reply.code(404).send({ error: 'Item tidak ditemukan atau sedang diposting.', code: 'item_busy' });
  });

  // ── Penyapu posting terjadwal ──
  const posts = registerTelegramPosts(app, { gate, store, clientFor, publicErrorMessage, catatAudit, log: app.log, pool: () => database.pool });

  function startPostingLoop() {
    const timer = setInterval(() => {
      getChannel().postingTick().catch((error) => app.log.warn({ err: error?.message }, 'Posting Telegram terjadwal gagal'));
      posts.scheduler().tick().catch((error) => app.log.warn({ err: error?.message }, 'Posting Telegram berjadwal gagal'));
    }, TICK_MS);
    timer.unref?.();
  }

  return { getChannel, startPostingLoop, store, scheduler: posts.scheduler };
}

module.exports = { registerTelegram };
