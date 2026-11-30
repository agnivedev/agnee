# Rancangan: nomor WhatsApp promosi per bahasa, diedit di /superhuman

Ditulis 2026-11-28. Konteks: Bull Babe Capital mempromosikan Rosa Filipina +63 955 822 4733 untuk semua bahasa (plugin WordPress commit 9e98686). Nomor XL 6287780728233 sedang banned (appeal berjalan) dan baru ditambahkan setelah ready. Hanny ingin mengganti nomor tanpa deploy kode.

## Pemilik data
Agnee. Kolom `companies.promo_numbers` (JSONB, migrasi 113), bentuk:

```json
{ "id": [{"number": "6287780728233", "label": "XL", "active": true}, {"number": "639558224733", "label": "Rosa", "active": false}],
  "en": [{"number": "639558224733", "label": "Rosa", "active": true}],
  "default": [] }
```

- Urutan array = prioritas. Situs memakai nomor AKTIF pertama; sisanya cadangan (saat nomor pertama bermasalah, geser ke bawah dengan ↑ ↓, atau matikan saklarnya).
- `active` (boolean, ditambahkan 2026-12-01): `false` = nomor tetap tersimpan dan terlihat di konsol, tapi tidak keluar di endpoint publik. Data lama tanpa field ini dianggap `true`, jadi tidak ada migrasi data. Setelah disimpan ulang dari konsol, setiap entri selalu membawa `active` eksplisit. Nilai selain `true`/`false`/absen ditolak 400.
- Kunci bahasa: 2-3 huruf (`id`, `en`, ...) atau `default` (dipakai bahasa tanpa entri sendiri). Maks 12 bahasa, 5 nomor per bahasa, label internal maks 40 karakter.
- `{}` = tidak diatur, situs memakai bawaan kodenya.
- Ini nomor yang DILIHAT pengunjung. Bukan `whatsapp_connections` (slot yang dipakai Agnee mengirim/menerima); keduanya sengaja terpisah karena nomor promosi bisa belum/tidak tersambung ke Agnee.

Pilihan yang ditolak: tabel terpisah (tidak perlu: satu company paling banyak puluhan nomor, selalu dibaca utuh) dan menaruh sumber di WordPress (butuh deploy/akses wp-admin, justru yang mau dihindari).

## Edit (konsol)
`PATCH /v1/superhuman/companies/:companyId` menerima `promoNumbers` (objek utuh, menggantikan yang lama). Validasi di `src/promo-numbers.js`: hanya angka dengan kode negara, 8-15 digit, tidak diawali 0 (format lokal ditolak), tanpa duplikat dalam satu bahasa; `+`, spasi, tanda hubung dibuang. Bahasa dengan daftar kosong dilepas. Hanya platform admin (gerbang /v1/superhuman). Perubahan nyata dicatat sebagai `platform.company.updated` dengan `changes.promoNumbers.{dari,ke}` (nomor promosi memang publik, jadi boleh ada di audit). UI: kartu "Nomor WhatsApp promosi" di `SuperhumanPage.tsx`.

## Pembacaan (situs / Rosa)
`GET /v1/public/promo-numbers/:slug` (di bawah `/v1/public/`, tanpa login). Balasan:
`{"company":"slug","numbers":{"id":["628..","639.."],"en":["639.."]},"updatedAt":"..."}`. Hanya angka nomor aktif; label internal dan status tidak keluar. Bahasa yang semua nomornya nonaktif tidak ditulis sama sekali, sehingga plugin WordPress (`pick_remote_number`) jatuh ke `default`; bila semua nonaktif, `numbers` = `{}` dan situs memakai opsi/bawaan kodenya. Bentuk respons sengaja tidak berubah supaya `parse_remote_numbers` di plugin tidak perlu diubah. `Cache-Control: public, max-age=60`. 404 untuk slug tak dikenal atau company tidak aktif; company disebut lewat slug, tidak ada tenant bawaan. Alasan publik tanpa HMAC: nomornya sudah tercetak di situs; HMAC hanya menambah rahasia untuk dikelola. Risikonya cuma bocornya daftar cadangan, dan itu bukan rahasia berarti.

Rosa (chatbot) tidak membaca nomor ini; playbook-nya tidak memuat nomor promosi. Bila kelak perlu, sumbernya sama.

