'use strict';

/*
 * Penyimpanan kanal Telegram (migrasi 126). Semua pertanyaan berkunci company_id;
 * satu-satunya pencarian lintas company adalah lewat kunci webhook acak (jalur masuk publik).
 */

const crypto = require('node:crypto');

const MAX_INVITES_PER_BUYER = 3;
const MAX_EMAILS_PER_TG_USER = 3;

const BOT_COLUMNS = `
  id, company_id AS "companyId", pgp_sym_decrypt(bot_token_enc, $KEY) AS "token", bot_id AS "botId",
  bot_username AS "botUsername", webhook_key AS "webhookKey", webhook_secret AS "webhookSecret",
  mayar_webhook_key AS "mayarWebhookKey", enabled, dm_enabled AS "dmEnabled", group_enabled AS "groupEnabled",
  vip_channel_id AS "vipChannelId", vip_invite_ttl_hours AS "vipInviteTtlHours",
  mayar_product_match AS "mayarProductMatch", post_enabled AS "postEnabled", post_channel_id AS "postChannelId",
  post_hours AS "postHours", post_timezone AS "postTimezone",
  mix_tips AS "mixTips", mix_ebook AS "mixEbook", mix_affiliate AS "mixAffiliate",
  greeting, last_post_slot AS "lastPostSlot", status, last_error AS "lastError", post_mode AS "postMode",
  post_rate_per_minute AS "postRatePerMinute", post_banned_terms AS "postBannedTerms", setup_disclaimer AS "setupDisclaimer",
  webhook_enabled AS "webhookEnabled"`;

const randomKey = (bytes = 24) => crypto.randomBytes(bytes).toString('hex');

const MAX_CHATS = 50;

