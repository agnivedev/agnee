# Kanal Telegram di Agnee (9 Des 2026 sudah di main; posting berjadwal 10 Des belum deploy, lihat bagian bawah)

Permintaan Hanny: kemampuan bot Telegram dibangun di dalam Agnee (bukan layanan terpisah). Kasus pertama:
ebook TAHAN LAMA (penulis Fera, @binirasaaniani), funnel Meta Ads -> Mayar -> channel VIP Telegram.
Prototipe mandiri yang jadi acuan alur: `~/Code/msfei/telegram-bot/` (tidak dipakai di produksi).

Kemampuan ini generik per company: satu bot per company, tanpa kode khusus Fera. Beda antar company hanya
lewat data (token bot, id channel, antrean konten, persona di playbook).

## Arsitektur
- Adapter sejajar WhatsApp: `src/telegram-routes.js` (rute + penyapu), `src/telegram-channel.js` (pesan masuk, klaim,
  posting; semua dependensi disuntik), `src/telegram-store.js` (Postgres), `src/telegram-api.js` (Bot API),
  `src/telegram-posting.js` (bauran + format, murni), `src/telegram-mayar.js` (parser webhook Mayar, murni).
- Balasan AI memakai `generateAutoReply` yang sama dengan WhatsApp (playbook/persona, penjaga, kuota AI, biaya dan
  kredit tercatat). `chatId` = `tg:<id chat Telegram>` di dalam company bot itu. Pesan dicatat di
  `inbound_messages` (provider `telegram`, migrasi 126) dan `outbound_replies`, jadi riwayat dan ingatan percakapan
  jalan seperti WhatsApp. Aturan kanal generik (asisten AI, singkat, tanpa janji hasil, tanpa data sensitif)
  masuk lewat `meta.channelRules` ke prompt, bukan per company.
- Eskalasi (refund, gagal bayar, akses gagal, email diklaim akun lain, link gagal dibuat, terlalu banyak percobaan):
  chat dipindah ke `human` (bila ada supervisor aktif), staf diberi tahu lewat `notifyHandoff` + kartu serah-terima
  yang sama dengan WhatsApp. Model tidak dipanggil untuk pesan eskalasi; balasannya kalimat tetap tanpa janji refund.
- Tabel (migrasi `126_telegram_channel.sql`): `telegram_bots` (token terenkripsi pgcrypto, kunci webhook acak,
  setelan VIP/posting/bauran), `telegram_buyers` (email pembeli dari Mayar + klaim), `telegram_content_queue`.

## Alur
1. Supervisor `POST /v1/telegram/connect {botToken}` -> `getMe`, simpan terenkripsi, `setWebhook` ke
   `https://app.agnee.agnive.co/webhook/telegram/<kunci>` dengan header rahasia. Token tidak pernah dikembalikan.
2. `PATCH /v1/telegram` -> `vipChannelId` (bot harus admin dengan izin undang), `mayarProductMatch`, `greeting`,
   `postEnabled`/`postChannelId`/`postHours`/`postTimezone`/`mix` (bot harus admin dengan izin posting).
   `GET /v1/telegram` menampilkan `mayarWebhookUrl` untuk didaftarkan di dashboard Mayar.
   Channel terdeteksi otomatis: webhook juga menerima `my_chat_member`, jadi saat bot dijadikan admin (atau izinnya
   diubah, atau dikeluarkan) channel/grup itu dicatat di `telegram_chats` (per bot, maks 50). `GET /v1/telegram`
   dan `GET /v1/telegram/chats` mengembalikan `chats` beserta izin `canPost`/`canInvite`; layar menampilkannya
   sebagai daftar yang bisa diklik. Telegram tidak punya API "daftar channel bot", jadi bot yang sudah admin
   sebelum disambungkan baru terdeteksi setelah dikeluarkan lalu ditambahkan lagi (atau ID diketik manual).
3. Mayar mengirim webhook ke `/webhook/telegram-mayar/<kunci>`: pembayaran sukses + email -> baris pembeli
   (transaksi yang sama tidak dicatat dua kali; produk disaring `mayarProductMatch`, kosong = semua).
4. Pembeli DM bot dan mengirim email -> klaim atomik (satu email hanya satu akun Telegram) ->
   `createChatInviteLink` (`member_limit=1`, kedaluwarsa `vipInviteTtlHours`, bawaan 24 jam). Batas: 3 link per
   email, 3 email per akun Telegram, 8 percobaan per jam per akun. Email di grup tidak pernah diproses.
5. DM: dibalas AI. Grup: hanya bila bot disebut (@username) atau pesannya dibalas; maks 6 balasan per menit per grup.
6. Posting: penyapu tiap menit; pada jam di `postHours` (zona `postTimezone`) satu item keluar. Jenis dipilih deficit
   terhadap bauran (bawaan 60 tips / 25 ebook / 15 affiliate, jendela 20 posting terakhir); stok jenis habis ->
   jenis lain. Item `posted` tidak diambil lagi; gagal kirim kembali ke antrean, 3 gagal -> `failed`. Affiliate selalu
   berlabel "link affiliate". Antrean: `POST /v1/telegram/queue {items:[{kind,body,linkUrl,photoUrl}]}`
   (ebook dan affiliate wajib punya link https; tips boleh memuat link Instagram/TikTok), `GET`, `DELETE /:id`.

