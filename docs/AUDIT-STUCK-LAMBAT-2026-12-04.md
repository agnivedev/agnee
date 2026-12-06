# Audit algoritma Agnee: stuck dan lambat (4 Des 2026)

Permintaan Hanny: "check algo nya agnee, apakah ada 1/ yang bikin stuck 2/ yang bikin lambat", lalu "catat temuan dan fix it all".

Cabang: `claude/fix-stuck-lambat-3ba240` (dari `origin/main` `d205ac1`). Belum di-push, belum deploy.

Cara audit: baca kode jalur pesan masuk → `generateAutoReply` → kirim, semua sweeper/`setInterval`, `whatsapp-manager.js`, dan query Postgres. Bukti live diambil BACA SAJA dari produksi (`whatsapp_connections`, `pg_indexes`, `pg_stat_user_tables`, `docker logs`). Tidak ada tulis ke produksi.

## Ringkasan

| # | Jenis | Temuan | Status |
|---|-------|--------|--------|
| 1 | Stuck | Nomor WA berstatus `error` tidak pernah dicoba lagi | Diperbaiki `a7aae6f` |
| 2 | Stuck | Client pengganti setelah `disconnected` tanpa watchdog; gagal initialize hanya di memori | Diperbaiki `a7aae6f` |
| 3 | Stuck | Webhook pesan masuk yang gagal membatalkan balasan AI | Diperbaiki `3baf03e` |
| 4 | Stuck | Antrean follow-up tersumbat baris yang belum jatuh tempo | Diperbaiki `9501570` |
| 5 | Stuck | Pemantau biaya AI bisa mati selamanya (flag `running`) | Diperbaiki `6c89ca2` |
| 6 | Stuck/lambat | Query Postgres tanpa batas waktu | Diperbaiki `73decc9` |
| 7 | Lambat | Riwayat WA untuk balasan AI bisa menunggu 240 dtk (2x) | Diperbaiki `30abdc2` |
| 8 | Lambat | `getCompanyConfig` ±6 round trip, dipanggil ±3x per pesan | Diperbaiki `ac7954c` |
| 9 | Lambat | `outbound_replies` tanpa indeks per chat; pemantau chat diam seq scan | Diperbaiki `0d904a7` (migrasi 117) |
| 10 | Lambat | Pack knowledge dibaca ulang dari disk (sinkron) tiap pesan | Diperbaiki `1de373b` |
| 11 | Lambat | Penyusul balasan setelah nomor pulih memproses chat satu-satu | Diperbaiki `d625d7b` |
| 12 | Lambat | Batas waktu `maps-link` lepas sebelum body dibaca | Diperbaiki `fd9393c` |
| 13 | Boros/dobel | Laporan supervisor yang gagal di tengah diulang utuh tiap jam | Diperbaiki `7eb2b1b` |
| 14–20 | | Lihat "Tidak diperbaiki" | Dicatat |

## Temuan dan perbaikan

### 1. Nomor WA `error` tidak pernah dipulihkan (STUCK)
- Bukti kode: `listAllWhatsappConnections` (`src/database.js`) hanya `status IN ('ready','authenticated')`; boot (`startWhatsapp` di `src/server.js`) hanya melanjutkan itu. Watchdog (`giveUp`, penjaga tuli 3x/jam) menulis `error` ke DB lalu berhenti.
- Bukti live 4 Des: `f46f6dd1-…` (Bull Babe XL) `status = error` sejak 3 Des 17.06 UTC, tidak pernah dicoba lagi; Rosa diam di nomor itu.
- Fix: `src/wa-error-recovery.js`, dijalankan tiap 2 menit (putaran pertama 3 menit setelah boot). Kandidat: status DB `error`, atau DB `ready`/`authenticated` tapi fase memori `error`. `disconnected` (logout/nomor ganda) dan `waiting_for_qr` tidak disentuh. Satu nomor per putaran, dan dilewati selama ada nomor lain di `starting`/`authenticated`/`syncing`/`waiting_for_qr` (server 1 vCPU / 2 GB). Jeda per nomor 10, 20, 40, 80 menit lalu tiap 2 jam; diulang dari nol setelah `ready`. `stopClient` dibatasi 30 dtk.
- Tes: `test/wa-error-recovery.test.js` (6 kasus).
- Akibat bila sesi di disk sudah rusak: client akan menampilkan QR, status jadi `waiting_for_qr`, dan pemulih berhenti menyentuhnya. QR dimatikan sendiri oleh penjaga idle QR 4 menit.

