# Handover: Agnee untuk Bull Babe Capital (WhatsApp, Rosa, integrasi member)

Diperbarui: 2026-11-27 sore (WIB). Ditulis agar bisa dilanjutkan LLM / akun Claude lain tanpa konteks percakapan. Versi 26 Nov sudah diganti: isinya usang (tautan connect salah, diagnosis timeout keliru).

## Sistem
- Repo: `/Users/hannysetiawan/Code/agnive/agnee` (Node/Fastify, whatsapp-web.js 1.34.8 yang DIPATCH, Postgres, frontend React di `web/`). Checkout ini dipakai bersama sesi lain dan berisi WIP orang lain: jangan `git add` file yang bukan milikmu. Untuk perubahan kode pakai worktree dari `origin/main`.
- Produksi: `ssh root@94.237.73.190`. App `agnee-app-1`, DB `docker exec agnee-postgres-1 psql -U agnee -d agnee`, compose di `/opt/agnee`.
- Deploy = push ke `main` (workflow "Test & Deploy to Production"). App turun ~2 menit dan semua koneksi WA restart. Push pakai akun `agnivedev` (akun `hannyfx20` ditolak 403). Deploy hanya dengan persetujuan Hanny.
- Jangan restart `agnee-app-1` manual. Jangan sentuh koneksi company lain.

## Company Bull Babe
- Company id `6ed7d180-4f40-476f-b02d-c159542e84f4`, owner Agnee `bullbabemedia@gmail.com` (user id `e7217bc6-3a50-442d-9ed0-b0b45c824917`).
- AI: `ai_enabled=true` sejak 27 Nov atas perintah Hanny, model `google/gemini-2.5-flash`, identitas team_member. Dinyalakan lewat SQL (`update companies set ai_enabled=true`); rute admin menolak API key.

## Nomor WhatsApp (tabel `whatsapp_connections`), dua-duanya harus dipakai
| id | connection_key | nomor | status 27 Nov |
|---|---|---|---|
| `f46f6dd1-3196-43ac-838f-dd22e424735f` | whatsapp-2 | 6287780728233 | ready, aktif. Dipakai tim untuk chat manual dan follow-up |
| `676caf20-e6c2-4d3c-a7c4-ab59c0811855` | whatsapp-main | +639558224733 (Rosa) kolom `phone_number` masih nilai lama 639759649865@c.us (nomor Support, usang) | waiting_for_qr, AKTIF, BELUM tersambung |

Hanny memutuskan slot Rosa tetap aktif walau belum tersambung (27 Nov). Dicek 28 Nov 00.30 WIB: 0 error pengiriman untuk company Bull Babe di log 12 jam terakhir, jadi sejauh ini tidak ada pesan Bull Babe yang gagal karena slot ini. (Dugaan awal bahwa error "Nomor 'WhatsApp utama' ... tidak tersambung" berasal dari Bull Babe SALAH: error itu milik company lain, laporan supervisor `52d64437-...`, berulang tiap ~3 menit.) Tetap pantau: bila member baru tidak menerima sambutan, curigai percakapan yang terikat ke slot ini.

### Menyambungkan Rosa (+639558224733)
1. Hanny buka `https://app.agnee.agnive.co/?connect=676caf20-e6c2-4d3c-a7c4-ab59c0811855`. WAJIB pakai `?connect=` dengan id ini. Jangan pakai id `f46f6dd1` (itu nomor 6287780728233 yang sudah ready, memindai di sana akan menyambungkan nomor yang salah).
2. Pindai QR dari HP +639558224733, atau pakai "Link with phone number".
3. Pantau: `docker logs --since 3m agnee-app-1 2>&1 | grep -E '676caf20|QR generated|WhatsApp ready|initialization failed'`. Sukses = `WhatsApp ready` dan status `ready`; kolom `phone_number` harus menjadi `639558224733@c.us`. Pakai `ssh -o ServerAliveInterval=30` untuk pemantauan panjang.
4. 27 Nov 00.20 WIB HP ini dapat "Can't link new devices right now" (pembatasan WhatsApp setelah banyak percobaan); "Invalid QR code" sesudahnya = QR basi. Saran: tunggu beberapa jam sampai 24 jam, perbarui WhatsApp, cek Perangkat tertaut (maks 4), lalu coba lagi. Sampai 27 Nov sore belum ada percobaan sambung yang tercatat di log.

### Riwayat pairing (jangan ulangi diagnosis lama)
- Penyebab pairing baru gagal semua company sejak ~23 Nov: WhatsApp Web mengarahkan profil belum-login ke `/login/`, event `qr` tidak pernah keluar. Bukan Chrome lambat. Patch `patches/whatsapp-web.js/Client.js` via postinstall `scripts/patch-whatsapp-web.cjs` (LIVE f51e9ff). Saat menaikkan versi whatsapp-web.js, cek apakah rilis baru sudah memuat fix upstream lalu hapus patch.
- `primaryWaConn` memilih whatsapp-main di antara nomor AKTIF (LIVE 767364e).
- 6287780728233 berhasil dipasangkan 27 Nov, membuktikan alur pairing pasca-patch jalan.
- Jangan pakai `authTimeoutMs` sebagai solusi (2e18c54 mengubahnya ke 120 dtk; bukan akar masalah).