## Sisi WordPress (branch `feat/wa-promo-from-agnee`, repo bullbabe, BELUM di-merge)
`BBEL::wa_number($lang)` (satu-satunya sumber nomor untuk beranda, footer, halaman broker, email, wizard member) diubah menjadi: (1) Agnee, (2) opsi `bbel_wa_id`/`bbel_wa_en`, (3) bawaan kode (`WA_DEFAULTS`).
- Aktif HANYA bila opsi baru `bbel_wa_agnee_slug` diisi (Settings > Bull Babe Elementor). Kosong = perilaku sekarang persis; jadi merge ke `main` tidak mengubah apa pun di situs sampai slug diisi.
- Cache transient 5 menit; gagal (timeout 3 dtk, non-200, JSON rusak) → coba lagi 60 dtk kemudian, sementara itu pakai nomor terakhir yang berhasil dibaca (opsi `bbel_wa_agnee_last_good`), lalu opsi, lalu bawaan kode. Situs tidak pernah menunggu Agnee lebih dari 3 detik sekali tiap 5 menit.
- WordPress hanya mengenal `id` dan `en` (bahasa lain ikut `en`): nomor `en` dipilih dari entri `en`, lalu `default`. `id` dari `id`, lalu `default`.
- Halaman pengaturan kini menampilkan nilai opsi mentah (bukan nilai efektif) supaya menyimpan form tidak menyalin nomor Agnee ke opsi.
- Tes: `wordpress/tests/test-wa-number-agnee.php` (6 skenario, tanpa WordPress).

## Langkah deploy (hanya atas "commit push" Hanny)
1. Agnee: commit worktree `agnee-wa-promo` (branch `feat/wa-promo-numbers`), rebase/ff ke `origin/main`, cek `df -h /` di server dan tidak ada run deploy jalan, push ke `main` memakai akun `agnivedev`. CI menjalankan migrasi 113 (aman: `ADD COLUMN IF NOT EXISTS`, bawaan `{}`). Pastikan nomor migrasi 113 belum diambil sesi lain saat rebase.
2. Verifikasi: `curl https://app.agnee.agnive.co/v1/public/promo-numbers/<slug-bull-babe>` harus 200 dengan `numbers: {}`. Slug company Bull Babe: cek `select slug from companies where id='6ed7d180-4f40-476f-b02d-c159542e84f4'` di server (tidak ditulis di sini karena belum diverifikasi).
3. Di /superhuman isi `default` (atau `id` dan `en`) = 639558224733 (Rosa). Nomor XL baru ditambahkan setelah ready, di bawah atau di atas Rosa sesuai keputusan.
4. WordPress: merge branch bullbabe (men-deploy plugin ke situs live, jadi izin Hanny dulu), lalu isi `Slug company di Agnee` di Settings > Bull Babe Elementor. Cek beranda memuat nomor yang sama dengan hasil curl.
5. Rollback: kosongkan slug di WordPress (langsung kembali ke opsi/bawaan kode); sisi Agnee tidak perlu dibatalkan.

## Belum dibahas / keputusan untuk Hanny
- Perilaku "pesan sambutan Rosa" dan teks pembuka wa.me tetap di plugin (`WA_TEXT`); belum ikut dipindah.
- Apakah nomor cadangan (urutan ke-2 dst.) perlu dipakai otomatis saat nomor utama banned: sekarang TIDAK otomatis; di konsol geser manual atau matikan saklar nomor utama (nomor aktif berikutnya langsung dipakai).

## Saklar Aktif/Nonaktif di konsol (2026-12-01)
Di kartu "Nomor WhatsApp promosi", tiap nomor punya pill `Aktif` (hijau) / `Nonaktif` (abu, baris memudar). Klik untuk mengganti, lalu "Simpan nomor promosi". Bila semua nomor satu bahasa nonaktif, kartu menulis bahwa situs memakai `default`. Perubahan saklar tercatat di audit seperti perubahan lain. Situs melihat perubahan paling lambat ±6 menit (cache publik 60 dtk + transient WordPress 5 menit).

Rencana isi Bull Babe (belum diisi, menunggu nomor XL dan "ya" Hanny): `en` = Rosa 639558224733 aktif; `id` = nomor XL aktif, Rosa cadangan nonaktif.
