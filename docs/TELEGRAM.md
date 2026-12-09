# Kanal Telegram di Agnee (9 Des 2026, cabang `feat/telegram-channel`, BELUM deploy)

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
