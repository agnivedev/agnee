-- P2 mode chatbot (F0-F1): setelan perilaku AI per company + jejak deflection.
-- Semua saklar mati bawaan; tanpa backfill yang mengubah perilaku.
ALTER TABLE companies
  ADD COLUMN IF NOT EXISTS ai_search_first BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ai_web_general BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ai_promise_guard BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS customer_wait_updates SMALLINT[],
  ADD COLUMN IF NOT EXISTS human_silence_minutes SMALLINT;
ALTER TABLE department_questions
  ADD COLUMN IF NOT EXISTS customer_updates_sent SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_customer_update_at TIMESTAMPTZ;
ALTER TABLE conversation_routing
  ADD COLUMN IF NOT EXISTS silence_notice_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS ai_behavior_events (
  id BIGSERIAL PRIMARY KEY,
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  chat_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('deflect','search_found','search_empty','wait_update','human_silence')),
  customer_text TEXT NOT NULL DEFAULT '',
  reply_text TEXT NOT NULL DEFAULT '',
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ai_behavior_events_company_idx ON ai_behavior_events (company_id, kind, created_at DESC);
