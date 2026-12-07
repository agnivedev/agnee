# Audit produksi Agnee, 3 Des 2026 (malam)

Penulis: sesi audit (Claude), atas permintaan sesi induk "Agnee · Utama".

**Cara audit.** Saya hanya membaca: tidak ada SQL tulis, restart, kirim WA, atau perubahan setelan di produksi. Satu-satunya jejak di server adalah salinan `docker logs` sementara di `/root`, yang sudah dipindah ke lokal lalu dihapus. Satu perbaikan kode (K2) disiapkan di worktree `playbook-ganti-akun-a90095`; LIVE 3 Des `2a9df3f`.

**Fokus Hanny:** error yang tidak punya jalan keluar, dan yang putus di tengah jalan tanpa jejak di log, terutama yang dialami customer.

**Waktu cek:** 3 Des 2026, 21.55–22.15 WIB. Produksi saat itu `e9bff65`; deploy `1cdbe89` (run 47130474268) sedang berjalan.

## Ringkasan berprioritas

| # | Prioritas | Temuan | Dampak sekarang |
|---|---|---|---|
| K1 | Kritis | Saldo OpenRouter $1,29; alert saldo tidak sampai ke siapa pun | Begitu saldo habis, AI semua company berhenti tanpa ada yang tahu (ini akan jadi yang ketiga kali) |
| K2 | Kritis | AI membalas Saluran WhatsApp (`@newsletter`): 328 balasan terkirim | Saldo terbakar, nomor Hanny mengirim teks aneh ke Saluran. **Perbaikan siap** |
| K3 | Kritis | Tidak ada satu pun nomor WhatsApp yang `ready` | Tidak ada company yang bisa menerima atau membalas chat |
| K4 | Kritis | Host 1 vCPU / 2 GiB kehabisan RAM; worker `agnive-beta-*` crash-loop lebih dari 1.290 kali | Chromium crash, sesi WA terbuang (penyebab K3) |
| K5 | Kritis | Dua Chromium menyala bersamaan: auto-resume tidak memegang slot pairing | Bull Babe XL LOGOUT malam ini |
| K6 | Kritis | Polling dialog QR tiap 3 detik me-restart nomor yang `error` | Dialog yang terbuka saat server sesak memicu restart beruntun |
| K7 | Kritis | Log app hilang tiap deploy, dan error di tengah alur balasan dicatat tanpa company/chat | Chat yang tidak dibalas tidak bisa dilacak sebabnya |
| K8 | Kritis | Balasan AI yang gagal tercatat dianggap balasan staf, lalu chat pindah ke manusia | AI diam di chat itu tanpa ada yang tahu |
| P1–P14 | Penting | AI diam tanpa log atau tanpa memberi tahu staf (lihat bawah); follow-up mati permanen saat nomor putus; aturan otomasi bisa jalan dua kali; setelan setengah jadi per company | |
| N1–N8 | Nice-to-have | Pesan error UI yang samar, tes flaky, log menyesatkan | |

---

## Kritis

### K1. Saldo OpenRouter $1,29 dan alert saldo tidak sampai ke siapa pun

**Bukti**
- Dari container app (`/api/v1/credits`): `total_credits` 290, `total_usage` 288,71, jadi sisa **$1,29**.
- Pemakaian 7 hari terakhir ±$0,4–0,6 per hari, sehingga saldo habis dalam 2–3 hari, atau lebih cepat begitu nomor tersambung lagi.
- Log 21.02 WIB:
  - `Saldo OpenRouter rendah/habis {remaining: 1.285}`
  - langsung disusul `Alert WhatsApp ke satu penerima gagal: Nomor "WhatsApp utama" ... sedang tidak tersambung`.
- Penyebabnya:
  - `COST_ALERT_WA_COMPANY=beweix-digital`, padahal WA Beweix `waiting_for_qr` sejak 1 Des.
  - Variabel `SMTP_*` tidak diisi, jadi kanal email mati.
  - Akibatnya tidak ada kanal yang berhasil, dan `balanceAlertedAt` tidak di-set (`src/cost-alerts.js:318`). Alert dicoba lagi tiap putaran, tetap gagal, dan hanya meninggalkan log warn.
