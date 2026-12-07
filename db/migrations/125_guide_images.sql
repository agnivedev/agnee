-- Gambar panduan per company: screenshot yang boleh dikirim AI ke customer.
--
-- Uji Hanny 7 Des 2026 (Bull Babe): customer bertanya "akun trading lihatnya di mana", Rosa hanya
-- menjawab "biasanya ada di email atau dashboard broker". Hanny: "kirim screenshot biar lebih jelas,
-- kamu harus punya koleksi screenshot yang penting". Koleksinya DATA per company (bukan kode khusus):
-- supervisor mengunggah gambar di Latih AI dan menulis kapan dipakai; AI memilihnya lewat alat
-- kirim_gambar, gambar terkirim setelah teks balasan.
CREATE TABLE IF NOT EXISTS guide_images (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  when_to_use TEXT NOT NULL DEFAULT '',
  caption     TEXT NOT NULL DEFAULT '',
  product_id  UUID REFERENCES playbook_products(id) ON DELETE SET NULL,
  mime_type   TEXT NOT NULL,
  size_bytes  INTEGER NOT NULL,
  data        BYTEA NOT NULL,
  is_active   BOOLEAN NOT NULL DEFAULT true,
  created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS guide_images_company_idx ON guide_images (company_id, is_active, created_at DESC);

COMMENT ON TABLE guide_images IS 'Screenshot panduan per company yang boleh dikirim AI (alat kirim_gambar).';
