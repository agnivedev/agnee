# Handover · Agnee
Diperbarui: 10 Des 2026 oleh sesi "Agnee · Supervisor (induk)" (prod `1cf4ada`: Classai cadangan, kanal + posting grup Telegram, pustakaopit; sidebar dirapikan dan 23 sesi selesai diarsipkan). Sebelumnya 10 Des (bagian Posting grup Telegram, sesi telegram-pustakaopit) dan 8 Des (sinkron ke `ebd2ffa`: P1–P4, kontrak integrasi, harga ke Topik, penjaga bocoran, gambar panduan). Catatan 3 Des ke bawah dipertahankan di "Status lama"; riwayat penuh versi lama: `_arsip/` di checkout utama.

## Cara pakai
Sesi baru: baca file ini, lalu `OUTSTANDING.md`. Cek live sebelum mengikuti catatan (perintah di bagian Akses). Akhiri sesi dengan skill `handover`.

**Peringatan checkout:** folder ini (`~/Code/agnive/agnee`) ada di cabang lama `fix/wa-tuli-watchdog`, 212 commit di belakang `origin/main`, dan berisi WIP sesi lain di `src/`, `web/`, `package*.json`. Baca kode terbaru dengan `git show origin/main:<path>`; kerja kode di worktree baru dari `origin/main`.

