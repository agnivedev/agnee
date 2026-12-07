-- Buang saklar per company "Harga boleh dari playbook" (companies.allow_playbook_prices, migrasi 122).
--
-- Aturan Hanny 7 Des 2026: harga tidak boleh dari playbook bagian Umum; harga hanya dari Topik
-- produk/service atau data integrasi (DealPOS, dll). Aturan ini sama untuk semua company, jadi
-- tidak ada lagi saklar per company. Kode sejak migrasi ini tidak membaca kolom tersebut.
--
-- Kolom dinetralkan, belum di-drop: kontainer lain (agnee-mcp-1) dan rollback ke versi sebelumnya
-- masih membaca kolom ini lewat getCompanyConfig. DROP COLUMN menyusul di migrasi terpisah setelah
-- semua kontainer memakai kode baru. Tidak ada filter per company: semua baris diperlakukan sama.
ALTER TABLE companies ADD COLUMN IF NOT EXISTS allow_playbook_prices BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE companies ALTER COLUMN allow_playbook_prices SET DEFAULT false;
UPDATE companies SET allow_playbook_prices = false WHERE allow_playbook_prices;
COMMENT ON COLUMN companies.allow_playbook_prices IS
  'USANG sejak migrasi 123, tidak dibaca kode. Harga hanya dari Topik playbook atau integrasi (docs/KONTRAK-INTEGRASI.md). Akan di-drop.';
