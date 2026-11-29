# Outstanding · Agnee
Diperbarui: 30 Nov 2026. Hanya butir terbuka; yang selesai dihapus. Tanggal di tiap bagian = kapan butir terakhir dicatat; cek kondisi live sebelum mengerjakan. Sumber lama yang lebih rinci: `docs/PROGRESS.md` (di `main`, s/d 18 Nov), memory `outstanding-backlog.md` (s/d 29 Okt, sebagian sudah usang).

## Dokumen dan repo (28 Nov)
- [ ] Checkout utama ini masih di `fix/wa-tuli-watchdog` dengan WIP sesi lain (`src/`, `web/`, `package*.json`, 2 tes untracked, stash `WIP on main`): pemilik WIP memutuskan simpan/buang, lalu pindahkan checkout ke `main`.
- [ ] Commit `docs/SOP-STAGE-AGNES-ESBEJE.md`.
- [ ] Periksa cabang dengan commit di luar main: `feat/simpan-global`, `feat/landing-warna-kuota`, `feat/esbeje-funnel`, `claude/zen-wu-e8c6d1`, `claude/happy-mcclintock-4d2a41`, `claude/friendly-heisenberg-dfa096`, `fix/wa-tuli-watchdog`.
- [ ] Hapus worktree tahap 3 (`.claude/worktrees/sweet-mendel-8a6f8b`) dan penjaga (`ai-confidence-rendah-ae9696`, sudah diarsipkan) setelah sisi WP beres. Bersihkan juga ±60 worktree yang isinya sudah di main (`git worktree prune`, hapus yang bersih) dan DB uji lokal (`agnee_knowledge_test`, `agnee_agnes_test`, `agnee_fu_plan_test`).

## Bull Babe / Rosa (30 Nov)
- [ ] **Nomor tim `whatsapp-2` putus 30 Nov 00.14 WIB** (`waiting_for_qr`): scan ulang, lalu nyalakan lagi `ai_enabled` Bull Babe (pairing baru mematikannya otomatis). Sampai itu Rosa tidak membalas siapa pun. Cari tahu kenapa putus 35 menit setelah tersambung (log `f46f6dd1`).
- [ ] Tahap 3 (ajukan Connect dari chat) LIVE di kode `e353042` tapi MATI: merge endpoint WP (`claude/agnee-connect-tahap3` repo bullbabe), isi `MEMBER_CONNECT_ENABLED/URL/SECRET` di `.env` server, lalu uji alur preview → persetujuan member → submit.
- [ ] Penjaga balasan otomatis WA Business (`e353042`): uji di WA asli, pastikan pesan customer yang memuat "terima kasih sudah menghubungi" + pertanyaan tetap dijawab.
- [ ] Bukti fix ambil-alih chat dari HP (a1f2d7c) dengan balasan HP nyata: `docker logs agnee-app-1 | grep -c conversation_routing_check` harus 0.
- [ ] Sambungkan slot Rosa +63 955… (`whatsapp-main`); sampai itu, chat yang terikat ke slot ini gagal kirim.
- [ ] Plugin WP: nomor bawaan semua bahasa jadi Rosa +63 955… (cabang `claude/pengingat-kakak` di repo bullbabe, belum di-commit) dan perbaikan 4 tes PHP (`fix/php-tests`, `9343971`). Merge setelah slot Rosa tersambung; cek opsi `bbel_wa_*` di live.
- [ ] Uji Rosa dengan model asli lewat `/v1/coach/simulate` (sejak AI menyala baru simulasi tulisan).
- [ ] Tes PHP `test-notify-events.php` di plugin WP gagal (sesi "Bullbabe WP · Perbaiki 4 tes PHP gagal").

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
- [ ] Temuan audit grup 18 Nov, belum diperbaiki: `isAutomatedSender` membisukan customer asli; relay jawaban staf salah konteks; catatan internal bocor ke customer; balasan ganda; pelanggaran playbook ("Bisa kak" untuk diskon, perkenalan diulang); playbook tanpa kebijakan toko (min order, isi pcs, titip security); pertanyaan tak ditutup saat customer sudah ditangani; alamat desa tak terbaca OSM. Rinci: memory `audit-grup-esbeje-18nov.md`.
- [ ] SOP stage Agnes (MoM 16 Nov): kerjakan stage 1–2 dulu (`docs/SOP-STAGE-AGNES-ESBEJE.md`).
- [ ] Uji di WhatsApp asli: rute departemen "get back", penjaga ketidakyakinan, pertanyaan kembar, funnel closing, penjaga harga terikat barang (188fc45).
- [ ] Isian Hanny: alamat toko Cisauk, rekening ESBEJE (cek bukti transfer), kunci Lalamove production (ESBEJE masih sandbox = `cek_ongkir` mati di chat asli), outlet/tag/pajak DealPOS, `vehicle_mode`.
- [ ] Aturan diskon volume belum ada.
- [ ] `buat_proforma`/`susun_rincian` (catatan 29 Okt): pencocokan kode barang dan harga satuan; cek apakah sudah ditutup di main sebelum `ai_orders_enabled` dinyalakan.

## Platform dan operasional
- [ ] Saldo OpenRouter: pantau; alert WA gagal kalau nomor Beweix belum tersambung, SMTP alert belum diisi.
- [ ] Uji chat playbook pinjol `agnive-hanny` lalu commit (disetujui 28 Nov). Tertahan: panel Browser login sebagai Bull Babe; Hanny perlu login sebagai anggota `agnive-hanny`.
- [ ] Hapus patch whatsapp-web.js saat rilis npm memuat fix halaman `/login/`.
- [ ] Disk server 82% (30 Nov); clipper dan backup WA pernah memenuhi disk.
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
