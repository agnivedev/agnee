-- Indeks untuk pembacaan per chat di jalur balasan AI (audit stuck/lambat 4 Des 2026).
--
-- outbound_replies hanya punya indeks (company_id, author, created_at),
-- (company_id, message_id), dan indeks parsial balasan manusia. Semua bacaan
-- "riwayat chat ini" (fullConversation 150 baris tiap balasan,
-- listRecentChatTexts tiap pesan masuk, listOutboundReplyAuthors, cek
-- "belum dibalas" pemantau chat diam) menyaring company_id + chat_id, jadi
-- Postgres membaca SEMUA balasan keluar company itu tiap pesan. Kecil hari
-- ini (±2,8 rb baris), tumbuh linear dengan pemakaian.
CREATE INDEX IF NOT EXISTS outbound_replies_chat_idx
  ON outbound_replies (company_id, chat_id, created_at DESC);

-- Pemantau chat tak terbalas (tiap 15 menit) menyaring inbound_messages
-- hanya pada created_at (48 jam terakhir) lintas company; indeks yang ada
-- semuanya diawali company_id, jadi tiap putaran = seq scan seluruh tabel.
CREATE INDEX IF NOT EXISTS inbound_messages_created_idx
  ON inbound_messages (created_at DESC);
