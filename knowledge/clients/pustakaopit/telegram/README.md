# Posting grup Telegram — Pustaka Opit VIP

- `templates.json`: templat HTML Telegram (setup, update hasil, rekap, album ebook, ajakan daftar BK, EA Dewa,
  aturan grup). Angka harga dibungkus `<code>` supaya sekali ketuk tersalin.
- `plan.json`: jadwal harian (WIB), rotasi tema album ebook, kata terlarang, kalimat risiko wajib setup.
- Pembuat antrean: `node scripts/telegram-daily-plan.js` (lihat `docs/TELEGRAM.md`, bagian posting berjadwal).

Aturan yang dijaga kode (bukan hanya teks ini):
- Setup (`kind: setup`) selalu draft; hanya orang yang bisa menyetujui, dan tidak bisa disetujui selama angka
  entry/SL/TP masih kosong atau kalimat risiko hilang.
- Templat lain disetujui sekali oleh supervisor di layar; item dari templat itu lalu antre sendiri.
- Isian yang tidak ada datanya (`{{HARI_TIDAK_AKTIF}}`, hasil rekap) membuat item tetap draft sampai diisi orang.
- Kata `broker`, `rebate`, `cashback` dan janji hasil ("pasti profit", "auto cuan", ...) menahan posting.
