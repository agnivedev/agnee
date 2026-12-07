-- Jadwal tindak lanjut per tahap (P3 follow-up general, 7 Des 2026).
--
-- Satu kartu di Pengaturan > Follow-up = satu tahap (inquiry/summary/proforma/
-- payment), berisi maksimal 3 pesan. Jadwal untuk satu chat dipilih:
--   (tahap chat, produk chat) -> (tahap chat, umum)
--   -> baris lama tanpa tahap (produk, lalu umum) -> jadwal bawaan tahap.
-- Baris lama (stage NULL, dari editor 28 Nov) tetap dibaca seperti sebelumnya.
-- Di produksi tabel ini kosong per 7 Des, jadi tidak ada data yang berubah arti.
ALTER TABLE follow_up_plans ADD COLUMN IF NOT EXISTS stage TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'follow_up_plans_stage_check'
  ) THEN
    ALTER TABLE follow_up_plans ADD CONSTRAINT follow_up_plans_stage_check
      CHECK (stage IS NULL OR stage IN ('inquiry', 'summary', 'proforma', 'payment'));
  END IF;
END $$;

DROP INDEX IF EXISTS follow_up_plans_company_product_idx;
CREATE UNIQUE INDEX IF NOT EXISTS follow_up_plans_company_stage_product_idx
  ON follow_up_plans (company_id, stage, product_id) NULLS NOT DISTINCT;