## Status sekarang (10 Des 2026)
**Prod = `origin/main` `1cf4ada`** (run 48451134729 success 10 Des 01.46 UTC; dicek 10 Des: disk 89% sisa 2,2 GB). Sejak `ebd2ffa` masuk: cadangan Classai saat OpenRouter 402 (PR #12/#13) + alert saldo Classai `d3a7944`, kanal Telegram `b43906e`, posting grup Telegram terjadwal + tenant pustakaopit `1cf4ada` (PR #15, migrasi 127). Detail per fitur di bagian masing-masing di bawah.

**Sesi dan sidebar (10 Des, Mac ini):** induk = "Agnee · Supervisor (induk)" (`local_6675e0b3-…`), satu section sidebar "Agnee". Sesi lama tidak bisa disarangkan ulang; sesi Agnee baru dimulai dari induk supaya tersarang. Diarsipkan 8–10 Des karena tuntas (23 sesi): audit stuck/lambat, fix slash, P1, P2, P4, brainstorm, Bull Babe WA, "Error", Database chat history recall, Rosa untuk Bull Babe Agnee, DFD eksekutif, DEALPOS stock (+ DFD alur), Percakapan manajemen Bestseller (+ Bereskan grup Manajemen), Analisis chat grup, Agnee selesai diarsipkan, BEWEIX lifetime, Pelatihan AI CS, Fitur bukti transfer, Free ongkir, Rapihkan tab, ESBEJE funnel. **Masih terbuka:** "Playbook balasan pinjol mengancam" (uji 10 kasus gagal karena saldo, playbook belum di-commit). Pekerjaan sisa dari sesi yang diarsipkan sudah ada di `OUTSTANDING.md`.

**Uji P2 di Bull Babe (disiapkan 8 Des, menunggu Hanny):** semua saklar P2 Bull Babe masih mati, departemen Management/Product/Procurement tanpa anggota, saldo OpenRouter ±$1. Pilihan: (a) nyalakan cari dulu + penjaga janji + kabar tunggu 5/60 + staf diam 30 (web umum tidak) dan masukkan Hanny ke Management, (b) saklar saja, (c) isi saldo dulu. Saklar berlaku untuk seluruh company. Uji dari nomor HP Hanny ke nomor Rose; 4 skenario: jawab sendiri, tanya balik sekali, penjaga janji, ke tim + kabar tunggu; nilai lewat tabel `ai_behavior_events`.

### Status 8 Des 2026
Sesi supervisor mengoordinasi sub-sesi; semua kode dikerjakan di sesi terpisah, push/deploy hanya atas "commit push" Hanny. Prod terakhir = `origin/main` `ebd2ffa` (run 47875130612 success, dicek 8 Des: app/mcp healthy 18 jam, migrasi terakhir 125, tabel `tasks` ada, disk 89% sisa ±2,2 GB, batas deploy 2 GB, `nproc` 1).

**LIVE dan terverifikasi (deploy 6 Des):**
- `7887aa8` Audit stuck & lambat: 13 temuan (index chat migrasi 117, `statement_timeout` 60 dtk, pemulih nomor `error` `src/wa-error-recovery.js`, dialog Connect jujur) + gerbang memori Chromium (`src/memory-gate.js`, volume `/host-cgroup`; `WA_CHROMIUM_LEAN=0` mematikan). Dokumen: `docs/AUDIT-STUCK-LAMBAT-2026-12-04.md`.
- `2d0e33c` Fix saran "/" tidak galat tanpa pesan customer di DB + status memuat bertahap di panel percakapan.
- P1 departemen (11 commit, `6496e1e`): 8 temuan audit grup ESBEJE 18 Nov ditutup (detail susulan, relay, catatan staf, kabar tunggu ganda, janji kosong, pengingat berhenti saat staf menangani, alamat Kp./Ds./Kec.). Status: `docs/P1-DEPARTEMEN-2026-12-04.md`. Tanpa saklar. BELUM diuji model/WA asli.
- P2 core fix F0-F1 (`b278a97`, migrasi 118): cari dulu sebelum tanya tim, kabar tunggu (5 mnt jam kerja / "besok jam X" di luar jam kerja), kabar saat staf diam, penjaga janji, deflection; layar di kartu "AI tidak menebak". SEMUA saklar MATI bawaan, jadi belum mengubah klien mana pun. Status dan cara menyalakan: `docs/P2-CORE-FIX-F0-F1.md`. Rollout disarankan: putar ulang offline dulu, urutan Beweix, TM, agnive-hanny, Rosa, ESBEJE.

**LIVE 7 Des 2026 08.20 WIB: `b09f8de` (run 47727456689 success, test + deploy; migrasi 119 `tasks` terpasang, tabel kosong; app/mcp healthy, Rose `ready`):**
- P4 Tasks dua arah: commit `558f9d8` (17 file, migrasi 119 `tasks`), tes dijalankan ulang oleh supervisor dengan Postgres lokal sebelum push. Alat `buat_tugas` (AI ke departemen), task manusia ke AI lewat penyapu `sweepTasks`, layar Tasks 5 tab. Saklar `aiTaskCreate`/`aiTaskRun` mati bawaan. Status + 4 keputusan menunggu Hanny: `docs/P4-TASKS-2026-12-06.md` (di cabang itu).

**LIVE 7–8 Des 2026 (urut deploy):**
- `b09f8de` P4 Tasks dua arah (migrasi 119, saklar mati), `c1e0630` P3 follow-up general (migrasi 120, kartu mengikuti fitur aktif company, perilaku TM tidak berubah).
- `60b77cb` Kontrak integrasi pihak ketiga v1.0 (`docs/KONTRAK-INTEGRASI.md`, migrasi 121 `integration_installs` + 122): paket zip deklaratif, penjaga angka/status generik, layar Pasang integrasi (unggah hanya platform admin).
- `555673d` (run 47844690365): harga hanya dari Topik playbook atau integrasi, bukan dari Umum (migrasi 123 netralkan saklar `allow_playbook_prices`, 124 Topik bawaan); harga TM, Bull Babe, ESBEJE dipindah ke Topik lewat `scripts/move-prices-to-topic.js` (cadangan `/opt/agnee/backups/harga-ke-topik/`); `INTEGRATION_CONTRACT_COMPANIES=*` di `.env` server (salinan lama `/root/agnee-env-backup-pre-kontrak-*`). BELUM diuji dengan model asli: balasan harga TM/Bull Babe/ESBEJE sesudah kontrak nyala.
- `c3addf2` + `f8157b7`: saran "/" tetap jalan saat saklar AI mati, sejalur dengan balasan otomatis, cache saran dibuang saat chat berubah.
- `d59dce6`: alasan internal hasil alat tidak lagi sampai ke customer (`src/internal-leak-guard.js`, field `rahasia`), semua company.
- `ebd2ffa`: Latih AI > tab "Gambar panduan" + alat `kirim_gambar` (migrasi 125, maks 2 gambar/balasan); pagar akhir buang pertanyaan ulang yang sudah dijawab dan menyisipkan "(jangan kirim password ya)". Produksi 0 gambar sampai Hanny mengunggah; belum diuji ke Rose di WA asli.

**Aturan produk baru (Hanny 7 Des):** tidak boleh fitur atau kode khusus satu-dua company; beda antar company hanya lewat data dan setelan (memory `feedback-tanpa-fitur-khusus-company.md`). Utang yang ada, jangan ditiru: migrasi 122 `UPDATE ... slug='esbeje'`, alat member/Connect Bull Babe digating env ke satu company, allow-list chat NERVA.

**Plan mode chatbot** (`docs/PLAN-MODE-CHATBOT-2026-12-04.md`, versi terbaru ada di `origin/main`; salinan untracked di checkout ini usang): P1, P2, P3, P4 LIVE (saklar P2/P4 mati). Belum dimulai: P5 (persona + kontak karyawan/vendor), lalu P6 lapisan prompt, P7 mode pack Sales+CS (butuh P5+P6), P8 mode per chat, P9-P11. Cabang lokal `claude/mode-chatbot-f1` (`2da41d9`) hanya pembawa dokumen rencana, belum push; isinya sudah diambil P2/P4, boleh dibuang.

**Nomor WA Bull Babe:** Rose/Filipina `whatsapp-main` `ready` (dicek 6 Des 15.15 UTC). Rosa/XL `whatsapp-2` `disconnected` sejak 4 Des 12.10 WIB; Hanny menunda ("Nanti"), perlu buka `?connect=f46f6dd1-3196-43ac-838f-dd22e424735f` (mungkin QR). Host LXC masih 1 vCPU / 2 GB, disk 89% (sisa ±2,3 GB; batas deploy 2 GB, `DEPLOY_MIN_FREE_MB`): deploy berikutnya makin dekat ke batas, cek `df -m /` dulu.

## Cadangan Classai saat saldo OpenRouter habis (9 Des 2026, sesi "fallback-claude-credits", PR agnivedev/agnee#12)
"classai" di permintaan Hanny 7 Des ("pakai classai api balance sebagai fallback") = **Classai Router**
(router.classai.id, saldo rupiah), bukan Anthropic Console. Bila OpenRouter menolak karena kredit (HTTP 402),
`generateReply` (dengan/tanpa alat) dan `describeImage` pindah ke Classai lewat format Anthropic Messages
(`src/anthropic-fallback.js`, `@anthropic-ai/sdk` 1.14.0, base URL `https://router.classai.id`). Galat model biasa
tetap lewat rantai OpenRouter. Biaya dicatat `classai/<model>` (kredit dikonversi ke USD), alert saldo OpenRouter
tetap bunyi (`onProviderFallback`). Env server: `CLASSAI_API_KEY` + `CLASSAI_FALLBACK_MODEL=claude-haiku-5.5` sudah
diisi Hanny 9 Des lewat skrip tuntun (cadangan `.env` lama di `/root/agnee-env-backup/`). Uji langsung dari server
9 Des: panggil alat -> hasil alat -> jawaban lewat Classai lulus. Alternatif `ANTHROPIC_API_KEY` bila Classai kosong.
PR #12 LIVE 9 Des (run 48265466428 success). PR #13: model cadangan mengikuti tingkatan model company (Low/Medium/
High/Top, kolom `classai` di `src/model-tiers.js`) dan model supervisor eskalasi (`escalatedFrom`), di-merge 9 Des.