- Bila pembacaan saldo gagal, `remaining = null` dianggap "tidak rendah" (`src/cost-alerts.js:306`), sehingga alarm tidak pernah menyala.
- Model di rantai semua company (`openai/gpt-5.4-mini`, `anthropic/claude-haiku-4.5`, juga `OPENROUTER_MODEL`) masih ada di OpenRouter.

**Usulan**
1. Hanny top up saldo sekarang.
2. Kode:
   - Saat semua kanal gagal, tulis notifikasi in-app ke superhuman dan ke semua supervisor, ditambah lencana merah di `/superhuman`.
   - Kirim alert WA lewat nomor `ready` mana pun milik company platform, bukan satu company tetap.
3. Kode: kalau pembacaan saldo gagal 3 kali berturut-turut, anggap sebagai alert.
4. Isi `SMTP_*` (sekaligus menghidupkan reset password; `src/server.js:5994` mencatat bahwa email reset tidak terkirim).

### K2. AI membalas Saluran WhatsApp (`@newsletter`). Perbaikan siap

**Bukti**
- `inbound_messages`: 1.414 pesan dari `…@newsletter` di company `agnive-hanny`, yaitu Saluran yang diikuti nomor Hanny.
- `outbound_replies`: 328 balasan `author=ai` ke `@newsletter`, 21 Nov–2 Des, semuanya punya `message_id` (benar terkirim). Isinya antara lain "Saya tidak membalas pesan yang tidak masuk cakupan produk Template Pinjol…".
- `ai_usage_logs` `agnive-hanny` dalam 7 hari: 757 `auto_reply`, 417 `product_detect`, 235 `media_read`. Sebagian besar dari Saluran.
- Kode: `src/whatsapp-manager.js:830` hanya menyaring `status@broadcast`; `handleInboundMessage` (`src/server.js:1127`) tidak menyaring `@newsletter`. Saringan yang benar sudah ada di `src/chat-import.js:59` dan di query DB (`src/database.js:7933`), tapi tidak di jalur pesan masuk.

**Perbaikan (LIVE 3 Des `2a9df3f`, run 47135836771):**
- `isNonConversationSender()` di `src/whatsapp-manager.js` menolak `@newsletter`, `@broadcast`, dan `status@` sebelum pesan masuk ke `onMessage`.
- Tes baru: `test/whatsapp-non-conversation.test.js` (2 tes, lulus).
- File ini tidak disentuh worktree `agnee-wt-karantina`.
- Catatan: jalur Cloud API (`/v1/cloud/webhook`) tidak ikut diubah. Di sana Saluran memang tidak muncul.

### K3. Tidak ada satu pun nomor WhatsApp yang `ready`

**Bukti:** `whatsapp_connections` per 21.55 WIB:

| Company | Nomor | Status | Sejak |
|---|---|---|---|
| bull-babe-capital | XL +62 877… (Rosa ID) | `disconnected` (LOGOUT) | 3 Des 21.09 |
| bull-babe-capital | Filipina +63 955… (Rose EN) | `error` | 3 Des 21.13 (sempat `ready` 21.02) |
| tradersmastermind | utama | `disconnected` | 3 Des 14.29 |
| agnive-hanny | utama | `disconnected` | 3 Des 21.32 (sesi dipindah ke `-stale-` 21.20) |
| beweix-digital | utama | `waiting_for_qr` | 1 Des |
| citilux | utama | `waiting_for_qr` | 26 Nov (plan `suspended`, trial habis 30 Nov) |
| esbeje | utama | `waiting_for_qr` | 21 Nov |
| al-gold-fx | utama | `waiting_for_qr`, `is_active=false` | 28 Okt |

Company lain (super-human-1..3, dsn, agnive-fera, agnive-esbeje-media, agnive) tidak pernah tersambung.

