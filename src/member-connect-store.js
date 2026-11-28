'use strict';

/*
 * Penyimpanan usulan Connect (tabel member_connect_requests, migrasi 112). Terpisah dari
 * database.js supaya tidak bentrok dengan pekerjaan funnel. Data mentah (payload) hanya
 * ada selama usulan berstatus previewed; settle() mengosongkannya.
 */

function createStore(pool) {
  const ready = Boolean(pool);
  return {
    async createProposal({ companyId, chatId, phone, broker, summary, identityHash, payload, proposalToken, previewTextHash, now = Date.now() }) {
      if (!ready) throw new Error('db_unavailable');
      // Satu usulan aktif per chat; usulan lama diganti, dan yang basi dibersihkan datanya.
      await pool.query(
        `UPDATE member_connect_requests SET status = 'superseded', payload = NULL, proposal_token = NULL, updated_at = NOW()
          WHERE company_id = $1 AND chat_id = $2 AND status = 'previewed'`, [companyId, chatId]);
      const r = await pool.query(
        `INSERT INTO member_connect_requests (company_id, chat_id, phone, status, broker, summary, identity_hash, payload, proposal_token, preview_text_hash, created_at)
         VALUES ($1, $2, $3, 'previewed', $4, $5, $6, $7, $8, $9, to_timestamp($10 / 1000.0)) RETURNING id`,
        [companyId, chatId, phone, broker, JSON.stringify(summary), identityHash, JSON.stringify(payload), proposalToken, previewTextHash, now]);
      return r.rows[0].id;
    },
    async getProposal(companyId, chatId, id) {
      if (!ready || !/^[0-9a-f-]{36}$/i.test(id)) return null;
      const r = await pool.query(
        `SELECT id, status, summary, payload, proposal_token AS "proposalToken", preview_text_hash AS "previewTextHash", attempts, created_at AS "createdAt"
           FROM member_connect_requests WHERE id = $1 AND company_id = $2 AND chat_id = $3`, [id, companyId, chatId]);
      return r.rows[0] || null;
    },
    /** kind 'preview' = usulan dibuat; kind 'submit' = pengajuan yang tercatat sukses. */
    async countSince(companyId, chatId, kind, sinceMs) {
      if (!ready) return 0;
      const col = kind === 'submit' ? "submitted_at" : 'created_at';
      const extra = kind === 'submit' ? " AND status = 'submitted'" : '';
      const r = await pool.query(
        `SELECT COUNT(*)::int AS n FROM member_connect_requests WHERE company_id = $1 AND chat_id = $2 AND ${col} >= to_timestamp($3 / 1000.0)${extra}`,
        [companyId, chatId, sinceMs]);
      return r.rows[0].n;
    },
    async bumpAttempt(id, idempotencyKey) {
      if (!ready) return;
      await pool.query('UPDATE member_connect_requests SET attempts = attempts + 1, idempotency_key = $2, updated_at = NOW() WHERE id = $1', [id, idempotencyKey]);
    },
    async settle(id, status, result = null) {
      if (!ready) return;
      await pool.query(
        `UPDATE member_connect_requests SET status = $2, result = $3, payload = NULL, proposal_token = NULL,
                submitted_at = CASE WHEN $2 = 'submitted' THEN NOW() ELSE submitted_at END, updated_at = NOW() WHERE id = $1`,
        [id, status, result ? JSON.stringify(result) : null]);
    },
  };
}

/** Versi memori untuk tes. */
function createMemoryStore() {
  const rows = [];
  let n = 0;
  return {
    rows,
    async createProposal(p) {
      for (const r of rows) if (r.companyId === p.companyId && r.chatId === p.chatId && r.status === 'previewed') { r.status = 'superseded'; r.payload = null; }
      const id = `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
      rows.push({ id, ...p, status: 'previewed', attempts: 0, createdAt: new Date(p.now ?? Date.now()).toISOString(), submittedAt: null });
      return id;
    },
    async getProposal(companyId, chatId, id) { return rows.find((r) => r.id === id && r.companyId === companyId && r.chatId === chatId) || null; },
    async countSince(companyId, chatId, kind, sinceMs) {
      return rows.filter((r) => r.companyId === companyId && r.chatId === chatId
        && (kind === 'submit' ? r.status === 'submitted' && r.submittedAt >= sinceMs : new Date(r.createdAt).getTime() >= sinceMs)).length;
    },
    async bumpAttempt(id, key) { const r = rows.find((x) => x.id === id); r.attempts += 1; r.idempotencyKey = key; },
    async settle(id, status, result = null) { const r = rows.find((x) => x.id === id); r.status = status; r.result = result; r.payload = null; r.proposalToken = null; if (status === 'submitted') r.submittedAt = Date.now(); },
  };
}

module.exports = { createStore, createMemoryStore };
