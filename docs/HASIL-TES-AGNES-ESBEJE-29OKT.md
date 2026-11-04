# Hasil tes Agnes ESBEJE: harga → ongkir → total → proforma → invoice → cek transfer

29 Okt 2026. Tiga customer disimulasikan lewat jalur pesan masuk WhatsApp yang sama dengan produksi (`handleInboundMessage` → `generateAutoReply`, alat pesanan + tanya departemen aktif), model AI asli (gemini-2.5-flash), data ESBEJE asli (katalog DealPOS 10.902 barang, rekening BCA, departemen, playbook) yang disalin baca-saja dari produksi. Screenshot: `docs/simulasi-agnes-29okt/kasusN-*.png`, transkrip mentah `kasusN.json`, harness `harness/` (butuh `esbeje.json` hasil `dump.js` di container produksi).

**Ditiru:** WhatsApp, penulisan dokumen DealPOS (Estimate/Invoice), tarif dan order Lalamove (tarif tiruan, ESBEJE masih sandbox), jawaban grup Management/Finance. **Diandaikan menyala** (di produksi masih mati): `ai_orders_enabled`, outlet/tag/pajak DealPOS, Lalamove production, kontak toko Cisauk. Tidak ada data produksi yang diubah.

## Hasil putaran 2 (yang di screenshot)

| Kasus | Alur | Grand total | Bukti transfer |
|---|---|---|---|
| 1 Pak Rudi: MU 301 x12, mau tambah MU 200 x4 | harga → tawaran → ongkir (Management: pick up, Rp 94.700) → rincian → proforma → invoice + kurir → rekening | Rp 1.878.700 | cocok (flag `nominal_lebih` karena tebakan tagihan salah, lihat T4) |
| 2 Bu Sari: Semen Jakarta 10 sak, tolak tawaran | idem (ongkir Rp 161.800) | Rp 611.800 | cocok |
| 3 Mas Andi: Penguin TB110 1050L, tolak tawaran | idem (ongkir Rp 149.700) | Rp 2.768.700 | tidak cocok, `nominal_kurang` (transfer Rp 2.718.700); Finance konfirmasi, Agnes minta kekurangan Rp 50.000 |

Lulus: harga semua cocok DealPOS (B5 toren TB110 kini ketemu); ongkir kendaraan ditentukan Management lalu dihitung; hitungan AI yang salah dibetulkan alat (`koreksi`); cross-sell satu kali dan tidak diulang setelah ditolak; proforma → persetujuan → permintaan nama/HP penerima → invoice + order Lalamove; rekening hanya dari data; foto bukti dibaca, tidak pernah dinyatakan lunas, Finance ditanya dan jawabannya diteruskan.

## Cacat yang ditemukan (urut prioritas)

1. **Kode barang di `buat_proforma` meleset (putaran 1: gagal 3 dari 3 kasus).** Agnes menulis "MU-301", "Toren Penguin 1050L", "UNKNOWN" → `barang_tidak_dikenal`. Akibatnya Agnes bilang ke customer "kode barang tidak ada di daftar harga", berkali-kali tanya kode ke Management, dan akhirnya memberi rekening tanpa proforma/invoice (di kasus 3 buntu 6 giliran). Putaran 2 lolos hanya karena AI menulis nama persis. Perbaikan: `resolveItems` harus mencocokkan nama fuzzy/longgar (atau memakai kode dari hasil `cek_harga` di giliran yang sama), dan jangan pernah menyuruh Agnes tanya kode ke Management.
2. **Harga di `susun_rincian` tidak dicocokkan dengan daftar.** Toren yang disebut Rp 2.619.000 muncul di rincian Rp 1.750.000 (putaran 1) dan lolos. Samakan dengan `harga_beda` di proforma: harga satuan rincian harus sama dengan hasil `cek_harga`.
3. **"Ongkir: GRATIS" muncul sendiri** (AI mengisi `ongkir: 0`; kasus 1 putaran 1). Tanpa promo dan tanpa `cek_ongkir`, nol harus ditolak.
4. **Tebakan total tagihan di pemeriksa bukti salah** (`guessExpectedAmount` membaca "Total produk", bukan GRAND TOTAL; kasus 1 putaran 2 → flag `nominal_lebih`). Utamakan angka invoice/proforma terakhir, baru teks chat.
5. **Jawaban Management "motor ga muat, pakai pick up" ditolak** `vehicle_lebih_dari_satu` (disebut dua kendaraan). Putaran 1 kasus 2 buntu karenanya: balasan Agnes jatuh ke angka ongkir karangan customer. Perlu aturan "kendaraan yang dipilih = yang terakhir/tanpa 'tidak'", atau minta Management memilih ulang dan AI tidak boleh memakai angka ongkir dari customer.
6. **Label kendaraan Inggris bocor ke proforma:** "PICK_UP_TRUCK (Ideal for large goods with special handling & mover)". Pakai nama Indonesia ("Pick-up").
7. **Sebelum customer transfer, invoice sudah memesan kurir Lalamove.** Perlu keputusan Hanny: kurir dipesan saat invoice, atau setelah Finance mengonfirmasi dana masuk.
8. Kecil: Agnes kadang menjawab "Baik kak, saya pastikan dulu" padahal tak ada pertanyaan baru; menanyakan stok ke Management di giliran pertama bila "ada"-nya tak perlu (kasus 2 putaran 2); `nama_penerima` proforma jatuh ke "Customer 62813..." bila belum diberi nama.

## Belum bisa di produksi (prasyarat)
`ai_orders_enabled` + outlet/tag/pajak DealPOS; Lalamove production + pickup contact Cisauk; kunci uji Lalamove asli; notifikasi serah-terima (nomor kosong); fix kode barang (butir 1) wajib sebelum saklar pesanan AI dinyalakan.