## Kanal Telegram (9 Des 2026, sesi "telegram-channel", di-push ke `main` atas "commit push" Hanny)
Bot Telegram per company di dalam Agnee (pemicu: ebook TAHAN LAMA, Fera @binirasaaniani; Meta Ads -> Mayar -> Telegram
VIP), generik tanpa kode khusus company. Layar: Pengaturan > **Kanal** (tab "Nomor WhatsApp" diganti nama; Telegram
bukan Integrasi). Isi: sambung token BotFather, saklar bot/DM/grup, link VIP Mayar, posting terjadwal 60/25/15,
antrean konten, channel terdeteksi otomatis saat bot dijadikan admin. Migrasi 126 (`telegram_bots`, `telegram_buyers`,
`telegram_content_queue`, `telegram_chats`). `npm test` 2227/2227. Belum diuji dengan token bot asli, webhook Mayar
asli, maupun model asli; chat Telegram belum tampil di Inbox. Detail: `docs/TELEGRAM.md`. Cara Fera menyambung:
akun supervisor -> BotFather token -> Kanal -> jadikan bot admin channel -> Muat ulang -> pilih channel -> isi antrean.

## Posting grup Telegram terjadwal + Pustaka Opit (10 Des 2026, LIVE `1cf4ada` PR #15, run 48451134729)
Lanjutan kanal Telegram untuk tenant baru `pustakaopit` (grup privat "Pustaka Opit VIP", bot @puspa_pustakaopit_bot).
Basis `origin/main` `d3a7944` (cabang `claude/tahap4-trade-nudge` bukan lebih baru: 7 commit di belakang main).
Generik, tanpa kode khusus company: jadwal jam tepat, HTML Telegram, album cover, templat disetujui sekali, setup
trading wajib disetujui orang (juga CHECK DB), mode `dry_run` bawaan bot baru, kata terlarang per company, laju per
grup, migrasi 127. Layar di Pengaturan > Kanal. Skrip antrean harian `scripts/telegram-daily-plan.js`, tenant draft
`knowledge/clients/pustakaopit/`. Tes: 55 tes Telegram lulus dengan Postgres lokal. Layar dicek di server lokal.
Belum: token asli, grup tes, deploy. Langkah pasang + env: `docs/TELEGRAM.md` bagian "Posting grup terjadwal".
Token Puspa sekarang dibaca plugin Claude lewat getUpdates: sambungkan dengan `webhook:false`, jangan salin token.

