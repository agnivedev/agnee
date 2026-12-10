'use strict';

/*
 * Rute posting Telegram terjadwal (hanya supervisor): antrean per hari, setujui/batal/ubah, templat yang
 * disetujui sekali, dan gambar posting. Dipasang dari telegram-routes.js (memakai gerbang dan store yang sama).
 */

const { createPostStore } = require('./telegram-post-store.js');
const { createScheduler, rulesOf } = require('./telegram-scheduler.js');
const schedule = require('./telegram-schedule.js');
const html = require('./telegram-html.js');
const guideImages = require('./guide-images.js');

const UUID = /^[0-9a-f-]{36}$/i;
const KEY = /^[a-z0-9_]{2,40}$/;

const mediaSchema = {
  type: 'array', maxItems: schedule.MAX_ALBUM,
  items: {
    type: 'object', additionalProperties: false,
    properties: { mediaId: { type: 'string', pattern: '^[0-9a-fA-F-]{36}$' }, url: { type: 'string', maxLength: 500 } },
  },
};

const postSchema = {
  type: 'object', additionalProperties: false, required: ['scheduledAt'],
  properties: {
    kind: { type: 'string', enum: schedule.SCHEDULED_KINDS },
    title: { type: ['string', 'null'], maxLength: 120 },
    body: { type: 'string', maxLength: 6000 },
    templateKey: { type: 'string', pattern: KEY.source },
    vars: { type: 'object', maxProperties: 40 },
    parseMode: { type: ['string', 'null'], enum: ['html', null] },
    media: mediaSchema,
    scheduledAt: { type: 'string', format: 'date-time' },
    expiresAt: { type: ['string', 'null'], format: 'date-time' },
  },
};

