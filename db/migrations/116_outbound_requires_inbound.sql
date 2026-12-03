-- Pagar "chat duluan" per company (aturan Hanny 3 Des 2026).
--
-- Pesan otomatis yang memulai percakapan ke nomor yang belum pernah menulis
-- (sambutan lead dari form, notifikasi member dari WordPress, tindak lanjut
-- funnel) membuat nomor WhatsApp mudah kena blokir. Saklar ini menahan pesan
-- semacam itu sampai nomornya menulis lebih dulu. Default TRUE untuk semua
-- company; yang butuh sambutan lead tanpa chat duluan mematikannya di
-- Pengaturan > WhatsApp. Broadcast punya jalurnya sendiri dan tidak terpengaruh.
ALTER TABLE companies
  ADD COLUMN IF NOT EXISTS outbound_requires_inbound BOOLEAN NOT NULL DEFAULT TRUE;
