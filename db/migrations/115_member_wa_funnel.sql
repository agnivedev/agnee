-- Funnel WhatsApp Bull Babe (plan 1 Des 2026): state tanya-jawab per chat, tindak lanjut
-- per tahap, dan sambutan step baru dari WordPress.
--
-- member_chat_funnel: satu baris per chat untuk company yang menyalakan MEMBER_FUNNEL_WA_ENABLED.
-- Berisi broker pilihan (dari teks prefill atau chat), bahasa, jawaban baku tanya-jawab, status
-- pembuatan akun member dari chat, dan penanda event yang sudah terkirim ke WordPress.
-- Email mentah hanya hidup di pending_create selama usulan aktif (dihapus saat submit, kedaluwarsa,
-- atau diganti); yang tersimpan sesudahnya hanya hash dan versi tersamar.
CREATE TABLE IF NOT EXISTS member_chat_funnel (
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  chat_id TEXT NOT NULL,
  lang TEXT NOT NULL DEFAULT 'id' CHECK (lang IN ('id', 'en')),
  broker TEXT,
  prefill BOOLEAN NOT NULL DEFAULT FALSE,
  prefill_broker_text TEXT,
  answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  member_status TEXT NOT NULL DEFAULT 'unknown' CHECK (member_status IN ('unknown', 'created', 'exists', 'email_taken')),
  pending_create JSONB,
  create_result JSONB,
  create_submits JSONB NOT NULL DEFAULT '[]'::jsonb,
  chat_started_sent_at TIMESTAMPTZ,
  qualified_hash TEXT,
  qualified_sent_at TIMESTAMPTZ,
  deposit_reported_sent_at TIMESTAMPTZ,
  last_inbound_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (company_id, chat_id)
);

-- Tindak lanjut WhatsApp per tahap funnel member: maksimal 3 per tahap per chat. Baris dipesan
-- (sent_count dinaikkan) SEBELUM kirim, sama dengan follow_up_sends: salah ke arah diam.
CREATE TABLE IF NOT EXISTS member_follow_ups (
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  chat_id TEXT NOT NULL,
  stage_key TEXT NOT NULL,
  sent_count INTEGER NOT NULL DEFAULT 0 CHECK (sent_count BETWEEN 0 AND 3),
  last_sent_at TIMESTAMPTZ,
  PRIMARY KEY (company_id, chat_id, stage_key)
);

-- Step baru dari WordPress (kontrak bagian 10): first_trade, first_rebate, share_invite, idle_14.
ALTER TABLE member_welcomes DROP CONSTRAINT IF EXISTS member_welcomes_step_check;
ALTER TABLE member_welcomes ADD CONSTRAINT member_welcomes_step_check
  CHECK (step IN ('otp', 'password', 'broker', 'connect', 'processing', 'connected', 'first_trade', 'first_rebate', 'share_invite', 'idle_14'));
