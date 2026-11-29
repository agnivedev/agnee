# Handover · Agnee
Diperbarui: 29 Nov 2026 (sore WIB) oleh sesi "Agnee Supervisor"

## Cara pakai
Sesi baru: baca file ini, lalu `OUTSTANDING.md`. Cek live sebelum mengikuti catatan (perintah di bagian Akses). Akhiri sesi dengan skill `handover`.

**Peringatan checkout:** folder ini (`~/Code/agnive/agnee`) ada di cabang lama `fix/wa-tuli-watchdog`, 212 commit di belakang `origin/main`, dan berisi WIP sesi lain di `src/`, `web/`, `package*.json`. Baca kode terbaru dengan `git show origin/main:<path>`; kerja kode di worktree baru dari `origin/main`.

## Status sekarang (dicek 29 Nov 2026)
- **Produksi:** `origin/main` sesudah 29 Nov memuat `6b2bcf0` (nomor WA promosi per bahasa, migrasi 113), `1a803fe` (laporan supervisor, migrasi 114, run 46241110757) dan commit handover ini. Cek SHA live dan hasil run dengan perintah di bagian Akses; jangan anggap live sebelum run `success`. Disk server 81% (3,9 GB sisa).
- **Laporan supervisor (29 Nov, sesi "Agnee Supervisor"):** penerima aktif hanya Citilux (3 orang: 2 harian, 1 mingguan); Beweix 2 orang `off`; ESBEJE dan Bull Babe belum punya penerima. Laporan Citilux TIDAK terkirim sejak 20 Nov karena WhatsApp utama Citilux `waiting_for_qr` sejak 26 Nov (inbox Citilux juga tidak bisa mengirim). Sebelum fix, sweeper menyusun ulang laporan + memanggil model tiap 10 menit lalu gagal kirim: ±3.600 panggilan `supervisor_report` 15–27 Nov (±$3,6). Fix `1a803fe`: cek nomor dulu tanpa efek samping (`outboundNotReadyError` di `src/server.js`), tidak siap = laporan tidak disusun; gagal lain dijeda 1 jam (`retry_after`); `last_error`/`last_failed_at` tampil merah di Pengaturan > Laporan; log sekali per penyebab; "Kirim sekarang" menjawab 409 dengan nama nomor; kunci teks `report.lastSent` yang hilang ditambahkan. Commit lanjutan hanya merapikan komentar (tanpa ubah perilaku).
- **Follow-up otomatis belum general:** kartu Pengaturan > Follow-up menampilkan tahap khusus alur order ESBEJE (ringkasan order, proforma, menunggu pembayaran) ke semua company, dan tab Jadwal membingungkan (Hanny 29 Nov: 1 kartu seharusnya 1 tahap Funnel; tombol "+ Send" tak jelas; dua tombol simpan). Dikerjakan sesi "Follow-up otomatis: tahap umum, bukan khusus ESBEJE" (desain diusulkan ke Hanny dulu, belum dibangun).
- Deploy 28 Nov berurutan, semua `success`: a1f2d7c (balasan staf dari HP mengambil alih chat), d6cad83 (playbook Rosa: Ganti akun, MT4→MT5), cb6d2ea (sambutan Rosa per langkah funnel member), ae47613 (penanda `[DIAM]` + pemilih produk), 5f726e7 (follow-up v2).
- **Bull Babe (Rosa):** AI menyala sejak 27 Nov sore di nomor tim 6287780728233 (`whatsapp-2`). Slot Rosa `whatsapp-main` (+63 955…) tetap aktif tapi belum tersambung (keputusan Hanny 27 Nov). Funnel member tahap 1+2 LIVE (0ddd6d3, `member_funnel`, `cek_member`). Detail: `docs/HANDOVER-BULL-BABE-WA.md` (di `main`).
- **ESBEJE (Agnes), dicek 28 Nov:** paket `trial` sampai 31 Des 2026 (bukan suspended). Agnes diam sejak 19 Nov karena `ai_enabled=false` (pengubahnya tidak tercatat) dan WhatsApp utama `waiting_for_qr` sejak 21 Nov. 28 Nov atas keputusan Hanny: `ai_model_chain` = `openai/gpt-5.4-mini`, `anthropic/claude-haiku-4.5`. Saklar AI dinyalakan SETELAH tim ESBEJE scan QR, karena kode mematikan AI otomatis saat nomor berpindah dari `waiting_for_qr` ke `ready`. Skor keyakinan berjalan mode shadow (a5d9c6b). Audit grup 18 Nov: 8 masalah belum diperbaiki.
- **WhatsApp pairing:** patch whatsapp-web.js 1.34.8 untuk halaman `/login/` LIVE (f51e9ff). Hapus patch bila rilis npm baru sudah memuat fix upstream.
- **Keputusan 28 Nov:** `LLM_MAX_TOKENS` tetap 2000; model ESBEJE gpt-5.4-mini + haiku-4.5.
- **Saldo OpenRouter:** Hanny top up 28 Nov; saldo sudah dua kali habis (10–11 Nov, 25 Nov) dan mematikan AI semua company. Cek sebelum simulasi.
- Playbook pinjol `agnive-hanny` dimuat prod 25 Nov tanpa uji chat; file belum di-commit (ada di checkout ini, untracked).
- Dokumen: 28 Nov `LLM_SETUP.md`, `TEST_DEPLOY.md`, `docs/WORK_HISTORY.md` dipindah ke `_arsip/` (isi sama, hanya tautan relatif diperbaiki); `README.md`, `PROJECT.md` diperbarui; `CLAUDE.md`, `HANDOVER.md`, `OUTSTANDING.md` baru. Di-commit ke `main` lewat cabang `docs/handover-281126`.