**Usulan:** pulihkan nomor satu per satu, hanya setelah K4 dibereskan. Urutan yang saya sarankan: Bull Babe XL, Trader's Mastermind, Beweix (sekaligus memulihkan alert K1), lalu ESBEJE dan Citilux (menunggu tim mereka scan). Satu dialog QR pada satu waktu. Setelah `ready`, cek `ai_enabled`, karena pairing baru mematikan AI.

### K4. Host kehabisan RAM dan worker `agnive-beta-*` crash-loop

**Bukti** (`ssh`, 21.56 WIB)
- `nproc` 1; `memory.max` 2 GiB; `MemAvailable` **13 MB**; load average 41,7 (saat build deploy). Lima menit kemudian 558–700 MB, load 8,5.
- `df -h /`: 90% (2,0 GB sisa). Pada 30 Nov angkanya 82%.
- `agnee-app-1`: `OOMKilled=true` (pada start 14.01 UTC). Batas memori app 2,5 GiB, lebih besar dari RAM host, sehingga batas itu tidak berarti.
- `agnive-beta-worker` 1.293 restart, `agnive-beta-worker-corporate` 1.289, `agnive-beta-worker-fast` "Restarting". Ketiganya tanpa batas CPU/RAM. Bukan Agnee, tapi berbagi 1 vCPU yang sama.
- Deploy membangun image di host yang sama, sehingga selama build Chromium WA kehabisan CPU.

**Usulan** (semua aksi server ini hanya atas perintah Hanny)
1. Hentikan `agnive-beta-worker*` sampai crash-loop-nya diperbaiki pemiliknya (`docker update --restart=no` lalu `docker stop`).
2. Turunkan batas memori app di `compose.yml` ke ±1,4 GiB, supaya OOM terjadi di dalam container (WA dipulihkan) dan bukan di host.
3. Bila memungkinkan, build image di CI (GitHub Actions) lalu `docker pull`, bukan build di host 1 vCPU.
4. Jangka menengah: naikkan host ke ≥ 2 vCPU / 4 GiB. Dengan dua nomor Bull Babe, ditambah TM, Beweix, ESBEJE, dan Citilux, kebutuhannya 6 Chromium × ±300–400 MB.

### K5. Dua Chromium menyala bersamaan: auto-resume tidak memegang slot pairing

**Bukti:** urutan di log (WIB):
- 21.01.13 `Auto-resuming WhatsApp session` Filipina.
- 21.01.23 `Starting WhatsApp client for first time` XL (dari dialog QR).
- 21.02.05 Filipina `ready`.
- 21.05.16 `Page crashed!` dan `auth timeout`.
- 21.05.18 dan 21.08.24 `Corrupt WhatsApp session moved aside` (XL, dua kali).
- 21.09.09 XL `disconnected {reason: LOGOUT}`.
- 21.13.16 Filipina `never reached ready; marking connection as failed`.

**Kode**
- Gerbang slot pairing (`src/whatsapp-manager.js:265` `otherPairingInProgress`) hanya menghitung client yang `markPairingStart`-nya dipanggil dari `qr-refresh`.
- Auto-resume saat boot (`src/server.js:16437`) dan restart oleh watchdog tidak memanggilnya. Karena itu dialog XL lolos gerbang padahal Chromium Filipina sedang cold start.

**Catatan**
- `1cdbe89` (sedang di-deploy) mencegah sesi dibuang karena galat sementara. Itu menutup akibatnya (sesi terbuang), tapi bukan sebabnya (dua cold start).
- LOGOUT XL pukul 21.09 terjadi setelah sesinya dua kali dipindah; ada kemungkinan WhatsApp menganggapnya perangkat baru.

**Usulan:** satu semafor "cold start Chromium" global di `WhatsappManager.startFor()` untuk semua jalur (auto-resume, qr-refresh, watchdog, restart setelah disconnect), tidak hanya di route QR. Auto-resume harus menunggu nomor sebelumnya `ready` atau gagal sebelum menyalakan nomor berikutnya.

