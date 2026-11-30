-- Aturan "hanya balas jika customer chat dulu" (reply-only), per company.
--
-- Saat nyala, Agnee TIDAK mengirim pesan apa pun ke kontak yang belum pernah
-- mengirim satu pesan pun ke company ini (nol baris di inbound_messages /
-- cloud_messages untuk orang itu, @lid dan @c.us dihitung satu orang). Dijaga
-- di satu titik kirim di kode, bukan di prompt. Pesan ke kontak yang sudah
-- pernah chat tetap keluar seperti biasa.
--
-- Bawaan MATI untuk semua company. Menyalakan untuk company tertentu dilakukan
-- sadar-sadar (PATCH /v1/superhuman/companies/:id {"replyOnly": true} atau SQL).
ALTER TABLE companies
  ADD COLUMN IF NOT EXISTS reply_only BOOLEAN NOT NULL DEFAULT FALSE;

-- Jejak pesan yang diblokir. Tanpa isi pesan. Satu baris per (company, chat):
-- percobaan berikutnya hanya menaikkan `attempts`, jadi log tidak membengkak
-- dan pengirim yang mencoba terus tidak menghasilkan baris tanpa batas.
CREATE TABLE IF NOT EXISTS outbound_blocks (
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  chat_id TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT 'reply_only_blocked',
  source TEXT,
  attempts INTEGER NOT NULL DEFAULT 1,
  first_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (company_id, chat_id, reason)
);
