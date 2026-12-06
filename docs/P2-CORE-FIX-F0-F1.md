# P2 core fix F0–F1: status (6 Des 2026)

Cabang `claude/p2-core-fix-233fa0` (worktree dari `origin/main` 6496e1e). **Belum di-push, belum deploy.** Rencana induk:
`docs/PLAN-MODE-CHATBOT-2026-12-04.md`; rencana implementasi: `docs/superpowers/plans/2026-12-04-mode-chatbot-f0-f1.md`.
Migrasi: **118** (`db/migrations/118_ai_behavior.sql`, hanya `ADD COLUMN IF NOT EXISTS` / `CREATE TABLE IF NOT EXISTS`, tanpa backfill).

## Selesai (kode + tes)

| Butir | Di mana | Perilaku |
|---|---|---|
| F0 ukur deflection | `src/deflection-guard.js`, `generateAutoReply` | **Selalu jalan**, hanya mencatat (`ai_behavior_events.kind='deflect'`); teks balasan tidak berubah |
| Cari dulu | `src/answer-search.js`, `searchBeforeGuard` (`src/server.js`) | Disisipkan antara kontrak keluaran dan `guardUncertainty` di tiga jalur sekaligus: balasan sungguhan, `/v1/coach/simulate`, saran balasan "/". Dipicu bila penjaga ragu atau balasan melempar ke tim. Cari di playbook, Fakta, jawaban departemen segar (harga/stok ≤ 3 jam, lain ≤ 7 hari), riwayat balasan toko. Ada hasil: regenerasi **satu kali** tanpa alat, lewat kontrak dan penjaga lagi. Simulator hanya membaca (tanpa jejak) |
| Web untuk pengetahuan umum | `answerSearch.allowWeb/searchWebGeneral` | Hanya bila pertanyaan umum tanpa topik niaga/kebijakan, hasil internal kosong, `SERPER_API_KEY` ada, dan saklar nyala. Hasil diberi penanda `[INFO UMUM DARI WEB]` dan **tidak** dihitung sumber harga/fakta |
| Tanya balik customer sekali | `uncertainty.askedCustomerBefore`, `chooseAction` | Bila saklar "cari dulu" nyala dan customer sudah ditanyai balik untuk topik yang sama (3 pesan AI terakhir), tindakan naik ke departemen (atau staf), tidak menanyai lagi. Bukti transfer yang belum masuk tetap minta ulang |
| Penjaga janji | `uncertainty.assess({ checkPromises })`, alasan `policy_claim`, topik `kebijakan` | Garansi/retur/tukar/refund/"dijamin"/"pasti …" tanpa sumber (atau durasi beda dari sumber) ditahan, lalu ke Management lalu admin/CS. Pertanyaan, syarat ("kalau…"), dan pengakuan belum tahu bukan klaim |
| Kabar tunggu | `src/wait-updates.js`, `claimDueCustomerWaitUpdates`, `sweepCustomerWaitUpdates` | Penyapu 60 dtk: kabar ke-N saat menit **jam buka** sejak pertanyaan dibuat ≥ ambang (bawaan 5 dan 60). Klaim atomik `WHERE status='open' AND customer_updates_sent=lama`. Dilewati bila chat dipegang manusia atau staf sudah membalas. Template tetap id/en. Kabar terakhir melonceng supervisor |
| "Besok jam X" di luar jam kerja | `offHoursHoldingFor`, `withOffHours` | Pertanyaan departemen yang dibuat di luar jam buka menggantikan "Segera kami get back…" dengan "Tim kami sudah di luar jam kerja… kabari besok (Selasa) mulai jam 09.00". Hitungan menit mulai saat jam buka |
| Kabar staf diam | `src/human-silence.js`, `claimSilentHumanChats`, `sweepHumanSilence` | Penyapu 5 mnt: chat dipegang manusia (bukan auto-assign), pesan customer terakhir > `human_silence_minutes` (maks 24 jam), belum dibalas, hanya jam buka, satu kabar per pesan customer. Customer dikabari, assignee + supervisor dilonceng. Chat tetap dipegang manusia |
| API | `GET/PUT /v1/ai-behavior/settings`, `GET /v1/ai-behavior/stats` | PUT supervisor saja, audit `ai_behavior.changed`, validasi menit (naik, 1–3 angka, 5–480; staf diam 10–480) |
| UI | `UncertaintyCard.tsx` (Latih AI > kartu "AI tidak menebak") | Bagian "Sebelum menyerahkan ke tim" (3 centang, kabar tunggu dua angka menit, staf diam satu angka) + baris statistik 30 hari. String id/en |

