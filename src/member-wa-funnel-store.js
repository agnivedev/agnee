'use strict';

/*
 * Penyimpanan funnel WhatsApp Bull Babe (migrasi 115): state per chat (member_chat_funnel)
 * dan hitungan tindak lanjut per tahap (member_follow_ups). Terpisah dari database.js supaya
 * tidak bentrok dengan pekerjaan lain; versi memori untuk tes.
 */

const FIELDS = [
  ['company_id', 'companyId'], ['chat_id', 'chatId'], ['lang', 'lang'], ['broker', 'broker'], ['prefill', 'prefill'],
  ['prefill_broker_text', 'prefillBrokerText'], ['answers', 'answers'], ['member_status', 'memberStatus'],
  ['pending_create', 'pendingCreate'], ['create_result', 'createResult'], ['create_submits', 'createSubmits'],
  ['chat_started_sent_at', 'chatStartedSentAt'], ['qualified_hash', 'qualifiedHash'], ['qualified_sent_at', 'qualifiedSentAt'],
  ['deposit_reported_sent_at', 'depositReportedSentAt'], ['last_inbound_at', 'lastInboundAt'], ['created_at', 'createdAt'], ['updated_at', 'updatedAt'],
];
const cols = (p = '') => FIELDS.map(([c, a]) => `${p}${c} AS "${a}"`).join(', ');
const COLS = cols();

// Kolom yang boleh diubah lewat patch(): nama properti -> kolom.
const PATCHABLE = {
  lang: 'lang', broker: 'broker', prefill: 'prefill', prefillBrokerText: 'prefill_broker_text', answers: 'answers',
  memberStatus: 'member_status', pendingCreate: 'pending_create', createResult: 'create_result', createSubmits: 'create_submits',
  chatStartedSentAt: 'chat_started_sent_at', qualifiedHash: 'qualified_hash', qualifiedSentAt: 'qualified_sent_at',
  depositReportedSentAt: 'deposit_reported_sent_at', lastInboundAt: 'last_inbound_at',
};
const JSON_COLS = new Set(['answers', 'pending_create', 'create_result', 'create_submits']);

const toDate = (v) => (v instanceof Date ? v : (v === null || v === undefined ? null : new Date(v)));

function createStore(pool) {
  const ready = Boolean(pool);
  return {
    ready,
    async get(companyId, chatId) {
      if (!ready) return null;
      const r = await pool.query(`SELECT ${COLS} FROM member_chat_funnel WHERE company_id = $1 AND chat_id = $2`, [companyId, chatId]);
      return r.rows[0] || null;
    },
    /** Baris baru bila belum ada. Hasil { row, created }. */
    async ensure(companyId, chatId, init = {}) {
      if (!ready) throw new Error('db_unavailable');
      const r = await pool.query(
        `INSERT INTO member_chat_funnel (company_id, chat_id, lang, broker, prefill, prefill_broker_text)
         VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (company_id, chat_id) DO NOTHING RETURNING ${COLS}`,
        [companyId, chatId, init.lang === 'en' ? 'en' : 'id', init.broker || null, Boolean(init.prefill), init.prefillBrokerText || null]);
      if (r.rows[0]) return { row: r.rows[0], created: true };
      return { row: await this.get(companyId, chatId), created: false };
    },
    async patch(companyId, chatId, changes = {}) {
      if (!ready) return null;
      const sets = [];
      const vals = [companyId, chatId];
      for (const [k, v] of Object.entries(changes)) {
        const col = PATCHABLE[k];
        if (!col) continue;
        vals.push(JSON_COLS.has(col) && v !== null ? JSON.stringify(v) : v);
        sets.push(`${col} = $${vals.length}`);
      }
      if (!sets.length) return this.get(companyId, chatId);
      const r = await pool.query(
        `UPDATE member_chat_funnel SET ${sets.join(', ')}, updated_at = NOW() WHERE company_id = $1 AND chat_id = $2 RETURNING ${COLS}`, vals);
      return r.rows[0] || null;
    },
    /**
     * Calon tindak lanjut: chat funnel company ini + tahap member + step sambutan + hitungan tindak lanjut.
     * Chat yang sudah lama sekali diam (>30 hari) tidak diambil.
     */
    async listFollowUpCandidates(companyId, limit = 200) {
      if (!ready) return [];
      const r = await pool.query(`
        SELECT ${cols('f.')},
               m.stage AS "memberStage", m.stage_at AS "memberStageAt", m.last_event_at AS "memberLastEventAt",
               COALESCE((SELECT array_agg(w.step) FROM member_welcomes w WHERE w.company_id = f.company_id AND w.chat_id = f.chat_id), '{}') AS welcomes,
               COALESCE((SELECT jsonb_object_agg(u.stage_key, jsonb_build_object('count', u.sent_count, 'at', u.last_sent_at))
                           FROM member_follow_ups u WHERE u.company_id = f.company_id AND u.chat_id = f.chat_id), '{}'::jsonb) AS "followUps",
               EXISTS (SELECT 1 FROM member_connect_requests c WHERE c.company_id = f.company_id AND c.chat_id = f.chat_id AND c.status = 'submitted') AS "connectSubmitted"
          FROM member_chat_funnel f
          LEFT JOIN member_funnel m ON m.company_id = f.company_id AND m.chat_id = f.chat_id
         WHERE f.company_id = $1 AND f.last_inbound_at > NOW() - INTERVAL '30 days'
         ORDER BY f.last_inbound_at ASC
         LIMIT $2`, [companyId, limit]);
      return r.rows;
    },
    /**
     * Pesan satu tindak lanjut sebelum kirim: naik hanya bila hitungan masih sama dengan yang dibaca
     * (dua tick serentak tidak bisa sama-sama lolos) dan belum 3.
     */
    async claimFollowUp(companyId, chatId, stageKey, expectedCount, now = new Date()) {
      if (!ready) return false;
      const r = await pool.query(`
        INSERT INTO member_follow_ups AS u (company_id, chat_id, stage_key, sent_count, last_sent_at)
        SELECT $1, $2, $3, 1, $5 WHERE $4 = 0
        ON CONFLICT (company_id, chat_id, stage_key) DO UPDATE
          SET sent_count = u.sent_count + 1, last_sent_at = EXCLUDED.last_sent_at
          WHERE u.sent_count = $4 AND u.sent_count < 3
        RETURNING sent_count`, [companyId, chatId, stageKey, expectedCount, now]);
      if (r.rows[0]) return true;
      if (expectedCount > 0) {
        const u = await pool.query(`
          UPDATE member_follow_ups SET sent_count = sent_count + 1, last_sent_at = $5
           WHERE company_id = $1 AND chat_id = $2 AND stage_key = $3 AND sent_count = $4 AND sent_count < 3
           RETURNING sent_count`, [companyId, chatId, stageKey, expectedCount, now]);
        return Boolean(u.rows[0]);
      }
      return false;
    },
  };
}