## Persona Fera (data, bukan kode)
Persona dan pengetahuan ebook dimuat sebagai playbook company (Latih AI), bukan di kode. Draf poin persona dari
prototipe: hangat, santai, sedikit genit tapi sopan, bahasa sehari-hari, maks 5 kalimat; konten pasangan menikah
18+ tidak eksplisit; tidak menjanjikan hasil pernikahan atau penghasilan; refund/akses gagal -> minta email
pembelian dan teruskan ke tim. Aturan generik kanal sudah ada di `CHANNEL_RULES`.

## Belum diuji / belum ada
- Belum ada token bot sungguhan: semua tes memakai Telegram tiruan (`globalThis.fetch`). `setWebhook`, izin admin
  bot di channel, dan format `createChatInviteLink` belum dicoba ke Telegram asli.
- Format payload webhook Mayar belum diverifikasi dengan data asli (parser longgar). Keamanan webhook Mayar hanya
  lewat kunci acak di URL; status pembayaran belum dicek ulang ke API Mayar.
- Model asli belum dipakai untuk balasan Telegram (uji dengan model tiruan).
- Layar web ada di Pengaturan > Kanal (`web/src/features/settings/TelegramSection.tsx`): sambung token, saklar,
  VIP, posting, antrean. Baru dicek dengan bot tiruan di DB lokal. Chat Telegram belum tampil
  di Inbox web (inbox membaca klien WhatsApp); staf membalas langsung dari Telegram.
- Tidak ada pembungkus MCP; bot memakai jalur backend.
- Belum deploy. `npm run check` hijau; `npm test` 2225/2226 (satu tes waktu `maps-link-timeout` goyah di suite
  penuh, lolos sendirian), termasuk tes Postgres asli.

## Posting grup terjadwal + persetujuan (10 Des 2026, cabang `claude/feat-telegram-channel-b81b2c`, BELUM deploy)
Kasus pertama: tenant `pustakaopit` memposting konten harian ke grup privat "Pustaka Opit VIP" lewat
@puspa_pustakaopit_bot. Kodenya generik (tidak ada kode khusus Pustaka Opit); isi Pustaka Opit ada di
`knowledge/clients/pustakaopit/telegram/` (templat + jadwal) dan setelan bot.

Dasar cabang: `origin/main` `d3a7944`. `claude/tahap4-trade-nudge` (worktree `agnee-wt-trade-nudge`) bukan lebih baru:
1 commit Bull Babe di atas main lama dan 7 commit di belakang main; kanal Telegram (migrasi 126) hanya ada di main.

### Yang ditambahkan
- Migrasi `127_telegram_scheduled_posts.sql`: item antrean berjadwal (`scheduled_at`, `expires_at`, `parse_mode`
  html, `media` album, `template_key`, status `draft/queued/posting/posted/failed/cancelled/expired`, `approval_source`
  manual/template, `approved_by`, `dry_run`, `next_attempt_at`), jenis baru `setup/promo/info/recap`; tabel
  `telegram_post_templates` (disetujui sekali, sidik sha256 isi) dan `telegram_media` (gambar BYTEA maks 5 MB,
  `tg_file_id` dipakai ulang). Setelan bot: `post_mode` (`dry_run` bawaan bot baru; bot lama tetap `live`),
  `post_rate_per_minute` (bawaan 15, maks 20), `post_banned_terms`, `setup_disclaimer`, `webhook_enabled`.
  CHECK `telegram_queue_setup_manual`: setup tidak bisa antre/terkirim tanpa persetujuan orang, juga lewat SQL.
- `src/telegram-api.js`: `parse_mode` HTML, `sendPhotoRich`, `sendMediaGroup` (album 2-10, caption di foto pertama),
  unggah multipart `attach://`, `retry_after` dari 429.
- `src/telegram-html.js` (pemeriksa tag HTML Telegram, teks terlihat, templat `{{VAR}}` dan `{{#DAFTAR}}..{{/DAFTAR}}`
  dengan escape), `src/telegram-schedule.js` (aturan isi, persetujuan, laju, jeda ulang; murni),
  `src/telegram-post-store.js`, `src/telegram-scheduler.js` (penyapu tiap menit, ikut `startPostingLoop`),
  `src/telegram-posts-routes.js`.
- Layar: Pengaturan > Kanal, kartu "Jadwal posting grup" (per tanggal, pratinjau HTML seperti Telegram, foto album,
  daftar masalah isi, Setujui / Ubah / Batalkan, saklar mode uji/live dengan konfirmasi) dan "Templat yang disetujui
  sekali" (`web/src/features/settings/TelegramPosts.tsx`).
