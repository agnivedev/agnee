# Desain tahap 3: member ajukan Connect account dari chat WhatsApp (Rosa)

Status: DESAIN, menunggu persetujuan Hanny. Belum ada kode produksi, belum ada endpoint tulis yang dipanggil. Disusun 28 Nov 2026 dari pembacaan kode `~/Code/bullbabe` (branch `feat-release-connected-account-20261127`, plus PR #52 untuk endpoint baca) dan Agnee `0ddd6d3`.

## 1. Tujuan dan batas

Member mengirim email login broker dan/atau nomor akun trading di chat WhatsApp. Rosa merapikan, meminta konfirmasi, lalu Agnee mengajukannya sebagai akun `pending` di sistem member. Pengajuan itu memicu `bb_member_account_pending` dan broker-bot mengecek akunnya, persis seperti kalau member menekan "Add account" di app.

Yang TIDAK dilakukan tahap 3 (sengaja):
- Rosa tidak pernah menandai akun Connected. Connected hanya lewat bukti roster IB oleh broker-bot (aturan sistem member yang sudah ada).
- Tanpa password broker, tanpa investor password, tanpa kode OTP broker. Rosa menolak dan memperingatkan bila member mengirimnya.
- Tidak membuat member baru (pendaftaran tetap lewat situs/app), tidak menghapus akun, tidak melepas akun Connected, tidak mengubah akun yang sudah punya riwayat.
- Tidak mengubah apa pun untuk member lain selain pemilik nomor WhatsApp chat itu.

## 2. Temuan kode yang membentuk desain

1. Jalur tulis yang ada butuh sesi member login: `BB_App_API::api_account_add` (REST app, `app-api.php`) dan `BB_Member::do_add_account` (form WP). Keduanya memakai `get_current_user_id()`, jadi Agnee tidak bisa memakainya langsung. Perlu endpoint baru ber-HMAC.
2. Logika inti sudah terpusat: `BBFX_Broker_Fields::validate` (email wajib di semua broker, nomor akun 4 sampai 15 digit, HFM butuh 2 nomor, PU Prime/HFM/KVB/Dupoin wajib nomor), `BB_Member::insert_account` (`INSERT IGNORE`, kunci unik broker+identitas), `BB_Member::after_account` (memicu `bb_member_account_pending`), `add_ref` untuk nomor trading, `user_quota` untuk batas laju. Validasi di `check_fields` terpisah di kelas app-api dan memakai `get_current_user_id`; perlu diekstrak supaya endpoint Agnee dan app memakai kode yang sama (satu sumber aturan).
3. Kepemilikan email dibuktikan oleh sistem yang sudah ada: bila email broker sama dengan email login member, `email_ok=1` otomatis; bila beda, `send_confirm` mengirim link konfirmasi ke email itu dan checker tidak menghubungkan sebelum diklik. Jadi member tidak bisa menghubungkan email orang lain hanya dengan mengetiknya. Ini pengaman utama dan tetap berlaku di jalur chat.
4. Batas yang sudah ada: `MAX_ACCOUNTS=10` per member, `ADD_MAX=10` pengajuan per jam per member, `CONFIRM_MAX=5` kirim ulang konfirmasi per jam, `account_has_history` melindungi akun Connected/berriwayat dari edit.
5. Endpoint baca tahap 2 (`GET bb/v1/agnee/member`) sudah punya pola HMAC: `sha256` atas `"{ts}.whatsapp={digit}"`, header `x-agnive-timestamp` (ms, selisih maks 5 menit) dan `x-agnive-signature`, 120/menit, 404 bila secret kosong, nomor yang dipakai >1 member tidak dijawab, `plain_member` (hanya role member, bukan admin). Dipakai ulang untuk identifikasi.
6. Risiko yang sudah ada di app dan ikut terbawa: orang yang mengetik nomor akun milik orang lain lebih dulu bisa "menduduki" nomor itu (dibatasi cek duplikat nomor). Chat memudahkan percobaan beruntun, jadi batas laju dan audit diperketat (bagian 6).
7. Agnee: `src/member-funnel.js` (cek_member) memberi pola alat baca-saja: GET HMAC, cache 60 dtk, tanpa argumen nomor (nomor hanya dari chat). Alat tulis memakai pola yang sama tapi dengan aturan di kode, bukan di prompt (lihat memori "AI tidak menebak" dan "bukti transfer": model hanya membaca, kode menilai).

## 3. Alur

```
Member -> Rosa: "email broker saya a@x.com, akun 12345678"
Rosa (cek_member sudah dijalankan: member ditemukan, broker apa, akun mana)
 1. Rosa panggil ajukan_connect(mode="preview", broker, identity, trading_number)
    Agnee -> WP: POST /agnee/connect {mode:preview}  (TIDAK menulis)
    WP: resolve member dari nomor WA, validasi, cek dup/batas, balas ringkasan tersamar + proposal_token
    Agnee simpan proposal (member_connect_requests, status previewed)
 2. Rosa baca balik data tersamar ke member: "Kak, saya ajukan: Exness, email a•••@x.com,
    akun ••••5678. Benar? Balas YA kalau benar." (satu pertanyaan, tanpa janji hasil)
 3. Member balas YA (pesan masuk BARU setelah preview)
 4. Rosa panggil ajukan_connect(mode="submit", proposal_id)
    Agnee (kode, bukan model) cek: proposal ada, milik chat ini, belum kedaluwarsa (15 mnt),
    ada pesan masuk member setelah preview, dan pesan itu lolos penilai "persetujuan" (bagian 5).
    Agnee -> WP: POST /agnee/connect {mode:submit, proposal_token, idempotency_key}
    WP: ulang semua validasi, tulis lewat jalur yang sama dengan app, catat audit
 5. WP balas {status: submitted | already_submitted | needs_email_confirm | ...}
    Rosa menjawab sesuai status (tabel bagian 7)
 6. Sesudahnya jalur yang sudah ada: bb_member_account_pending -> broker-bot cek -> event
    connected/rejected ke Agnee (tahap 1-2) -> cek_member menampilkan status terbaru
```

Pengajuan ulang untuk akun `pending` yang salah ketik (mode `edit`): hanya pada akun status `pending`, tanpa riwayat, milik member itu. Akun ditunjuk dengan `account_ref` buram dari hasil preview (id internal terenkripsi/ber-HMAC), bukan nomor akun yang diketik member. Untuk v1 ada pada tahap 3b (lihat bagian 10).

## 4. Endpoint WordPress (plugin `bull-babe-fx-social`)

`POST /wp-json/bb/v1/agnee/connect` di `notify.php` dekat `api_agnee_member`, kode baru di kelas/berkas terpisah kecil (`agnee-connect.php`) supaya review mudah.

Auth dan integritas:
- Header `x-agnive-timestamp` (ms), `x-agnive-signature` = `sha256=` + HMAC-SHA256 atas `"{ts}.POST.connect." + sha256(body mentah)`. Body ikut ditandatangani (tahap 2 hanya menandatangani query).
- Secret TERPISAH dari secret lead/baca: opsi `bb_agnee_connect_secret` (rekomendasi; alat baca tak boleh jadi kunci tulis). Kosong = endpoint 404, sama pola tahap 2. Alternatif yang lebih murah: pakai ulang secret webhook; ditandai sebagai keputusan untuk Hanny.
- Selisih ts maks 5 menit; `idempotency_key` dicatat sebagai nonce supaya request bertanda tangan tidak bisa diputar ulang.
- Saklar: opsi `bb_agnee_connect_enabled` (bawaan 0) dan `bb_agnee_connect_scope` = `demo` | `allowlist` | `all` (bawaan `demo`; `demo` = hanya user ber-meta `bb_demo`, `allowlist` = daftar user id). Di luar scope: balas `{ok:false, error:"not_enabled"}`, tidak menulis.

Body (JSON): `mode` (`preview`|`submit`), `whatsapp` (digit 62..., dari JID chat, bukan dari teks member), `broker`, `identity` (email), `trading_number` (opsional, wajib per aturan broker), `proposal_token` (submit), `idempotency_key` (submit), `chat_ref` (id chat Agnee, hanya untuk audit).

Perilaku:
1. Resolve member: logika `member_snapshot` (cocok 8 digit akhir lalu normalisasi, `plain_member`, hanya satu hit). 0 hit: `member_not_found`; >1 hit: `member_ambiguous`. Tidak pernah membuat member.
2. Validasi: `BBFX_Broker_Fields::validate` lewat fungsi bersama hasil ekstraksi (`BB_Member::submit_account` atau sejenisnya). `broker` harus anggota `BBFX_Config::brokers()` (daftar putih tambahan opsional `bb_agnee_connect_brokers`).
3. Cek tanpa tulis (preview dan awal submit): batas `MAX_ACCOUNTS`, kuota, kunci unik broker+identitas, duplikasi nomor (`bb_account_ref`), akun milik member sendiri yang sudah ada (idempoten).
4. `preview`: balas ringkasan tersamar (email 2 huruf + domain, nomor 4 digit terakhir; format sama dengan tahap 2), `needs_email_confirm` (ya bila email beda dari email login), dan `proposal_token` = HMAC(member_id, broker, identity, number, exp) berumur 15 menit. Tidak ada tulis ke tabel member.
5. `submit`: verifikasi token dan data yang sama persis, lalu tulis lewat jalur app yang sama: `insert_account` -> `add_ref` -> `bb_member_account_pending` -> `bb_member_event('account_added', ..., via='agnee')`. Seluruhnya dalam satu fungsi dengan satu urutan agar hasilnya identik dengan "Add account" di app (termasuk email konfirmasi bila beda).
6. Idempotensi: `idempotency_key` + kunci alami. Request ulang dengan key sama mengembalikan hasil tersimpan (`replayed:true`, tanpa tulis kedua, tanpa email konfirmasi kedua). Request dengan key beda tapi data sama dari member yang sama: `already_submitted` (kunci unik DB menjamin tak ada baris ganda).
7. Batas laju: global 30 request/menit (transient per menit, pola tahap 2); per member: pakai `user_quota('acct_add', ADD_MAX)` yang sudah ada ditambah batas Agnee 3 submit per hari dan 10 preview per jam per member; kegagalan validasi beruntun (5 dalam 1 jam) mengunci member itu 1 jam dari jalur chat (`fail_hit`/`fail_over` yang sudah ada).
8. Respons selalu `Cache-Control: no-store`; kode status: 400 input salah, 401 tanda tangan/ts, 403 di luar scope, 404 secret kosong, 409 duplikat, 429 batas.

Audit WP: tabel kecil `bb_agnee_connect_log` (ts, mode, user_id, account_id, broker, identity_hash, number_tail, hasil, idempotency_key, chat_ref, wa_tail). Tanpa email/nomor penuh. Akun yang dibuat lewat jalur ini ditandai `via=agnee` di event `account_added` (dan terlihat di timeline member di board). Tidak memakai kolom `note` karena sudah dipakai awalan `member_released`.

## 5. Sisi Agnee

Konfigurasi: env `MEMBER_CONNECT_URL` (+ `MEMBER_CONNECT_SECRET`), per company saklar `member_connect_enabled` (bawaan mati, hanya Bull Babe). Alat tidak terdaftar bila salah satunya kosong (pola `cek_member`).

Tabel baru `member_connect_requests` (migrasi 112): id, company_id, chat_id, phone, proposal_id, proposal_token, status (`previewed`, `submitted`, `rejected`, `expired`, `failed`), broker, ringkasan tersamar, `preview_message_id`, `confirm_message_id`, idempotency_key, hasil WP, timestamps. Data mentah (email lengkap/nomor penuh) hanya dikirim ke WP dan tidak disimpan penuh; yang disimpan hash + versi tersamar.

Alat `ajukan_connect` (satu alat, dua mode):
- `preview`: argumen `broker`, `identity`, `trading_number`. Kode Agnee mengisi nomor WhatsApp dari chat, bukan dari argumen model. Mengembalikan ringkasan tersamar dan teks aman untuk dibaca Rosa.
- `submit`: argumen hanya `proposal_id`. Penegakan di kode: proposal milik chat ini, status `previewed`, umur <= 15 menit, ada pesan masuk member lebih baru dari preview, dan pesan itu dinilai persetujuan. Penilai persetujuan: aturan kata (ya/benar/betul/ok/iya/yes dan variasi, tanpa tanda tanya, tanpa koreksi) dengan cadangan penilai LLM murah untuk kalimat lain; ragu = tidak setuju, Rosa bertanya ulang. Model tidak bisa melewati ini dengan mengisi argumen.
- Penjaga pengiriman: maks 1 submit per chat per 10 menit, maks 3 per hari, hanya satu proposal `previewed` aktif per chat (proposal baru mengganti yang lama).
- Penjaga password: bila pesan member memuat pola kata sandi (`password`, `pass:`, `pw`, `kata sandi`, `investor password`) alat menolak dan Rosa memberi peringatan (jangan kirim password, ganti password bila sudah terkirim). Isi pesan seperti itu tidak diteruskan ke WP dan tidak masuk log alat.
- `@lid` tanpa nomor: alat menolak (`no_phone`), Rosa mengarahkan ke tim/Add account di app (sama dengan batasan cek_member sekarang).
- Prasyarat: `cek_member` harus menemukan member dahulu; kalau tidak ditemukan Rosa tidak memanggil preview.

Rosa tidak menunggu hasil broker-bot; setelah submit ia hanya menyampaikan status pengajuan. Status berikutnya datang dari event tahap 1-2 dan `cek_member`.

Koordinasi: sesi `integrasi-sambutan-tahap` sedang mengerjakan pesan per tahap funnel dan pengingat. Pengajuan dari chat memicu `bb_member_account_pending` -> event `stage` senyap tahap Processing -> pesan pengingat. Perlu aturan agar member yang baru mengajukan lewat Rosa tidak langsung menerima pengingat Connect ganda: tahap 3 hanya mengonsumsi event yang sudah ada dan tidak mengubah kode funnel/pengingat; penyesuaian tunda ke sesi itu (catat sebagai ketergantungan). Playbook (`playbooks/`) tidak disentuh; perubahan aturan Rosa masuk lewat panduan alat di kode (seperti `GUIDE` cek_member), playbook disesuaikan oleh sesi playbook sesudah live.

## 6. Pengaman (ringkasan)

| Risiko | Pengaman |
|---|---|
| Salah ketik / salah paham | Preview tersamar, konfirmasi member di pesan baru, ditegakkan di kode |
| Rosa (LLM) mengarang persetujuan | Submit hanya dengan `proposal_id` dan pesan masuk setelah preview yang lolos penilai |
| Menimpa/mengubah akun orang lain | Member ditentukan dari nomor chat (JID), bukan teks; satu hit saja; mode edit hanya akun pending milik member itu lewat `account_ref` buram; tak ada delete/release |
| Email milik orang lain | Mekanisme sistem member: email beda = wajib klik link konfirmasi di email itu sebelum Connected |
| Menduduki nomor akun orang | Cek duplikat nomor + kuota + kunci 5 gagal/jam + audit; pesan duplikat netral dan tim diberi tahu (tidak menyebut pemilik) |
| Password bocor di chat | Rosa tidak pernah memintanya; pola password ditolak dan member diperingatkan; tidak diteruskan/disimpan |
| Replay request / klik ganda | Timestamp 5 menit, nonce idempotency_key, kunci unik DB |
| Penyalahgunaan massal | Limit global 30/menit, per member 3 submit/hari, MAX_ACCOUNTS 10 |
| Kebocoran data | Respons tersamar, no-store, secret terpisah, audit tanpa data penuh |
| Salah deploy | Saklar bawaan mati, scope `demo` dulu, tidak ada efek tanpa env + opsi |
| Jejak | Tabel `bb_agnee_connect_log` (WP) + `member_connect_requests` (Agnee) + event `account_added via=agnee` |

## 7. Kegagalan dan cara Rosa menangani

Aturan gaya Rosa tetap: Kak/Kakak, tanpa kata "gagal"/"ditolak" ke member, tanpa janji hasil, kalimat risiko hanya sekali.

| Status dari WP/Agnee | Arti | Respons Rosa |
|---|---|---|
| `member_not_found` | Nomor chat tak terdaftar | Minta member pakai nomor yang didaftarkan, atau daftar dulu di situs; tidak membuat akun |
| `member_ambiguous` | Nomor dipakai >1 member | Serahkan ke tim (departemen/staf), jangan sebut detail |
| `bad_email` / `email_is_number` / `bad_number` / `number_is_email` | Isian salah jenis | Pesan menuntun dari aturan broker (`BBFX_Broker_Fields::message`), minta isi ulang yang itu saja |
| `need_number` | Broker mewajibkan nomor akun | Minta nomornya (satu pertanyaan) |
| `broker_unknown` | Broker tak dikenal | Sebut broker yang tersedia dari data, tanyakan broker mana |
| `duplicate_own` / `already_submitted` | Sudah diajukan member ini | "Sudah tercatat", tampilkan status dari cek_member |
| `duplicate_other` | Dipakai akun lain | Netral: "perlu dicek tim", teruskan ke tim, jangan menyebut pemilik; jangan menyuruh coba berulang |
| `limit` / `add_wait` / `rate_limited` | Batas laju | Minta coba lagi nanti sesuai waktu tunggu, atau lewat app |
| `needs_email_confirm` | Email beda dari email login | Beritahu cek email broker dan klik link konfirmasi; Connected baru setelah itu dan dicek broker |
| `not_enabled` (scope) | Member di luar tahap uji | Arahkan ke Add account di app / tim |
| 5xx/timeout WP | Sistem tak terjangkau | Jangan klaim tersubmit; "belum bisa saya catat, tim bantu"; eskalasi ke staf; tidak retry otomatis oleh model (retry hanya kode, key yang sama) |
| Member membatalkan/mengubah data | Setelah preview | Proposal lama kedaluwarsa, preview baru |
| Hasil broker-bot: Pending lama, Move IB perlu, rejected | Setelah pengajuan | Sudah dicakup `cek_member` dan catatan tahap 2; tahap 3 tak menambah |

## 8. Rencana uji

1. WP (PHP, harness `tests/test-*.php` seperti `test-notify-events.php`; catatan: beberapa tes lama sudah gagal di main, bandingkan terhadap baseline, bukan nol): tanda tangan benar/salah/ts basi/nonce ulang, secret kosong = 404, saklar mati, scope demo/allowlist/all, resolve 0/1/>1 member, admin bukan member, validasi per broker (HFM dua nomor, PU Prime wajib nomor, email diketik di kolom nomor), duplikat nomor milik orang lain, MAX_ACCOUNTS, kuota, idempotensi (kunci sama = satu baris, satu email), preview tidak menulis (jumlah baris tetap), token kedaluwarsa/dimanipulasi, email sama dengan login = `email_ok=1`, email beda = konfirmasi terkirim, audit terisi, `bb_member_account_pending` terpicu tepat sekali, paritas dengan `api_account_add` (data identik di DB).
2. Agnee (Node, fetch stub): preview lalu submit tanpa pesan baru = ditolak; persetujuan palsu argumen model; kalimat ambigu; pola password; `@lid`; rate; proposal kedaluwarsa; WP 5xx tanpa klaim sukses; DB test butuh `DATABASE_URL` + `CREDENTIALS_ENCRYPTION_KEY` seperti CI.
3. Percakapan: `/v1/coach/simulate` dengan WP palsu (stub) untuk skenario di bagian 7, ditambah satu sesi model asli (cek saldo OpenRouter lebih dulu, sudah tipis).
4. Kanari di produksi: tahap A scope `demo` (member demo `bb_demo`, data palsu), tahap B allowlist 2-3 member sungguhan didampingi staf, tahap C semua. Pada tiap tahap: periksa `bb_agnee_connect_log`, baris `bb_account`, email konfirmasi, pesan broker-bot.
5. Regresi: "Add account" di app dan form WP tidak berubah perilakunya (karena ada ekstraksi); jalankan tes member yang ada sebelum dan sesudah.

## 9. Urutan deploy (setiap langkah menunggu persetujuan Hanny)

1. Repo bullbabe: PR ekstraksi `submit_account` + endpoint `agnee/connect` + log, saklar mati, tes lulus. Merge ke `main` men-deploy situs live otomatis, jadi merge hanya atas izin; karena ekstraksi menyentuh jalur "Add account" yang hidup, ini yang paling hati-hati.
2. Isi `bb_agnee_connect_secret`, biarkan `bb_agnee_connect_enabled=0`. Verifikasi endpoint menjawab `not_enabled`/404 dari container Agnee (tanda tangan benar).
3. Agnee: migrasi + alat (tak aktif tanpa env). Deploy hanya bila disk dan saldo aman (cek `df -h /`, tidak ada run lain). Deploy menurunkan app sekitar 2 menit.
4. Set `MEMBER_CONNECT_URL`/`SECRET` di `.env` server, `member_connect_enabled` Bull Babe, WP `enabled=1` scope `demo`. Uji demo.
5. Scope `allowlist`, lalu `all`. Pantau 48 jam.
6. Rollback: `bb_agnee_connect_enabled=0` (WP berhenti menulis seketika) dan/atau kosongkan env Agnee; tak ada migrasi data yang perlu diurungkan (tabel tambahan tidak berbahaya).

## 10. Cakupan v1 dan keputusan untuk Hanny

Rekomendasi cakupan: v1 = tambah akun baru (`add`) saja; `edit` akun pending (tahap 3b) menyusul setelah v1 stabil, karena menyentuh data yang sudah ada. Kesalahan input sebelum submit sudah tertangani oleh preview.

Keputusan yang saya butuhkan:
1. Secret tulis terpisah (rekomendasi) atau pakai ulang secret webhook?
2. Setuju v1 = hanya `add` (edit menyusul 3b)?
3. Brokers yang boleh lewat chat sejak awal: semua yang dikenal sistem, atau mulai dari yang `proven` (Valetax, Exness, PU Prime, Ultima, VT Markets, Vantage)? Rekomendasi: yang `proven` dahulu.
4. Batas harian per member (usulan 3 submit/hari) dan kunci 5 gagal/jam: cukup?
5. Setuju kanari tiga tahap (demo, allowlist, semua)? Siapa 2-3 member allowlist?
6. Izin menyentuh jalur "Add account" yang hidup lewat ekstraksi fungsi bersama (lebih aman jangka panjang, tapi risiko regresi di situs live), atau endpoint baru menyalin logika (risiko aturan menyimpang di kemudian hari)? Rekomendasi: ekstraksi, dengan tes paritas.
7. Email beda dari email login: cukup mengandalkan link konfirmasi yang sudah ada, atau Rosa juga diminta menahan submit sampai member menyebut email login yang sama?

Belum diverifikasi: kolom persis `bb_account`/`bb_account_ref` dan nama kelas app-api (dibaca dari pemakaian, bukan skema), bagaimana broker-bot memperlakukan akun `bb_demo`, dan ketersediaan staging WP. Ketiganya dicek di awal implementasi.

## 11. Status implementasi (28 Nov 2026, setelah desain disetujui; LIVE 28 Nov `e353042`, run 46166163776; belum diuji ujung ke ujung dengan member asli)

Keputusan Hanny: ke-7 rekomendasi disetujui (secret terpisah, v1 hanya `add`, broker `proven` dulu, batas 3/hari dan kunci 5 gagal/jam, kanari demo-allowlist-semua, ekstraksi fungsi bersama, andalkan link konfirmasi email).

Agnee (worktree ini, branch `claude/integrasi-connect-chat-3cc121`):
- `src/member-connect.js` (alat `ajukan_connect`, penjaga, panggilan HMAC), `src/member-connect-store.js` (penyimpanan, versi memori untuk tes), `db/migrations/112_member_connect.sql`, kabel kecil di `src/server.js` (3 titik: require, registrasi alat di blok `cek_member`, panduan). Alat hanya aktif bila `MEMBER_CONNECT_ENABLED=1`, `MEMBER_CONNECT_URL`, `MEMBER_CONNECT_SECRET`, company cocok, dan `cek_member` juga aktif.
- Tes: `test/member-connect.test.js` (18, server member palsu, tanda tangan dicocokkan dengan nilai dari PHP) dan `test/member-connect-db.test.js` (Postgres sungguhan lokal).
- Penyimpangan dari desain: (a) penilai persetujuan hanya aturan kata, tanpa cadangan LLM; ragu = tidak setuju (lebih ketat, bisa dilonggarkan). (b) data mentah usulan disimpan sementara di kolom `payload` (dibutuhkan untuk submit karena token hanya HMAC), dihapus saat submit selesai, kedaluwarsa, atau diganti; ringkasan tersamar dan hash tetap sebagai audit. (c) `edit` (3b) belum ada.
- Penegakan "pesan baru": usulan menyimpan hash pesan yang memicu preview; submit ditolak bila pesan saat ini sama atau bukan persetujuan jelas. Batas: 10 preview/jam, 3 submit/hari, jeda 10 menit antar submit, 3 percobaan, usulan 15 menit.

WordPress (worktree baru `~/Code/bullbabe/.claude/worktrees/agnee-connect-tahap3`, branch `claude/agnee-connect-tahap3`, dari main):
- `modules/agnee-connect.php` (`BB_Agnee_Connect`, rute `POST bb/v1/agnee/connect`), terdaftar di `BBFX_Plugin::modules()`.
- Ekstraksi di `app-api.php`: `BB_App_API::add_guard` (batas jumlah, kuota, nomor sudah dipakai; `$consume=false` hanya mengintip kuota) dan `add_commit` (insert, event `account_added` dengan `via=agnee` hanya dari jalur Agnee, nomor trading, pengecekan). `api_account_add` memakai keduanya dengan urutan, pesan, dan status HTTP yang sama. `BB_Member::user_quota_left` baru (mengintip).
- `member.php`: `DB_VER` 9 menjadi 10 dan tabel `bb_agnee_connect_log` lewat `dbDelta` (jalan sekali saat plugin dimuat setelah deploy). Kolom `idem` unik dipakai sebagai kunci idempotensi.
- Tes: `wordpress/tests/test-agnee-connect.php` (61 cek: auth, saklar, cakupan, validasi, token, idempotensi, duplikat/lintas member, kunci 5 gagal, batas, paritas dengan jalur app, log tanpa data penuh). `test-account-guard.php` disesuaikan karena asersinya membaca teks sumber `api_account_add` (kini di `add_guard`/`add_commit`). Catatan: `.gitignore` repo mengabaikan berkas baru di `wordpress/tests`; saat commit pakai `git add -f` (66 berkas lama juga dipaksa masuk).
- Kontrak respons: sukses `{ok:true, status: preview|submitted|already_submitted, proposal_token?, expires_at?, needs_email_confirm, summary{broker,identity,number}, account_ref?, replayed?}`; gagal `{ok:false, error}` dengan kode: `unauthorized`/`stale` (401), `not_enabled`/`broker_not_enabled` (403), `member_not_found` (404), `member_ambiguous`/`duplicate_other`/`in_progress` (409), `rate_limited`/`add_wait` (429), `invalid_body`/`bad_token`/`broker_unknown`/`limit`/`need_email`/`bad_email`/`email_is_number`/`need_number`/`bad_number`/`number_is_email` (400).

Belum dilakukan: tidak ada panggilan ke sistem member sungguhan, tidak ada commit/push/merge/deploy. Opsi WP yang perlu diisi saat kanari: `bb_agnee_connect_secret`, `bb_agnee_connect_enabled`=`1`, `bb_agnee_connect_scope` (bawaan `demo`).

## 12. Rencana uji dan aktivasi sisi WordPress (urutan keputusan Hanny, 28 Nov 2026)

Urutan: (1) Agnee tahap 3 deploy, fitur mati (sudah di main). (2) Uji dengan data uji. (3) Plugin WP `bb/v1/agnee/connect` ke produksi. (4) Env `MEMBER_CONNECT_*` diisi paling akhir. Tiap langkah 3 dan 4 butuh izin terpisah dari Hanny; sampai itu tidak ada merge/push ke main bullbabe dan env tidak disentuh.

Siap sekarang (lokal, tanpa efek): worktree `~/Code/bullbabe/.claude/worktrees/agnee-connect-tahap3`, branch `claude/agnee-connect-tahap3`, satu commit lokal, tes `test-agnee-connect.php` (61 cek) dan `test-account-guard.php` lulus. Berkas tes baru perlu `git add -f`.

Uji sebelum produksi (semua tanpa data member asli):
1. Ulang tes PHP penuh terhadap origin/main terbaru bullbabe (rebase dulu; main bergerak, mis. PR CAPI) dan bandingkan dengan baseline.
2. Dari sisi Agnee: simulasi `/v1/coach/simulate` dengan WP palsu (stub) untuk skenario bagian 7 (salah email, nomor di kolom email, duplikat, batas, WP mati). Butuh saldo OpenRouter; cek dulu.
3. Staging WP bila ada. Bila tidak ada, langsung kanari produksi tahap A di bawah, yang aman karena mati bawaan dan cakupan demo.

Aktivasi bertahap (tiap langkah dapat dibatalkan lewat satu opsi):
1. Merge plugin ke main bullbabe (men-deploy situs live; `DB_VER` 10 membuat tabel `bb_agnee_connect_log` lewat dbDelta saat plugin dimuat; verifikasi tabel ada, tanpa error di log PHP). Saklar `bb_agnee_connect_enabled` masih kosong: endpoint menjawab 404 (tanpa secret) atau 403 `not_enabled`.
2. Regresi "Add account": tambah satu akun lewat app memakai akun uji; pastikan baris pending, email konfirmasi, event, dan pengecekan broker-bot sama seperti sebelum deploy (jalur app kini memakai `add_guard`/`add_commit`).
3. Buat akun member uji (user meta `bb_demo=1`, nomor WA uji milik tim), isi `bb_agnee_connect_secret` (acak 32+ byte, simpan di tempat yang sama dengan secret lain; jangan di chat), `bb_agnee_connect_enabled=1`, scope tetap `demo`.
4. Uji dari luar dengan permintaan bertanda tangan ke akun uji: preview (tidak menulis), submit (satu baris pending `bb_demo`), ulang key sama (replayed), data salah, duplikat. Periksa `bb_agnee_connect_log`: tanpa email/nomor penuh.
5. Agnee: isi di `.env` server `MEMBER_CONNECT_ENABLED=1`, `MEMBER_CONNECT_URL`, `MEMBER_CONNECT_SECRET` (sama dengan opsi WP), `MEMBER_CONNECT_COMPANY`; recreate app (turun ~2 menit; cek tidak ada deploy lain dan `df -h /`). Uji chat lewat WhatsApp dari nomor uji milik tim dengan akun uji `bb_demo`: preview, balas YA, submit; periksa `member_connect_requests` dan `bb_agnee_connect_log`.
6. Kanari member sungguhan: ubah scope ke `allowlist` dengan 2-3 user id, didampingi staf, 48 jam. Lalu `all`.
7. Pembatalan kapan saja: `bb_agnee_connect_enabled` kosong (WP berhenti menulis seketika) dan/atau kosongkan `MEMBER_CONNECT_ENABLED` di Agnee.

Yang harus dipastikan Hanny: nomor WA dan akun member uji, nilai allowlist, jam kanari, dan izin terpisah untuk langkah 1 dan 5.
