# Outstanding · Agnee
Diperbarui: 3 Des 2026 ±23.10 WIB (bagian Bull Babe, WhatsApp, repo; lainnya per 30 Nov). Hanya butir terbuka; yang selesai dihapus. Tanggal di tiap bagian = kapan butir terakhir dicatat; cek kondisi live sebelum mengerjakan. Sumber lama yang lebih rinci: `docs/PROGRESS.md` (di `main`, s/d 18 Nov), memory `outstanding-backlog.md` (s/d 29 Okt, sebagian sudah usang). Audit produksi semua company: `docs/AUDIT-PRODUKSI-2026-12-03.md`.

## Dokumen dan repo (3 Des)
- [ ] Tag arsip `archive/feat-simpan-global` (tombol "Simpan perubahan" global, basis 238 commit di belakang): ambil ulang di cabang baru dari main bila fitur masih diinginkan.
- [ ] Checkout utama ini masih di `fix/wa-tuli-watchdog` dengan WIP sesi lain (`src/`, `web/`, `package*.json`, 2 tes untracked, stash `WIP on main`): pemilik WIP memutuskan simpan/buang, lalu pindahkan checkout ke `main`.
- [ ] Commit `docs/SOP-STAGE-AGNES-ESBEJE.md`.

## Bull Babe / Rosa dan Rose (3 Des)
Rose = nomor Filipina (EN, +63 955 822 4733 `whatsapp-main`), Rosa = nomor XL (ID, +62 877 8072 8233 `whatsapp-2`); dikonfirmasi Hanny 3 Des, bukan persona baru.
- [ ] **Bukti `chat_started` dengan chat asli** (`d99a5a4` + WP #104 sudah live): `member_chat_funnel.chat_started_sent_at` terisi dan WP mencatat `bb_wa_funnel.chat_started_at`. Sampai itu, WP menahan semua WA member (pagar #104, bisa dimatikan dengan opsi `bb_agnee_wa_chat_gate=0`).
- [ ] Pagar "chat duluan" (`d99a5a4`) menyala di 14/14 company: tanya pemilik company yang memakai sambutan lead dari form (ESBEJE, Beweix, Citilux) apakah saklarnya perlu dimatikan.
- [ ] Chat `@lid` tanpa pemetaan nomor belum bisa mengirim `chat_started` (tanpa nomor); dicoba lagi di pesan berikutnya setelah `lid_phone_map` terisi.
- [ ] **XL (Rosa) `disconnected`, profil sesi sudah dipulihkan dari backup 14.05 UTC (3 Des 22.49 WIB).** Hanny buka `?connect=f46f6dd1-3196-43ac-838f-dd22e424735f`; sukses = `WhatsApp ready` untuk `f46f6dd1` di log, gagal = QR (pindai dari HP XL). Sesudahnya cek `ai_enabled` dan kolom `phone_number` slot Filipina. Rose (Filipina) `ready` sejak 22.23 WIB.
- [ ] Batas CPU app di `compose.yml` sementara 1.0 (`5e4a6cb`; produksi `e9bff65`, run 47119514084 success). Bila host LXC kembali ≥ 2 vCPU (idealnya ≥ 4 GB RAM), naikkan lagi ke 1.75. Setiap deploy me-restart semua WA dan build di 1 CPU >15 menit: gabungkan dokumen ke push kode, dan cek `nproc`, `df -h /` (87%, 2,5 GB), RAM sebelum push.
- [ ] **Saldo OpenRouter ±$1,29 (3 Des 21.10)**: Hanny top up; biaya model baru ±2–3 kali model lama. Cek dengan `/api/v1/credits` dari container app (memory `insiden-saldo-openrouter.md`).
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
- [ ] Temuan audit grup 18 Nov: diperbaiki di cabang `claude/p1-departemen-a68f40` (P1, 6 Des, BELUM push; status per temuan di `docs/P1-DEPARTEMEN-2026-12-04.md`). Sisa: foto + teks beruntun dibalas dua kali; "Bisa kak" untuk diskon (P2); uji model + WA asli setelah AI ESBEJE nyala.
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