### 2. Client pengganti setelah `disconnected` tanpa pengawas (STUCK)
- Bukti: handler `wa.on('disconnected')` di `_createClient` membuat client baru langsung (`_createClient` + `initialize`), di luar `startFor`: tanpa watchdog sampai `ready`, tanpa penjaga tuli; kalau `initialize` gagal, fase `error` hanya di memori, tanpa siaran ke layar dan tanpa tulis DB. Hal yang sama di `restartOnce` dan percobaan terakhir `initWithRetry`.
- Fix: pengganti lewat `stopClient` + `startFor`; kegagalan memakai `_failConnection` (memori + layar + DB `error`), jadi pemulih #1 bisa mengambilnya. Tambah `peekPhase()` yang tidak membuat entry baru.
- Tes: `test/whatsapp-watchdog.test.js` kasus baru. Catatan: handler `disconnected` sendiri tidak bisa diuji tanpa Chromium (konstruktor `Client` asli); tes memeriksa jalur `stopClient` + `startFor` + tulis `error`.

### 3. Webhook pesan masuk membatalkan balasan AI (STUCK, laten)
- Bukti: `await deliverInboundWebhook(...)` di `handleInboundMessage` tanpa `.catch`; fungsi itu melempar pada non-2xx atau timeout 10 dtk, sebelum `paceReply`, jadi customer tidak dibalas.
- Live: `INBOUND_WEBHOOK_URL` tidak diset di produksi, jadi belum memakan korban.
- Fix: tidak ditunggu, galat hanya dicatat. Tes: `test/automation-inbound.test.js` (webhook 502, AI tetap menyiapkan balasan).

### 4. Antrean follow-up tersumbat (STUCK, laten)
- Bukti: `listDueFollowUps(25)` urut `last_sent_at NULLS FIRST`; `snooze()` hanya untuk 4 alasan. `not_yet`, `outside_send_window`, `day_cap_reached`, `clock_skew` tidak di-snooze, jadi 25 baris seperti itu kembali di tiap batch 5 menit dan chat lain yang jatuh tempo tidak pernah terambil.
- Live: 0 rangkaian aktif hari ini (55 total, semua berhenti), jadi belum terjadi.
- Fix: snooze 30 menit (`not_yet`, `outside_send_window`, `clock_skew`) dan 60 menit (`day_cap_reached`). Tes: `test/follow-up-plan.test.js`.

### 5. Pemantau biaya AI bisa mati (STUCK, laten)
- Bukti: `cost-alerts.js` `check()`: `this.running = true; await this.checkBalance();` di luar `try/finally`.
- Fix: masuk `try`, galat saldo ditelan. Tes: `test/cost-alerts.test.js`.

### 6. Query Postgres tanpa batas waktu
- Bukti: pool hanya `connectionTimeoutMillis: 10_000`. Query macet (disk penuh seperti insiden 27 Nov, lock) menahan koneksi; pool 10 habis; puluhan `.catch(() => [])` di jalur balasan membuat AI menjawab tanpa katalog/lokasi/departemen tanpa jejak.
- Fix: `statement_timeout` 60 dtk (env `DATABASE_STATEMENT_TIMEOUT_MS`); koneksi migrasi `SET statement_timeout = 0` lalu `RESET`. Tes: `test/db-statement-timeout.test.js`.

### 7. Riwayat WA di jalur balasan AI menunggu sampai 240 dtk
- Bukti: `protocolTimeout: 240_000` (`whatsapp-manager.js`); `getMessagesForUi` (`fetchMessages` lalu fallback `pupPage.evaluate`) tanpa batas sendiri; halaman setengah mati menahan balasan sampai ±8 menit.
- Fix: `withDeadline` 20 dtk (`src/concurrency.js`); lewat batas, riwayat diambil dari DB (`fullConversation`, jalur yang sudah ada).
- Tes: `test/concurrency.test.js`; tes simulate (`auto-reply-simulate`, `coach-simulate-*`, `promo-simulate`, `staff-handoff-simulate`, `simulate-department-dry`) tetap hijau.