## Cabang, PR, deploy
| Cabang / worktree | Isi | Status |
|---|---|---|
| `main` (`5f726e7`) | semua fitur live | live di prod |
| checkout ini `fix/wa-tuli-watchdog` | WIP sesi lain di `src/`, `web/` | jangan commit dari sini |
| `../agnee-laporan-wa` (`fix/laporan-supervisor-wa-putus`) | laporan supervisor saat WA putus + handover 29 Nov | sudah di main; worktree boleh dihapus setelah run success |
| `.claude/worktrees/sweet-mendel-8a6f8b` (`claude/integrasi-connect-chat-3cc121`) | Bull Babe tahap 3: ajukan Connect dari chat | 7 berkas belum di-commit, disetujui Hanny 28 Nov |
| `.claude/worktrees/ai-confidence-rendah-ae9696` (`claude/penjaga-balasan-otomatis-257f55`) | penjaga balasan otomatis | 6 berkas belum di-commit |
| `.claude/worktrees/integrasi-sambutan-tahap-3c9920` | sambutan per tahap | sudah di main (cb6d2ea), 1 berkas kotor |
| `../agnee-followup-v2`, `../agnee-wt-diam` | follow-up v2, `[DIAM]` | sudah di main, sisa 1–2 berkas kotor |
| `../agnee-stok` (`feat/stok-dealpos`) | cek stok DealPOS per varian | 19 Nov, cek apakah sudah di main |
| `feat/simpan-global` (+4), `feat/landing-warna-kuota` (+3), `feat/esbeje-funnel` (+3), `claude/zen-wu-e8c6d1` (+2), 2 cabang `claude/*` (+1) | commit yang belum masuk main | belum diperiksa: gabung atau buang |
| ±60 worktree lain di `.claude/worktrees/` dan `../agnee-*` | fitur Okt–Nov yang sudah di main | kandidat bersih-bersih (`git worktree prune` + hapus yang bersih) |

Sesi aktif di sidebar app: section **Agnee** (dibuat 28 Nov) berisi 9 sesi, antara lain "Agnee untuk Bull Babe", "Playbook template pinjol", "Integrasi · Tahap 3 ajukan Connect dari chat", "WhatsApp · Sambungkan Rosa".

## Menunggu pemilik
- [ ] Tim Citilux scan QR WhatsApp utama (`waiting_for_qr` sejak 26 Nov); sampai itu laporan supervisor dan balasan inbox Citilux tidak terkirim.
- [ ] Setujui desain follow-up general dari sesi "Follow-up otomatis: tahap umum, bukan khusus ESBEJE".
- [ ] Tim ESBEJE scan QR WhatsApp utama, lalu nyalakan AI ESBEJE (sudah disetujui Hanny 28 Nov).
- [ ] Kunci Lalamove production, rekening ESBEJE, alamat toko Cisauk.
- [ ] Scan QR slot Rosa, lalu merge plugin WP Bull Babe (nomor semua Rosa + perbaikan tes PHP, repo `~/Code/bullbabe`).
- [ ] "commit push" Agnee untuk tahap 3 (ajukan Connect dari chat) dan penjaga balasan otomatis.

## Jangan diulang / hati-hati
- Jangan restart `agnee-app-1` manual, jangan `down -v`, salin `docker logs` sebelum menghapus container. Postgres sudah tiga kali hilang (7 Okt, 8 Okt, 27 Nov disk penuh).
- Jangan `gh run rerun` saat ada deploy lain jalan; run yang tertunda dibatalkan oleh push lebih baru, cek `merge-base --is-ancestor`.
- Push pakai akun `agnivedev` (akun `hannyfx20` ditolak 403). Jangan push ke remote `deploy`.
- SQL langsung ke `conversation_routing` tidak membersihkan cache; pakai API `/routing`. Kirim lewat `/v1/messages/send` mengunci chat ke manusia 30 menit.
- Jangan nyalakan `ai_enabled` company mana pun tanpa perintah Hanny; jangan sentuh koneksi WA company lain.
- Rosa: sapaan "Kak/Kakak", kalimat risiko cukup sekali, jangan mengarang jalur Move IB broker (Exness/HFM/KVB/Dupoin/Mahadana diteruskan ke tim).
- Uji model dengan prompt besar (±19k token, `max_tokens` 2000): panggilan kecil bisa lolos walau saldo habis.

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
| `docs/HANDOVER-BULL-BABE-WA.md` | Bull Babe: WA, integrasi member (versi terbaru di `main`) |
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