## Cara menyalakan per company (semua MATI bawaan)

Latih AI > kartu **AI tidak menebak** > "Sebelum menyerahkan ke tim" (supervisor). Atau `PUT /v1/ai-behavior/settings`.
Urutan yang disarankan (K7): Beweix → TM → agnive-hanny → Rosa → ESBEJE.

1. Sebelum menyalakan apa pun, baca angka F0: `GET /v1/ai-behavior/stats?days=30` (deflect vs aiReplies) per company.
2. Nyalakan **Cari dulu** dulu, uji lewat Coach/simulator (kolom `search` di respons simulasi menunjukkan sumber).
3. **Penjaga janji** menahan lebih banyak kalimat garansi/retur (BREAKING ringan, lihat di bawah): nyalakan setelah simulasi.
4. **Kabar tunggu** (bawaan 5 dan 60 menit jam kerja) mengirim pesan tambahan ke customer; **staf diam** (bawaan 30 menit).
5. **Web umum** butuh `SERPER_API_KEY` di server; tanpa itu centangnya nonaktif.

## Dampak ke klien berjalan

- Selama semua saklar mati: **tidak ada perubahan perilaku**, satu-satunya efek adalah satu baris catatan `deflect` per balasan yang melempar ke tim (insert murah; gagal mencatat tidak mengganggu balasan). Tes: skenario 6 (keluaran identik dengan baseline).
- Saklar nyala bersifat **[BREAKING]** hanya untuk company itu: pesan keluar tambahan (kabar tunggu/staf diam), penjaga janji bisa menahan kalimat garansi/retur yang dulu lolos, jawaban lama departemen dipakai ulang.
- Pertanyaan departemen yang sudah terbuka saat saklar kabar tunggu dinyalakan ikut dikabari (kolom `customer_updates_sent` mulai 0, tidak ada backfill); hitungan menit dari `created_at` aslinya, jadi pertanyaan lama bisa langsung menerima kabar ke-1 dan ke-2 berurutan pada putaran penyapu berikutnya. Jika tidak diinginkan: nyalakan saat tidak ada pertanyaan terbuka.
- Bull Babe/Rosa (EN): kabar tunggu, kabar staf diam, dan kalimat jam kerja memakai template en bila pesan customer berbahasa Inggris.

## Tes

`npm run check` hijau; `npm test` dengan Postgres lokal (`DATABASE_URL` + `CREDENTIALS_ENCRYPTION_KEY`), hasil di laporan sesi. File baru:
`ai-behavior-db`, `deflection-guard`, `answer-search`, `wait-updates`, `wait-updates-db`, `wait-updates-flow`,
`search-first-chat`, `ai-behavior-api`, `f1-scenarios-simulate` (+ tambahan di `uncertainty-guard`), harness `test/support/behavior-harness.js`.

## Tersisa / keputusan terbuka

- **Tidak diuji dengan model asli atau WA asli** (hanya model/WA tiruan). Pencarian memakai kecocokan token sederhana (bukan embedding): skor minimal 0,35 dan butuh ≥ 2 token cocok; kalibrasi dengan putar ulang chat nyata (`scripts/replay-chats.js` belum ada, bagian dari rencana 9).
- Penjaga janji memakai `factSource` (prompt tanpa aturan percakapan) sebagai sumber: kata "garansi" yang muncul di playbook sebagai larangan juga dianggap sumber. Sengaja konservatif; perketat bila terlalu longgar.
- Kabar tunggu belum membedakan pertanyaan yang jawabannya "lama tapi pasti" (mis. Finance menunggu mutasi); semua pertanyaan umum ke customer diperlakukan sama.
- UI belum diverifikasi visual di browser (tsc dan vite build hijau); cek tampilan kartu setelah deploy.
- Kolom `mode` di jejak ditunda ke F3 (semua nomor masih `standard`).
- Tidak ada penyapu "tutup pertanyaan" baru; pertanyaan yang dijawab tidak lagi dikabari (klaim atomik), tetapi kabar yang sedang dalam perjalanan saat jawaban masuk bisa tetap terkirim (jendela milidetik).