### K6. Polling dialog QR me-restart nomor yang `error`

**Bukti**
- `web/src/features/inbox/ConnectionDialog.tsx:192–205` memanggil `POST /v1/whatsapp/qr-refresh` tiap 3 detik selama gambar QR belum ada, dan errornya ditelan `.catch(() => {})`.
- Di server (`src/server.js:11199–11218`), setiap panggilan saat `phase === 'error'` menjalankan `quarantineIfCorrupt`, `stopClient`, lalu `startFor`. Jadi bila nomor jatuh ke `error` saat dialog terbuka, polling berikutnya langsung menyalakan Chromium lagi, berulang.
- Log app satu jam terakhir: 179× `POST /v1/whatsapp/qr-refresh` dijawab 404 "QR is not available", dan semuanya ditelan tanpa tampilan.

**Usulan**
- Polling hanya membaca (endpoint GET status/QR), tidak pernah memulai ulang.
- Restart nomor `error` hanya lewat tombol eksplisit "Coba sambungkan lagi", dengan teks sebab (`lastError` yang diterjemahkan) dan saran ("Server sedang sibuk, coba 2 menit lagi").

### K7. Error tidak bisa dilacak: log hilang tiap deploy, dan error inti tanpa konteks

**Bukti**
- `docker logs agnee-app-1` hanya berisi log sejak container dibuat ulang (14.01 UTC). Deploy membuat container baru, sehingga log sebelum itu hilang. Chat customer yang tidak dibalas sebelum deploy tidak bisa diusut.
- `src/whatsapp-manager.js:846`: `log?.error({ err: error }, 'Inbound message handling failed')`, tanpa company dan tanpa chat. Semua error yang lolos dari alur balasan berakhir di sini: `getRouting` tanpa catch (`src/server.js:3464`), `saveRouting`/`getTeamMembers` di jalur minta manusia (`:3490–3500`), `buildReplyContext`, `enforceReplyContract`, `guardUncertainty`, dan `message.reply` (`:1307`).
- `src/llm-service.js:312, 315, 333, 362`: kegagalan model hanya `console.warn`/`console.error`, tanpa company, chat, atau purpose, dan tidak berformat JSON pino. Jalur cadangan tanpa alat menelan error sama sekali (`:356`).
- `src/llm-service.js:119`: `await response.json()` tanpa catch. Halaman HTML 502/524 dari OpenRouter menjadi `SyntaxError: Unexpected token '<'`, dan status HTTP hilang.
- `src/server.js:132–137`: `unhandledRejection`/`uncaughtException` hanya `console.error`. Log malam ini memuat 2 `Unhandled promise rejection` dari puppeteer.

**Usulan**
1. Log persisten: `logging: driver: local` dengan `max-size`/`max-file` di `compose.yml`, atau mount `/app/logs` dan tulis pino ke file berotasi. Paling murah: di `deploy/remote-deploy.sh`, salin `docker logs agnee-app-1 --since 48h` ke `/opt/agnee/logs/app-<sha>.log` sebelum container diganti (rotasi 7 file).
2. Satu "jejak balasan" per pesan masuk: di `handleInboundMessage`, catat `{companyId, chatId, stage, outcome, reason}`. `outcome` salah satu dari `replied|skipped|failed`; `reason` misalnya `ai_off|quota|human|guard_dropped|all_models_failed|media_unreadable|empty_body|error:<stage>`. Simpan ke log JSON, dan untuk `failed`/`skipped` teknis juga ke tabel ringan (misalnya kolom di `inbound_messages`), supaya inbox bisa menampilkan "AI tidak membalas: saldo AI habis".
3. Tambahkan `companyId` dan `chatId` ke log di `src/whatsapp-manager.js:846` dan `src/llm-service.js`. Kirim `reason` kegagalan model ke pemanggil (`credit|timeout|blocked|http_5xx`).
4. `unhandledRejection` lewat `app.log.fatal` dengan penghitung di `/superhuman`.

