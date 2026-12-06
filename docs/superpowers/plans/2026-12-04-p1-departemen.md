# P1 Departemen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Menutup temuan audit grup ESBEJE 18 Nov yang masih ada di `origin/main` (tabel di `docs/P1-DEPARTEMEN-2026-12-04.md`).

**Architecture:** Perbaikan murni di modul tanpa I/O bila bisa (`src/sentences.js` baru, `src/customer-reply-final.js` baru, `department-ask.js`, `uncertainty-guard.js`, `address-check.js`); `server.js` hanya memanggilnya. Penjaga akhir balasan dipanggil di DUA tempat yang sama persis: `composeAutoReply` dan `/v1/coach/simulate`, supaya simulator sejalur dengan `generateAutoReply`.

**Tech Stack:** Node 22, `node:test`, Postgres (tes DB butuh `DATABASE_URL` + `CREDENTIALS_ENCRYPTION_KEY`).

**Spec:** `docs/P1-DEPARTEMEN-2026-12-04.md`, plan induk `docs/PLAN-MODE-CHATBOT-2026-12-04.md` bagian 8 baris P1.

## Global Constraints
- Tanpa saklar baru (perbaikan bug), tanpa migrasi.
- Tanpa company default; tes tanpa DB pakai `databaseUrl: null`.
- Teks ke customer tanpa kata "tim/internal/departemen"; model di-stub di semua tes.
- Satu commit per task; tidak push.

## Review Focus
- Singkatan alamat di akhir kalimat ("... di Jl. Mawar No. 5. Besok dikirim") tetap terpecah di titik kalimat sebenarnya → tes di Task 1.
- "customer service" / "Customer Care" di balasan tidak dianggap catatan staf → tes di Task 3.
- Balasan yang seluruhnya catatan staf → tidak terkirim (null), staf diberi tahu → tes di Task 3.
- Perkenalan di balasan pertama chat baru tetap ada → tes di Task 4.
- Pesan lanjutan customer yang sama persis dengan pertanyaan terbuka tidak ditambahkan dua kali → tes di Task 5.

---

### Task 1: Pemecah kalimat yang mengenal singkatan (temuan 8b)
**Files:** Create `src/sentences.js`; Modify `src/uncertainty-guard.js` (`splitSentences`), `src/department-ask.js` (`dropQuestionsBesideHolding`), `src/server.js` (`guardUncertainty` cabang `departmentAsked`); Test `test/sentences.test.js`.
**Produces:** `splitSentences(text: string): string[]`.
- [ ] Tes: `splitSentences('Kp. Cisauk Rt.007/004 No. 41 Ds. Situgadung Kec. Pagedangan. Ongkirnya saya pastikan dulu.')` → 2 kalimat; `'Harga Rp 51.000. Mau berapa?'` → 2; baris baru tetap memecah.
- [ ] Implementasi: lindungi titik setelah singkatan (No, Ds, Desa, Kp, Kec, Kel, Kab, Jl, Jln, Gg, Rt, Rw, Blok, Ruko, Perum, Kav, Dsn, Prov, Telp, dll, St, Bpk, Ibu, Pak, Bu, Sdr) sebelum memecah.
- [ ] Ganti ketiga pemecah lama dengan modul ini; tes lama tetap hijau. Commit.

### Task 2: Kabar tunggu tidak ganda (temuan 4a)
**Files:** `src/department-ask.js` (`WAITING`, `ensureHolding`); Test `test/department-holding.test.js`.
- [ ] Tes: `ensureHolding('Baik kak, saya pastikan dulu ketersediaan stok 272 dus ya.')` tidak memuat `HOLDING_FALLBACK()`; teks dengan dua kalimat tunggu → satu kalimat tunggu tersisa.
- [ ] `WAITING` mengenal `pastikan|memastikan|dipastikan`; kalimat tunggu kedua dan seterusnya dibuang. Commit.

### Task 3: Catatan untuk staf tidak sampai ke customer (temuan 3)
**Files:** Create `src/customer-reply-final.js`; Modify `src/server.js` (`composeAutoReply` sesudah `guardUncertainty`, `/v1/coach/simulate` di titik yang sama); Test `test/customer-reply-final.test.js`, `test/uncertainty-chat.test.js` atau tes simulate baru.
**Produces:** `finalizeReply({ text, history, departmentNames, openQuestion }): { text: string|null, dropped: {code, sentence}[] }`.
- [ ] Tes: kalimat asli audit 12 Nov dibuang, daftar harga tetap; "customer service kami buka jam 8" tetap; balasan yang seluruhnya catatan → `text: null`.
- [ ] Pola: "customer" orang ketiga (bukan "customer service/care"), "ke/kepada <departemen>", "jangan kirim/sampaikan ... ke customer", "harga final" bersama "customer". Commit.

