-- Topik bawaan per company (playbook_products.is_default).
--
-- Aturan harga 7 Des 2026: harga hanya sah dari Topik playbook atau integrasi, tidak dari bagian
-- Umum. Company yang hanya menjual satu hal (misalnya satu paket) memindahkan harganya ke satu
-- Topik. Tapi Topik hanya dibaca kalau percakapan sudah ditentukan membahasnya; customer yang
-- langsung bertanya "berapa harganya?" di pesan pertama belum menunjuk Topik mana pun, jadi AI
-- tidak melihat harganya dan menjawab "dicek dulu".
--
-- Topik bawaan menutup celah itu sebagai DATA, bukan kode khusus company: bila percakapan belum
-- jelas membahas Topik lain, AI membaca Topik bawaan. Company yang Topiknya memang hanya untuk
-- sebagian lawan bicara (mis. template khusus penagih) cukup tidak menandai Topik bawaan.
-- Paling banyak satu Topik bawaan per company.
ALTER TABLE playbook_products ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS playbook_products_one_default_idx
  ON playbook_products (company_id) WHERE is_default;

COMMENT ON COLUMN playbook_products.is_default IS
  'Topik yang dibaca AI bila percakapan belum jelas membahas Topik lain. Maksimal satu per company.';