### K8. Balasan AI yang gagal tercatat dianggap balasan staf, lalu chat pindah ke manusia

**Bukti**
- Jalur AI mengirim lewat `message.reply(text)` (`src/server.js:1307`), bukan lewat `sendTextForUi`/`sendOutbound`, sehingga `noteAgneeSend` tidak dipanggil.
- `handleOwnMessage` (`src/server.js:4498–4518`) hanya mengandalkan baris `outbound_replies`. Bila `message.reply` melempar setelah pesan terkirim (error serialisasi yang menurut komentar di `:4320` sering terjadi di produksi), atau `recordOutboundReply` gagal, rantainya begini:
  1. pesan AI tercatat sebagai `phone_replies`,
  2. `claimChatForPhoneReply` memindahkan chat ke `human`,
  3. AI diam di chat itu, dan laporan staf ikut salah hitung.

**Usulan:** panggil `noteAgneeSend(message.from, text)` sebelum `message.reply`, atau kirim lewat `sendOutbound` yang sudah defensif. Tambahkan tes: `reply` melempar setelah `message_create` → chat tetap `ai`.

---

## Penting

### P1. AI diam tanpa log dan tanpa memberi tahu staf

Kalau satu pun titik ini terjadi, customer tidak menerima apa-apa. Satu-satunya pengaman adalah `silent-chat-watch` (staf diberi tahu setelah 3 jam, hanya 08–20).

| Titik | Kode | Ada log? | Staf diberi tahu? |
|---|---|---|---|
| AI company mati, paket suspended, credit habis | `src/server.js:3463` (`reason` dari `getCompanyAi` tidak dipakai) | tidak | tidak |
| Body kosong / foto tanpa caption gagal dibaca (download gagal, tipe tak didukung, terlalu besar) | `:3461`, `:3081`, `:3088`, `:3089` | tidak | tidak |
| Kuota pesan AI habis | `:3521–3525` (kuota dipotong sebelum model dipanggil) | warn tanpa chat | tidak |
| Balasan dibuang penjaga (komentar bilang "jatuh ke manusia", kode tidak mengubah routing) | `:3717–3722` | warn | tidak |
| Semua model gagal → `notifyHandoff(aiFailed)` | `:3693–3698`; nomor handoff kosong = tidak ada yang tahu (`:1384`); cooldown 20 menit dipakai bersama | ya | hanya WA, dan gagal bila nomor company putus |
| Customer bilang "ok/siap" saat model gagal → kalimat tetap | `:3633–3646` | tidak | tidak (gejala membingungkan: "ok" dijawab, pertanyaan tidak) |
| Playbook gagal dimuat → AI menjawab tanpa persona/harga | `:2563` (`.catch(() => '')`) | tidak | tidak |
| Customer minta manusia tapi tidak ada supervisor aktif | `:3489–3511` | tidak | tidak |

**Usulan**
- Satu fungsi `aiSilent(companyId, chatId, reason)` yang:
  - menulis log info/warn dengan `reason`,
  - menulis catatan internal di timeline chat ("AI tidak membalas: <alasan dalam bahasa staf>"),
  - mengirim notifikasi in-app ke supervisor, sekali per company per alasan per jam.
- Untuk kegagalan teknis (bukan routing ke manusia atau STOP): kalimat tunda per company ("Pesan sudah kami terima, tim kami balas sebentar lagi ya kak") supaya customer tidak dibiarkan diam. `WA_ACK_ENABLED` sekarang mati (`src/server.js:199`).
- Playbook gagal dimuat: jangan jawab tanpa playbook. Serahkan ke staf dengan alasan.
- Kuota: potong setelah balasan benar-benar ada.

### P2. Alat AI gagal tanpa jejak di log