function registerTelegramPosts(app, { gate, store, clientFor, catatAudit, log, pool }) {
  let postStoreCache = null;
  const postStore = () => (postStoreCache ||= createPostStore(pool()));
  let schedulerCache = null;
  const scheduler = () => (schedulerCache ||= createScheduler({ store: store(), postStore: postStore(), clientFor, log }));

  const userOf = (request) => request.agneeSession.userId || null;
  const withProblems = (bot) => (item) => ({ ...item, problems: schedule.contentProblems(item, rulesOf(bot)), preview: html.previewHtml(item.body, item.parseMode) });

  /** Bot company ini, atau balasan 409. Aturan isi (kata terlarang, kalimat risiko) ada di setelan bot. */
  async function botOr409(request, reply) {
    const bot = await store().getBot(request.agneeSession.companyId);
    if (!bot) reply.code(409).send({ error: 'Hubungkan bot Telegram dulu.', code: 'not_connected' });
    return bot;
  }

  // ── Antrean berjadwal ──
  app.get('/v1/telegram/posts', async (request, reply) => {
    if (!gate(request, reply)) return;
    const bot = await botOr409(request, reply); if (!bot) return;
    const range = request.query.date ? schedule.dayRange(request.query.date, bot.postTimezone) : null;
    if (request.query.date && !range) return reply.code(422).send({ error: 'Tanggal harus YYYY-MM-DD.', code: 'date' });
    const items = await postStore().listPosts(bot.companyId, range || {});
    return { timezone: bot.postTimezone, postMode: bot.postMode, items: items.map(withProblems(bot)) };
  });

  app.post('/v1/telegram/posts', {
    bodyLimit: 2 * 1024 * 1024,
    schema: { body: { type: 'object', additionalProperties: false, required: ['posts'], properties: { posts: { type: 'array', minItems: 1, maxItems: 100, items: postSchema } } } },
  }, async (request, reply) => {
    if (!gate(request, reply)) return;
    const bot = await botOr409(request, reply); if (!bot) return;
    const companyId = bot.companyId;
    const prepared = [];
    const errors = [];
    for (const [index, input] of request.body.posts.entries()) {
      let template = null;
      let { kind, body } = input;
      if (input.templateKey) {
        template = await postStore().getTemplate(companyId, input.templateKey);
        if (!template) { errors.push({ index, code: 'template_missing' }); continue; }
        if (body !== undefined) { errors.push({ index, code: 'template_and_body' }); continue; }
        if (kind && kind !== template.kind) { errors.push({ index, code: 'template_kind' }); continue; }
        kind = template.kind;
        body = html.renderTemplate(template.body, input.vars || {});
      }
      if (!kind || !body) { errors.push({ index, code: 'body_required' }); continue; }
      const media = input.media || [];
      if (media.some((m) => !m.mediaId === !m.url)) { errors.push({ index, code: 'media_ref' }); continue; }
      if (!(await postStore().mediaExists(companyId, media.filter((m) => m.mediaId).map((m) => m.mediaId)))) { errors.push({ index, code: 'media_missing' }); continue; }
      const post = {
        kind, body, title: input.title || template?.title || null, parseMode: input.parseMode === null ? null : 'html', media,
        scheduledAt: new Date(input.scheduledAt), expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
        templateKey: template?.key || null, createdBy: userOf(request), messageCount: schedule.messageCount({ media }),
      };
      const decision = schedule.initialStatus(post, { template, rules: rulesOf(bot) });
      // HTML rusak tidak bisa diperbaiki dengan persetujuan; tolak di depan supaya tidak menumpuk draft mati.
      const broken = decision.problems.find((p) => p.code.startsWith('html_') || p.code === 'kind' || p.code === 'album_size' || p.code === 'media_https');
      if (broken) { errors.push({ index, code: broken.code, detail: broken.detail }); continue; }
      prepared.push({ ...post, status: decision.status, approvalSource: decision.approvalSource });
    }
    if (errors.length) return reply.code(422).send({ error: 'Ada posting yang tidak valid.', code: 'post_invalid', details: errors });
    const created = [];
    for (const post of prepared) created.push(await postStore().addPost(companyId, post));
    return reply.code(201).send({ ok: true, items: created.map(withProblems(bot)) });
  });

  app.patch('/v1/telegram/posts/:id', {
    bodyLimit: 1024 * 1024,
    schema: {
      body: {
        type: 'object', additionalProperties: false, minProperties: 1,
        properties: { title: postSchema.properties.title, body: { type: 'string', minLength: 1, maxLength: 6000 }, media: mediaSchema, scheduledAt: postSchema.properties.scheduledAt, expiresAt: postSchema.properties.expiresAt },
      },
    },
  }, async (request, reply) => {
    if (!gate(request, reply)) return;
    if (!UUID.test(request.params.id)) return reply.code(404).send({ error: 'Tidak ditemukan.', code: 'not_found' });
    const bot = await botOr409(request, reply); if (!bot) return;
    const current = await postStore().getPost(bot.companyId, request.params.id);
    if (!current) return reply.code(404).send({ error: 'Tidak ditemukan.', code: 'not_found' });
    const changes = { ...request.body };
    if (changes.scheduledAt) changes.scheduledAt = new Date(changes.scheduledAt);
    if (changes.expiresAt) changes.expiresAt = new Date(changes.expiresAt);
    if (changes.media && !(await postStore().mediaExists(bot.companyId, changes.media.filter((m) => m.mediaId).map((m) => m.mediaId)))) {
      return reply.code(422).send({ error: 'Gambar tidak ditemukan.', code: 'media_missing' });
    }
    if (changes.body !== undefined && current.parseMode === 'html') {
      const bad = html.checkHtml(changes.body);
      if (bad) return reply.code(422).send({ error: 'HTML Telegram tidak valid.', code: `html_${bad.code}`, detail: bad.detail });
    }
    const saved = await postStore().editPost(bot.companyId, request.params.id, changes);
    if (!saved) return reply.code(409).send({ error: 'Posting ini sudah dikirim atau dibatalkan.', code: 'post_locked' });
    return { item: withProblems(bot)(saved) };
  });

  app.post('/v1/telegram/posts/:id/approve', async (request, reply) => {
    if (!gate(request, reply)) return;
    if (!UUID.test(request.params.id)) return reply.code(404).send({ error: 'Tidak ditemukan.', code: 'not_found' });
    const bot = await botOr409(request, reply); if (!bot) return;
    const current = await postStore().getPost(bot.companyId, request.params.id);
    if (!current) return reply.code(404).send({ error: 'Tidak ditemukan.', code: 'not_found' });
    const blocker = schedule.approvalBlocker(current, rulesOf(bot));
    if (blocker) {
      return reply.code(422).send({ error: 'Posting belum bisa disetujui.', code: `approve_${blocker}`, problems: schedule.contentProblems(current, rulesOf(bot)) });
    }
    const userId = userOf(request);
    if (!userId) return reply.code(403).send({ error: 'Persetujuan butuh akun orang, bukan kunci API.', code: 'approve_user' });
    const saved = await postStore().approvePost(bot.companyId, current.id, userId);
    if (!saved) return reply.code(409).send({ error: 'Status posting sudah berubah.', code: 'post_locked' });
    await catatAudit(request, 'telegram.post_approved', { entityType: 'telegram_post', entityId: saved.id, metadata: { kind: saved.kind, scheduledAt: saved.scheduledAt } });
    return { item: withProblems(bot)(saved) };
  });

  app.post('/v1/telegram/posts/:id/cancel', async (request, reply) => {
    if (!gate(request, reply)) return;
    if (!UUID.test(request.params.id)) return reply.code(404).send({ error: 'Tidak ditemukan.', code: 'not_found' });
    const bot = await botOr409(request, reply); if (!bot) return;
    const saved = await postStore().cancelPost(bot.companyId, request.params.id);
    if (!saved) return reply.code(409).send({ error: 'Posting ini sudah dikirim atau dibatalkan.', code: 'post_locked' });
    return { item: withProblems(bot)(saved) };
  });

  // ── Templat ──
  const templateView = (bot) => (t) => ({ ...t, approved: schedule.isTemplateApproved(t), approvedHash: undefined, problems: schedule.contentProblems({ ...t, parseMode: 'html' }, rulesOf(bot)).filter((p) => p.code !== 'placeholder' && !p.code.startsWith('setup_')) });

  app.get('/v1/telegram/templates', async (request, reply) => {
    if (!gate(request, reply)) return;
    const bot = await botOr409(request, reply); if (!bot) return;
    return { templates: (await postStore().listTemplates(bot.companyId)).map(templateView(bot)) };
  });

  app.put('/v1/telegram/templates/:key', {
    schema: { body: { type: 'object', additionalProperties: false, required: ['kind', 'body'], properties: { kind: { type: 'string', enum: schedule.SCHEDULED_KINDS }, title: { type: 'string', maxLength: 120 }, body: { type: 'string', minLength: 5, maxLength: 6000 } } } },
  }, async (request, reply) => {
    if (!gate(request, reply)) return;
    if (!KEY.test(request.params.key)) return reply.code(422).send({ error: 'Kunci templat: huruf kecil, angka, garis bawah.', code: 'template_key' });
    const bot = await botOr409(request, reply); if (!bot) return;
    const bad = html.checkHtml(request.body.body);
    if (bad) return reply.code(422).send({ error: 'HTML Telegram tidak valid.', code: `html_${bad.code}`, detail: bad.detail });
    const saved = await postStore().upsertTemplate(bot.companyId, request.params.key, request.body);
    return { template: templateView(bot)(saved) };
  });

  app.post('/v1/telegram/templates/:key/approve', async (request, reply) => {
    if (!gate(request, reply)) return;
    const bot = await botOr409(request, reply); if (!bot) return;
    const template = await postStore().getTemplate(bot.companyId, String(request.params.key));
    if (!template) return reply.code(404).send({ error: 'Templat tidak ditemukan.', code: 'not_found' });
    // Templat setup boleh disimpan sebagai kerangka, tapi persetujuannya tidak pernah membuat setup jalan sendiri.
    if (template.kind === 'setup') return reply.code(422).send({ error: 'Setup trading selalu disetujui per posting.', code: 'template_setup' });
    const problems = templateView(bot)(template).problems;
    if (problems.length) return reply.code(422).send({ error: 'Templat belum lolos pemeriksaan isi.', code: 'template_content', problems });
    const userId = userOf(request);
    if (!userId) return reply.code(403).send({ error: 'Persetujuan butuh akun orang, bukan kunci API.', code: 'approve_user' });
    const saved = await postStore().approveTemplate(bot.companyId, template.key, userId, schedule.templateHash(template));
    await catatAudit(request, 'telegram.template_approved', { entityType: 'telegram_template', entityId: template.key, metadata: { kind: template.kind } });
    return { template: templateView(bot)(saved) };
  });

  app.post('/v1/telegram/templates/:key/revoke', async (request, reply) => {
    if (!gate(request, reply)) return;
    const bot = await botOr409(request, reply); if (!bot) return;
    const saved = await postStore().revokeTemplate(bot.companyId, String(request.params.key));
    if (!saved) return reply.code(404).send({ error: 'Templat tidak ditemukan.', code: 'not_found' });
    return { template: templateView(bot)(saved) };
  });

  // ── Gambar posting ──
  app.post('/v1/telegram/media', {
    bodyLimit: 6 * 1024 * 1024,
    schema: { body: { type: 'object', additionalProperties: false, required: ['mimeType', 'data'], properties: { title: { type: 'string', maxLength: 120 }, mimeType: { type: 'string', maxLength: 60 }, data: { type: 'string', maxLength: 4_300_000 } } } },
  }, async (request, reply) => {
    if (!gate(request, reply)) return;
    const bot = await botOr409(request, reply); if (!bot) return;
    const checked = guideImages.validateUpload({ mimeType: request.body.mimeType, dataBase64: request.body.data });
    if (!checked.ok) return reply.code(422).send({ error: checked.error, code: 'media_invalid' });
    const media = await postStore().addMedia(bot.companyId, { title: guideImages.clean(request.body.title, 120), mimeType: checked.mimeType, buffer: checked.data });
    return reply.code(201).send({ media });
  });

  app.get('/v1/telegram/media', async (request, reply) => {
    if (!gate(request, reply)) return;
    return { media: await postStore().listMedia(request.agneeSession.companyId) };
  });

  app.get('/v1/telegram/media/:id/file', async (request, reply) => {
    if (!gate(request, reply)) return;
    if (!UUID.test(request.params.id)) return reply.code(404).send({ error: 'Tidak ditemukan.', code: 'not_found' });
    const file = await postStore().getMediaFile(request.agneeSession.companyId, request.params.id);
    if (!file) return reply.code(404).send({ error: 'Tidak ditemukan.', code: 'not_found' });
    return reply.header('content-type', file.mimeType).header('cache-control', 'private, max-age=86400').send(file.data);
  });

  return { scheduler, postStore };
}

module.exports = { registerTelegramPosts };
