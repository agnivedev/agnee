-- Jadwal tindak lanjut per produk (src/follow-up-plan.js).
--
-- Satu baris = satu jadwal: produk tertentu, atau umum (product_id NULL) untuk
-- chat yang produknya belum terdeteksi. `days` berisi hari H+1, H+2, ... dan
-- tiap hari 0-3 slot kirim:
--   [{"slots": [{"hour": 10, "minute": 0, "mode": "ai", "goal": "ingatkan", "text": ""}]}]
-- mode 'ai'     = AI menulis sesuai tujuan slot dan playbook; `text` = arahan tambahan.
-- mode 'manual' = `text` dikirim apa adanya, {nama} dan {produk} diganti.
--
-- Company tanpa baris di sini tetap memakai day_caps + jadwal tahap lama di
-- follow_up_settings. Jadi tidak ada company yang berubah perilakunya sampai
-- supervisornya menyimpan jadwal.
CREATE TABLE IF NOT EXISTS follow_up_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  product_id UUID,
  days JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(days) = 'array'),
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (company_id, product_id)
    REFERENCES playbook_products (company_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS follow_up_plans_company_product_idx
  ON follow_up_plans (company_id, product_id) NULLS NOT DISTINCT;
