# Handover: Agnee untuk Bull Babe Capital (WhatsApp, Rosa dan Rose, integrasi member)

Diperbarui: 3 Des 2026 ±23.10 WIB. Ditulis agar bisa dilanjutkan LLM / akun Claude lain tanpa konteks percakapan. Status nomor terbaru juga ada di `HANDOVER.md`.

## Istilah: Rosa dan Rose
Hanny (3 Des) menulis "bull babe rosa dan rose". Di kode, playbook, dan DB tidak ada persona bernama Rose. Yang ada adalah dua nomor WhatsApp yang sama-sama dipanggil Rosa (PR WP bullbabe #42 memetakannya per bahasa): ID = XL +62 877 8072 8233 (`whatsapp-2`), EN = Filipina +63 955 822 4733 (`whatsapp-main`). Dokumen ini membaca "Rosa dan Rose" sebagai kedua nomor itu. Bila Hanny memang ingin nama persona terpisah untuk EN, itu perubahan playbook (`playbooks/bull-babe-capital/umum.md`) dan setelan identitas AI company, belum dikerjakan.

## Sistem
- Repo: `/Users/hannysetiawan/Code/agnive/agnee` (Node/Fastify, whatsapp-web.js 1.34.8 yang DIPATCH, Postgres, React di `web/`). Checkout ini dipakai bersama sesi lain dan sering di cabang lama: baca kode dengan `git show origin/main:<path>`, ubah kode di worktree dari `origin/main`.
- Produksi: `ssh root@94.237.73.190`, app `agnee-app-1`, DB `docker exec agnee-postgres-1 psql -U agnee -d agnee`, compose di `/opt/agnee`.
- Deploy = push ke `main` (workflow "Test & Deploy to Production"), hanya atas "commit push" Hanny. App turun ±2 menit dan semua WA restart. Push memakai akun `agnivedev`.
- **Server = kontainer LXC 1 vCPU / 2 GiB (3 Des).** Batas CPU app di `compose.yml` diturunkan ke 1.0 (`5e4a6cb`); produksi `322935b` (run 47105707832 success; kode terakhir `d4a9bff`). Lihat `HANDOVER.md` dan memory `insiden-lxc-dipotong-3des.md`.
- Jangan restart `agnee-app-1` manual, jangan sentuh koneksi company lain.

## Company Bull Babe
- Company id `6ed7d180-4f40-476f-b02d-c159542e84f4`, owner Agnee `bullbabemedia@gmail.com`.
- AI: `ai_enabled=true` (dicek 3 Des 22.48 WIB), rantai model `openai/gpt-5.4-mini` + `anthropic/claude-haiku-4.5` (sejak insiden gemini-2.5-flash 3 Des). Pairing nomor baru dapat mematikan `ai_enabled` otomatis: cek lagi setiap kali ada nomor yang berpindah `waiting_for_qr` ke `ready`. Menyalakan hanya atas perintah Hanny.

## Nomor WhatsApp (tabel `whatsapp_connections`)
| id | connection_key | nomor | status 3 Des malam |
|---|---|---|---|
| `f46f6dd1-3196-43ac-838f-dd22e424735f` | whatsapp-2 | +62 877 8072 8233 (XL, ID, Rosa) | `disconnected` (3 Des 23.00 WIB). Profil sesi dipulihkan dari backup `-stale-2026-12-03T14-05-18-210Z`; menunggu Hanny membuka `?connect=f46f6dd1-...` |
| `676caf20-e6c2-4d3c-a7c4-ab59c0811855` | whatsapp-main | +63 955 822 4733 (Filipina, EN, Rose), `phone_number` `639558224733@c.us` | `ready` sejak 3 Des 22.23 WIB (pulih dari sesi tersimpan, tanpa scan) |

Hanny memutuskan (27 Nov) slot Filipina tetap aktif walau belum tersambung. Risiko: percakapan yang terikat ke slot ini gagal kirim. Percakapan tidak pernah dipindah antarnomor (di sisi customer itu chat baru dari orang asing).

### Menyambungkan Rosa Filipina
1. Pastikan server tidak sedang kehabisan RAM (`free -m` menunjukkan batas kontainer; ±170 MB tersedia pada 3 Des) dan hanya SATU pairing berjalan. Fix `fef3428` (satu pairing Chromium sekaligus, QR tak di-scan dimatikan setelah 4 menit) sudah live sejak run 47102015017 (`d4a9bff`). Membuka dialog koneksi tanpa `?connect=` menyalakan Chromium untuk lebih dari satu nomor dan memicu insiden 3 Des.
2. Hanny membuka `https://app.agnee.agnive.co/?connect=676caf20-e6c2-4d3c-a7c4-ab59c0811855`. Jangan pakai id `f46f6dd1` (itu XL, sudah `ready`).
3. Pindai QR dari HP +63 955 822 4733 atau pakai "Link with phone number".
4. Pantau: `docker logs --since 3m agnee-app-1 2>&1 | grep -E '676caf20|QR generated|WhatsApp ready|initialization failed'`. Sukses = `WhatsApp ready`, status `ready`, `phone_number` menjadi `639558224733@c.us`. Pakai `ssh -o ServerAliveInterval=30` untuk pemantauan panjang.
5. 27 Nov HP ini sempat dapat "Can't link new devices right now" (pembatasan WhatsApp setelah banyak percobaan) dan "Invalid QR code" untuk QR basi. Saran: tunggu, perbarui WhatsApp, cek Perangkat tertaut (maks 4), coba lagi. Jangan memindai QR berulang pada nomor yang sedang dibatasi.
6. Setelah `ready`: cek `ai_enabled`, lalu satu chat uji.

### Riwayat pairing (jangan ulangi diagnosis lama)
- Pairing baru gagal semua company sejak ±23 Nov karena WhatsApp Web mengarahkan profil belum-login ke `/login/`; patch `patches/whatsapp-web.js/Client.js` via postinstall `scripts/patch-whatsapp-web.cjs` (LIVE f51e9ff). Hapus patch bila rilis whatsapp-web.js baru memuat fix upstream.
- `primaryWaConn` memilih `whatsapp-main` di antara nomor AKTIF (LIVE 767364e).
- Jangan pakai `authTimeoutMs` sebagai solusi (bukan akar masalah).
- 3 Des: tiga Chromium WA sekaligus di server 1 vCPU membuat load 255 dan OOM; `giveUp` di `whatsapp-manager` tidak men-destroy client, jadi Chromium yang "gagal" tetap memakan RAM sampai restart.

## Playbook Rosa (LIVE)
- `playbooks/bull-babe-capital/` (`umum.md`, `README.md`, `produk.json`), di main. Sejak 3 Des `umum.md` memuat bagian funnel WA (edukasi tanpa vs lewat Bull Babe, link `/go/`, daftar dan pindah IB). Memuat ke prod tanpa deploy: salin `umum.md` dan `produk.json` ke `/tmp/bbc-pb/` di server (folder datar), lalu `cd /opt/agnee && docker compose run --rm --no-deps -T -v /opt/agnee/scripts:/app/scripts:ro -v /opt/agnee/src:/app/src:ro -v /tmp/bbc-pb:/app/pb:ro app node scripts/load-playbooks.js pb` (simulasi), ulangi dengan `--apply`, lalu simulasi lagi (harus 0 baris). Judul bagian harus cocok `HEADING_RULES` di `src/playbook-import.js`. Perubahan playbook hanya atas permintaan Hanny.
- Gaya: sapaan "Kak/Kakak" (bukan "kamu"); kalimat risiko "Trading berisiko. Rebate bukan jaminan profit atau pengganti loss." cukup sekali per percakapan; tanpa janji profit; tanpa kata "gagal"/"ditolak"; jangan klaim Connected sebelum data bilang begitu; satu link atau satu pertanyaan per pesan, maksimal dua pilihan (arahan Hanny 1 Des).
- Move IB: Exness/HFM akun lama/KVB/Dupoin/Mahadana tidak punya jalur resmi yang ditemukan; Rosa meneruskan ke tim dan TIDAK mengarang jalurnya. Jalur tercatat: Valetax (Pengaturan Akun > Mitra Saya), PU Prime/Ultima/VT/Vantage (Profile > Transfer IB/CPA).
- Uji model asli lewat `/v1/coach/simulate` belum dilakukan untuk funnel WA (butuh sesi supervisor, `ai_enabled=true`, saldo OpenRouter).

## Integrasi Bull Babe <-> Agnee
**Tahap 1 + 2 (LIVE 27 Nov, `0ddd6d3`):** lead dari WordPress ke `https://app.agnee.agnive.co/webhook/lead` (HMAC, opsi `bb_agnee_webhook_url`) dengan sambutan satu teks (`welcomeText`); event tahap member di tabel `member_funnel` (migrasi 109, 18 baris per 3 Des), tahap pipeline otomatis, pengingat Connect lewat WA 2 dan 72 jam; alat Rosa `cek_member` memanggil `GET .../wp-json/bb/v1/agnee/member?whatsapp=...` (`MEMBER_LOOKUP_URL`, PR WP #52). Chat `@lid` tanpa nomor belum bisa dicari. Merge ke main bullbabe untuk `plugin/**` men-deploy plugin ke situs live otomatis.

**Tahap 3, Connect dari chat (LIVE di kode 28 Nov `e353042`, flag nyala per 3 Des):** alat `ajukan_connect`, `src/member-connect*.js`, endpoint WP `bb/v1/agnee/connect` (`agnee-connect.php`, ikut PR WP #95, merge). Env server: `MEMBER_CONNECT_ENABLED=1`, `MEMBER_CONNECT_URL` dan `MEMBER_CONNECT_SECRET` terisi. Desain: `docs/DESAIN-BULL-BABE-TAHAP3-CONNECT.md`. Belum diuji ujung ke ujung dengan member asli.

**Pagar "chat duluan" (LIVE 3 Des malam, Agnee `d99a5a4` + WP PR #104):** Agnee tidak mengirim sambutan/notifikasi/tindak lanjut ke nomor yang belum pernah menulis (saklar Pengaturan > WhatsApp, bawaan nyala); WP hanya meminta WA untuk nomor yang punya `chat_started` (opsi `bb_agnee_wa_chat_gate`, `1` = nyala). Agnee mengirim `chat_started` saat pesan masuk pertama tercatat, tanpa menunggu AI. Urutan aman sudah dijalankan: Agnee dulu, WP sesudahnya. Belum terbukti dengan chat asli.

**Funnel WhatsApp (LIVE di kode 3 Des 02.53 WIB, PR Agnee #7, merge `d1a5a7b`, migrasi 115 `member_chat_funnel`):**
- Deteksi pesan prefill "saya mau mendaftar akun X" / "I want to register a X account": broker dan bahasa dicatat per chat; EN dibalas full English.
- Tanya-jawab sebagai catatan prompt + alat `catat_funnel`; event `qualified`, `chat_started`, `deposit_reported` ke `bb/v1/agnee/event`.
- Alat `daftar_member` ke `bb/v1/agnee/member-create`: nomor dari JID (tidak pernah dari argumen model), nama + email dibacakan dan disetujui member di pesan baru (ditegakkan kode), idempotency, email mentah dibuang.
- Step `first_trade`, `first_rebate`, `share_invite` (berurutan) dan `idle_14` dari `/webhook/event`. Pengingat Rosa ditahan 20 jam sesudah pesan yang dipicu WordPress (`member_funnel.last_event_at`) supaya tidak dobel.
- Tindak lanjut per tahap (maks 3 sentuhan, 08-20 WIB, jeda acak, STOP atau tangan manusia menahan, templat ID/EN): kode ada, `MEMBER_FOLLOWUP_ENABLED=0` di server, jadi MATI.
- Flag server: `MEMBER_FUNNEL_WA_ENABLED=1`; `MEMBER_FUNNEL_COMPANY`, `MEMBER_EVENT_URL`, `MEMBER_CREATE_URL`, `MEMBER_FUNNEL_SECRET` kosong = diturunkan dari `MEMBER_CONNECT_*` (lihat `.env.example`).
- Sisi WP: PR bullbabe #95 (akun dari chat Rosa, event WA, hash nomor ke CAPI) dan #97 (email ke member di tiap tonggak), keduanya merge 1 Des.
- Bukti: `scripts/sim-bullbabe-funnel.js` + `docs/SIMULASI-FUNNEL-WA-BULLBABE.md` (10 skenario, jalur server sungguhan dengan WordPress palsu bertanda tangan). Belum: model asli, WA asli, WP asli dari chat. `member_chat_funnel` 0 baris per 3 Des.

## Risiko dan pekerjaan terbuka
- Daftar lengkap ada di `OUTSTANDING.md` bagian "Bull Babe / Rosa dan Rose (3 Des)".
- Saldo OpenRouter dipakai bersama semua tenant; habis berarti AI semua tenant diam (insiden 10 Nov, 25 Nov). Cek: `fetch("https://openrouter.ai/api/v1/credits", {headers:{authorization:"Bearer "+process.env.OPENROUTER_API_KEY}})` di dalam container.
- Disk 90% (2,0 GB) per 3 Des; Postgres pernah hilang karena disk penuh (27 Nov). Cek `df -h /` sebelum deploy.
- Bug ambil-alih chat dari HP diperbaiki `a1f2d7c` (LIVE 28 Nov): bukti dengan balasan HP nyata belum ada.
- Memicu AI menjawab chat yang menunggu: POST `/v1/chats/:id/routing` human lalu ai dengan sesi supervisor (API key ditolak 403). Mengirim lewat `/v1/messages/send` mengunci chat ke manusia ±30 menit.
- Tes PHP bullbabe yang gagal di main (bukan harness): `test-signup-instant-welcome`, `test-registration-settings`, `test-broker-fields`, `test-member-email-coverage`.
