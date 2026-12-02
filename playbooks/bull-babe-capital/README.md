# Playbook Bull Babe Capital (chatbot Rosa)

Sumber (direvisi 27 Nov 2026 dari repo `~/Code/bullbabe` HEAD 3f63e94 dan setelan live WordPress):
- Kode alur member: `plugin/.../member.php` (Sign up, OTP), `connect-nudge.php`, `notify.php`, `wallet.php`, `affiliate.php`, `app/dist/index.html` (label status app).
- Setelan live 27 Nov: `bb_wd_mode=manual` (WD Jumat 11.00 dan 15.00 WIB), `bb_wd_min_usd=1`, `bb_aff_mode=on`, `bb_agnee_webhook_url` = https://app.agnee.agnive.co/webhook/lead dengan secret terisi (integrasi lead AKTIF; opsi `bb_agnee_url` yang dulu dicek salah nama). Pengiriman terakhir member-900084, 27 Nov ~11.37 WIB.
- Marketing: `marketing/campaign/2026-11-rebate-90/00-rebate-90.md` (pesan inti "Bull Babe kasih 90% dari komisi IB ke kamu"), `marketing/always-on/01-brand-pesan-copy.md`, `brand/BRAND-DNA.md`, `brand/JARGON.md`, `marketing/always-on/onboarding-connect-video/EMAIL-LIBRARY.md`, `blueprint/RENCANA-CHATBOT-ROSA.md`.
- Link IB dan Move IB: `CEK-LINK-AFFILIATE-20261110.md`.

Isi: satu file `umum.md`, 7 bagian (persona, compliance, discovery, closing/Plan B, qna, handoff, objection). Judul bagian disesuaikan dengan pemecah `src/playbook-import.js`.

Dimuat ke prod 27 Nov 2026 (loader, 7 dokumen; simulasi ulang 0 baris). Status 28 Nov: AI company menyala sejak 27 Nov (`ai_enabled=true`, gemini-2.5-flash); uji model asli lewat /v1/coach/simulate belum dilakukan (balasan Rosa baru teruji lewat simulasi tulisan dan satu chat nyata, Y-H4$). Saldo OpenRouter sekitar $4,37.

Gaya dan funnel ditiru dari balasan manual tim di nomor 6287780728233 (26–27 Nov, 13 chat): sapaan "Halo Kak {nama}, ini Rosa / Bull Babe Capital", minta email login broker + nomor akun trading (jangan password), "Kami cek yah kak", Connected -> dorong trading -> rebate -> WD; HFM isi IB ID 393892 saat buat akun trading.

Revisi 27 Nov siang: semua chat nomor 6287780728233 ditarik lewat API Agnee (18 chat; WA Web hanya menyinkronkan riwayat sejak nomor tersambung, jadi chat lama tidak ikut). Ditambahkan: langkah HFM untuk member yang sudah punya akun (akun trading baru + IB ID 393892), saldo kosong, nomor akun Dupoin tak ketemu, contoh alur chat nyata (anonim), larangan pesan saling bertentangan, wajib menjawab pertanyaan yang tertinggal, sapaan "Kak" konsisten. Dimuat ke prod (4 baris berubah, verifikasi 0). Simulasi tetap belum: saldo OpenRouter 285/285,20.

Nomor WhatsApp di Agnee (company bull-babe-capital): dua nomor, dua-duanya dipakai (Hanny 27 Nov).
- `whatsapp-2` (f46f6dd1): 6287780728233, ready 27 Nov, dipakai tim untuk chat manual dan follow-up.
- Nomor kedua: belum tersambung (lihat keputusan di bawah).

Perlu diputuskan Hanny:
- Move IB Exness, HFM, KVB, Dupoin, Mahadana belum tercatat: Rosa meneruskan ke tim.
- Jawaban "kalau loss tetap dapat rebate?": versi sekarang faktual ("dihitung dari trading, bukan hasil") plus kalimat risiko. Aturan iklan melarang "kalah pun dapat"; chat 1:1 bukan iklan, tapi konfirmasi.
- KOREKSI 27 Nov: pesan sambutan otomatis setelah Sign up SUDAH berjalan. Teksnya diatur di tab Integrasi plugin bull-babe-fx-social (placeholder {first_name} {broker} {brand} {link}) dan dikirim Agnee sebagai `welcomeText` ("Halo ARI, terima kasih sudah daftar… balas chat ini dengan nomor account MT4/MT5"). Rosa harus siap menerima balasan atas sambutan itu, biasanya nomor akun MT4/MT5. Permintaan Hanny: sambutan per tahap funnel (OTP, atur password, pilih broker, Connect account) belum ada; sekarang satu teks.
- AI Bull Babe (`ai_enabled`) menyala 27 Nov, model gemini-2.5-flash: /v1/coach/simulate bisa dipakai uji model asli.
- Nomor yang dipromosikan ke member: Support +63 975 964 9865 (default kode) sedangkan Rosa di Agnee +63 955 822 4733.

27 Nov sore: alat cek_member LIVE (Agnee 0ddd6d3, plugin WP bullbabe#52). umum.md disesuaikan: larangan "tidak bisa melihat data member" dan bagian status WD/Connected kini memakai cek_member untuk nomor dikenali; chat @lid tanpa nomor tetap minta member menyebut status. Ditambah bagian balasan atas pesan sambutan otomatis.

28 Nov: bagian "Ganti akun, lepas akun, atau ganti MT4 ke MT5" ditambahkan di bawah Tanya jawab (disarikan dari kode app `app/prototype/index.html` dan plugin `member.php` di origin/main bullbabe, bukan dari `app-akun-broker.md` yang usang). App TIDAK punya tombol Disconnect; yang ada "Ganti akun" > "Tambah nomor akun" atau "Lepas akun" (jalur terakhir, batas 3/hari). Jalur "ketemu" verifikasi nomor tambahan belum terbukti data nyata, jadi tidak dijanjikan. Move IB Exness/HFM akun lama/KVB/Dupoin/Mahadana tetap terbuka (keputusan Hanny).

1 Des 2026 (funnel WA, cabang feat/bullbabe-funnel-wa, BELUM dimuat ke prod): ditambah bagian "Pesan pertama dari tombol Daftar" (prefill + tanya-jawab plan 9.2), "Pesan edukasi: tanpa Bull Babe vs lewat Bull Babe" dengan satu simulasi umum ID/EN (keputusan D9), "Chat berbahasa Inggris", tabel broker memakai link `/go/<broker>/` (dicek 302 ke link IB 1 Des) plus kolom proses (otomatis/terpandu tim/ditunda TMGM), langkah daftar umum, pindah IB, dan larangan tambahan (sinyal, janji profit, pesan "di luar jam kerja"; pengecualian angka hanya untuk simulasi D9 dan "sampai 95% dari komisi IB"). Memuat ke prod butuh perintah Hanny. Transkrip simulasi kode: `docs/SIMULASI-FUNNEL-WA-BULLBABE.md`.
