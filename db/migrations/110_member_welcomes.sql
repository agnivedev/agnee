-- Sambutan per tahap funnel member (Bull Babe): satu pesan per member per langkah.
-- Baris dipesan SEBELUM kirim (klaim) supaya kiriman ulang/serentak tidak menggandakan pesan,
-- dan dihapus bila pengiriman gagal supaya bisa dicoba lagi. Tanpa isi pesan.
CREATE TABLE IF NOT EXISTS member_welcomes (
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  chat_id TEXT NOT NULL,
  step TEXT NOT NULL CHECK (step IN ('otp', 'password', 'broker', 'connect', 'processing', 'connected')),
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (company_id, chat_id, step)
);