Exception dari alat diubah menjadi `{error}` untuk model tanpa log (`src/llm-service.js:263`). Ini sengaja, supaya model tidak mengarang, tapi operator buta. Contoh:
- Lalamove: `src/delivery-quote.js:274`. Kunci ditolak atau 502 menjadi "Ongkir belum bisa dihitung"; ESBEJE masih `sandbox`, jadi ini terjadi di setiap chat asli.
- Member Bull Babe: `src/member-create.js:168, 194`, `src/member-connect.js:165, 244, 262`, `src/member-funnel.js:305`, `src/member-wa-funnel.js:389`.
- DealPOS: `src/dealpos-prices.js:108`, stok di-null-kan diam-diam.
- `src/server.js:2938`: `recordToolCall` tanpa catch. Kalau DB bermasalah, hasil alat yang sukses diganti error SQL dan teks SQL masuk ke prompt.

**Usulan**
- Parameter `log` ke tiap alat; satu warn per kegagalan berisi `{companyId, tool, status}`, dibatasi per company per 10 menit, dan tampil di Pengaturan > Integrasi sebagai "Terakhir gagal: …".
- `recordToolCall(...).catch(warn)`.

### P3. Alat yang mengubah data bisa jalan dua kali saat pindah model

`src/llm-service.js:297–320`: bila model pertama gagal setelah alat dijalankan (misalnya timeout di ronde 2), seluruh percakapan alat diulang di model berikutnya.
- `ajukan_connect` aman karena kunci idempotensinya stabil.
- `daftar_member` (membuat akun WP), `catat_funnel`, `ask_department` (pertanyaan ganda ke grup), dan alat order belum dicek.

**Usulan:** jangan pindah model bila `toolCalls` sudah memuat alat yang mengubah data. Serahkan ke staf.

### P4. Follow-up berhenti permanen saat nomor putus

`src/follow-up.js:548–554`: setiap error kirim menghentikan rangkaian dengan status `undeliverable`, termasuk 409 "nomor tidak tersambung" (`src/server.js:1085–1091`), padahal 409 berarti pasti belum terkirim. Sekarang semua nomor putus (K3), jadi setiap follow-up yang jatuh tempo malam ini mati permanen.

**Usulan:** untuk `statusCode === 409`, tunda (snooze) dan jangan stop. Tambahkan tes.

### P5. Sweeper menelan error tanpa log

`.catch(() => {})` di tick:
- follow-up (`src/follow-up.js:304`),
- cost-alerts (`src/cost-alerts.js:339, 341`),
- Mayar/DealPOS (`src/server.js:12027, 12839, 12878`),
- wedge-watch (`:16236`; `listAllWhatsappConnections().catch(() => [])` di `:16229` membuat pemulih nomor macet berhenti diam-diam saat DB bermasalah),
- NERVA (`:16400`).

Log malam ini juga memuat `Penjadwal SLA gagal` dan `Penyapu pengambilalihan otomatis gagal`, keduanya `Connection terminated due to connection timeout`: Postgres tidak sempat menjawab saat host sesak (K4).

**Usulan:** `.catch(e => app.log.warn({err: e}, '<nama sweeper> gagal'))`. Pool Postgres: `connectionTimeoutMillis` lebih panjang dan retry sekali untuk sweeper.

### P6. Aturan otomasi bisa jalan dua kali (juga sebab tes flaky)

`src/database.js:1276–1284`: `INSERT … WHERE NOT EXISTS` tidak atomik di READ COMMITTED, dan `automation_runs` (migrasi 095) tidak punya unique constraint. Dua pesan beruntun dari customer bisa menjalankan aksi aturan dua kali. Gejala yang sama muncul di tes "jeda ulang atomik" (`test/automation-db.test.js`).

**Usulan:** `pg_advisory_xact_lock(hashtext(rule_id||'|'||chat_id))` di dalam transaksi, atau tabel `automation_last_run (rule_id, chat_id) PRIMARY KEY` dengan `ON CONFLICT DO UPDATE … WHERE ran_at < now() - interval … RETURNING`.

### P7. Webhook pesan masuk bisa memblokir AI (belum aktif)

