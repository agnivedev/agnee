-- Pengajuan Connect account dari chat (Bull Babe tahap 3, alat ajukan_connect).
--
-- Satu baris per usulan: preview (belum menulis ke sistem member) lalu submit setelah
-- member membalas setuju. Data mentah (email, nomor akun) hanya hidup di kolom payload
-- selama usulan aktif; dikosongkan saat submit selesai atau kedaluwarsa. Yang tetap
-- tersimpan hanya ringkasan tersamar dan hash, sebagai jejak audit.
CREATE TABLE IF NOT EXISTS member_connect_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  chat_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('previewed', 'submitted', 'rejected', 'expired', 'superseded', 'failed')),
  broker TEXT NOT NULL,
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  identity_hash TEXT NOT NULL,
  payload JSONB,
  proposal_token TEXT,
  preview_text_hash TEXT,
  idempotency_key TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  result JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  submitted_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS member_connect_chat_idx ON member_connect_requests (company_id, chat_id, created_at DESC);
