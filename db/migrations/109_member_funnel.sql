-- Tahap funnel member per chat (Bull Babe: Sign up → Processing → Connected → Rebate → WD).
--
-- Diisi webhook lead (signup) dan webhook event member (/webhook/event). Tahap
-- hanya maju; event terakhir dicatat supaya AI tahu pesan otomatis apa yang baru
-- terkirim. Tanpa isi pesan dan tanpa data akun: angka dibaca langsung dari
-- server member lewat alat cek_member.
CREATE TABLE IF NOT EXISTS member_funnel (
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  chat_id TEXT NOT NULL,
  stage TEXT NOT NULL CHECK (stage IN ('signup', 'processing', 'connected', 'rebate', 'wd')),
  stage_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_event TEXT,
  last_event_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (company_id, chat_id)
);