function createStore(pool, encryptionKey) {
  const botSql = (where) => `SELECT ${BOT_COLUMNS.replace('$KEY', '$1')} FROM telegram_bots WHERE ${where}`;
  return {
    async getBot(companyId) {
      const r = await pool.query(`${botSql('company_id = $2')} LIMIT 1`, [encryptionKey, companyId]);
      return r.rows[0] || null;
    },
    async getBotByWebhookKey(key) {
      const r = await pool.query(`${botSql('webhook_key = $2')} LIMIT 1`, [encryptionKey, String(key || '')]);
      return r.rows[0] || null;
    },
    async getBotByMayarKey(key) {
      const r = await pool.query(`${botSql('mayar_webhook_key = $2')} LIMIT 1`, [encryptionKey, String(key || '')]);
      return r.rows[0] || null;
    },
    async listPostingBots() {
      const r = await pool.query(`${botSql('enabled AND post_enabled AND post_channel_id IS NOT NULL')}`, [encryptionKey]);
      return r.rows;
    },
    /** Sambung bot (token baru atau sama). Kunci webhook dibuat sekali dan tetap pada sambung ulang. */
    async upsertBot(companyId, { token, botId, botUsername }) {
      const r = await pool.query(`
        INSERT INTO telegram_bots (company_id, bot_token_enc, bot_id, bot_username, webhook_key, webhook_secret, mayar_webhook_key)
        VALUES ($1, pgp_sym_encrypt($2, $3), $4, $5, $6, $7, $8)
        ON CONFLICT (company_id) DO UPDATE SET
          bot_token_enc = EXCLUDED.bot_token_enc, bot_id = EXCLUDED.bot_id, bot_username = EXCLUDED.bot_username,
          status = 'connected', last_error = NULL, updated_at = NOW()
        RETURNING id`, [companyId, token, encryptionKey, botId, botUsername, randomKey(), randomKey(), randomKey()]);
      return r.rows[0];
    },
    async updateSettings(companyId, s) {
      const sets = []; const values = [companyId]; const add = (col, val) => { values.push(val); sets.push(`${col} = $${values.length}`); };
      const map = {
        enabled: 'enabled', dmEnabled: 'dm_enabled', groupEnabled: 'group_enabled', vipChannelId: 'vip_channel_id',
        vipInviteTtlHours: 'vip_invite_ttl_hours', mayarProductMatch: 'mayar_product_match', postEnabled: 'post_enabled',
        postChannelId: 'post_channel_id', postHours: 'post_hours', postTimezone: 'post_timezone', greeting: 'greeting',
        mixTips: 'mix_tips', mixEbook: 'mix_ebook', mixAffiliate: 'mix_affiliate', postMode: 'post_mode',
        postRatePerMinute: 'post_rate_per_minute', postBannedTerms: 'post_banned_terms', setupDisclaimer: 'setup_disclaimer',
        webhookEnabled: 'webhook_enabled',
      };
      for (const [key, col] of Object.entries(map)) if (s[key] !== undefined) add(col, s[key]);
      if (!sets.length) return false;
      const r = await pool.query(`UPDATE telegram_bots SET ${sets.join(', ')}, updated_at = NOW() WHERE company_id = $1`, values);
      return r.rowCount > 0;
    },
    async setStatus(companyId, status, lastError = null) {
      await pool.query('UPDATE telegram_bots SET status = $2, last_error = $3, updated_at = NOW() WHERE company_id = $1', [companyId, status, lastError]);
    },
    async deleteBot(companyId) {
      const r = await pool.query('DELETE FROM telegram_bots WHERE company_id = $1', [companyId]);
      return r.rowCount > 0;
    },

    // ── Pembeli ────────────────────────────────────────────────────────────
    /** true bila baris baru (transaksi sama tidak dicatat dua kali). */
    async recordBuyer(companyId, { email, name = null, product = null, txId = null }) {
      const r = await pool.query(`
        INSERT INTO telegram_buyers (company_id, email, name, product, mayar_tx_id)
        VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`, [companyId, email, name, product, txId]);
      return r.rowCount > 0;
    },
    async findBuyer(companyId, email) {
      const r = await pool.query(`SELECT email, claimed_by_tg_user_id::text AS "claimedBy", invite_count AS "inviteCount"
        FROM telegram_buyers WHERE company_id = $1 AND email = $2`, [companyId, email]);
      return r.rows[0] || null;
    },
    /**
     * Klaim atomik. Hasil: claimed | again (akun yang sama minta link lagi, dibatasi) | taken | not_found | limit.
     * Satu UPDATE bersyarat, jadi dua akun yang berebut email yang sama tidak bisa sama-sama menang.
     */
    async claimBuyer(companyId, email, tgUserId, chatId) {
      const buyer = await this.findBuyer(companyId, email);
      if (!buyer) return { status: 'not_found' };
      if (buyer.claimedBy && buyer.claimedBy !== String(tgUserId)) return { status: 'taken' };
      if (!buyer.claimedBy) {
        const mine = await pool.query(`SELECT COUNT(*)::int AS n FROM telegram_buyers
          WHERE company_id = $1 AND claimed_by_tg_user_id = $2`, [companyId, tgUserId]);
        if (mine.rows[0].n >= MAX_EMAILS_PER_TG_USER) return { status: 'limit' };
      }
      const r = await pool.query(`
        UPDATE telegram_buyers SET claimed_by_tg_user_id = $3, claimed_chat_id = $4,
               claimed_at = COALESCE(claimed_at, NOW()), invite_count = invite_count + 1, last_invite_at = NOW()
         WHERE company_id = $1 AND email = $2
           AND (claimed_by_tg_user_id IS NULL OR claimed_by_tg_user_id = $3)
           AND invite_count < $5
        RETURNING invite_count AS "inviteCount"`, [companyId, email, tgUserId, chatId, MAX_INVITES_PER_BUYER]);
      if (!r.rowCount) {
        const again = await this.findBuyer(companyId, email);
        if (again?.claimedBy && again.claimedBy !== String(tgUserId)) return { status: 'taken' };
        return { status: 'limit' };
      }
      return { status: buyer.claimedBy ? 'again' : 'claimed', inviteCount: r.rows[0].inviteCount };
    },
    /** Link gagal dibuat: kembalikan klaim supaya pembeli tidak kehilangan jatahnya. */
    async releaseClaim(companyId, email, tgUserId, { wasFirst }) {
      await pool.query(`
        UPDATE telegram_buyers SET invite_count = GREATEST(invite_count - 1, 0),
               claimed_by_tg_user_id = CASE WHEN $4 THEN NULL ELSE claimed_by_tg_user_id END,
               claimed_chat_id = CASE WHEN $4 THEN NULL ELSE claimed_chat_id END,
               claimed_at = CASE WHEN $4 THEN NULL ELSE claimed_at END
         WHERE company_id = $1 AND email = $2 AND claimed_by_tg_user_id = $3`, [companyId, email, tgUserId, Boolean(wasFirst)]);
    },

    // ── Antrean konten ─────────────────────────────────────────────────────
    async addItem(companyId, { kind, body, linkUrl = null, photoUrl = null }) {
      const r = await pool.query(`INSERT INTO telegram_content_queue (company_id, kind, body, link_url, photo_url)
        VALUES ($1, $2, $3, $4, $5) RETURNING id`, [companyId, kind, body, linkUrl, photoUrl]);
      return r.rows[0].id;
    },
    async listQueue(companyId, { status = null, limit = 100 } = {}) {
      const r = await pool.query(`SELECT id, kind, body, link_url AS "linkUrl", photo_url AS "photoUrl", status, attempts,
          last_error AS "lastError", posted_at AS "postedAt", created_at AS "createdAt"
        FROM telegram_content_queue WHERE company_id = $1 AND scheduled_at IS NULL AND ($2::text IS NULL OR status = $2)
        ORDER BY created_at DESC LIMIT $3`, [companyId, status, limit]);
      return r.rows;
    },
    async deleteItem(companyId, id) {
      const r = await pool.query(`DELETE FROM telegram_content_queue WHERE company_id = $1 AND id = $2 AND status <> 'posting' AND scheduled_at IS NULL`, [companyId, id]);
      return r.rowCount > 0;
    },
    async rememberChat(companyId, botId, chat) {
      await pool.query(`INSERT INTO telegram_chats (company_id, bot_id, chat_id, chat_type, title, username, can_post, can_invite)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        ON CONFLICT (company_id, bot_id, chat_id) DO UPDATE SET chat_type = EXCLUDED.chat_type, title = EXCLUDED.title,
          username = EXCLUDED.username, can_post = EXCLUDED.can_post, can_invite = EXCLUDED.can_invite, updated_at = NOW()`,
      [companyId, botId, chat.id, chat.type, chat.title, chat.username, chat.canPost, chat.canInvite]);
      // Siapa pun bisa menambahkan bot ke channel-nya; daftar dibatasi supaya tidak tumbuh tanpa batas.
      await pool.query(`DELETE FROM telegram_chats WHERE company_id = $1 AND bot_id = $2 AND chat_id NOT IN (
        SELECT chat_id FROM telegram_chats WHERE company_id = $1 AND bot_id = $2 ORDER BY updated_at DESC LIMIT $3)`,
      [companyId, botId, MAX_CHATS]);
    },
    async forgetChat(companyId, botId, chatId) {
      await pool.query('DELETE FROM telegram_chats WHERE company_id = $1 AND bot_id = $2 AND chat_id = $3', [companyId, botId, chatId]);
    },
    async listChats(companyId, botId) {
      const r = await pool.query(`SELECT chat_id::text AS id, chat_type AS type, title, username, can_post AS "canPost",
        can_invite AS "canInvite" FROM telegram_chats WHERE company_id = $1 AND bot_id = $2 ORDER BY updated_at DESC`, [companyId, botId]);
      return r.rows;
    },
    async stockByKind(companyId) {
      const r = await pool.query(`SELECT kind, COUNT(*)::int AS n FROM telegram_content_queue
        WHERE company_id = $1 AND status = 'queued' AND scheduled_at IS NULL GROUP BY kind`, [companyId]);
      return Object.fromEntries(r.rows.map((row) => [row.kind, row.n]));
    },
    async recentPostedKinds(companyId, limit = 20) {
      const r = await pool.query(`SELECT kind FROM telegram_content_queue WHERE company_id = $1 AND status = 'posted' AND scheduled_at IS NULL
        ORDER BY posted_at DESC LIMIT $2`, [companyId, limit]);
      return r.rows.map((row) => row.kind).reverse();
    },
    /** Ambil satu item tertua jenis itu dan tandai 'posting' dalam satu langkah: dua penyapu tidak bisa memegang item yang sama. */
    async takeNext(companyId, kind) {
      const r = await pool.query(`
        UPDATE telegram_content_queue SET status = 'posting', attempts = attempts + 1, taken_at = NOW()
         WHERE id = (SELECT id FROM telegram_content_queue WHERE company_id = $1 AND kind = $2 AND status = 'queued' AND scheduled_at IS NULL
                      ORDER BY created_at ASC FOR UPDATE SKIP LOCKED LIMIT 1)
        RETURNING id, kind, body, link_url AS "linkUrl", photo_url AS "photoUrl", attempts`, [companyId, kind]);
      return r.rows[0] || null;
    },
    async markPosted(companyId, id, messageId) {
      await pool.query(`UPDATE telegram_content_queue SET status = 'posted', posted_at = NOW(), tg_message_id = $3, last_error = NULL
        WHERE company_id = $1 AND id = $2`, [companyId, id, messageId]);
    },
    async markFailed(companyId, id, message, attempts) {
      await pool.query(`UPDATE telegram_content_queue SET status = CASE WHEN $4 >= 3 THEN 'failed' ELSE 'queued' END, last_error = $3
        WHERE company_id = $1 AND id = $2`, [companyId, id, String(message).slice(0, 300), attempts]);
    },
    /** Item 'posting' yang tertinggal (proses mati di tengah) kembali ke antrean setelah 10 menit. */
    async requeueStuck() {
      await pool.query(`UPDATE telegram_content_queue SET status = 'queued' WHERE status = 'posting'
        AND taken_at < NOW() - INTERVAL '10 minutes' AND posted_at IS NULL AND tg_message_id IS NULL`);
    },
    /** Slot (tanggal+jam) hanya bisa dipegang sekali. */
    async claimPostSlot(companyId, slot) {
      const r = await pool.query(`UPDATE telegram_bots SET last_post_slot = $2, updated_at = NOW()
        WHERE company_id = $1 AND last_post_slot IS DISTINCT FROM $2`, [companyId, slot]);
      return r.rowCount > 0;
    },
  };
}

module.exports = { createStore, MAX_INVITES_PER_BUYER, MAX_EMAILS_PER_TG_USER, randomKey };