`src/server.js:1188`: `await deliverInboundWebhook(...)` tanpa catch, padahal fungsinya melempar saat non-2xx atau timeout 10 detik (`:1575`). Di produksi `INBOUND_WEBHOOK_URL` ada tapi kosong, jadi belum berdampak. Begitu diisi dan endpoint-nya bermasalah, semua pesan masuk semua company berhenti sebelum sampai ke AI.

**Usulan:** `void deliverInboundWebhook(...).catch(warn)`.

### P8. Trader's Mastermind: 51 chat terkunci di mode manusia sejak 29 Sep

`conversation_routing`: 51 baris `handling_mode=human`, `auto_assigned=false`, terakhir diubah 29 Sep. AI TM terakhir membalas 21 Okt. `ai_enabled=true`, tapi chat lama tidak pernah dijawab AI.

**Usulan:** tanyakan ke Hanny apakah memang sengaja. Bila tidak, serahkan kembali ke AI lewat API `/routing`, bukan SQL (cache).

### P9. Setelan per company yang setengah jadi

| Company | Masalah | Usulan |
|---|---|---|
| esbeje | Lalamove `sandbox` dengan `ai_quotes_enabled=true`, `pickup_lat` kosong: `cek_ongkir` gagal di setiap chat asli | Isi kunci production + lokasi jemput, atau matikan `ai_quotes_enabled` sampai siap |
| esbeje | `payment_proof_check=true` dengan 1 rekening aktif (OK). `ai_enabled=false`, WA `waiting_for_qr` | Sesuai rencana: scan QR, lalu nyalakan AI |
| citilux | Plan `suspended` (trial habis 30 Nov), 3 penerima laporan supervisor aktif, `last_error` "nomor tidak tersambung" sejak 29 Nov | Keputusan Hanny: perpanjang atau nonaktifkan laporan |
| beweix-digital | 2 penerima laporan `off`. WA dipakai untuk alert biaya platform tapi putus | Pindahkan alert platform (K1) |
| bull-babe-capital, esbeje | Belum punya penerima laporan supervisor | Tawarkan ke owner |
| al-gold-fx | `ai_enabled=false`, koneksi `is_active=false`, 4 chat `human` | Arsipkan bila klien berhenti |
| super-human-1..3, agnive-fera, agnive-esbeje-media | Trial habis 29–30 Okt, plan_status masih `trial`, WA tak pernah tersambung | Bersihkan atau tandai tidak aktif |
| Semua | `handoff_notify_numbers` terisi, tetapi pemberitahuan serah-terima dikirim lewat WA company sendiri, dan sekarang semua putus | Lihat P1 (notifikasi in-app) |
| Server | `MEMBER_FUNNEL_WA_ENABLED=1`, `MEMBER_CONNECT_ENABLED=1`, `MEMBER_FOLLOWUP_ENABLED=0` | Sesuai keputusan 28 Nov–3 Des, tidak ada yang ganjil |

### P10. Pesan error ke staf tanpa kode atau sebab

- `src/server.js:523`: 500 menjadi "Terjadi kesalahan di server. Coba lagi sebentar lagi.", tanpa `request.id`. Staf tidak bisa melaporkan error yang mana. Usul: sertakan `reqId` di body dan tampilkan "(kode: req-xxxx)" di UI.
- `src/server.js:525`: pesan validasi Fastify berbahasa Inggris ("body must have required property…") diteruskan mentah.
- `web/src/lib/api.ts:45–51`: 502/503/504 saat deploy tampil "Permintaan gagal (502)". Usul: "Server sedang dimulai ulang, coba lagi 1–2 menit."
- "AI tidak menghasilkan balasan." (`src/server.js:8043, 8282, 9257, 9346, 9361`) tanpa sebab (saldo, model diblokir, timeout). Perbaikannya bergantung pada K7 butir 3.
- "Tidak tersedia." / "Penyimpanan belum tersedia." di ±25 titik saat DB putus. Usul: "Database sedang tidak tersambung…"