## Status lama (3 Des 2026 dan sebelumnya, tetap berlaku kecuali tertulis lain)
- **Bull Babe nomor WA:** Rose = Filipina +63 955 822 4733 (`whatsapp-main` `676caf20`) `ready` sejak 22.23 WIB, dipulihkan dari sesi tersimpan (status DB di-set `ready` lalu auto-resume saat deploy `2a9df3f`; tanpa scan). Rosa = XL +62 877 8072 8233 (`whatsapp-2` `f46f6dd1`) `disconnected`: profil sesinya dipulihkan 3 Des 22.49 WIB dari backup `...-2-stale-2026-12-03T14-05-18-210Z` (satu-satunya backup dengan penanda login `last-wid-md`; salinan identik 533 file), profil gagal sebelumnya disimpan sebagai `...-2-replaced-2026-12-03T15-49-39`. **Belum dinyalakan**: Hanny buka `?connect=f46f6dd1-3196-43ac-838f-dd22e424735f`; kalau sesi masih diterima WhatsApp, tersambung tanpa QR, kalau tidak, muncul QR. `ai_enabled` Bull Babe = true (cek lagi setelah XL ready). `member_chat_funnel` masih 0 baris.
- **Akar insiden WA 3 Des:** (1) kode lama mengkarantina profil sesi (pindah ke `-stale-`) tiap nomor berstatus `error` dibuka lewat dialog QR, walau errornya hanya Chromium kehabisan CPU/RAM; sesi XL terbuang 6 kali dan Citilux sekali. Fix `1cdbe89` LIVE (`quarantineIfCorrupt`: galat sementara mempertahankan profil, maks 3 percobaan beruntun tanpa `ready`). (2) Host LXC 1 vCPU / 2 GiB dan 4 container `agnive-beta-worker*` crash-loop (>1.200 restart) memakan CPU; keempatnya dihentikan atas perintah Hanny lewat sesi audit (DB `insight-db` mereka mati). Sesudahnya RAM tersedia ±850 MB, load <0,5.
- **Pagar "chat duluan" LIVE `d99a5a4` (run 47133896752):** semua company, saklar "Hanya hubungi nomor yang sudah chat duluan" di Pengaturan > WhatsApp (kartu Nomor, di bawah saklar rotasi), bawaan nyala (migrasi 116 `outbound_requires_inbound`, 14/14 company nyala). Sambutan lead form, event/sambutan member WordPress, dan tindak lanjut funnel member ditahan (`reason: no_inbound`) bila nomor tak punya pesan masuk (`@c.us` atau `@lid` lewat `lid_phone_map`); gagal baca = tahan; broadcast tidak terpengaruh. Akibat untuk company lain: sambutan lead dari form ikut ditahan sampai nomornya chat duluan, matikan saklar per company bila perlu.
- **`chat_started` ke WordPress Bull Babe dikirim saat pesan masuk pertama tercatat (`d99a5a4`)**, tanpa menunggu AI; penanda `chat_started_sent_at` sama dengan jalur AI. Sisi WP: PR bullbabe #104 (WA dari WP hanya untuk nomor dengan `chat_started`, opsi `bb_agnee_wa_chat_gate`) dan #107 (form check robot berhenti saat registrasi off) sudah merge dan deploy 3 Des malam. BELUM terbukti dengan chat asli.
- **Saringan Saluran `2a9df3f` LIVE (run 47135836771, sesi audit):** AI tidak membalas `@newsletter`, `@broadcast`, `status@` (agnive-hanny mengirim 328 balasan ke Saluran 21 Nov–2 Des). Laporan audit lengkap: `docs/AUDIT-PRODUKSI-2026-12-03.md`.
- **Merge-all 3 Des malam:** PR Agnee #4 (tautan app NERVA Retail di jawaban + dokumen NervAgent) dan #5 (dokumen aktivasi Connect tahap 3) digabung dengan dokumen ini dalam satu push (cek `gh run list`); PR #3 (reply-only-guard) ditutup, digantikan `d99a5a4`. Cabang usang diarsipkan sebagai tag `archive/*` (lihat tabel).
- **Saldo OpenRouter** terakhir ±$1,29 (3 Des 21.10); belum dicek ulang. Habis = AI semua company diam.
- **Fitur slash (`f9e46f2`) dan dialog QR antre (`e9bff65`)** LIVE; belum diuji dengan model/WA asli.
- **Deploy 28 Nov malam `e353042`** (run 46166163776 success, migrasi 112): tahap 3 Bull Babe (alat `ajukan_connect`, `src/member-connect*.js`) dan penjaga balasan otomatis WA Business/robot (pesan otomatis tidak dibalas AI, semua company). Tahap 3 kini bernyala di server (`MEMBER_CONNECT_ENABLED=1`, URL dan secret terisi); belum diuji ujung ke ujung dengan member asli.
- **Produksi (29 Nov, ringkas):** `6b2bcf0` (nomor WA promosi per bahasa, migrasi 113) dan `1a803fe` (laporan supervisor, migrasi 114) sudah live; cek SHA live dan hasil run dengan perintah di bagian Akses.
- **Laporan supervisor (29 Nov, sesi "Agnee Supervisor"):** penerima aktif hanya Citilux (3 orang: 2 harian, 1 mingguan); Beweix 2 orang `off`; ESBEJE dan Bull Babe belum punya penerima. Laporan Citilux TIDAK terkirim sejak 20 Nov karena WhatsApp utama Citilux `waiting_for_qr` sejak 26 Nov (inbox Citilux juga tidak bisa mengirim). Sebelum fix, sweeper menyusun ulang laporan + memanggil model tiap 10 menit lalu gagal kirim: ±3.600 panggilan `supervisor_report` 15–27 Nov (±$3,6). Fix `1a803fe`: cek nomor dulu tanpa efek samping (`outboundNotReadyError` di `src/server.js`), tidak siap = laporan tidak disusun; gagal lain dijeda 1 jam (`retry_after`); `last_error`/`last_failed_at` tampil merah di Pengaturan > Laporan; log sekali per penyebab; "Kirim sekarang" menjawab 409 dengan nama nomor; kunci teks `report.lastSent` yang hilang ditambahkan. Commit lanjutan hanya merapikan komentar (tanpa ubah perilaku).
- **Follow-up otomatis belum general:** kartu Pengaturan > Follow-up menampilkan tahap khusus alur order ESBEJE (ringkasan order, proforma, menunggu pembayaran) ke semua company, dan tab Jadwal membingungkan (Hanny 29 Nov: 1 kartu seharusnya 1 tahap Funnel; tombol "+ Send" tak jelas; dua tombol simpan). Dikerjakan sesi "Follow-up otomatis: tahap umum, bukan khusus ESBEJE" (desain diusulkan ke Hanny dulu, belum dibangun).
- Deploy 28 Nov berurutan, semua `success`: a1f2d7c (balasan staf dari HP mengambil alih chat), d6cad83 (playbook Rosa: Ganti akun, MT4→MT5), cb6d2ea (sambutan Rosa per langkah funnel member), ae47613 (penanda `[DIAM]` + pemilih produk), 5f726e7 (follow-up v2).
- **Bull Babe (Rosa):** AI menyala sejak 27 Nov sore (`ai_enabled=true`, model `google/gemini-2.5-flash`). Nomor XL pernah kena ban WhatsApp 28 Nov (appeal oleh Hanny; hasilnya tidak tercatat, kini `ready`). Slot Filipina tetap aktif walau belum tersambung (keputusan Hanny 27 Nov). Funnel member tahap 1 sampai 3 dan funnel WA (di atas) LIVE di kode.
- **ESBEJE (Agnes), dicek 28 Nov:** paket `trial` sampai 31 Des 2026 (bukan suspended). Agnes diam sejak 19 Nov karena `ai_enabled=false` (pengubahnya tidak tercatat) dan WhatsApp utama `waiting_for_qr` sejak 21 Nov. 28 Nov atas keputusan Hanny: `ai_model_chain` = `openai/gpt-5.4-mini`, `anthropic/claude-haiku-4.5`. Saklar AI dinyalakan SETELAH tim ESBEJE scan QR, karena kode mematikan AI otomatis saat nomor berpindah dari `waiting_for_qr` ke `ready`. Skor keyakinan berjalan mode shadow (a5d9c6b). Audit grup 18 Nov: 8 masalah belum diperbaiki.
- **WhatsApp pairing:** patch whatsapp-web.js 1.34.8 untuk halaman `/login/` LIVE (f51e9ff). Hapus patch bila rilis npm baru sudah memuat fix upstream.
- **Keputusan Hanny 28 Nov (popup 7 butir):** (1) commit push tahap 3 + penjaga balasan otomatis, SELESAI `e353042`; (2) plugin WP Bull Babe di-merge SETELAH slot Rosa tersambung; (3) ESBEJE: nyalakan AI + ganti model, AI menunggu scan QR; (4) model ESBEJE `openai/gpt-5.4-mini` + cadangan `anthropic/claude-haiku-4.5`, SUDAH di prod; (5) `LLM_MAX_TOKENS` tetap 2000; (6) pinjol: uji chat dulu baru commit; (7) dokumen ikut deploy, SELESAI.
- **Saldo OpenRouter:** Hanny top up 28 Nov; saldo sudah dua kali habis (10–11 Nov, 25 Nov) dan mematikan AI semua company. Cek sebelum simulasi.
- Playbook pinjol `agnive-hanny`: revisi "sisi manusiawi" (`pinjol.md`) dimuat prod 28 Nov; uji chat BELUM jalan karena panel Browser login sebagai Bull Babe, sesi "Pinjol playbook: sisi manusiawi" menunggu Hanny login sebagai anggota `agnive-hanny`. File belum di-commit (untracked di checkout ini).
- Dokumen: 28 Nov `LLM_SETUP.md`, `TEST_DEPLOY.md`, `docs/WORK_HISTORY.md` dipindah ke `_arsip/` (isi sama, hanya tautan relatif diperbaiki); `README.md`, `PROJECT.md` diperbarui; `CLAUDE.md`, `HANDOVER.md`, `OUTSTANDING.md` baru. Di-commit ke `main` lewat cabang `docs/handover-281126`.