/** Versi memori untuk tes dan simulasi. */
function createMemoryStore() {
  const rows = new Map();
  const followUps = new Map();
  const key = (c, ch) => `${c}|${ch}`;
  const blank = (companyId, chatId, init = {}) => ({
    companyId, chatId, lang: init.lang === 'en' ? 'en' : 'id', broker: init.broker || null, prefill: Boolean(init.prefill),
    prefillBrokerText: init.prefillBrokerText || null, answers: {}, memberStatus: 'unknown', pendingCreate: null, createResult: null,
    createSubmits: [], chatStartedSentAt: null, qualifiedHash: null, qualifiedSentAt: null, depositReportedSentAt: null,
    lastInboundAt: null, createdAt: new Date(init.now ?? Date.now()), updatedAt: new Date(init.now ?? Date.now()),
  });
  const clone = (r) => (r ? JSON.parse(JSON.stringify(r), (k, v) => (/At$/.test(k) && v ? new Date(v) : v)) : null);
  return {
    ready: true,
    rows,
    followUps,
    async get(companyId, chatId) { return clone(rows.get(key(companyId, chatId))); },
    async ensure(companyId, chatId, init = {}) {
      const k = key(companyId, chatId);
      if (rows.has(k)) return { row: clone(rows.get(k)), created: false };
      rows.set(k, blank(companyId, chatId, init));
      return { row: clone(rows.get(k)), created: true };
    },
    async patch(companyId, chatId, changes = {}) {
      const r = rows.get(key(companyId, chatId));
      if (!r) return null;
      for (const [k, v] of Object.entries(changes)) if (PATCHABLE[k]) r[k] = /At$/.test(k) ? toDate(v) : JSON.parse(JSON.stringify(v ?? null));
      r.updatedAt = new Date();
      return clone(r);
    },
    async listFollowUpCandidates(companyId, limit = 200, extra = {}) {
      const out = [];
      for (const r of rows.values()) {
        if (r.companyId !== companyId) continue;
        const fu = {};
        for (const [k, v] of followUps) {
          const [c, ch, sk] = k.split('|');
          if (c === companyId && ch === r.chatId) fu[sk] = { count: v.count, at: v.at };
        }
        const x = extra[r.chatId] || {};
        out.push({ ...clone(r), memberStage: x.memberStage || null, memberStageAt: x.memberStageAt || null, memberLastEventAt: x.memberLastEventAt || null, welcomes: x.welcomes || [], followUps: fu, connectSubmitted: Boolean(x.connectSubmitted) });
      }
      return out.slice(0, limit);
    },
    async claimFollowUp(companyId, chatId, stageKey, expectedCount, now = new Date()) {
      const k = `${companyId}|${chatId}|${stageKey}`;
      const cur = followUps.get(k)?.count || 0;
      if (cur !== expectedCount || cur >= 3) return false;
      followUps.set(k, { count: cur + 1, at: now });
      return true;
    },
  };
}

module.exports = { createStore, createMemoryStore };
