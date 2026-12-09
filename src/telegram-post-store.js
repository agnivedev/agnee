'use strict';

/*
 * Penyimpanan posting Telegram terjadwal (migrasi 127): item berjadwal, templat yang disetujui sekali, gambar.
 * Semua pertanyaan berkunci company_id. Item terjadwal = baris telegram_content_queue dengan scheduled_at terisi.
 */

const crypto = require('node:crypto');

const POST_COLUMNS = `id, kind, title, body, parse_mode AS "parseMode", media, status, attempts, last_error AS "lastError",
  scheduled_at AS "scheduledAt", expires_at AS "expiresAt", template_key AS "templateKey",
  approval_source AS "approvalSource", approved_by AS "approvedBy", approved_at AS "approvedAt",
  next_attempt_at AS "nextAttemptAt", message_count AS "messageCount", dry_run AS "dryRun",
  tg_message_id AS "tgMessageId", posted_at AS "postedAt", created_at AS "createdAt"`;

const TEMPLATE_COLUMNS = `key, kind, title, body, approved_hash AS "approvedHash", approved_by AS "approvedBy",
  approved_at AS "approvedAt", updated_at AS "updatedAt"`;

function createPostStore(pool) {
  return {
    // ── Item terjadwal ──
    async addPost(companyId, post) {
      const r = await pool.query(`
        INSERT INTO telegram_content_queue (company_id, kind, title, body, parse_mode, media, scheduled_at, expires_at,
          template_key, status, approval_source, approved_at, created_by, message_count)
        VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10, $11, CASE WHEN $11::text IS NULL THEN NULL ELSE NOW() END, $12, $13)
        RETURNING ${POST_COLUMNS}`,
      [companyId, post.kind, post.title || null, post.body, post.parseMode || null, JSON.stringify(post.media || []),
        post.scheduledAt, post.expiresAt || null, post.templateKey || null, post.status, post.approvalSource || null,
        post.createdBy || null, post.messageCount || 1]);
      return r.rows[0];
    },
    async getPost(companyId, id) {
      const r = await pool.query(`SELECT ${POST_COLUMNS} FROM telegram_content_queue WHERE company_id = $1 AND id = $2 AND scheduled_at IS NOT NULL`, [companyId, id]);
      return r.rows[0] || null;
    },
    async listPosts(companyId, { from = null, to = null, limit = 200 } = {}) {
      const r = await pool.query(`SELECT ${POST_COLUMNS} FROM telegram_content_queue
        WHERE company_id = $1 AND scheduled_at IS NOT NULL
          AND ($2::timestamptz IS NULL OR scheduled_at >= $2) AND ($3::timestamptz IS NULL OR scheduled_at < $3)
        ORDER BY scheduled_at ASC, created_at ASC LIMIT $4`, [companyId, from, to, limit]);
      return r.rows;
    },
    /** Ubah isi/jadwal. Item kembali jadi draft (persetujuan lama gugur). Tidak untuk item yang sedang/sudah dikirim. */
    async editPost(companyId, id, changes) {
      const sets = []; const values = [companyId, id];
      const add = (col, val, cast = '') => { values.push(val); sets.push(`${col} = $${values.length}${cast}`); };
      if (changes.body !== undefined) add('body', changes.body);
      if (changes.title !== undefined) add('title', changes.title);
      if (changes.scheduledAt !== undefined) add('scheduled_at', changes.scheduledAt);
      if (changes.expiresAt !== undefined) add('expires_at', changes.expiresAt);
      if (changes.media !== undefined) { add('media', JSON.stringify(changes.media), '::jsonb'); add('message_count', Math.max(1, changes.media.length)); }
      if (!sets.length) return null;
      const r = await pool.query(`UPDATE telegram_content_queue SET ${sets.join(', ')}, status = 'draft', approval_source = NULL,
          approved_by = NULL, approved_at = NULL, attempts = 0, next_attempt_at = NULL, last_error = NULL, updated_at = NOW()
        WHERE company_id = $1 AND id = $2 AND scheduled_at IS NOT NULL AND status IN ('draft', 'queued', 'failed', 'expired')
        RETURNING ${POST_COLUMNS}`, values);
      return r.rows[0] || null;
    },
    /** Persetujuan orang. Kondisi status diulang di WHERE supaya dua klik bersamaan tidak saling timpa. */
    async approvePost(companyId, id, userId) {
      const r = await pool.query(`UPDATE telegram_content_queue SET status = 'queued', approval_source = 'manual', approved_by = $3,
          approved_at = NOW(), attempts = 0, next_attempt_at = NULL, last_error = NULL, updated_at = NOW()
        WHERE company_id = $1 AND id = $2 AND scheduled_at IS NOT NULL AND status IN ('draft', 'failed', 'expired')
        RETURNING ${POST_COLUMNS}`, [companyId, id, userId]);
      return r.rows[0] || null;
    },
    async cancelPost(companyId, id) {
      const r = await pool.query(`UPDATE telegram_content_queue SET status = 'cancelled', updated_at = NOW()
        WHERE company_id = $1 AND id = $2 AND scheduled_at IS NOT NULL AND status IN ('draft', 'queued', 'failed', 'expired')
        RETURNING ${POST_COLUMNS}`, [companyId, id]);
      return r.rows[0] || null;
    },
    /** Item antre yang lewat batas waktu -> expired (tidak dikirim). */
    async expireOverdue(companyId, now = new Date()) {
      const r = await pool.query(`UPDATE telegram_content_queue SET status = 'expired', last_error = 'Lewat batas waktu kirim', updated_at = NOW()
        WHERE company_id = $1 AND scheduled_at IS NOT NULL AND status IN ('queued', 'draft')
          AND COALESCE(expires_at, scheduled_at + CASE kind WHEN 'setup' THEN INTERVAL '2 hours' WHEN 'recap' THEN INTERVAL '3 hours' ELSE INTERVAL '6 hours' END) <= $2
        RETURNING id`, [companyId, now]);
      return r.rowCount;
    },
    async listDue(companyId, now = new Date(), limit = 20) {
      const r = await pool.query(`SELECT ${POST_COLUMNS} FROM telegram_content_queue
        WHERE company_id = $1 AND scheduled_at IS NOT NULL AND status = 'queued' AND scheduled_at <= $2
          AND (next_attempt_at IS NULL OR next_attempt_at <= $2)
        ORDER BY scheduled_at ASC, created_at ASC LIMIT $3`, [companyId, now, limit]);
      return r.rows;
    },
    /** Pegang satu item untuk dikirim. Setup tanpa persetujuan orang tidak bisa dipegang (juga dijaga CHECK). */
    async takePost(companyId, id) {
      const r = await pool.query(`UPDATE telegram_content_queue SET status = 'posting', attempts = attempts + 1, taken_at = NOW(), updated_at = NOW()
        WHERE company_id = $1 AND id = $2 AND status = 'queued' AND scheduled_at IS NOT NULL
          AND (kind <> 'setup' OR (approval_source = 'manual' AND approved_by IS NOT NULL))
        RETURNING ${POST_COLUMNS}`, [companyId, id]);
      return r.rows[0] || null;
    },
    async markPostSent(companyId, id, { messageId = null, dryRun = false }) {
      await pool.query(`UPDATE telegram_content_queue SET status = 'posted', posted_at = NOW(), tg_message_id = $3, dry_run = $4,
          last_error = NULL, next_attempt_at = NULL, updated_at = NOW() WHERE company_id = $1 AND id = $2`, [companyId, id, messageId, dryRun]);
    },
    async markPostFailed(companyId, id, { status, nextAttemptAt, message }) {
      await pool.query(`UPDATE telegram_content_queue SET status = $3, next_attempt_at = $4, last_error = $5, updated_at = NOW()
        WHERE company_id = $1 AND id = $2`, [companyId, id, status, nextAttemptAt, String(message || '').slice(0, 300)]);
    },
    /** Pesan yang keluar 60 detik terakhir (live saja), untuk batas laju per grup. */
    async messagesLastMinute(companyId, now = new Date()) {
      const r = await pool.query(`SELECT COALESCE(SUM(message_count), 0)::int AS n FROM telegram_content_queue
        WHERE company_id = $1 AND status = 'posted' AND NOT dry_run AND posted_at > $2::timestamptz - INTERVAL '60 seconds'`, [companyId, now]);
      return r.rows[0].n;
    },

    // ── Templat ──
    async listTemplates(companyId) {
      const r = await pool.query(`SELECT ${TEMPLATE_COLUMNS} FROM telegram_post_templates WHERE company_id = $1 ORDER BY key`, [companyId]);
      return r.rows;
    },
    async getTemplate(companyId, key) {
      const r = await pool.query(`SELECT ${TEMPLATE_COLUMNS} FROM telegram_post_templates WHERE company_id = $1 AND key = $2`, [companyId, key]);
      return r.rows[0] || null;
    },
    /** Simpan templat. Persetujuan tetap tersimpan, tapi hanya berlaku bila sidiknya sama dengan isi sekarang. */
    async upsertTemplate(companyId, key, { kind, title = '', body }) {
      const r = await pool.query(`INSERT INTO telegram_post_templates (company_id, key, kind, title, body) VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (company_id, key) DO UPDATE SET kind = EXCLUDED.kind, title = EXCLUDED.title, body = EXCLUDED.body, updated_at = NOW()
        RETURNING ${TEMPLATE_COLUMNS}`, [companyId, key, kind, title, body]);
      return r.rows[0];
    },
    async approveTemplate(companyId, key, userId, hash) {
      const r = await pool.query(`UPDATE telegram_post_templates SET approved_hash = $4, approved_by = $3, approved_at = NOW(), updated_at = NOW()
        WHERE company_id = $1 AND key = $2 RETURNING ${TEMPLATE_COLUMNS}`, [companyId, key, userId, hash]);
      return r.rows[0] || null;
    },
    async revokeTemplate(companyId, key) {
      const r = await pool.query(`UPDATE telegram_post_templates SET approved_hash = NULL, approved_by = NULL, approved_at = NULL, updated_at = NOW()
        WHERE company_id = $1 AND key = $2 RETURNING ${TEMPLATE_COLUMNS}`, [companyId, key]);
      return r.rows[0] || null;
    },

    // ── Gambar ──
    /** Simpan gambar; gambar yang sama persis (sha256) tidak disimpan dua kali. */
    async addMedia(companyId, { title = '', mimeType, buffer }) {
      const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
      const r = await pool.query(`INSERT INTO telegram_media (company_id, title, mime_type, size_bytes, sha256, data)
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (company_id, sha256) DO UPDATE SET title = EXCLUDED.title
        RETURNING id, title, mime_type AS "mimeType", size_bytes AS "sizeBytes"`, [companyId, title, mimeType, buffer.length, sha256, buffer]);
      return r.rows[0];
    },
    async listMedia(companyId) {
      const r = await pool.query(`SELECT id, title, mime_type AS "mimeType", size_bytes AS "sizeBytes", created_at AS "createdAt"
        FROM telegram_media WHERE company_id = $1 ORDER BY created_at DESC LIMIT 500`, [companyId]);
      return r.rows;
    },
    async getMediaFile(companyId, id) {
      const r = await pool.query(`SELECT id, title, mime_type AS "mimeType", data, tg_file_id AS "tgFileId", tg_bot_id::text AS "tgBotId"
        FROM telegram_media WHERE company_id = $1 AND id = $2`, [companyId, id]);
      return r.rows[0] || null;
    },
    async mediaExists(companyId, ids) {
      if (!ids.length) return true;
      const r = await pool.query('SELECT COUNT(*)::int AS n FROM telegram_media WHERE company_id = $1 AND id = ANY($2::uuid[])', [companyId, ids]);
      return r.rows[0].n === new Set(ids).size;
    },
    /** file_id Telegram berlaku per bot; dicatat supaya gambar tidak diunggah ulang tiap posting. */
    async rememberFileId(companyId, id, botId, fileId) {
      await pool.query('UPDATE telegram_media SET tg_file_id = $4, tg_bot_id = $3 WHERE company_id = $1 AND id = $2', [companyId, id, botId, fileId]);
    },
  };
}

module.exports = { createPostStore };