## Cabang, PR, deploy
| Cabang / worktree | Isi | Status |
|---|---|---|
| `main` | semua fitur live; terakhir `1cf4ada` (10 Des 2026) | cek `git log -1 origin/main` dan SHA prod |
| `claude/p4-tasks-b73d96` (worktree `p4-tasks-b73d96`) | P4 Tasks dua arah `558f9d8`, migrasi 119 | LIVE `b09f8de`; worktree boleh dibersihkan |
| worktree `fix-stuck-lambat-3ba240`, `silly-mclaren-e29cad` (slash), `p1-departemen-a68f40`, `p2-core-fix-233fa0` | isinya sudah di `main` | boleh dibersihkan (`git worktree remove`) setelah sesinya diarsipkan |
| checkout ini `fix/wa-tuli-watchdog` | WIP sesi lain di `src/`, `web/`, `package*.json` | jangan commit dari sini; pemilik WIP memutuskan |
| tag `archive/feat-simpan-global`, `archive/feat-landing-warna-kuota` | tombol "Simpan perubahan" global (Settings) + WIP inbox lama, basis 238 commit di belakang main | TIDAK di-merge (konflik besar); ambil ulang fitur bila masih mau |
| tag `archive/feat-reply-only-guard` | reply-only per company (PR #3, migrasi 115 bentrok) | ditutup, digantikan `d99a5a4` |
| tag `archive/nerva-all-chats-role`, `archive/nerva-usecase-docs-lama` | mode sementara `NERVA_ALL_CHATS_ROLE`, dokumen NervAgent versi lama | tidak di-merge; dokumen baru ikut PR #4 |
| repo bullbabe | PR #104, #106, #107 merge 3 Des malam (deploy plugin otomatis); `fix/php-tests`, `claude/pengingat-kakak` | dua cabang terakhir belum di-merge |
| worktree `.claude/worktrees/*`, `../agnee-*` | fitur yang sudah di main | dibersihkan 3 Des malam (`git worktree remove` hanya yang bersih); yang kotor dibiarkan, lihat `git worktree list` |

**7 Des 2026 (Mac ini):** app di Mac ini hanya melihat dua sesi: "Agnee · Utama (Supervisor outstanding)" (`local_026d0422-…`, induk Agnee sekarang) dan "SUPERVISOR · Semua outstanding + audit MD (7 Des)" (`local_aecd8f79-…`, repo `bullbabe`, induk sisi WP/iklan Bull Babe). Sesi lama di bawah ini (judul "Agnee · Supervisor", "Agnee · Utama", sub-sesi P1/P2/P4, Bull Babe, pinjol) ada di Mac/akun lama dan tidak bisa di-rename atau diarsipkan dari sini. Sub-sesi baru dari induk ini diberi judul `Agnee · <topik>`.

Sesi di sidebar app (Mac lama): **"Agnee · Utama" (sesi induk semua pekerjaan Agnee sejak 3 Des; sub-sesi yang dimulai dari sana dinamai `Agnee · <topik>`, memory `feedback-sesi-utama-agnee.md`)**; section **Agnee** (dibuat ulang 3 Des) berisi Agnee · Utama, "Loading messages untuk nomor terkait" dan "Agnee update untuk Rosa" (sesi lama tidak bisa dinested lewat tool, hanya dikelompokkan). Diarsipkan 28 Nov karena selesai: "Playbook · Ganti akun & MT4→MT5 Rosa", "Agnee · Penjaga balasan otomatis WA Business". Masih terbuka: "Agnee untuk Bull Babe" (induk), "Integrasi · Tahap 3" (sisi WP), "Integrasi · Sambutan & pengingat" (plugin nomor Rosa), "Bullbabe WP · Perbaiki 4 tes PHP", "WhatsApp · Sambungkan Rosa", "Playbook template pinjol" + "Pinjol playbook: sisi manusiawi" (uji chat).

**Sesi samping "Bull Babe: aktifkan WhatsApp" (dari induk "Error", grup "Agnee · Supervisor", 26 Nov), DITUTUP 7 Des 2026:** tujuan tercapai, Rose/Filipina +63 955 822 4733 (slot `676caf20`) `ready` sejak 6 Des 16.17 UTC dan aktif (dicek langsung 7 Des; prod `b278a97`). Dua fix sesi itu LIVE: `a037cb8` (tombol "Refresh code" di dialog koneksi error) dan `2e18c54` (`authTimeoutMs` 120 dtk; diagnosisnya keliru, akar sebenarnya halaman `/login/`, fix `f51e9ff`, nilai itu tak berguna tapi tak berbahaya). Catatan: `docs/handover/HANDOVER-SISTEM-20261126-BULLBABE-WA-PAIRING.md`. Sub-sesi: tidak ada yang berjalan. Slot XL `f46f6dd1` masih `disconnected` sejak 4 Des (butir XL di bawah tetap berlaku).

## Menunggu pemilik
- [x] "commit push" P4 + sinkron dokumen (Hanny 7 Des): LIVE `b09f8de`, run 47727456689 success, migrasi 119 ada.
- [x] Empat keputusan P4 diputuskan Hanny 7 Des: semua sesuai bawaan yang sudah live (task untuk AI hanya supervisor; 10 eksekusi AI/hari/company; AI hanya kirim ke chat yang sudah menulis duluan; tenggat task tanpa jam ikut SLA per prioritas). Kode tidak berubah; teks "menunggu Hanny" di `docs/P4-TASKS-2026-12-06.md` diperbarui di push berikutnya.
- [ ] Isian kebijakan toko ESBEJE untuk P1 (alamat, jam, kebijakan retur/garansi).
- [ ] Keputusan: naikkan host LXC (min. 2 vCPU / 4 GB) atau `mem_limit` app; nomor `is_active=false` dibiarkan jalan atau dimatikan total.
- [x] P3 LIVE 7 Des `c1e0630` (kartu otomatis sesuai fitur; arahan umum ikut berlaku untuk TM, disetujui Hanny). P5 belum.
- [ ] Nyalakan saklar P2/P4 per company hanya setelah putar ulang offline dan atas perintah Hanny.
- [ ] Satu chat asli ke Rose/Rosa untuk membuktikan `chat_started` sampai ke WP (`member_chat_funnel.chat_started_sent_at` terisi, user meta `bb_wa_funnel` di WP).
- [ ] Tim Citilux scan QR WhatsApp utama (`waiting_for_qr` sejak 26 Nov); sampai itu laporan supervisor dan balasan inbox Citilux tidak terkirim.
- [x] Desain follow-up general disetujui dan LIVE sebagai P3 (`c1e0630`, 7 Des).
- [ ] Tim ESBEJE scan QR WhatsApp utama, lalu nyalakan AI ESBEJE (sudah disetujui Hanny 28 Nov).
- [ ] Kunci Lalamove production, rekening ESBEJE, alamat toko Cisauk.
- [ ] **Hanny: buka `https://app.agnee.agnive.co/?connect=f46f6dd1-3196-43ac-838f-dd22e424735f` (XL / Rosa).** Profil sesi sudah dipulihkan dari backup; bila WhatsApp masih menerimanya, tersambung tanpa QR, bila tidak, pindai QR dari HP XL. Sesudah `ready`: cek `ai_enabled` Bull Babe.
- [ ] **Hanny: top up saldo OpenRouter** (terakhir ±$1,29 per 3 Des 21.10; biaya model baru ±2–3 kali lipat).
- [ ] Hanny/orang server: bila host dikembalikan ≥ 2 vCPU, naikkan lagi `cpus` app di `compose.yml` ke 1.75 (sekarang 1.0).
- [x] Hanny (3 Des): Rose = nomor Filipina (EN, +63 955 822 4733, `whatsapp-main`); Rosa = nomor XL (ID). Bukan persona baru; playbook tetap satu persona Rosa.
- [ ] Hanny: nyalakan tindak lanjut per tahap Bull Babe (`MEMBER_FOLLOWUP_ENABLED=1`) hanya setelah uji model asli; sekarang MATI.
- [ ] Login di panel Browser sebagai anggota `agnive-hanny` supaya sesi pinjol bisa menjalankan uji chat.
- [ ] Uji tahap 3 (ajukan Connect dari chat) dengan member asli; flag sudah nyala, endpoint WP `bb/v1/agnee/connect` sudah di main bullbabe (PR #95).

## Jangan diulang / hati-hati
- Nomor berstatus `error`/`disconnected` TIDAK di-auto-resume saat app start (`listAllWhatsappConnections` hanya `ready`/`authenticated`). Untuk menyalakan dari sesi tersimpan tanpa restart manual: buka dialog `?connect=<id>` (kode `1cdbe89` tidak lagi membuang profil), atau set status `ready` di DB sebelum deploy berikutnya. Backup profil `-stale-*` di volume `agnee_whatsapp-session` jangan dihapus sebelum nomornya `ready`; cek penanda login dengan `grep -a last-wid-md` di `Default/Local Storage/leveldb`.
- Jangan restart `agnee-app-1` manual, jangan `down -v`, salin `docker logs` sebelum menghapus container. Postgres sudah tiga kali hilang (7 Okt, 8 Okt, 27 Nov disk penuh).
- Jangan `gh run rerun` saat ada deploy lain jalan; run yang tertunda dibatalkan oleh push lebih baru, cek `merge-base --is-ancestor`.
- Push pakai akun `agnivedev` (akun `hannyfx20` ditolak 403). Jangan push ke remote `deploy`.
- SQL langsung ke `conversation_routing` tidak membersihkan cache; pakai API `/routing`. Kirim lewat `/v1/messages/send` mengunci chat ke manusia 30 menit.
- Jangan nyalakan `ai_enabled` company mana pun tanpa perintah Hanny; jangan sentuh koneksi WA company lain.
- Rosa: sapaan "Kak/Kakak", kalimat risiko cukup sekali, jangan mengarang jalur Move IB broker (Exness/HFM/KVB/Dupoin/Mahadana diteruskan ke tim).
- Server = kontainer LXC 1 vCPU / 2 GiB per 3 Des: jangan menyalakan dua Chromium WhatsApp sekaligus, jangan `docker start` clipper/insight sebelum RAM host kembali, dan baca `nproc` serta `memory.max` (bukan `free`) bila WA crash "Page crashed!". Memory proyek: `insiden-lxc-dipotong-3des.md`.
- Uji model dengan prompt besar (±19k token, `max_tokens` 2000): panggilan kecil bisa lolos walau saldo habis.
- Jangan mengandalkan satu model di rantai company: OpenRouter bisa menghapus model tanpa kabar (3 Des). Minimal dua model beda vendor; saat error "no longer available", cek `git grep` id model itu di `src/` dan `OPENROUTER_MODEL` di `.env` server. Jangan menyalin isi `.env` ke dokumen.
- SQL ke `companies.ai_model_chain` langsung dibaca tiap panggilan AI (tanpa cache), tapi tulisan lewat `ssh` + heredoc di shell sering merusak tanda kutip: kirim file SQL lewat stdin ke `psql`.

## Peta dokumen
| File | Isi |
|---|---|
| `CLAUDE.md` | Aturan wajib, dimuat otomatis |
| `OUTSTANDING.md` | Butir terbuka saja |
| `README.md` | Setup lokal, tes, MCP, deploy |
| `PROJECT.md` | Arsitektur, alur data, fitur sampai 8 Okt, deployment server |
| `CHANGELOG.md` | Rinci per perubahan (`[Unreleased]` di main lebih baru dari checkout ini) |
| `DESIGN.md` | Panduan desain UI |
| `docs/SETUP.md` | Runbook lokal/server, Nginx, deploy macet |
| `docs/knowledge-source.md`, `docs/lead-webhook.md` | KS dan webhook lead |
| `docs/PLAN-MODE-CHATBOT-2026-12-04.md` (ambil dari `origin/main`), `docs/P1-DEPARTEMEN-2026-12-04.md`, `docs/P2-CORE-FIX-F0-F1.md`, `docs/AUDIT-STUCK-LAMBAT-2026-12-04.md` | Plan mode chatbot dan status P1, P2, audit (di `main`); `docs/P4-TASKS-2026-12-06.md` baru di cabang P4 |
| `docs/HANDOVER-BULL-BABE-WA.md` | Bull Babe: dua nomor WA (Rosa dan Rose), funnel WA, integrasi member (versi 3 Des) |
| `docs/SIMULASI-FUNNEL-WA-BULLBABE.md`, `docs/DESAIN-BULL-BABE-TAHAP3-CONNECT.md` | Simulasi 10 skenario funnel WA (1 Des), desain tahap 3 Connect |
| `docs/SOP-STAGE-AGNES-ESBEJE.md` | SOP 5 stage Agnes, MoM 16 Nov (untracked) |
| Hanya di `main`: `docs/PROGRESS.md`, `docs/KEBUTUHAN-ESBEJE-AGNES.md`, `docs/HASIL-*.md`, `docs/credit-system.md` | Progres ESBEJE s/d 18 Nov, kebutuhan Agnes, hasil uji model |
| `_arsip/` | Dokumen lama (WORK_HISTORY s/d 11 Okt, LLM_SETUP, TEST_DEPLOY); jangan jadi acuan |
| `playbooks/<company>/`, `knowledge/` | Data prompt per klien, ubah hanya atas permintaan |
| `~/.claude/projects/-Users-hannysetiawan-Code-agnive-agnee/memory/` | Memory per fitur/insiden (indeks `MEMORY.md`) |

## Akses dan lokasi (tanpa nilai rahasia)
- Server: `ssh root@94.237.73.190`, stack di `/opt/agnee`, `COMPOSE_FILE=compose.yml:/root/agnee-net-override.yml`, jaringan `agnee_net4`. Server dipakai bersama Insight, agnive-clipper, nerva.
- Kredensial: `.env` di `/opt/agnee` (server) dan `.env` lokal; jangan disalin ke dokumen. Produksi memakai variabel `PG*`, `DATABASE_URL` kosong.
- Cek live:
  - `git fetch && git log -1 --oneline origin/main`
  - `ssh root@94.237.73.190 'docker exec agnee-app-1 cat /app/.git-sha; df -h /'`
  - `gh run list -L 5`
  - Saldo OpenRouter: dari container app, fetch `https://openrouter.ai/api/v1/credits` (lihat memory `insiden-saldo-openrouter.md`).
- MCP Agnee: `https://mcp.agnee.agnive.co/mcp` (tersedia sebagai server `agnee` di sesi Claude).
- Tes lokal dengan Postgres: `DATABASE_URL` + `CREDENTIALS_ENCRYPTION_KEY` (README bagian Tests); Postgres lokal di socket `/tmp:5432`, buat DB sementara lalu `dropdb`.
