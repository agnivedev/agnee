# Usulan: tahap follow-up yang general (29 Nov 2026)

Status: MENUNGGU persetujuan Hanny. Belum ada kode diubah.

## Temuan (origin/main 1a803fe)
- UI: `web/src/features/settings/FollowUpSection.tsx` STAGES tetap 4 untuk semua company; copy di `web/src/lib/messages.ts` (`fu.intro`, `fu.stage.*`, `fu.stagesAlways`).
- Backend: `src/follow-up-stage.js` `resolveStage()`. `inquiry` = tahap cadangan untuk SEMUA chat diam tanpa rincian/dokumen/info bayar. `stageBrief('inquiry')` khas toko bangunan ("jumlah yang dibutuhkan / lokasi kirim", "stok, ukuran, waktu kirim") -> salah untuk Bull Babe/pinjol.
- summary: dari pesan keluar berisi "GRAND TOTAL" (alat order-summary ditawarkan ke semua company).
- proforma/invoice: tabel ai_sales_documents, hanya lahir bila DealPOS `ai_orders_enabled` (isUsable).
- payment: invoice, atau pesan keluar memuat rekening aktif (`payment_accounts`, `companies.bank_account`) atau `companies.payment_link`.
- Prod 29 Nov: tak satu company pun punya ai_orders aktif; hanya esbeje punya 1 rekening; hanya tradersmastermind follow-up nyala.

## Usulan
1. Server mengirim `availableStages` di GET /v1/follow-up/settings:
   - inquiry (dinamai ulang "Customer berhenti membalas"): selalu.
   - summary: katalog berharga ada (DealPOS tersambung atau katalog manual berharga) ATAU pernah ada rincian GRAND TOTAL 30 hari terakhir.
   - proforma: DealPOS pesanan AI aktif (dealposOrders.isUsable) ATAU ada ai_sales_documents proforma 30 hari.
   - payment: ada rekening aktif / bank_account / payment_link.
   UI hanya menampilkan yang tersedia. Saklar tersimpan tak diubah; resolveStage tetap sama.
2. Brief AI tahap inquiry dibuat general: sebut hal yang terakhir dibahas, satu pertanyaan lanjutan sesuai playbook produk; tanpa "jumlah/lokasi kirim".
3. Copy kartu dinamis (intro & "selalu berhenti" menyebut pembayaran hanya bila tahap payment tersedia).
4. Nanti (bukan sekarang): tahap dari Funnel/pipeline company sendiri.

## Tambahan: UX tab Jadwal (keluhan Hanny, screenshot Bull Babe)
Akar: dua model yang tak nyambung. Tab Aturan = tahap funnel dengan jadwal bawaan; tab Jadwal = per produk -> hari (H+1..) -> kiriman (jam, AI/tulis). Begitu jadwal produk disimpan, tahap hanya dipakai untuk berhenti/tahan, jadwalnya diabaikan (decideBySchedule). Kartu jam = satu kiriman; "+ Send" = kiriman ke-2/3 di hari yang sama (MAX_SLOTS 3). Simpan ganda: "Save schedule" (editor) vs "Save changes" (bar global). Prod: follow_up_plans kosong (belum ada yang disimpan) -> ganti model murah.
Usulan: 1 kartu = 1 tahap (hanya tahap yang tersedia), isi = daftar pesan vertikal (Pesan 1: H+1 10.00, AI Ingatkan ...), "+ Tambah pesan", saklar tahap pindah ke kartu, produk jadi pilihan "Berlaku untuk" (Umum default), satu tombol simpan (bar global). Data: follow_up_plans + kolom stage (migrasi baru), jadwal dipilih per (tahap, produk) -> fallback (tahap, umum) -> jadwal bawaan tahap.

## Copy UI yang diusulkan (ID / EN)
- Intro: "Kalau customer berhenti membalas, AI menyapa kembali berdasarkan percakapan terakhir dan playbook produknya, lalu berhenti sendiri. Angka di bawah adalah batas atas, bukan target." / "When a customer stops replying, the AI reaches out again based on the last conversation and the product's playbook, then stops on its own. The numbers below are ceilings, not targets."
  - Tambahan bila ada tahap rincian/proforma/pembayaran: "Untuk chat yang sudah sampai rincian harga atau tagihan, sapaannya menyesuaikan tahap itu." / "For chats that already reached a price summary or a bill, the message follows that stage."
- Tahap umum: "Customer berhenti membalas" / "Customer stopped replying"; hint "2 pesan: sekitar 6 jam kemudian, lalu hari ke-3. AI menyebut hal yang terakhir dibahas dan mengajukan satu pertanyaan lanjutan."
- Catatan tahap tersembunyi: "Tahap rincian harga, proforma, dan pembayaran muncul kalau fiturnya aktif (Katalog, Pesanan AI DealPOS, Rekening)."
- "Selalu berhenti saat customer menolak atau minta berhenti, atau chat dipegang agent." (+ bagian bayar/bukti transfer hanya bila tahap payment tersedia)
- Tab Jadwal: "Tambah pesan" / "Add message"; "Pesan {n} · H+{d} jam {hh.mm}"; "Berlaku untuk" / "Applies to"; ringkasan "3 pesan: H+1, H+2, H+3 jam 10.00".

## Status 29 Nov 2026
- Usulan dikirim ke Hanny, BELUM disetujui, BELUM ada kode/worktree.
- Ambigu: Hanny tulis "ux nya udah enak" (dibaca "belum enak"); konfirmasi.
- Setelah setuju: satu worktree dari origin/main; tes unit, tes Postgres (DATABASE_URL + CREDENTIALS_ENCRYPTION_KEY) untuk migrasi + pemilihan jadwal, cek draf follow-up company tanpa order, CHANGELOG [Unreleased]. Jangan commit/push tanpa "commit push".
