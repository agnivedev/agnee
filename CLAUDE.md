# Agnee
WhatsApp CRM/inbox multi-tenant dengan AI balasan otomatis (OpenRouter), milik Hanny (Beweix/Agnive). Live di `https://app.agnee.agnive.co` (app), `https://mcp.agnee.agnive.co/mcp` (MCP), landing `agnee.agnive.co`. Klien aktif antara lain ESBEJE (persona Agnes), Bull Babe Capital (Rosa), Beweix, Citilux.

## Mulai dan akhiri sesi
- Mulai: baca `HANDOVER.md` lalu `OUTSTANDING.md`. Cek live (`git fetch`, prod SHA) sebelum mengikuti catatan.
- Akhiri / ganti akun: jalankan skill `handover` (perbarui `HANDOVER.md` dan `OUTSTANDING.md`).
- Memory proyek yang lengkap: `~/.claude/projects/-Users-hannysetiawan-Code-agnive-agnee/memory/MEMORY.md`.

## PERHATIAN: checkout ini sering tidak di `main`
- Checkout utama ini dipakai bersama banyak sesi dan sering berisi WIP orang lain. Per 28 Nov 2026 ia di cabang lama `fix/wa-tuli-watchdog` (212 commit di belakang `origin/main`), jadi kode dan sebagian `docs/` di sini usang.
- Baca kode/dokumen terbaru dengan `git show origin/main:<path>`. Untuk perubahan kode, buat worktree dari `origin/main`, jangan sunting di checkout ini.
- Jangan `git add -A` / `git add .`; jangan switch branch, stash, atau reset file milik sesi lain.

## Aturan wajib
- "commit push" dari Hanny = commit + push ke `main` = deploy produksi (GitHub Actions "Test & Deploy to Production"). Tanpa kata itu: jangan commit/push. Laporkan nomor run; jangan klaim live sebelum run `success`.
- Sebelum push: `git fetch`, pastikan fast-forward ke `origin/main`, tidak ada run deploy `in_progress`, dan cek `df -h /` di server (disk 20 GB dipakai bersama stack lain).
- Push memakai akun GitHub `agnivedev` (akun aktif `hannyfx20` ditolak 403); caranya di memory `feedback-commit-push-deploy.md`. Jangan push ke remote `deploy` (legacy).
- Commit hanya hunk milik sesi sendiri; cek `git diff --cached --stat` sebelum commit.
- Tiap fitur wajib tes unit + tes alur customer lewat `/v1/coach/simulate`; simulator harus sejalur dengan `generateAutoReply`.
- Tes yang menyentuh Postgres butuh `DATABASE_URL` + `CREDENTIALS_ENCRYPTION_KEY` (tanpa itu dilewati, hijau palsu). Cara di README bagian Tests.
- Tidak ada company default: tiap sesi/API wajib menyebut company. Tes tanpa DB pakai `databaseUrl: null`, bukan `''`.
- Nama model, vendor, dan harga token tidak boleh tampil ke pelanggan (`src/model-tiers.js`).
- Tindakan tulis ke produksi (SQL, muat playbook, restart, kirim WA, nyalakan AI) hanya atas perintah Hanny. Jangan restart `agnee-app-1` manual; jangan sentuh koneksi WA company lain.
- Jangan sunting file yang di-track langsung di server `/opt/agnee`. Sebelum menghapus container, salin `docker logs`. Jangan `down -v`.
- Catat perubahan di `CHANGELOG.md` (`[Unreleased]`) dan keputusan lintas sesi di memory.
- Bahasa: kalimat Indonesia, istilah teknis English. `Funnel`, `Lead`, `Qualified` tidak diterjemahkan di UI.
- Jangan tulis password/token/API key/isi `.env`/nomor rekening/data pribadi member di dokumen.

## Stack
- Node 22, Fastify 5 (`src/server.js`), whatsapp-web.js 1.34.8 yang dipatch (`patches/`, `scripts/patch-whatsapp-web.cjs`), PostgreSQL (`db/migrations/`, auto-migrate), frontend React 19 + Vite + Tailwind (`web/`, dibangun ke `dist/`, disajikan di `/app/`), MCP (`src/mcp-*.mjs`).
- Produksi: Docker Compose di `root@94.237.73.190:/opt/agnee` (UpCloud Singapura), container `agnee-app-1`, `agnee-mcp-1`, `agnee-postgres-1`.

## Struktur singkat
- `src/` backend, AI, penjaga balasan, integrasi (DealPOS, Lalamove, Mayar, Bull Babe). `web/` frontend. `test/` node:test.
- `db/migrations/` SQL bernomor. `deploy/remote-deploy.sh` dipanggil CI. `scripts/` alat server dan muat playbook.
- `playbooks/<company>/` dan `knowledge/`: DATA PRODUK per klien (prompt chatbot), bukan dokumen proyek; ubah hanya atas permintaan.
- `docs/` runbook (`SETUP.md`) dan catatan per klien; di `main` juga ada `docs/PROGRESS.md` dan `docs/KEBUTUHAN-ESBEJE-AGNES.md`.
- `_arsip/` dokumen lama, jangan dijadikan acuan.