### 8. `getCompanyConfig` berat
- Bukti: tiap baca = `UPDATE` trial + `expireCreditIfDue` (koneksi pool sendiri, BEGIN / SELECT FOR UPDATE / ROLLBACK) + `SELECT`; dipanggil ±3x per pesan masuk (`knowledgeClientOf`, `buildReplyContext`, dll.).
- Fix: satu `SELECT` dengan dua penanda (`trialExpiredDue`, `creditExpiryDue`); tulis dan baca ulang hanya bila salah satunya benar. Perilaku hangus tetap. Tes Postgres: `test/company-config-due.test.js`.

### 9. Indeks per chat
- Bukti live: `outbound_replies` hanya berindeks `(company_id, author, created_at)`, `(company_id, message_id)`, dan parsial balasan manusia. `fullConversation` (150 baris tiap balasan), `listRecentChatTexts` (tiap pesan masuk), `listOutboundReplyAuthors`, `listUnansweredCustomerChats` menyaring `company_id + chat_id`. `listUnansweredCustomerChats` (tiap 15 menit) menyaring `inbound_messages.created_at` lintas company; semua indeks diawali `company_id`.
- Ukuran hari ini kecil (outbound 2,8 rb, inbound 15 rb baris), jadi dampaknya tumbuh, belum terasa.
- Fix: migrasi `117_chat_lookup_indexes.sql`: `outbound_replies (company_id, chat_id, created_at DESC)` dan `inbound_messages (created_at DESC)`. Tes: `test/chat-lookup-indexes.test.js` (indeks dipakai di EXPLAIN).
- Catatan deploy: `CREATE INDEX` biasa (bukan CONCURRENTLY, migrasi berjalan dalam transaksi); tabel kecil, kunci tulis sesaat.

### 10. Pack knowledge dibaca dari disk tiap pesan
- Bukti: `getKnowledgeBase` membuat `KnowledgeBase` baru per pesan; `load()` memakai `readFileSync` beberapa file dan `console.log` per pesan.
- Fix: `KnowledgeBase.cached()` 5 menit per pack. Pack hanya berubah saat deploy atau salin manual; perubahan manual berlaku paling lambat 5 menit. Tes: `test/knowledge-cache.test.js`.

### 11. Penyusul balasan satu-satu
- Bukti: `catchUpMissedReplies` menunggu `handleInboundMessage` penuh (jeda 5–60 dtk + model) per chat, maks 40 chat; chat terakhir dibalas 20+ menit setelah nomor pulih.
- Fix: `runLimited` tiga chat sekaligus. Tes: `test/concurrency.test.js`.

### 12. `maps-link` body tanpa batas
- Bukti: `fetchWithTimeout` membersihkan timer di `finally` begitu header datang; `response.text()/json()` tanpa batas.
- Fix: `AbortSignal.timeout`. Tes: `test/maps-link-timeout.test.js` (server lokal yang diam setelah header).

### 13. Laporan supervisor diulang utuh
- Bukti: gagal di pesan ke-n setelah pesan awal terkirim dianggap gagal; dicoba lagi tiap jam: ringkasan disusun ulang (±5 panggilan model) dan pesan awal terkirim dobel.
- Fix: `sendInOrder` memberi `partialSent`; penyapu menandai terkirim dan mencatat warning. Gagal di pesan pertama tetap dicoba ulang seperti dulu. Tes: `test/supervisor-report.test.js`.

## Dialog Connect WhatsApp (permintaan Hanny 4 Des)

Keluhan: "suka error ga jelas pas qr code, jangan ada wrong status; selalu ada progress bar kalau bisa".

### Akar masalah (log produksi 4 Des, Bull Babe XL)
- 01.57.02 UTC dialog dibuka dan client mulai; 10 dtk kemudian WhatsApp mengirim `LOGOUT`. Dialog lama membaca semua `disconnected` sebagai "QR kedaluwarsa", berhenti polling, dan membuang gambar.
- Klik ⟳ saat client masih `starting` menampilkan teks 404 mentah "QR is not available".
- 02.01.23 batas QR (4 menit) jalan, tetapi DB tetap `waiting_for_qr`: `destroy()` Chromium menggantung sebelum status ditulis.
- `auth_failure` tidak punya tampilan sama sekali.