### Task 4: Tawaran kosong saat pertanyaan menggantung, perkenalan berulang (temuan 5)
**Files:** `src/customer-reply-final.js`; `src/server.js` (isi `openQuestion` dari `listDepartmentQuestions` status open untuk chat itu; jalur balasan pendek `acknowledged` juga lewat `finalizeReply`). Test `test/customer-reply-final.test.js`.
- [ ] Tes: `openQuestion: true` + "Baik kak. Ada kebutuhan lain yang bisa saya bantu?" → "Baik kak." (tanpa tawaran); tanpa pertanyaan terbuka tetap utuh. History berisi balasan assistant + "Halo kak, saya Agnes dari ESBEJE.\n\nUntuk keramik..." → perkenalan dibuang; history kosong → tetap.
- [ ] Commit.

### Task 5: Detail lanjutan ditambahkan ke pertanyaan terbuka (temuan 2a)
**Files:** `src/database.js` (`appendDepartmentQuestionFollowup(id, companyId, text)`), `src/server.js` (`askDepartment` cabang `isRepeat`), `src/department-ask.js` (`buildFollowupNotice`); Test `test/department-followup-append-db.test.js` (Postgres).
- [ ] Tes DB: pertanyaan stok besi terbuka, lalu `askDepartment` dengan "Diameter full?" → status `already_asked`, `appended: true`, kolom `question` memuat "Tambahan customer: ..."; ulang teks sama → tidak ditambah lagi.
- [ ] Grup diberi pesan tambahan berkode pertanyaan yang sama. Commit.

### Task 6: Relay tidak berjanji memastikan lagi (temuan 2b)
**Files:** `src/department-ask.js` (`judgeRelay` kind `promise`, `relayPrompt` aturan cakupan), `src/server.js` (`relayDepartmentAnswer` ulang sekali dengan catatan `promiseStrict`); Test `test/department-relay-guard.test.js`.
- [ ] Tes: `judgeRelay('Untuk besi 8mm varian merah, diameternya akan saya pastikan dulu ya kak.', 'Ada yang varian merah')` → `{ kind: 'promise' }`; relay yang menyampaikan jawaban → `ok`.
- [ ] Commit.

### Task 7: Klaim meneruskan tanpa tindakan (temuan 2c)
**Files:** `src/uncertainty-guard.js` (`FORWARD_CLAIM`, `assess` menerima `openQuestion`), `src/server.js` (`assessReply` meneruskan `ctx.openDepartmentQuestion`); Test `test/uncertainty-guard.test.js`.
- [ ] Tes: customer "Baik", balasan "Baik kak. Saya teruskan lagi ya pertanyaan diameter besi 8mm full ke tim." tanpa alat dan tanpa pertanyaan terbuka → `empty_promise`; dengan `openQuestion: true` → tidak.
- [ ] Commit.

### Task 8: Penyapu menutup pertanyaan yang sudah ditangani staf (temuan 7)
**Files:** `src/server.js` (`startDepartmentQuestionSweeper` → fungsi `handledByStaff(row)` diuji lewat decorate), Test `test/department-sweeper-handled-db.test.js`.
- [ ] Tes DB: pertanyaan terbuka, lalu balasan `author='human'` di chat itu → putaran penyapu menutupnya (`expired`), tidak ada pesan ke grup.
- [ ] Commit.

### Task 9: `cek_alamat` mengenal kampung/desa (temuan 8a) + regresi temuan 1
**Files:** `src/address-check.js` (`simplify`, `variants`); `test/address-check.test.js`, `test/non-customer-inbound.test.js`.
- [ ] Tes: `variants('Kp. Cisauk Rt.007/004 No 41 Ds. Situgadung Kec. Pagedangan')` memuat `{ q: 'Situgadung, Pagedangan', areaOnly: true }` dan tak ada "Ds."/"Kp." di q. Regresi: teks "Pesan 20 kg pasir..." setelah `notification_template` tetap dijawab.
- [ ] Commit.

### Task 10: Penutup
- [ ] Suite penuh dengan Postgres; `/code-review` atas cabang; CHANGELOG `[Unreleased]`; OUTSTANDING (foto+teks beruntun, isian Hanny). Commit.