### P11. Error ditelan di frontend

`web/src/features/inbox/useInbox.ts:223` (`refreshStatus().catch(() => {})`) dan ±16 `.catch(() => {})` lain (misalnya `CoachSection.tsx:88, 127`, `KsSection.tsx:50, 62`): daftar kosong terlihat seperti "belum ada data", padahal sebenarnya gagal dimuat.

---

## Nice-to-have

- **N1. Tes `nerva-tools` dan `non-customer-inbound` lambat/flaky.**
  - Basis data tiruan di `test/nerva-tools.test.js:381–397` tidak punya `getReplyDelaySettings`, sehingga jeda balasan bawaan (5–60 detik) menyala.
  - `test/non-customer-inbound.test.js:24` mengirim kunci `enabled` padahal yang dibaca `replyDelayEnabled`.
  - Usul: kembalikan `{ replyDelayEnabled: false }`, atau tambahkan override `sleep` di `buildApp`.
- **N2. Migrasi 066 dijalankan ulang di luar advisory lock** (`test/handoff-structured-db.test.js:16–22`). Akibatnya ACCESS EXCLUSIVE berbenturan dengan file tes lain, lalu lock wait atau deadlock. Usul: bungkus dengan `pg_advisory_lock(MIGRATION_LOCK_KEY)` + `lock_timeout`, atau pakai schema sementara.
- **N3. `test/automation-db.test.js` memakai company yang sudah ada** (`ORDER BY created_at LIMIT 2`). Usul: buat company sendiri dan hapus di `t.after`. Untuk semua `*-db.test.js`: `--test-concurrency=1` atau langkah CI terpisah.
- **N4.** `recordAiUsage(...).catch(() => {})` (`src/server.js:605–611`): biaya dan alert bisa kurang hitung tanpa ada yang tahu.
- **N5. Broadcast bisa terkirim dua kali** bila `markBroadcastRecipient` gagal setelah kirim sukses (`src/broadcast.js:361–365`).
- **N6.** Reply lewat Cloud API menyimpan `messageId` null (`src/server.js:5867–5876`).
- **N7. Log menyesatkan.**
  - Kabar "chat belum dibalas" yang gagal tercatat sebagai "Kabar credit ke satu penerima gagal" (`src/server.js:749`).
  - `isAutomatedSender` dipanggil dua kali, sehingga satu pesan bot tercatat dua kali (`:1225`, `:3420`).
- **N8. Pemindai kerentanan** (`/.env`, `/.git-credentials`, `/telescope/requests`, dll.) dijawab 404 oleh app. Aman, tapi sebaiknya ditolak di nginx supaya tidak membebani app 1 vCPU.

## Hasil tes lokal

Suite penuh di worktree ini (`origin/main` `1cdbe89` + perbaikan K2), dengan Postgres lokal sementara (`DATABASE_URL` + `CREDENTIALS_ENCRYPTION_KEY`):
- 1.780 tes, 1.779 lulus, 1 gagal: `migrasi 066 aman dijalankan ulang`, `deadlock detected` (40P01). Ini butir N2, bukan regresi.
- Tes baru `test/whatsapp-non-conversation.test.js` lulus.

Setelah audit, deploy `1cdbe89` (run 47130474268) selesai `success`, dan produksi kini `1cdbe89`. RAM tersedia naik ke ±1,2 GB setelah build selesai.

## Yang perlu perintah Hanny

1. Top up saldo OpenRouter (K1).
2. Hentikan `agnive-beta-worker*` di host (K4).
3. "commit push" untuk perbaikan K2 (saringan Saluran).
4. Menyetujui urutan perbaikan kode berikutnya: K5 + K6 (semafor Chromium + polling QR read-only), lalu K7 + K8 + P1 (jejak balasan, log persisten, notifikasi AI diam), lalu P4 + P6.
5. Memulihkan nomor WA satu per satu setelah butir 2 (K3), dan keputusan soal Citilux, TM (51 chat manusia), dan Lalamove ESBEJE.