### Perbaikan
- Server: 404 qr-refresh/qr kini `{code:'qr_not_ready', phase, disconnectReason, qrExpired}`; status dan siaran membawa `disconnectReason`, `qrExpiresAt`, `qrExpiresInMs`, `qrExpired`; batas QR menulis keadaan + DB dulu, baru menutup Chromium.
- Web: `web/src/features/inbox/connection-status.ts` memetakan fase server ke satu tampilan (memeriksa, menyalakan, QR + hitung mundur, menautkan, sinkron %, tersambung, QR kedaluwarsa, berhenti, gagal + sebab + langkah, antre). Progress terukur untuk hitung mundur QR, persen sinkron, dan antrean; selain itu indikator tak terukur (bukan angka palsu). Teks ID/EN di `messages.ts`, tanpa inline style (`<progress>` + kelas CSS).
- Diverifikasi di preview lokal (respons server disimulasikan): pemberitahuan LOGOUT dengan bar tak terukur saat 404 `qr_not_ready`, lalu QR dengan bar hitung mundur; tanpa galat CSP.

### Temuan review kode (diperbaiki)
- Client yang sudah dilepas (QR kedaluwarsa, `destroy()` menggantung) masih menembakkan `qr` tiap ±20 dtk dan cermin QR yang sedang jalan bisa selesai belakangan: fase kembali ke `waiting_for_qr` dengan QR mati. Kini event dan cermin dari client lama diabaikan (`_onQrEvent`, cek setelah `evaluate()`).
- Pemulih nomor error tidak melihat nomor yang sedang dipasangkan (status DB `starting`/`waiting_for_qr` tidak ada di daftarnya) dan tidak memegang slot pairing. Kini `manager.busyConnection()` dicek dan pemulihan memegang slot pairing. Bila Chromium lama tidak tertutup dalam 30 dtk, pemulih tidak menyalakan client baru di profil yang masih terkunci.
- Tombol "Ganti nomor" memicu `LOGOUT` dari wwebjs, lalu dialog menyalahkan HP. Kini `markSelfLogout` membuat logout itu tanpa alasan.
- Hitung mundur QR memakai jam laptop terhadap `qrExpiresAt` server. Kini server mengirim `qrExpiresInMs` dan browser menghitung dari saat jawaban diterima.
- Galat cek saldo di pemantau biaya kini dicatat (sebelumnya ditelan).
- Komentar kode dipangkas ke batasannya saja; riwayat insiden ada di dokumen ini.

### "Sering stuck tapi akhirnya ke-load" (masukan Hanny, 4 Des ±09.15 WIB)
- Bukti live: Hanny scan QR XL `f46f6dd1`; dialog prod (d205ac1) lama di "Syncing messages…" dengan spinner tanpa angka. Saat itu load server 39 di 1 vCPU, RAM tersedia 0 MB, Chromium XL ±400 MB, `agnee-app-1` 961 MB. Jadi bukan mati: sinkron riwayat WhatsApp berat di host kecil, lalu selesai.
- Dialog: menautkan dan sinkron kini menampilkan waktu berjalan sejak scan ("Menyinkronkan pesan… 3:05 berjalan"); persen dan bar terukur hanya bila WhatsApp Web mengirim `loading_screen`. Setelah 45 dtk muncul penjelasan: sinkron bisa beberapa menit di server ini, jangan tutup WhatsApp di HP, dialog boleh ditutup. Tidak pernah ditandai gagal dari sisi dialog.
- Watchdog server: batas 5 menit kini dihitung dari kemajuan terakhir (event fase/persen, atau halaman masih menjawab `getState()`), bukan dari start. Dulu sinkron sehat yang lewat 5 menit total di-restart (lalu `error` setelah 2x). Batas total keras 20 menit tetap ada.
- Beban sesudah ready: penyusul balasan (baca daftar chat + balas) menunggu sampai tak ada Chromium lain yang menyala/sinkron (`runWhenIdle`, cek tiap 30 dtk, paling lama 10 menit).
- Tidak bisa dikurangi dari Agnee: jumlah riwayat yang dikirim HP saat menautkan ditentukan WhatsApp (whatsapp-web.js tidak punya opsi "jangan sinkron riwayat penuh"). Yang menentukan tetap RAM/CPU host; lihat insiden LXC 3 Des.
- Tes: `test/connection-status.test.js` (waktu berjalan, penjelasan lambat, persen), `test/whatsapp-watchdog.test.js` (8 menit sinkron tanpa persen tidak di-restart; halaman diam 5 menit di-restart), `test/concurrency.test.js` (`runWhenIdle`).

