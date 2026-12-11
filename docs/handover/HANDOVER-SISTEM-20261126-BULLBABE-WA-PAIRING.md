# Handover · Sesi samping "Bull Babe: aktifkan WhatsApp" (26 Nov 2026)

Ditulis ulang 7 Des 2026 oleh sesi samping dari induk "Error" (grup sidebar "Agnee · Supervisor", `local_614c8b03-3c73-4ba2-9494-f5c62a295885`). Versi 26 Nov dari file ini tertimpa sesi lain di `docs/HANDOVER-BULL-BABE-WA.md` (kini isi versi 3 Des, sama dengan `main`); catatan sesi samping dipindah ke sini. Status Bull Babe terkini ada di `HANDOVER.md`.

## Tugas
Aktifkan dan sambungkan WhatsApp company Bull Babe Capital (`6ed7d180-4f40-476f-b02d-c159542e84f4`), nomor +639558224733. Hanny memilih nomor itu pada 26 Nov (jawaban "+639558224733").

## Hasil (dicek langsung 7 Des 2026)
- **Selesai dan terverifikasi:** koneksi +639558224733 sekarang `ready` dan `is_active=true`, slot `676caf20-e6c2-4d3c-a7c4-ab59c0811855` (label "+639558224733 (Rosa)", nomor `639558224733@c.us`, `ready` sejak 6 Des 2026 16:17 UTC). Log 24 jam terakhir mencatat `WhatsApp ready` untuk slot ini. `ai_enabled` Bull Babe dicek true. Produksi di `b278a97` (= `origin/main`), `agnee-app-1` sehat.
- Slot lain `f46f6dd1-3196-43ac-838f-dd22e424735f` kini berlabel +6287780728233 (XL), `is_active=true`, `disconnected` sejak 4 Des 2026 05:10 UTC. Itu urusan sesi lain (lihat `HANDOVER.md`, butir XL); sesi ini tidak menyentuhnya.
- Sesi ini sendiri TIDAK yang menyambungkan nomornya: pairing akhirnya berhasil lewat jalur sesi lain (patch `/login/` 27 Nov, pemulihan profil 3 Des). Koneksi dan nomor di DB ditukar/diberi label ulang oleh sesi lain setelah 26 Nov.

## Yang dikerjakan sesi ini (semua LIVE sejak 26 Nov)
1. `a037cb8` fix(web): "Refresh code" di dialog koneksi saat error dulu hanya teks `<p>`; kini tombol yang memanggil `requestQr()` (`web/src/features/inbox/ConnectionDialog.tsx`). Deploy run 45806354843 success.
2. `2e18c54` fix(whatsapp): `authTimeoutMs: 120_000` di `new Client({...})`. **Diagnosis di balik commit ini KELIRU.** Akar sebenarnya: WhatsApp Web mengarahkan profil baru ke `/login/` sehingga event `qr` tak pernah keluar, berapa pun timeout (lihat memory `wa-pairing-login-page.md`, fix `f51e9ff`). Nilai 120 detik tidak berbahaya tetapi tidak memperbaiki apa pun; boleh dikembalikan bila mengganggu.
3. Temuan sampingan yang BENAR dan sudah ditangani sesi lain: dialog tanpa `?connect=` menyalakan "WhatsApp utama" yang nonaktif (`767364e`).

## Belum / jangan diulang
- Jangan mengubah `authTimeoutMs` lagi untuk masalah pairing; periksa dulu apakah `WhatsApp QR generated` muncul di log dan `connectionId`-nya benar.
- Dialog "QR is not available" mengirim `qr-refresh` tiap ±3 detik (19 permintaan dalam beberapa menit, 26 Nov): belum diberi backoff. Butir kecil, belum dikerjakan.
- Jangan restart `agnee-app-1` manual; jangan sentuh koneksi company lain. Push selalu lewat akun `agnivedev` (caranya di memory `feedback-commit-push-deploy.md`) dan lewat worktree bersih dari `origin/main`.
- Sesudah deploy, koneksi `ready` bisa butuh beberapa menit pulih dan sempat "tuli"; cek penerimaan pesan (memory `insiden-wa-tuli-setelah-deploy.md`).

## Status sesi
Tuntas untuk tujuan awal. Sisa pekerjaan Bull Babe (XL, uji chat asli, tahap 3, funnel) ada di `OUTSTANDING.md` bagian "Bull Babe / Rosa dan Rose"; tidak ada sub-sesi yang masih berjalan dari sesi ini.
