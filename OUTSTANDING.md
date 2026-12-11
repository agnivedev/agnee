# Outstanding · Agnee
Diperbarui: 10 Des 2026 oleh sesi "Agnee · Supervisor (induk)" (prod `1cf4ada`; status Telegram/Classai disesuaikan; uji P2 Bull Babe ditambah). Bagian Plan mode chatbot dan Kontrak integrasi per 8 Des; bagian lain per tanggal judulnya. Hanya butir terbuka. Cek kondisi live sebelum mengerjakan. Sumber lama: `docs/PROGRESS.md`, memory `outstanding-backlog.md`. Audit produksi: `docs/AUDIT-PRODUKSI-2026-12-03.md`.

## Cadangan Classai saat saldo OpenRouter habis (9 Des 2026, PR agnivedev/agnee#12)
Detail di HANDOVER bagian "Cadangan Classai". Key Classai sudah di `/opt/agnee/.env` (model `claude-haiku-5.5`).
- [x] PR #12 LIVE 9 Des (run 48265466428 success; key Classai terbaca di `agnee-app-1`, app/mcp healthy).
- [x] **Model cadangan mengikuti tingkatan company + supervisor** (PR #13, di-merge 9 Des atas "Ya, merge #13"; cek run):
  Low -> deepseek-v4-flash, Medium A/C -> qwen3.7-plus, Medium B/D -> gpt-6-luna, High/Top model sama; eskalasi
  claude-haiku-5.5, naik ke `CLASSAI_ESCALATION_MODEL` (sonnet-5.5) bila sama dengan model yang baru menjawab.
- [ ] Bukti dengan saldo OpenRouter benar-benar habis: log `pindah ke cadangan classai/...` dan pemakaian
  `classai/...` di /superhuman. Isi saldo Classai sebelum saldo OpenRouter habis.
- [ ] **Alert saldo Classai** (PR pantau-saldo-classai, belum merge): pemantau biaya baca `GET /v1/account` tiap jam + saat cadangan dipakai; ambang `CLASSAI_LOW_BALANCE_CREDITS` (bawaan 100 jt kredit). Saldo 9 Des ±9 jt kredit (±Rp1.350), Hanny perlu isi.
- [ ] Classai menyensor NIK/nomor kartu secara bawaan; nomor rekening dan HP tidak (header `x-classai-pii`).

## Kanal Telegram (9 Des 2026, LIVE `b43906e`)
Kode + migrasi 126 + tes selesai di worktree; detail di `docs/TELEGRAM.md`.
- [ ] **Dari Hanny:** token bot dari BotFather (jadikan bot admin di channel VIP dengan izin undang pengguna, dan di
  channel posting dengan izin posting), id channel VIP (`-100…`), jalur LLM untuk company itu (OPENROUTER sudah ada;
  pastikan saldo/kredit), daftarkan URL webhook Mayar (`GET /v1/telegram` -> `mayarWebhookUrl`) di dashboard Mayar,
  isi antrean konten asli (tips + link Instagram/TikTok, ebook + link Mayar, affiliate + link Shopee/Tokopedia),
  keputusan company mana (akun Fera) dan playbook persona.
- [ ] **Uji dengan data asli:** `setWebhook`, izin admin bot, `createChatInviteLink`, satu pembelian uji Mayar (format
  payload belum diverifikasi; parser longgar), balasan DM/grup dengan model asli.
- [x] Layar web Telegram di Pengaturan > Kanal (tab "Nomor WhatsApp" diganti nama jadi "Kanal"), 9 Des.
- [ ] Chat Telegram tampil di Inbox dan bisa dibalas dari Inbox. Sekarang staf membalas langsung dari Telegram.
- [ ] Verifikasi ulang status pembayaran ke API Mayar (sekarang hanya kunci rahasia di URL webhook).

## Posting grup Telegram terjadwal + Pustaka Opit (10 Des 2026, cabang `claude/feat-telegram-channel-b81b2c`)
Detail `docs/TELEGRAM.md` bagian "Posting grup terjadwal".
- [x] LIVE 10 Des `1cf4ada` (PR #15, run 48451134729 success, migrasi 127).
- [ ] **Dari pemilik:** buat company `pustakaopit`; tempel token bot sendiri (lewat API `webhook:false` karena token
  dipakai plugin Claude via getUpdates, atau bot/token terpisah); ID grup tes + ID grup VIP; setujui templat di layar.
- [ ] Uji ke grup tes dengan token asli (HTML, album cover, file_id), baru `live`; kiriman pertama ke grup VIP hanya
  setelah pemilik setuju di chat.
- [x] Cek visual lokal 10 Des (server lokal + DB uji): pratinjau HTML, album cover, daftar masalah, Setujui jalan. Tampilan HP belum dicek.
- [ ] Pilihan "tanpa webhook" di layar sambung bot; buat/edit posting baru dan unggah gambar langsung dari layar.
- [ ] Update hasil setup sebagai balasan ke pesan setup (`reply_parameters`); rekap otomatis dari hasil yang diisi.
- [ ] Penjadwal harian otomatis (sekarang `scripts/telegram-daily-plan.js --push` dijalankan manual dari Mac).
- [ ] Data pemilik: `{{HARI_TIDAK_AKTIF}}`/`{{HARI_TENGGANG}}` (aturan grup tertahan draft sampai diisi), proses pindah
  IB, minimal deposit, aturan setup bZone tertulis, status izin Valetax (Bappebti), penerima handoff.
- [ ] Di luar MVP: balas DM/pesan grup dengan AI untuk pustakaopit, cek member aktif dari dashboard IB, remove member
  otomatis (pengingat pribadi 3 hari sebelumnya).

## Uji P2 di Bull Babe (8 Des 2026, menunggu Hanny)
- [ ] Hanny pilih: (a) nyalakan saklar P2 (cari dulu, penjaga janji, kabar tunggu 5/60, staf diam 30; web umum tidak) + masukkan Hanny ke departemen Management, (b) saklar saja, (c) isi saldo OpenRouter dulu (±$1). Tulis ke produksi hanya atas perintah Hanny.
- [ ] Jalankan 4 skenario chat dari HP Hanny ke nomor Rose, baca `ai_behavior_events` + balasan, lapor lolos/gagal, matikan saklar bila diminta. Nomor HP tidak ditulis di dokumen.

## Sesi app (10 Des 2026)
- [ ] "Playbook balasan pinjol mengancam" masih terbuka: uji 10 kasus ulang setelah saldo diisi, lalu commit `playbooks/agnive-hanny/`.
- [ ] Bersihkan cabang/worktree usang: `claude/mode-chatbot-f1`, `docs/supervisor-sync-071226`, `fix/audit-jejak-error`, worktree `fix-stuck-lambat-3ba240`, `silly-mclaren-e29cad`, `p1-departemen-a68f40`, `p2-core-fix-233fa0`.
- [ ] Section sidebar kosong "Bull Babe Capital" boleh dihapus bila Hanny setuju.

## Plan mode chatbot P1–P11 (7 Des 2026)
Sudah live: audit stuck/lambat, fix slash, P1 departemen, P2 core fix, P3 follow-up general, P4 Tasks (saklar P2/P4 mati), kontrak integrasi, harga ke Topik, penjaga bocoran, gambar panduan. Prod `ebd2ffa` (8 Des).
- [ ] **P4 Tasks dua arah** (`558f9d8`, migrasi 119, saklar `aiTaskCreate`/`aiTaskRun` mati): LIVE 7 Des `b09f8de` (run 47727456689). 4 keputusan diputuskan Hanny 7 Des: semua sesuai bawaan yang sudah live (task untuk AI hanya supervisor; 10 eksekusi AI/hari/company; AI hanya kirim ke chat yang sudah menulis duluan; tenggat task tanpa jam ikut SLA per prioritas). Kode tidak berubah; teks "menunggu Hanny" di `docs/P4-TASKS-2026-12-06.md` diperbarui di push berikutnya. Sisa: tombol "buat task untuk AI" di inbox, pesan WA ke grup departemen untuk task, jam kirim task AI, cek visual layar.
- [ ] **P2 belum diuji dan belum dinyalakan**: putar ulang offline (`scripts/replay-chats.js` bila sudah ada, atau simulate stub), lalu nyalakan per company urutan Beweix, TM, agnive-hanny, Rosa, ESBEJE; model dan WA asli belum pernah dipakai; cek visual kartu "AI tidak menebak". Cara: `docs/P2-CORE-FIX-F0-F1.md`.
- [ ] **P1 belum diuji dengan model/WA asli**; isian kebijakan toko ESBEJE menunggu Hanny; "Bisa kak" untuk diskon masuk penjaga janji P2 (cek saat saklar nyala); foto + teks beruntun dibalas dua kali belum diperbaiki.
- [ ] **P3 follow-up general** LIVE 7 Des `c1e0630` (migrasi 120): kartu mengikuti fitur aktif per company (`availableStages`); arahan umum ikut berlaku untuk TM. `follow_up_plans` masih kosong, belum diuji kirim ke WA asli; kartu dari Funnel buatan company menyusul.
- [ ] **Kontrak integrasi pihak ketiga** LIVE 7 Des (`60b77cb` 121+122, `555673d` 123+124; run 47844690365): nyala untuk SEMUA company (`INTEGRATION_CONTRACT_COMPANIES=*`), harga hanya dari Topik atau integrasi, harga TM/Bull Babe/ESBEJE sudah dipindah ke Topik. **Belum diuji model asli**: balasan harga ketiganya sesudah nyala; rollback ada di `docs/KONTRAK-INTEGRASI.md` bagian 12c (`INTEGRATION_CONTRACT=off` saklar darurat). Sisa: tanda tangan paket vendor (Ed25519) bersama fitur pasang-sendiri; drop kolom `allow_playbook_prices` menyusul; migrasi 122 `slug='esbeje'` melanggar aturan "tanpa fitur khusus company". Audit dasar: memory `aturan-integrasi-audit-7des.md`.
- [ ] **Gambar panduan** LIVE 8 Des `ebd2ffa` (migrasi 125): produksi 0 gambar; Hanny/tim unggah screenshot di Latih AI > Gambar panduan (Claude tidak boleh login ke akun broker untuk mengambilnya). Belum diuji ke Rose di WA asli; layar Uji AI belum menampilkan `guideImages`; jejak "sudah dikirim 6 jam" hilang saat restart.
- [ ] **Penjaga bocoran internal** LIVE 7 Des `d59dce6`: uji ulang kasus Rose (nomor dipakai >1 member) dengan chat asli; alat baru wajib menaruh alasan internal di `rahasia`, bukan `pesan`.
- [ ] **Cadangan kredit Anthropic bila saldo OpenRouter habis** (permintaan Hanny 7 Des malam): belum dibangun; butuh API key Anthropic Console berkredit yang Hanny masukkan ke `.env` server; pemicu = 402/kredit habis; nama vendor/model tetap tersembunyi. Saldo OpenRouter 7 Des malam $1,13. Memory `fallback-claude-credits.md`.
- [ ] **Belum dimulai**: P5 persona + kontak karyawan/vendor, P6 lapisan prompt, P7 mode pack Sales+CS, P8 mode per chat, P9-P11. Dikerjakan di sesi terpisah atas perintah Hanny.
- [ ] **Server**: 1 vCPU / 2 GB, disk 89% (sisa ±2,3 GB, batas deploy 2 GB). Keputusan Hanny: naikkan host atau `mem_limit`. Rosa/XL `disconnected` sejak 4 Des (Hanny "Nanti"): buka `?connect=f46f6dd1-3196-43ac-838f-dd22e424735f`. Nomor `is_active=false` tetap dijalankan agar chat lama bisa dibalas; keputusan dibiarkan atau dimatikan menunggu Hanny.
- [ ] Pesan masuk saat nomor putus >60 menit tetap tidak tercatat di DB (butuh backfill di jalur penyusul WhatsApp).
- [ ] Padatkan `MEMORY.md` (peringatan hook >20 KB).

## Dokumen dan repo (3 Des)
- [ ] Tag arsip `archive/feat-simpan-global` (tombol "Simpan perubahan" global, basis 238 commit di belakang): ambil ulang di cabang baru dari main bila fitur masih diinginkan.
- [ ] Checkout utama ini masih di `fix/wa-tuli-watchdog` dengan WIP sesi lain (`src/`, `web/`, `package*.json`, 2 tes untracked, stash `WIP on main`): pemilik WIP memutuskan simpan/buang, lalu pindahkan checkout ke `main`.

## Bull Babe / Rosa dan Rose (3 Des)
Rose = nomor Filipina (EN, +63 955 822 4733 `whatsapp-main`), Rosa = nomor XL (ID, +62 877 8072 8233 `whatsapp-2`); dikonfirmasi Hanny 3 Des, bukan persona baru.
- 7 Des (dicek langsung): Rose/Filipina `676caf20` `ready` sejak 6 Des 16.17 UTC dan aktif; XL `f46f6dd1` `disconnected` sejak 4 Des. Sesi samping "aktifkan WhatsApp Bull Babe" (26 Nov) selesai dan ditutup; butir XL di bawah tetap terbuka. Dialog "QR is not available" belum punya backoff (kirim `qr-refresh` tiap ±3 dtk). Catatan: `docs/handover/HANDOVER-SISTEM-20261126-BULLBABE-WA-PAIRING.md`.
- [ ] **Bukti `chat_started` dengan chat asli** (`d99a5a4` + WP #104 sudah live): `member_chat_funnel.chat_started_sent_at` terisi dan WP mencatat `bb_wa_funnel.chat_started_at`. Sampai itu, WP menahan semua WA member (pagar #104, bisa dimatikan dengan opsi `bb_agnee_wa_chat_gate=0`).
- [ ] Pagar "chat duluan" (`d99a5a4`) menyala di 14/14 company: tanya pemilik company yang memakai sambutan lead dari form (ESBEJE, Beweix, Citilux) apakah saklarnya perlu dimatikan.
- [ ] Chat `@lid` tanpa pemetaan nomor belum bisa mengirim `chat_started` (tanpa nomor); dicoba lagi di pesan berikutnya setelah `lid_phone_map` terisi.
- [ ] **XL (Rosa) `disconnected`, profil sesi sudah dipulihkan dari backup 14.05 UTC (3 Des 22.49 WIB).** Hanny buka `?connect=f46f6dd1-3196-43ac-838f-dd22e424735f`; sukses = `WhatsApp ready` untuk `f46f6dd1` di log, gagal = QR (pindai dari HP XL). Sesudahnya cek `ai_enabled` dan kolom `phone_number` slot Filipina. Rose (Filipina) `ready` sejak 22.23 WIB.
- [ ] Batas CPU app di `compose.yml` sementara 1.0 (`5e4a6cb`; produksi `e9bff65`, run 47119514084 success). Bila host LXC kembali ≥ 2 vCPU (idealnya ≥ 4 GB RAM), naikkan lagi ke 1.75. Setiap deploy me-restart semua WA dan build di 1 CPU >15 menit: gabungkan dokumen ke push kode, dan cek `nproc`, `df -h /` (89%, 2,3 GB per 7 Des), RAM sebelum push.
- [ ] **Saldo OpenRouter ±$0,98 (9 Des 15.35)**, cadangan Classai disiapkan (PR #12); tetap top up; biaya model baru ±2–3 kali model lama. Cek dengan `/api/v1/credits` dari container app (memory `insiden-saldo-openrouter.md`).
- [ ] **Uji satu chat Rosa dengan model baru** (`/v1/coach/simulate` atau chat asli): gpt-5.4-mini + haiku-4.5 belum terbukti membalas dengan kepatuhan playbook; Chrome sesi tidak login ke Agnee, minta Hanny login atau pakai sesi MCP.
- [ ] Rantai model company lain: agnive, beweix-digital, dsn, esbeje-media, fera, super-human-1..3 tidak punya rantai sendiri dan memakai default (`OPENROUTER_MODEL` = gpt-5.4-mini sejak 3 Des); bila ada yang butuh model lain, atur lewat Pengaturan.
- [ ] Fitur slash (`f9e46f2`): belum diuji dengan model/WA asli; tiap saran memanggil AI (biaya + saldo).
- [ ] Dialog QR antre (`e9bff65`): uji dengan dua nomor sungguhan (Chromium) saat RAM longgar; bila antrean sering muncul, tambah RAM host, bukan melonggarkan penjaga.
- [ ] **Funnel WA belum terbukti dengan model dan WA asli**: jalankan `/v1/coach/simulate` dengan model sungguhan (kepatuhan satu pertanyaan per pesan, edukasi sekali, `daftar_member` hanya setelah nama + email disetujui), lalu satu chat asli dari pesan prefill "saya mau mendaftar akun X" / "I want to register a X account". `member_chat_funnel` masih 0 baris per 3 Des. Saldo OpenRouter dipakai bersama; cek dulu.
- [ ] Tindak lanjut per tahap (`MEMBER_FOLLOWUP_ENABLED`) sengaja MATI (=0); nyalakan hanya setelah uji di atas dan atas perintah Hanny. Jendela 08-20 WIB, maks 3 sentuhan, templat ID/EN.
- [ ] Tahap 3 (ajukan Connect dari chat): flag sudah nyala di server, endpoint WP ada di main bullbabe (PR #95). Belum diuji ujung ke ujung: preview, persetujuan member, submit.
- [ ] Bukti fix ambil-alih chat dari HP (`a1f2d7c`) dengan balasan HP nyata: `docker logs agnee-app-1 | grep -c conversation_routing_check` harus 0.
- [ ] Uji penjaga balasan otomatis WA Business (`e353042`) di WA asli: pesan customer yang memuat "terima kasih sudah menghubungi" + pertanyaan tetap harus dijawab.
- [ ] Plugin WP: nomor bawaan semua bahasa (`claude/pengingat-kakak`, belum di-commit) dan perbaikan 4 tes PHP (`fix/php-tests`, `9343971`). Merge = deploy situs live; hanya dengan "commit push" Hanny, dan nomor yang dipromosikan hanya yang `ready`.
- [ ] Keputusan terbuka Hanny: nama persona nomor EN; nomor mana yang dipromosikan ke member (keputusan 28 Nov: XL, bukan Support; PR WP #42 dan #84 memetakan nomor per bahasa dengan saklar Aktif/Nonaktif; isi situs live belum dicek 3 Des, cek opsi `bbel_wa_*` sebelum mengandalkannya); kalimat "kalau loss tetap dapat rebate?" memakai versi faktual.

## Laporan supervisor (29 Nov, fix 1a803fe)
- [ ] Citilux scan QR WhatsApp utama, lalu pastikan laporan terkirim lagi: `last_error` kosong dan `last_sent_at` maju di `supervisor_report_settings`.
- [ ] Setelah deploy: `docker logs agnee-app-1 | grep -c "Laporan supervisor gagal"` hanya naik sekali per penyebab, dan panggilan `supervisor_report` di `ai_usage_logs` berhenti selama nomor terputus.
- [ ] ESBEJE dan Bull Babe belum punya penerima laporan; tawarkan ke owner bila perlu.
- [ ] Suite penuh lokal: 2 tes `test/automation-db.test.js` gagal saat paralel dengan DB bersama, lulus sendiri (flaky, bukan regresi).

## Follow-up v2 (28 Nov, LIVE 5f726e7)
- [ ] Tahap follow-up masih khusus alur order ESBEJE (proforma, ringkasan order, pembayaran) untuk semua company; tab Jadwal membingungkan (1 kartu seharusnya 1 tahap Funnel, "+ Send" tak jelas, dua tombol simpan). Sesi "Follow-up otomatis: tahap umum, bukan khusus ESBEJE".
- [ ] Pratinjau 3 contoh per slot belum ada.
- [ ] Belum diuji kirim ke WhatsApp asli.

## ESBEJE / Agnes (catatan terakhir 18 Nov)
- [ ] WhatsApp utama ESBEJE `waiting_for_qr` sejak 21 Nov: tim ESBEJE scan QR, lalu nyalakan AI (disetujui Hanny 28 Nov; AI otomatis mati saat pairing baru).
- [ ] Pantau model baru ESBEJE (gpt-5.4-mini + haiku-4.5, 28 Nov): harga, klaim "barang sudah disiapkan" (kelemahan haiku), biaya per hari.
- [ ] Skor keyakinan (shadow): kalibrasi ambang dari tabel `ai_confidence_scores` (perintah di `docs/PROGRESS.md`). Jangan menahan balasan sebelum ada label benar/salah.
- [ ] Temuan audit grup 18 Nov: 8 temuan ditutup oleh P1 departemen, LIVE 6 Des (`6496e1e`, run 47668840463; status per temuan di `docs/P1-DEPARTEMEN-2026-12-04.md`). Sisa: foto + teks beruntun dibalas dua kali; "Bisa kak" untuk diskon (penjaga janji P2, saklar mati); uji model + WA asli setelah AI ESBEJE nyala.
- [ ] Isian Hanny kebijakan toko ESBEJE untuk playbook (min order eceran, titip security, isi per kemasan, foto produk, hollow gypsum, besi telapak custom, diskon volume): daftar di `docs/P1-DEPARTEMEN-2026-12-04.md`.
- [ ] SOP stage Agnes (MoM 16 Nov): kerjakan stage 1–2 dulu (`docs/SOP-STAGE-AGNES-ESBEJE.md`).
- [ ] Uji di WhatsApp asli: rute departemen "get back", penjaga ketidakyakinan, pertanyaan kembar, funnel closing, penjaga harga terikat barang (188fc45).
- [ ] Isian Hanny: alamat toko Cisauk, rekening ESBEJE (cek bukti transfer), kunci Lalamove production (ESBEJE masih sandbox = `cek_ongkir` mati di chat asli), outlet/tag/pajak DealPOS, `vehicle_mode`.
- [ ] Aturan diskon volume belum ada.
- [ ] `buat_proforma`/`susun_rincian` (catatan 29 Okt): pencocokan kode barang dan harga satuan; cek apakah sudah ditutup di main sebelum `ai_orders_enabled` dinyalakan.

## Platform dan operasional
- [ ] Saldo OpenRouter: pantau (lihat Bull Babe di atas); alert WA gagal kalau nomor Beweix belum tersambung, SMTP alert belum diisi.
- [ ] Uji chat playbook pinjol `agnive-hanny` lalu commit (disetujui 28 Nov). Tertahan: panel Browser login sebagai Bull Babe; Hanny perlu login sebagai anggota `agnive-hanny`.
- [ ] Hapus patch whatsapp-web.js saat rilis npm memuat fix halaman `/login/`.
- [ ] Disk server 89% (7 Des, sisa 2,3 GB; batas deploy 2 GB); clipper dan backup WA pernah memenuhi disk.
- [ ] Rotasi kunci Lalamove production yang sempat ditempel di chat 26 Okt.
- [ ] Saklar "AI belajar dari chat/departemen" belum dinyalakan di company mana pun; belum diuji model asli.
- [ ] Verifikasi DealPOS asli (`SellingPrice` vs `UnitPrice`) dan pensiunkan tarikan harga ganda.
- [ ] Uji link `maps.app.goo.gl` dan pesan Lokasi di WA asli.
- [ ] Broadcast belum pernah kirim ke WA asli; uji kirim 3 kontak Beweix.
- [ ] Janji di `/privasi` tanpa mekanisme: alamat privasi@agnive.co, hapus data 90 hari, email pemberitahuan pihak ketiga.
- [ ] Backend ExpertZ (Node) belum dimulai; domain expertz.agnive.co 502.

## Meta App "Agnee Connect" ditambah use case (dicatat 29 Nov 2026)
- [ ] App ID 1126505516573200 (status Live, bisnis PT Hometrader) sekarang punya use case Marketing API, Threads API, Instagram, Facebook Page, selain WhatsApp dan Facebook Login for Business. Tujuan: jalur posting dan ads resmi untuk Bull Babe tanpa Pipeboard. Belum ada token dan belum ada MCP server; jangan anggap sudah bisa dipakai. Pastikan perubahan use case tidak memengaruhi alur WhatsApp Connect yang sudah jalan (belum diuji).
- Hasil cek read-only sesi Agnee (29 Nov 2026): kode di origin/main tidak memakai app ID 1126505516573200; satu-satunya Graph API ada di `src/cloud-api-sender.js` (kredensial milik tiap koneksi), dan semua koneksi WhatsApp produksi jalan lewat whatsapp-web.js, jadi penambahan use case tidak menyentuh alur Connect. Belum diuji: jalur Cloud API bila ada company yang mengaktifkannya, dan apakah penambahan use case memicu review ulang Meta. Token Meta baru nanti disimpan di env server terpisah (bukan repo) dan sesi Agnee diberi tahu sebelum menyentuh `cloud-api-sender.js`.