### Belum diperbaiki
- Nomor yang dinonaktifkan (`is_active=false`) tetap dilanjutkan saat boot dan oleh pemulih bila `error`. Ini disengaja, bukan bug: menonaktifkan hanya menghentikan percakapan BARU, chat yang sudah menempel tetap dilayani nomor itu (lihat route PATCH koneksi WhatsApp), jadi client-nya harus tetap hidup.

## "Kenapa nomor ini off terus? Bug kalau multiple phone?" (Hanny, 4 Des ±09.40 WIB)

### Akar: OOM, bukan bug multi-nomor (data produksi, hanya baca)
- Server = LXC 1 vCPU / 2 GB. `memory.max` LXC 2.147.483.648; `memory.current` 2,13 GB saat crash, 1,07 GB sesudahnya. `oom_kill` LXC naik 110 → 111 → 112; `memory.events` container app: `oom_kill 7`.
- `mem_limit` container app 2560m, di atas batas LXC. Dari dalam container `/proc/meminfo` menunjukkan 4 GB (host fisik), jadi app tidak melihat batas sebenarnya.
- Log XL `f46f6dd1`: authenticated → ready → `Page crashed!` 25–90 dtk kemudian, 4 kali antara 09.15 dan 09.20 WIB, lalu "never reached ready" → `error`. Nomor `676caf20` ikut crash setelahnya. Renderer yang mati = OOM kill saat Chromium kedua sinkron riwayat.
- Bukan state bersama: tiap nomor punya profil sendiri (`/data/whatsapp/session-agnee-<id>` dan `-2`). Crash-loop datang dari restart otomatis yang menyalakan Chromium lagi di memori yang sama.

### Perbaikan
- **Chromium lebih hemat** (`chromiumArgs` di `src/whatsapp-manager.js`): `--renderer-process-limit=2`, `--disable-site-isolation-trials`, gambar tidak dimuat (`imagesEnabled=false`; media chat diunduh lewat API wwebjs, bukan render gambar; unduh media belum diuji di WA asli), cache disk 32 MB. Matikan dengan `WA_CHROMIUM_LEAN=0`. Ukur lokal (Chrome for Testing 146, web.whatsapp.com 25 dtk, 2 kali): biasa 9 proses, RSS 334–434 MB; hemat 7 proses, RSS 237–262 MB. QR tetap tampil. Belum diukur di produksi.
- **Gerbang memori** (`src/memory-gate.js`): sisa memori = terkecil dari cgroup LXC (`/host-cgroup`, di-mount read-only lewat `compose.yml`), cgroup container, dan `MemAvailable`; page cache `inactive_file` dihitung bisa dilepas. Butuh 350 MB per Chromium (`WA_CHROMIUM_MIN_FREE_MB`). Tak terukur = dianggap cukup. Dipakai sebelum Chromium baru menyala: boot, pemulih nomor error (tidak memakai jatah percobaan), dan `qr-refresh` (503 `code:'low_memory'`).
- **Tanpa crash-loop**: Chromium yang mati saat memori tipis, atau crash kedua dalam 10 menit, tidak di-restart. Nomor jadi `error` dengan `lowMemory: true` dan pemulih menyalakannya lagi saat memori lega.
- **Status jujur**: dialog Connect menampilkan "Server kekurangan memori" (tanpa progress palsu, tombol coba lagi tetap ada); tab nomor bertitik kuning dengan judul "Menunggu memori server"; header inbox menyebut status per nomor.
- **Chat tersimpan**: `/v1/chats` memakai fase nomor yang sedang dilihat (dulu selalu nomor utama, jadi tab XL tertulis "Belum ada percakapan"). Nomor yang tidak `ready` menampilkan chat dari DB (`inbound_messages` + tempelan `whatsapp_chat_numbers`) dengan banner "chat tersimpan"; pesannya dari `inbound_messages`, `outbound_replies`, `phone_replies`. Hanya baca.
- **Panel lead**: tanpa chat terpilih, panel kosong dengan ajakan memilih percakapan (dulu sisa lead chat sebelumnya).

