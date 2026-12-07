-- Saklar per company "Harga boleh dari playbook" (keputusan Hanny 7 Des 2026, kontrak integrasi aturan 1).
--
-- Bawaan MATI untuk semua company: saat kontrak integrasi menyala (INTEGRATION_CONTRACT_COMPANIES),
-- harga hanya sah bila bersumber dari integrasi/data terstruktur (DealPOS, katalog, cek_harga,
-- cek_ongkir, paket integrasi), bukan dari teks playbook. NYALA = perilaku lama price-guard
-- (harga di playbook ikut dihitung sebagai sumber). Tanpa kontrak menyala, saklar ini tidak berefek.
ALTER TABLE companies ADD COLUMN IF NOT EXISTS allow_playbook_prices BOOLEAN NOT NULL DEFAULT false;

-- ESBEJE: NYALA sampai playbook Agnes dibersihkan dari harga, lalu dimatikan atas perintah Hanny.
-- Hanya mempertahankan perilaku lama; slug diambil dari folder playbooks/esbeje. Bila slug produksi
-- berbeda, baris ini tidak mengubah apa pun: cek sebelum menyalakan kontrak untuk ESBEJE.
UPDATE companies SET allow_playbook_prices = true WHERE slug = 'esbeje' AND allow_playbook_prices = false;