## Playbook Rosa (LIVE)
- File `playbooks/bull-babe-capital/` (`umum.md`, `README.md`, `produk.json`). Sudah dimuat ke prod dan sudah di main (f8d631c); perubahan berikutnya di-commit hanya bila Hanny minta. README berisi sumber fakta, keputusan terbuka, dan catatan revisi.
- Cara muat tanpa deploy: salin `umum.md` dan `produk.json` ke `/tmp/bbc-pb/` di server (folder datar, tanpa subfolder), lalu `cd /opt/agnee && docker compose run --rm --no-deps -T -v /opt/agnee/scripts:/app/scripts:ro -v /opt/agnee/src:/app/src:ro -v /tmp/bbc-pb:/app/pb:ro app node scripts/load-playbooks.js pb` (simulasi), ulangi dengan `--apply`, lalu simulasi lagi (harus 0 baris). Judul bagian harus cocok `HEADING_RULES` di `src/playbook-import.js`.
- Gaya: sapaan "Kak/Kakak" (bukan "kamu"), kalimat risiko "Trading berisiko. Rebate bukan jaminan profit atau pengganti loss." cukup sekali per percakapan, tanpa janji profit, tanpa kata "gagal"/"ditolak", jangan klaim Connected sebelum data bilang begitu.
- Uji model asli lewat `/v1/coach/simulate` BELUM dilakukan (butuh sesi supervisor dan `ai_enabled=true`, kini terpenuhi).
- Keputusan terbuka Hanny: Move IB Exness/HFM akun lama/KVB/Dupoin/Mahadana belum tercatat; kalimat "kalau loss tetap dapat rebate?"; nomor yang dipromosikan ke member (Support +63 975 964 9865 vs Rosa +63 955 822 4733).

## Integrasi Bull Babe <-> Agnee (LIVE 27 Nov)
- Lead: WordPress mengirim lead ke `https://app.agnee.agnive.co/webhook/lead` (opsi `bb_agnee_webhook_url`, HMAC). Pesan sambutan satu teks dikirim Agnee sebagai `welcomeText` (diatur di tab Integrasi plugin bull-babe-fx-social).
- Event tahap member: tabel `member_funnel` (migrasi 109), tahap pipeline otomatis, pengingat Connect lewat WA 2 dan 72 jam. Agnee commit `0ddd6d3`.
- Alat Rosa `cek_member`: Agnee memanggil `GET https://bullbabecapital.com/wp-json/bb/v1/agnee/member?whatsapp=62...` (HMAC, env `MEMBER_LOOKUP_URL`). Endpoint ada di plugin WordPress, PR `hannyfx20/bullbabe#52`, deploy sukses. Diuji dari container Agnee dengan data asli; email broker disamarkan. Chat `@lid` tanpa nomor belum bisa dicari.
- Merge ke `main` repo bullbabe untuk path `plugin/**` men-deploy plugin ke situs live otomatis (`deploy-wordpress.yml`).
- Belum ada: teks sambutan berbeda per tahap funnel (OTP, atur password, pilih broker) sebagai pesan terpisah; tahap 3 (ajukan Connect dari chat) belum dimulai.

## Risiko dan pekerjaan terbuka (27 Nov)
- Saldo OpenRouter tinggal sekitar $4,37 per 28 Nov 00.30 WIB ($290 kredit, $285,63 terpakai; sekitar $0,44 terpakai sejak saldo diisi (285,19 menjadi 285,63)). Kalau habis, AI semua tenant diam (lihat insiden 10 Nov). Cek: `fetch("https://openrouter.ai/api/v1/credits", {headers:{authorization:"Bearer "+process.env.OPENROUTER_API_KEY}})` di dalam container.
- Disk server 85% (3,1 GB bebas). Insiden Postgres hilang 27 Nov karena disk penuh; cek `df -h /` sebelum deploy.
- Bug ambil-alih chat dari HP (ditemukan 28 Nov, diperbaiki di commit `fix(routing)` branch `fix/phone-reply-claim`; cek apakah sudah deploy): `claimChatForPhoneReply` (`src/server.js`) menyimpan routing `mode: 'human'` tanpa penanggung jawab, padahal CHECK `conversation_routing_check` mewajibkan (`handling_mode = 'ai' OR assignee_user_id IS NOT NULL`). Akibatnya 104 error di log 12 jam, chat tetap mode AI, dan AI Bull Babe bisa menjawab customer yang sedang dibalas staf dari HP. Perbaikan: penanggung jawab = anggota aktif paling berwenang (owner/admin/supervisor dahulu), tanpa notifikasi tugas (`silent`); `listTasksAwaitingReply` kini menghitung `phone_replies` supaya tidak ada peringatan SLA palsu. Sesudah deploy, verifikasi: `docker logs --since 30m agnee-app-1 2>&1 | grep -c "conversation_routing_check"` harus 0, dan chat yang dibalas dari HP berpindah ke mode human. Catatan: chat yang diambil alih tercatat atas nama owner/supervisor sampai penyapu mengembalikannya ke AI, jadi hitungan "chat terbuka" owner di laporan performa ikut naik sementara.
- `member_funnel` berisi 2 baris (keduanya `processing`) per 28 Nov.
- Memicu AI menjawab chat yang menunggu: POST `/v1/chats/:id/routing` human lalu ai dengan sesi supervisor (API key ditolak 403). Mengirim lewat `/v1/messages/send` mengunci chat ke manusia sekitar 30 menit.
- Tes PHP bullbabe yang masih gagal di main (bukan harness): `test-signup-instant-welcome` (baris robot milik user lain), `test-registration-settings` (teks menyebut nama broker), `test-broker-fields` ("verifikasi tim"), `test-member-email-coverage` (wizard prototype). Perbaikan harness `test-notify-events` sudah di-merge (PR #53).