### Yang perlu diperhatikan saat deploy
- `compose.yml` menambah volume `/sys/fs/cgroup:/host-cgroup:ro`; container app dibuat ulang oleh `docker compose up -d app` di `deploy/remote-deploy.sh`. Tanpa mount itu gerbang memakai cgroup container (2,5 GB) dan `MemAvailable`, yang terlalu optimis.
- Akar tetap ukuran server: dua Chromium sinkron bersamaan di LXC 2 GB tetap pas-pasan. Opsi permanen (butuh keputusan): naikkan LXC, atau turunkan `mem_limit` app ke bawah batas LXC supaya OOM terjadi di container, bukan acak di LXC.

### Tes
- `test/wa-low-memory.test.js` (gerbang memori, flag Chromium, crash saat memori tipis, crash kedua = OOM, pemulih tanpa jatah), `test/inbox-multi-number.test.js` (chat tersimpan, fase per nomor, pesan dari DB, `lowMemory` di daftar nomor), `test/whatsapp-pairing-access.test.js` (503 `low_memory`), `test/connection-status.test.js` (tampilan menunggu memori, teks ID/EN), `test/stored-chats-db.test.js` (query Postgres).

## Tidak diperbaiki (dan kenapa)

14. **Rantai fallback model terburuk ±26 menit per balasan** (`llm-service.js`: 60 dtk per panggilan, putaran alat sampai 4, ulang sekali saat terpotong, model alat cadangan, lalu jalur tanpa alat). Kebijakan rantai model menyangkut kualitas jawaban dan biaya; perlu keputusan Hanny (mis. tenggat total 90 dtk per balasan). Tidak ada lock yang tertahan karena ini; pacer melepas setelah 120 dtk.
15. **`buildReplyContext` ±20 await berurutan** yang sebagian besar independen. Paralelisasi menyentuh hampir semua bagian prompt; refactor besar dengan risiko urutan bagian prompt berubah. Usul: kerjakan terpisah dengan tes snapshot prompt.
16. **`GET /v1/chats` untuk agent**: `getRouting` per chat sebelum paging (N+1 saat cache dingin setelah deploy) dan `getLeadState` untuk filter `qualified` (baris tanpa state tidak di-cache). Jalur UI, bukan balasan; perlu query batch baru.
17. **`markStaleBroadcastClaims` tiap 5 dtk tanpa indeks `status='sending'`**: `broadcast_recipients` kosong di produksi; tambahkan indeks parsial saat broadcast mulai dipakai.
18. **`claimCourierDispatch` tanpa kedaluwarsa**: crash di antara klaim dan `setCourierState` membuat invoice tak bisa memesan kurir lagi. Jarang; perbaikannya butuh keputusan (lepas otomatis berisiko kurir dobel).
19. **Pengirim broadcast global satu flag**: halaman WA macet (240 dtk per kirim) menahan broadcast semua company. Broadcast belum dipakai; fix #7 tidak mencakup jalur kirim.
20. **Boot memulai semua Chromium sekaligus** (`startFor` tidak menunggu ready). Saat ini hanya 1–2 nomor `ready`; bila jumlahnya naik di server 1 vCPU, pertimbangkan boot bertahap. Pemulih #1 sudah menunggu nomor lain selesai tersambung.

## Tes
- Semua tes baru di atas lulus. Tes Postgres dijalankan dengan `DATABASE_URL` ke DB lokal sementara (`/tmp:5432`) + `CREDENTIALS_ENCRYPTION_KEY`; DB dihapus setelahnya.
- Suite penuh `npm test` dengan Postgres: 1.829/1.829 lulus, 0 dilewati. Run pertama 1.823/1.824: `test/nerva-tools.test.js` gagal karena galat IPC test runner Node (`Unable to deserialize cloned data`, bukan assertion); file itu lulus 3x saat dijalankan sendiri dan lulus di run kedua.