- `scripts/telegram-daily-plan.js`: susun antrean satu hari dari `plan.json` + `templates.json` + katalog CSV
  (+ cover). Bawaan offline (JSON + pratinjau HTML), `--push` mengirim ke Agnee (tidak pernah menyetujui).
  Contoh hasil: `docs/telegram-contoh/` (tanpa cover).

### Aturan persetujuan
- `setup` (angka entry/SL/TP) selalu masuk sebagai draft; hanya akun orang (bukan kunci API) yang bisa menyetujui;
  tidak bisa disetujui selama ada isian kosong, tanpa Entry/SL/TP, atau tanpa kalimat risiko (`setup_disclaimer`,
  bawaan "Edukasi, bukan saran investasi. Trading berisiko."). Templat setup tidak bisa "disetujui".
- Jenis lain: dibuat dari templat yang sudah disetujui dan isinya bersih -> langsung `queued` (sumber `template`).
  Templat diubah -> sidik berubah -> item baru kembali draft. Item yang diubah orang -> draft lagi.
- Kata terlarang company (`post_banned_terms`, dicocokkan kata utuh pada teks terlihat) + larangan janji hasil
  bawaan ("pasti profit", "auto cuan", "tanpa risiko", ...) menahan item dan templat.
- Isi diperiksa ulang tepat sebelum dikirim; gagal -> kembali draft.
- Kedaluwarsa: setup 2 jam, rekap 3 jam, lainnya 6 jam setelah jadwal (atau `expiresAt`) -> `expired`, tidak dikirim.
- Laju: album dihitung per foto; anggaran per menit dari posting live 60 detik terakhir. 429 -> coba lagi setelah
  `retry_after`; galat lain 2 dan 4 menit; 400/403 dan percobaan ke-3 -> `failed`.
- Mode `dry_run`: item jatuh tempo ditandai `posted` + `dry_run`, Telegram tidak dipanggil sama sekali.

### API (supervisor)
`GET /v1/telegram/posts?date=YYYY-MM-DD`, `POST /v1/telegram/posts {posts:[{templateKey,vars | kind,body},
scheduledAt, expiresAt?, media?:[{mediaId}|{url}], title?}]`, `PATCH /v1/telegram/posts/:id`, `POST .../:id/approve`,
`POST .../:id/cancel`; `GET /v1/telegram/templates`, `PUT /v1/telegram/templates/:key`, `POST .../:key/approve|revoke`;
`POST /v1/telegram/media {mimeType,data(base64)}`, `GET /v1/telegram/media`, `GET /v1/telegram/media/:id/file`.
`POST /v1/telegram/connect` menerima `webhook:false` (bot khusus posting, tanpa `setWebhook`). `PATCH /v1/telegram`
menerima `postMode`, `postRatePerMinute`, `postBannedTerms`, `setupDisclaimer`; pindah mode dicatat di jejak audit.

### Pasang untuk Pustaka Opit (setelah deploy, atas perintah pemilik)
1. Buat company `pustakaopit` (form daftar, akun hannyfx21@gmail.com dipegang pemilik) dan login sebagai supervisor.
2. Pengaturan > Kanal > Telegram: tempel token @puspa_pustakaopit_bot sendiri. **Penting:** token yang sama sekarang
   dipakai plugin Claude lewat `getUpdates`. Sambungkan lewat API dengan `webhook:false` (layar belum punya pilihan
   ini) supaya Agnee tidak memasang webhook; atau buat token/bot terpisah. Jangan salin token dari folder plugin.
3. Tambahkan bot ke grup (anggota cukup; admin bila mau). Isi ID grup posting (`-100…`), nyalakan posting.
   `PATCH /v1/telegram` dengan `settings` dari `plan.json` (kata terlarang, kalimat risiko, laju).
   Mode tetap `dry_run`.
4. Di Mac: `node scripts/telegram-daily-plan.js --tenant pustakaopit --date <besok> --catalog
   ~/Code/pustakaopit/ebook/katalog.csv --covers ~/Code/pustakaopit/ebook/_v4-final --out /tmp/po --push`
   dengan `AGNEE_URL=https://app.agnee.agnive.co` dan `AGNEE_COOKIE=agnee_session=…`.
5. Supervisor menyetujui templat `album_ebook`, `ajakan_ib`, `ea_dewa` di layar (sekali), mengisi angka setup dari
   trader lalu menyetujui per setup, mengisi rekap malam.
6. Uji di grup tes dulu (ganti ID grup posting), baru `live`. Pengiriman pertama ke grup VIP hanya setelah pemilik setuju.

### Belum ada (lihat OUTSTANDING)
Pilihan `webhook:false` di layar; membalas DM/pesan grup dengan AI untuk tenant ini; cek member aktif dari dashboard
IB; remove member otomatis; update hasil sebagai balasan ke pesan setup (`reply_parameters`); edit/buat posting baru
langsung di layar (sekarang lewat API/skrip); unggah gambar dari layar; penjadwal harian otomatis (skrip dijalankan
manual/cron dari Mac).
