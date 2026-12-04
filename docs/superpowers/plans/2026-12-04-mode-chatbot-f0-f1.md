# Mode chatbot P2 = F0–F1 (core fix) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Agnee mengukur balasan "lempar ke tim" (F0), lalu (F1, di balik saklar per company yang mati bawaan) menjalankan tangga 3 langkah (cari sendiri → tanya balik customer sekali → baru tanya tim), mengabari customer saat tim lambat (5 menit di jam kerja; di luar jam kerja langsung "tim menjawab besok jam X"), menahan janji kebijakan tanpa sumber, dan mengabari customer saat staf manusia diam.

**Architecture:** Modul murni baru (`deflection-guard`, `answer-search`, `wait-updates`, `human-silence`) diuji tanpa DB. `server.js` hanya merangkai: langkah `searchBeforeGuard` disisipkan di antara `enforceReplyContract` dan `guardUncertainty` di ketiga jalur (balasan sungguhan, `/v1/coach/simulate`, saran balasan) supaya simulator sejalur dengan `generateAutoReply`. Kabar tunggu dan kabar staf diam berjalan di penyapu yang sudah ada. Setelan baru di kolom `companies` (migrasi NNN), API `/v1/ai-behavior/*`, dan UI di `UncertaintyCard`.

**Tech Stack:** Node 22, Fastify 5, PostgreSQL, `node:test`, React 19 + Vite + Tailwind (`web/`).

**Spec:** `docs/PLAN-MODE-CHATBOT-2026-12-04.md` (keputusan K3, K4→K8; bagian 5.4, 5.5, 5.6, 8 baris P2, 9).

**Dikerjakan setelah P1** (perbaikan departemen audit ESBEJE 18 Nov) karena menyentuh file yang sama. Sesi pelaksana membuat worktree baru dari `origin/main` terbaru setelah P1 masuk; worktree `agnee-wt-mode-f1` hanya menyimpan dokumen ini.

## Global Constraints

- Kerja di worktree baru dari `origin/main` terbaru (setelah P1 masuk). Jangan sentuh checkout utama.
- Commit per task boleh di cabang ini. **Tanpa push**: push ke `main` = deploy produksi, hanya bila Hanny bilang "commit push".
- Migrasi baru: nomor berikutnya di `origin/main` saat mulai (per 4 Des: 118). Di dokumen ini ditulis `NNN_ai_behavior.sql`. Hanya `ADD COLUMN IF NOT EXISTS` / `CREATE TABLE IF NOT EXISTS`. Tanpa backfill yang mengubah perilaku.
- Semua saklar baru **mati bawaan**: `ai_search_first=false`, `ai_web_general=false`, `ai_promise_guard=false`, `customer_wait_updates=NULL`, `human_silence_minutes=NULL`. Pengukuran deflection (F0) selalu jalan, tapi hanya mencatat dan tidak mengubah balasan.
- Kabar tunggu (K8): bawaan saat dinyalakan `[5, 60]` menit **jam kerja** (`reminder-schedule.js`), maksimal 3 angka, masing-masing 5–480, naik. Pertanyaan yang dibuat **di luar jam kerja**: kalimat tunggu langsung diganti kalimat "besok/hari X mulai jam HH.MM" dari jadwal buka berikutnya, dan hitungan menit mulai saat jam kerja dibuka.
- Tanya balik customer maksimal sekali per topik (K8).
- Web (Serper) **tidak pernah** dipakai untuk topik harga, stok, ongkir, transfer, waktu_kirim, diskon, order, atau kebijakan. Hasil web diberi penanda `[INFO UMUM DARI WEB]` dan tidak dihitung sebagai sumber harga oleh `priceSourceOf`.
- Jawaban departemen lama dipakai ulang: topik harga/stok maks 3 jam, topik lain maks 7 hari, hanya status `answered`.
- Kalimat ke customer (kabar tunggu, kabar staf diam) diambil dari template tetap id/en, bukan dari LLM.
- Simulator (`dryRun`) boleh menjalankan pencarian internal (baca saja), tapi tidak menulis DB, tidak mengirim WA, dan tidak memanggil web kecuali `SERPER_API_KEY` ada dan saklar web nyala.
- Tidak menampilkan nama model/vendor/harga token di UI pelanggan.
- Tes DB butuh `DATABASE_URL` + `CREDENTIALS_ENCRYPTION_KEY`. Tanpa keduanya, tes dilewati dan hijaunya palsu: jalankan dengan keduanya sebelum mengklaim lulus (README bagian Tests).
- Bahasa kode/komentar/UI: kalimat Indonesia, istilah teknis English. String UI lewat `web/src/lib/messages.ts` (id + en).
- Catat di `CHANGELOG.md` bagian `[Unreleased]`.

## Review Focus

- Pertanyaan departemen dijawab tepat saat kabar tunggu jatuh tempo: kabar tidak boleh terkirim setelah jawaban di-relay (klaim atomik `WHERE status='open'`). Tes di Task 6.
- Chat dipegang manusia, atau staf sudah membalas sejak pertanyaan dibuat: kabar tunggu tidak dikirim. Tes di Task 6.
- Pencarian internal menemukan jawaban basi (harga Management 5 jam lalu): tidak dipakai. Tes di Task 3.
- Regenerasi setelah pencarian masih mengarang: hasilnya tetap lewat kontrak + `guardUncertainty`, dan regenerasi hanya sekali per giliran. Tes di Task 4.
- Customer berbahasa Inggris (nomor Filipina Rosa): kabar tunggu dan kabar staf diam memakai template en. Tes di Task 6 dan 7.

---

### Task 1: Migrasi 118 + metode database setelan dan jejak

**Files:**
- Create: `db/migrations/NNN_ai_behavior.sql`
- Modify: `src/database.js` (dekat `getUncertaintyGuard`, ±4780)
- Test: `test/ai-behavior-db.test.js`

**Interfaces:**
- Produces:
  - `database.getAiBehavior(companyId) -> Promise<{ searchFirst: boolean, webGeneral: boolean, promiseGuard: boolean, waitUpdates: number[]|null, humanSilenceMinutes: number|null }>`. Tanpa DB: semua mati/null.
  - `database.setAiBehavior(companyId, patch) -> Promise<same shape>`. Hanya kunci yang ada di patch yang diubah.
  - `database.recordAiBehaviorEvent({ chatId, kind, customerText, replyText, detail }, companyId) -> Promise<{id}|null>`. `kind` ∈ `'deflect' | 'search_found' | 'search_empty' | 'wait_update' | 'human_silence'`.
  - `database.aiBehaviorStats(companyId, { days = 30 }) -> Promise<{ aiReplies: number, deflect: number, searchFound: number, searchEmpty: number, waitUpdates: number, humanSilence: number }>`. `aiReplies` dihitung dari `outbound_replies` dengan author `'ai'`.

- [ ] **Step 1: Tulis migrasi**

```sql
ALTER TABLE companies
  ADD COLUMN IF NOT EXISTS ai_search_first BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ai_web_general BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ai_promise_guard BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS customer_wait_updates SMALLINT[],
  ADD COLUMN IF NOT EXISTS human_silence_minutes SMALLINT;
ALTER TABLE department_questions
  ADD COLUMN IF NOT EXISTS customer_updates_sent SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_customer_update_at TIMESTAMPTZ;
ALTER TABLE conversation_routing
  ADD COLUMN IF NOT EXISTS silence_notice_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS ai_behavior_events (
  id BIGSERIAL PRIMARY KEY,
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  chat_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('deflect','search_found','search_empty','wait_update','human_silence')),
  customer_text TEXT NOT NULL DEFAULT '',
  reply_text TEXT NOT NULL DEFAULT '',
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ai_behavior_events_company_idx ON ai_behavior_events (company_id, kind, created_at DESC);
```

- [ ] **Step 2: Tulis tes DB yang gagal** (`test/ai-behavior-db.test.js`, pola `test/uncertainty-db.test.js`, dilewati tanpa `DATABASE_URL`)
  - `getAiBehavior` company baru → `{ searchFirst:false, webGeneral:false, promiseGuard:false, waitUpdates:null, humanSilenceMinutes:null }`.
  - `setAiBehavior(id, { waitUpdates:[15,60] })` lalu get → `waitUpdates` `[15,60]`, kunci lain tetap.
  - `setAiBehavior(id, { waitUpdates:null })` → `null`.
  - dua `recordAiBehaviorEvent` kind `deflect` + satu `search_found` → `aiBehaviorStats` `deflect:2, searchFound:1`.
  - Company lain tidak ikut terhitung (isolasi tenant).

- [ ] **Step 3: Jalankan, pastikan gagal**
Run: `DATABASE_URL=… CREDENTIALS_ENCRYPTION_KEY=… node --test test/ai-behavior-db.test.js`
Expected: FAIL `database.getAiBehavior is not a function`

- [ ] **Step 4: Implementasikan keempat metode di `src/database.js`** (`if (!this.enabled)` mengembalikan default mati, seperti `getUncertaintyGuard`).

- [ ] **Step 5: Jalankan, pastikan lulus** (perintah sama). Expected: PASS, tidak ada yang "skipped".

- [ ] **Step 6: Commit**
```bash
git add db/migrations/NNN_ai_behavior.sql src/database.js test/ai-behavior-db.test.js
git commit -m "feat(ai): migrasi NNN setelan perilaku AI dan jejak deflection"
```

---

### Task 2: Detektor "lempar ke tim" (F0, selalu mencatat)

**Files:**
- Create: `src/deflection-guard.js`
- Modify: `src/server.js` (di `generateAutoReply`, sesudah `guardUncertainty` dan sebelum `return tunggal.text`, ±3834–3855)
- Test: `test/deflection-guard.test.js`, tambah kasus di `test/uncertainty-chat.test.js`

**Interfaces:**
- Produces:
  - `deflection.detect(replyText: string) -> { deflect: boolean, sentence: string|null }`: kalimat yang menunda atau menyerahkan ("saya tanyakan ke tim dulu", "kami pastikan ke tim terkait", "akan diteruskan ke admin", "nanti tim kami hubungi", "I'll check with our team"). Kalimat tanya tidak dihitung.
  - `deflection.isGeneralQuestion(customerText: string) -> boolean`: true untuk pertanyaan pengetahuan umum (cara pakai, apa itu, beda X dan Y, cocok untuk, spesifikasi, ukuran standar, how to, what is, difference) **dan** `uncertainty.detectTopics(customerText)` tidak memuat topik niaga mana pun.
  - `deflection.COMMERCIAL_TOPICS = ['harga','stok','ongkir','transfer','waktu_kirim','diskon','order','kebijakan']`.

- [ ] **Step 1: Tes unit gagal**
  - `detect('Baik kak, saya tanyakan ke tim dulu ya')` → `deflect:true`.
  - `detect('Segera kami get back ke kakak ya, ini sedang kami pastikan dulu ke tim terkait.')` → `true`.
  - `detect("I'll check with our team and get back to you")` → `true`.
  - `detect('Boleh saya tanyakan ukurannya kak?')` → `false`.
  - `detect('Harga MU 480 Rp 313.000 per sak ya kak')` → `false`.
  - `isGeneralQuestion('cat tembok luar sama dalam bedanya apa?')` → `true`.
  - `isGeneralQuestion('cat tembok luar harganya berapa?')` → `false`.
  - `isGeneralQuestion('bisa garansi berapa lama?')` → `false` (kebijakan).

- [ ] **Step 2: Jalankan, gagal.** `node --test test/deflection-guard.test.js` → FAIL modul tidak ada.

- [ ] **Step 3: Implementasikan `src/deflection-guard.js`** (murni). Pola bahasa Indonesia meneruskan `EMPTY_PROMISE` di `uncertainty-guard.js` dan `FOLLOW.*` di sana, tapi tanpa syarat topik berisiko.

- [ ] **Step 4: Rangkai pencatatan di `generateAutoReply`**: bila `deflection.detect(tunggal.text).deflect`, panggil `database.recordAiBehaviorEvent({ chatId: message.from, kind:'deflect', customerText, replyText: tunggal.text, detail:{ departmentAsked: Boolean(ctx.departmentAsked?.length), guardAction: guarded.event?.action || null } }, companyId)` tanpa `await` yang memblokir (`.catch(log.warn)`). Teks balasan tidak berubah.

- [ ] **Step 5: Tes alur** di `test/uncertainty-chat.test.js`: model tiruan menjawab "saya tanyakan ke tim dulu" untuk "jam buka toko?" → `state.behaviorEvents` memuat satu `kind:'deflect'`, dan teks yang terkirim sama persis dengan keluaran kontrak. (Tambahkan stub `recordAiBehaviorEvent` ke harness.)

- [ ] **Step 6: Jalankan** `node --test test/deflection-guard.test.js test/uncertainty-chat.test.js` → PASS.

- [ ] **Step 7: Commit** `feat(ai): catat balasan yang melempar ke tim (deflection, F0)`

---

### Task 3: Pencarian internal + web umum (modul murni)

**Files:**
- Create: `src/answer-search.js`
- Test: `test/answer-search.test.js`

**Interfaces:**
- Consumes: `fuzzy.tokens`, `fuzzy.fold` (`src/fuzzy.js`); `serperSearch.searchWeb(query, opts)` (`src/serper-search.js`, mengembalikan `[{judul, ringkasan}]|null`); `uncertainty.detectTopics`.
- Produces:
  - `answerSearch.searchInternal({ query: string, topic: string|null, playbookText: string, facts: {question,answer}[], departmentAnswers: {question, customerText, answer, answeredAt}[], historyTexts: string[], nowMs: number }) -> { hits: { source: 'playbook'|'fakta'|'departemen'|'riwayat', text: string, score: number }[] }`. Maks 5 hit, skor ≥ `MIN_SCORE = 0.35`, urut skor turun. Playbook dipotong per paragraf/heading, teks hit maks 600 karakter.
  - `answerSearch.freshEnough({ topic, answeredAt, nowMs }) -> boolean`: harga/stok ≤ 3 jam, lainnya ≤ 7 hari.
  - `answerSearch.allowWeb({ customerText, webGeneral: boolean }) -> boolean`: `webGeneral && deflection.isGeneralQuestion(customerText)`.
  - `answerSearch.searchWebGeneral(query, opts) -> Promise<{ source:'web', text, score:0.5 }[]>`: memanggil `searchWeb`, maks 3, setiap `text` diawali `[INFO UMUM DARI WEB]`.
  - `answerSearch.section(hits) -> string`: blok prompt `## HASIL PENCARIAN (dipakai untuk menjawab; bukan janji harga/stok/kebijakan bila sumbernya web)` + satu baris per hit dengan label sumber. Kosong bila tidak ada hit.

- [ ] **Step 1: Tes unit gagal**
  - Playbook berisi "## Jam buka\nSenin–Sabtu 08.00–17.00" + query "jam buka hari sabtu" → hit `source:'playbook'` memuat `08.00–17.00`.
  - Fakta `{question:'Bisa kirim ke Bekasi?', answer:'Bisa, via Lalamove'}` + query "kirim ke bekasi bisa?" → hit `fakta`.
  - Jawaban departemen harga 2 jam lalu → dipakai. Jawaban departemen harga 5 jam lalu → tidak ada hit `departemen`. Jawaban departemen topik `null` 6 hari lalu → dipakai. 8 hari → tidak.
  - Query tanpa token bermakna ("ok kak") → `hits: []`.
  - `allowWeb({ customerText:'beda semen PCC dan OPC apa?', webGeneral:true })` → true. Dengan `'harga semen PCC?'` → false. `webGeneral:false` → false.
  - `searchWebGeneral` dengan `fetchImpl` palsu mengembalikan 2 hasil → keduanya `text` diawali `[INFO UMUM DARI WEB]`. `apiKey:''` → `[]`.
  - `section([])` → `''`.

- [ ] **Step 2: Jalankan, gagal.**
- [ ] **Step 3: Implementasikan** (skor = proporsi token query yang ada di potongan, setelah `fold`; kata umum id/en ≤ 2 huruf dan kata sapaan dibuang).
- [ ] **Step 4: Jalankan** `node --test test/answer-search.test.js` → PASS.
- [ ] **Step 5: Commit** `feat(ai): pencarian internal dan web umum sebelum bertanya ke tim`

---

### Task 4: Rangkai "cari dulu" di tiga jalur balasan

**Files:**
- Modify: `src/server.js`: fungsi baru `searchBeforeGuard` dekat `guardUncertainty` (±3381); tiga call site (`generateAutoReply` ±3834, `/v1/coach/simulate` ±8499, saran balasan ±9282); `priceSourceOf` (±3240) membuang baris berpenanda web.
- Test: `test/search-first-chat.test.js` (pola harness `test/uncertainty-chat.test.js`)

**Interfaces:**
- Consumes: Task 1 `getAiBehavior`, `recordAiBehaviorEvent`; Task 2 `deflection.detect`; Task 3 `answerSearch.*`; `assessReply` yang ada; `database.getPlaybookContext(companyId, { allProducts: true })`, `database.listPlaybookFacts(companyId, { onlyAnswered: true })`, `database.listDepartmentQuestions(companyId, { status: 'answered', limit: 200 })`.
- Produces: `async function searchBeforeGuard({ ctx, companyId, chatId = null, customerText, history = [], rawText, enforced, genContext, dryRun = false }) -> Promise<{ rawText: string, enforced: object, search: { found: number, sources: string[], regenerated: boolean } | null }>`.

Deflection tanpa hasil pencarian dibiarkan (menunda dengan jujur lebih baik daripada mengarang); hanya dicatat. Kolom `mode` di jejak ditunda ke F3 karena semua nomor masih `standard`.

Perilaku `searchBeforeGuard` (urutan menentukan):
0. `buildReplyContext` mengisi `ctx.aiBehavior = await database.getAiBehavior(companyId)` sekali per giliran (tanpa DB: semua mati). Task 5–7 membaca nilai yang sama.
1. Kembalikan apa adanya (`search:null`) bila: `ctx.aiBehavior.searchFirst` false, `ctx.ks`, `ctx.agentMode === 'internal_ops'`, `ctx.departmentAsked?.length`, giliran ini memanggil alat yang cocok `SIDE_EFFECT_TOOL`, atau tidak ada teks.
2. Picu hanya bila `assessReply(...).unsure` **atau** `deflection.detect(enforced.text).deflect`.
3. Kumpulkan hit `searchInternal` (query = `customerText` + 2 pesan customer terakhir bila pesan pendek ≤ 3 kata, sama dengan `uncertainty.isTerse`). Tambahkan `searchWebGeneral` bila `allowWeb` dan hit internal kosong.
4. Tanpa hit: catat `search_empty` (bukan dryRun), kembalikan apa adanya.
5. Dengan hit: regenerasi **satu kali** `llmService.generateReply(customerText, { ...genContext, systemPrompt: ctx.systemPrompt + '\n\n' + answerSearch.section(hits) })`, lalu `enforceReplyContract` dengan `systemPrompt` yang sama ditambah section (supaya angka dari pencarian internal sah sebagai sumber). Hasil regenerasi kosong atau gagal: kembalikan yang lama. Catat `search_found` dengan `detail:{ sources, regenerated:true }`.
6. Pemanggil lalu menjalankan `guardUncertainty` atas hasil itu (rantai tidak berubah). Untuk `guardUncertainty` dan `priceSourceOf`, `ctx.systemPrompt` diperluas dengan section yang sama **kecuali** baris berpenanda `[INFO UMUM DARI WEB]`.

- [ ] **Step 1: Tes alur gagal** (`test/search-first-chat.test.js`, `llm` palsu berbasis skrip seperti harness yang ada)
  - `searchFirst:true`, playbook memuat "Jam buka Senin–Sabtu 08.00–17.00" tapi `getPlaybookContext` untuk produk hanya memuat produk; model pertama menjawab "saya tanyakan ke tim dulu", panggilan kedua (prompt berisi `HASIL PENCARIAN`) menjawab "Buka Senin–Sabtu 08.00–17.00 kak" → yang terkirim memuat `08.00–17.00`, tidak ada `createDepartmentQuestion`, `llm.calls === 2`, event `search_found`.
  - `searchFirst:false` → perilaku lama persis (`llm.calls === 1`, teks sama dengan tes lama).
  - Jawaban departemen "MU 480 Rp 315.000" 2 jam lalu di chat lain, customer menanyakan harga MU 480, model mengarang Rp 300.000 → regenerasi memakai 315.000 dan penjaga harga meloloskannya (angka bersumber dari section).
  - Pertanyaan umum + `webGeneral:true` + `fetch` Serper palsu yang mengembalikan "harga pasaran Rp 50.000" → balasan regenerasi yang menyebut Rp 50.000 **ditahan** oleh penjaga harga (penanda web bukan sumber).
  - Regenerasi juga mengarang → `guardUncertainty` tetap bertanya ke departemen. `llm.calls === 2` (tidak ada percobaan ketiga).
  - `/v1/coach/simulate` dengan skenario pertama → balasan simulasi sama dengan jalur sungguhan, tanpa `recordAiBehaviorEvent`.
  - Giliran dengan `ask_department` sudah dipanggil model → tidak ada pencarian.

- [ ] **Step 2: Jalankan, gagal.** `node --test test/search-first-chat.test.js`
- [ ] **Step 3: Implementasikan `searchBeforeGuard`** dan sisipkan di tiga call site tepat sebelum `guardUncertainty`, memakai `genContext` yang sudah tersedia di tiap jalur (`generateWithEscalation` tetap di depan; bila `escalation` sudah memilih model kedua, pencarian tetap memakai `genContext` asli).
- [ ] **Step 4: Jalankan** tes baru + `node --test test/uncertainty-*.test.js test/auto-reply-simulate.test.js test/coach-simulate-*.test.js test/simulate-department-dry.test.js` → PASS semua.
- [ ] **Step 5: Commit** `feat(ai): cari dulu sebelum bertanya ke tim, sejalur di simulator`

---

### Task 5: Penjaga janji kebijakan + tanya balik customer maksimal sekali

**Files:**
- Modify: `src/uncertainty-guard.js` (`TOPIC_LABELS`, `REASON_LABELS`, `CUSTOMER_TOPICS`, `CLAIM_RULES`, `assess`, `DEPARTMENT_PATTERNS`, `INTRO`, `module.exports` tambah `looksEnglish`)
- Modify: `src/server.js` `assessReply` meneruskan `checkPromises`
- Test: `test/uncertainty-guard.test.js`

**Interfaces:**
- Produces: `chooseAction({ ..., askedCustomerBefore = false })`: bila `true`, aksi yang semestinya `ask_customer` (selain bukti transfer yang belum masuk) naik ke `ask_department` bila ada departemen yang cocok, kalau tidak `notify_staff`. `uncertainty.askedCustomerBefore({ topic, history }) -> boolean`: salah satu dari 3 pesan AI terakhir di `history` berakhir `?` dan `topicOfSentence`/`detectTopics` pesan itu sama dengan `topic`, dan sesudahnya ada pesan customer. Dipakai hanya bila `ctx.aiBehavior.searchFirst` nyala (tangga K8).
- Produces: `assess({ ..., checkPromises = false })`; kode alasan baru `'policy_claim'`, topik baru `'kebijakan'` (label "Kebijakan/janji"); `INTRO.id.kebijakan = 'Untuk ketentuan ini saya belum bisa memastikan, Kak.'`, `INTRO.en.kebijakan = "I can't confirm this policy yet."`; `DEPARTMENT_PATTERNS.kebijakan` = management lalu admin/CS; `looksEnglish` diekspor (dipakai Task 6–7).

Aturan klaim: kalimat balasan yang menyatakan garansi, retur, tukar barang, refund/uang kembali, "dijamin", "pasti" + kata kerja hasil, atau "guarantee/refund/return policy" tanpa istilah yang sama (dan angka durasinya, bila ada) di `factSource`. Kalimat bersyarat atau pertanyaan dikecualikan (pola pengecualian sama dengan `stock_claim`).

- [ ] **Step 1: Tes unit gagal**
  - `checkPromises:true`, factSource tanpa kata garansi, balasan "Produk ini bergaransi 1 tahun kak" → `unsure:true`, alasan `policy_claim`, topik `kebijakan`.
  - factSource "Garansi 1 tahun untuk mesin" → balasan sama → `unsure:false`.
  - factSource "Garansi 6 bulan" + balasan "garansi 1 tahun" → `unsure:true` (durasi beda).
  - `checkPromises:false` → `unsure:false` (perilaku lama).
  - "Kalau ada garansi nanti saya kabari ya kak?" → tidak dihitung.
  - `chooseAction({ topic:'kebijakan', departmentNames:['Management'], canAsk:true })` → `ask_department` Management.
  - `chooseAction({ topic:'harga', missingInfo:true, departmentNames:['Management'], canAsk:true, askedCustomerBefore:true })` → `ask_department` Management; tanpa `askedCustomerBefore` → `ask_customer`.
  - `askedCustomerBefore({ topic:'harga', history:[{role:'assistant',content:'Boleh disebutkan nama barang lengkap dengan ukurannya?'},{role:'user',content:'yang biasa'}] })` → true; history tanpa pertanyaan AI → false.
- [ ] **Step 2: Jalankan, gagal.**
- [ ] **Step 3: Implementasikan**; di `server.js` `assessReply` meneruskan `checkPromises: Boolean(ctx.aiBehavior?.promiseGuard)` (diisi di Task 4).
- [ ] **Step 4: Jalankan** `node --test test/uncertainty-*.test.js` → PASS.
- [ ] **Step 5: Commit** `feat(ai): penjaga janji kebijakan dan tanya balik customer sekali (saklar per company)`

---

### Task 6: Kabar tunggu ke customer saat tim lambat

**Files:**
- Create: `src/wait-updates.js`
- Modify: `src/database.js` (metode klaim baru dekat `claimDueDepartmentReminders` ±2281), `src/server.js` (`startDepartmentQuestionSweeper` ±16577)
- Test: `test/wait-updates.test.js`, `test/wait-updates-db.test.js`

**Interfaces:**
- Consumes: `reminderSchedule.workMinutes`, `inWorkHours`, `windowsFromSchedules`; `uncertainty.looksEnglish`; `getAiBehavior().waitUpdates`.
- Produces:
  - `waitUpdates.isDue({ createdMs, sentCount, minutes: number[], nowMs, zone, windows }) -> boolean`: `sentCount < minutes.length`, menit jam-buka sejak dibuat ≥ `minutes[sentCount]`, dan sekarang di jam buka.
  - `waitUpdates.topicPhrase(customerText: string) -> string|null`: potongan barang/topik ≤ 60 karakter (kata setelah "harga/stok/ongkir/ada/ready" atau seluruh teks pendek ≤ 6 kata); null bila tidak jelas.
  - `waitUpdates.nextOpening({ nowMs, zone, windows }) -> { dayLabel: string, time: string, tomorrow: boolean }`: awal jam kerja berikutnya (mis. `{ dayLabel:'Selasa', time:'09.00', tomorrow:true }`; en: `Tuesday`, `9:00`).
  - `waitUpdates.offHoursHolding({ opening, lang }) -> string`. id tomorrow: `Tim kami sudah di luar jam kerja, Kak. Jawabannya aku kabari besok (${dayLabel}) mulai jam ${time} ya.`; id bukan besok: `…aku kabari ${dayLabel} mulai jam ${time} ya.`; en: `Our team is outside working hours now. We'll get back to you ${tomorrow ? 'tomorrow' : 'on ' + dayLabel} from ${time}.` Dipakai di `generateAutoReply` menggantikan `ensureHolding` bila `ask_department` terjadi di luar jam kerja dan saklar kabar tunggu nyala. (Sapaan aku/kami: pakai `kami` bila `aiIdentity` = `company`, selain itu `aku`.)
  - `waitUpdates.message({ index: number, topic: string|null, lang: 'id'|'en' }) -> string`. Template tetap:
    - id 0: `Soal ${topic} lagi aku cek sama tim ya Kak, sebentar lagi aku kabari di sini.` / tanpa topik: `Pertanyaan kakak lagi aku cek sama tim ya Kak, sebentar lagi aku kabari di sini.`
    - id 1: `Mohon maaf menunggu ya Kak, kami masih berkoordinasi dengan tim soal ${topic}. Begitu ada kepastian langsung kami kabari.` / tanpa topik: `…dengan tim untuk pertanyaan kakak…`
    - id 2+: `Terima kasih sudah menunggu, Kak. Tim kami masih menindaklanjuti dan akan segera mengabari di sini.`
    - en 0: `We're still checking ${topic} with our team, we'll update you here shortly.` (tanpa topik: `your question`)
    - en 1: `Sorry for the wait. We're still coordinating with our team on ${topic} and will update you as soon as it's confirmed.`
    - en 2+: `Thanks for waiting. Our team is still on it and will get back to you here.`
  - `database.claimDueCustomerWaitUpdates(nowMs) -> Promise<{ id, companyId, chatId, customerText, createdAt, index }[]>`: pertanyaan `open`, `chat_id` bukan `@g.us`, `kind` umum/null, company dengan `customer_wait_updates` tidak null; jatuh tempo menurut `waitUpdates.isDue`; klaim atomik `UPDATE … SET customer_updates_sent = customer_updates_sent + 1, last_customer_update_at = NOW() WHERE id=$1 AND status='open' AND customer_updates_sent=$2 RETURNING …`; `index` = nilai sebelum ditambah.

Di sweeper (sama dengan putaran pengingat departemen): untuk tiap baris, lewati bila `getRouting().mode === 'human'` atau `getLastHumanReplyAt` > `createdAt`; selain itu `sendOutbound(companyId, chatId, text)` + `recordOutboundReply({ author:'ai' })` + `recordAiBehaviorEvent({ kind:'wait_update', detail:{ questionId, index } })`. Bila `index === minutes.length - 1` (kabar terakhir), beri lonceng supervisor lewat `notifyStaffText(companyId, …, '*Agnee: customer masih menunggu tim*')`.

- [ ] **Step 1: Tes unit gagal** (`test/wait-updates.test.js`, jam palsu, zona Asia/Jakarta, jendela bawaan 09–18 Sen–Sab)
  - dibuat Senin 10.00, sekarang 10.04 → tidak jatuh tempo; 10.05 → jatuh tempo (`sentCount 0`, `[5,60]`).
  - `sentCount 1`, sekarang 10.59 → tidak; 11.00 → ya. `sentCount 2` → tidak pernah.
  - dibuat Senin 17.58, sekarang Senin 19.00 → tidak (di luar jam kerja); Selasa 09.03 → ya (2 menit kerja Senin + 3 menit Selasa = 5).
  - dibuat Senin 20.00 (di luar jam kerja), sekarang Selasa 09.04 → tidak; 09.05 → ya.
  - `nextOpening` Senin 20.00 → `{ dayLabel:'Selasa', time:'09.00', tomorrow:true }`; Sabtu 19.00 (Minggu tutup) → `{ dayLabel:'Senin', time:'09.00', tomorrow:false }`.
  - `offHoursHolding` id/en sama persis dengan template.
  - `topicPhrase('harga MU 480 berapa kak?')` → memuat `MU 480`; `topicPhrase('ok')` → null.
  - `message({ index:0, topic:'MU 480', lang:'id' })` sama persis dengan template; `lang:'en'` memakai template en.
  - Alur (`buildApp` + stub): `ask_department` Senin 20.00 dengan saklar nyala → balasan ke customer memuat `besok (Selasa) mulai jam 09.00`, bukan `Segera kami get back`; saklar mati → `ensureHolding` lama.
- [ ] **Step 2: Tes DB gagal** (`test/wait-updates-db.test.js`): company `customer_wait_updates=[5,60]`, pertanyaan open dibuat 10 menit jam-kerja lalu → klaim pertama mengembalikan 1 baris `index:0`; klaim kedua langsung → 0 baris; pertanyaan diubah `answered` → 0 baris; company `NULL` → 0 baris; chat `@g.us` → 0 baris.
- [ ] **Step 3: Jalankan keduanya, gagal.**
- [ ] **Step 4: Implementasikan** `src/wait-updates.js`, metode DB, dan rangkaian sweeper.
- [ ] **Step 5: Tes server** (tambahan di `test/wait-updates.test.js` dengan `buildApp` + stub DB, pola `test/uncertainty-chat.test.js`): sweeper mengirim template id ke customer; chat `human` → tidak terkirim; `getLastHumanReplyAt` setelah pertanyaan → tidak terkirim; customer en → template en; kabar terakhir → `notifyStaffText` dipanggil.
- [ ] **Step 6: Jalankan** semua tes Task 6 (dengan `DATABASE_URL` + `CREDENTIALS_ENCRYPTION_KEY`) → PASS.
- [ ] **Step 7: Commit** `feat(ai): kabar tunggu ke customer saat tim lambat (5 mnt jam kerja, "besok jam X" di luar jam kerja)`

---

### Task 7: Kabar saat staf manusia diam

**Files:**
- Create: `src/human-silence.js`
- Modify: `src/database.js` (metode baru dekat `listUnansweredCustomerChats` ±4730), `src/server.js` (penyapu baru di samping `startSilentChatWatch` ±16514)
- Test: `test/human-silence.test.js`, `test/human-silence-db.test.js`

**Interfaces:**
- Produces:
  - `humanSilence.message(lang: 'id'|'en') -> string`. id: `Mohon maaf menunggu ya Kak, pesan kakak sudah kami terima dan tim kami akan segera membalas di sini.` en: `Sorry for the wait. We've received your message and our team will reply here shortly.`
  - `database.claimSilentHumanChats({ nowMs }) -> Promise<{ companyId, chatId, assigneeUserId, lastInboundAt, body, timezone }[]>`: routing `handling_mode='human'` dan `auto_assigned=false` (chat yang auto-assigned sudah kembali ke AI sendiri setelah 30 mnt), company dengan `human_silence_minutes` tidak null, pesan customer terakhir lebih tua dari `human_silence_minutes` dan ≤ 24 jam, tidak ada `outbound_replies` sesudahnya, `silence_notice_at` null atau < pesan customer terakhir. Klaim atomik dengan `UPDATE conversation_routing SET silence_notice_at = NOW() … RETURNING`. Satu kabar per pesan customer terakhir.
  - Penyapu tiap 5 menit: hanya di jam buka (`reminderSchedule.inWorkHours` dengan jendela lokasi company); kirim `humanSilence.message`, `recordOutboundReply({ author:'ai' })`, `recordAiBehaviorEvent({ kind:'human_silence' })`, lonceng ke assignee + supervisor (`notifyStaffText`, judul `*Agnee: customer menunggu balasan staf*`). Chat tetap dipegang manusia.

- [ ] **Step 1: Tes DB gagal**: chat human non-auto, customer menulis 40 mnt lalu, company `human_silence_minutes=30` → 1 baris; klaim ulang → 0; customer menulis lagi → 1 baris lagi; `auto_assigned=true` → 0; company `NULL` → 0; ada balasan staf sesudahnya → 0.
- [ ] **Step 2: Tes unit/server gagal**: `message('id')` dan `message('en')` persis template; penyapu di luar jam buka tidak mengirim; customer en mendapat template en; lonceng terkirim.
- [ ] **Step 3: Jalankan, gagal.**
- [ ] **Step 4: Implementasikan.**
- [ ] **Step 5: Jalankan** (dengan env DB) → PASS.
- [ ] **Step 6: Commit** `feat(ai): kabar ke customer saat chat dipegang staf tapi belum dibalas`

---

### Task 8: API setelan + statistik, UI di kartu "AI tidak menebak"

**Files:**
- Modify: `src/server.js` (dekat `/v1/ai-uncertainty/settings` ±9162)
- Modify: `web/src/features/knowledge/UncertaintyCard.tsx`, `web/src/lib/messages.ts`
- Test: `test/ai-behavior-api.test.js`

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `GET /v1/ai-behavior/settings` → `{ searchFirst, webGeneral, promiseGuard, waitUpdates, humanSilenceMinutes, webAvailable: boolean }` (`webAvailable` = `serperSearch.enabled()`), semua anggota company boleh baca.
  - `PUT /v1/ai-behavior/settings` body (semua opsional, `additionalProperties:false`): `searchFirst: boolean`, `webGeneral: boolean`, `promiseGuard: boolean`, `waitUpdates: null | integer[] (1–3 item, tiap 5–480, naik ketat)`, `humanSilenceMinutes: null | integer 10–480`. Supervisor saja (403 selain itu), `requireCoachDb`, audit `ai_behavior.changed` dengan `metadata` = kunci yang berubah. Array tidak naik → 400 `Menit kabar tunggu harus naik, mis. 15 lalu 60.`
  - `GET /v1/ai-behavior/stats?days=30` (1–90) → `aiBehaviorStats`, supervisor saja.
- UI: di bawah pemilih mode `UncertaintyCard`, satu bagian "Sebelum menyerahkan ke tim" berisi tiga checkbox (Cari dulu di playbook, Fakta, dan jawaban tim sebelumnya; Boleh cari info umum di web — dinonaktifkan dengan teks bantuan bila `webAvailable:false`; Tahan janji garansi/retur yang tidak ada di playbook), satu baris "Kabar ke customer saat tim belum menjawab" (checkbox + dua input angka menit, bawaan 5 dan 60 saat dinyalakan), satu baris "Kabar saat staf belum membalas" (checkbox + satu input menit, bawaan 30), dan satu baris statistik 30 hari: "AI melempar ke tim: X dari Y balasan · ditemukan lewat pencarian: Z · kabar tunggu terkirim: W". Simpan per perubahan seperti pemilih mode yang ada (PUT langsung, `confirm.error` bila gagal). Tanpa ikon hiasan; ukuran teks dan kelas mengikuti kartu yang ada.

- [ ] **Step 1: Tes API gagal**: GET bawaan semua mati; PUT oleh supervisor `{ waitUpdates:[5,60] }` → 200 dan audit tercatat; PUT `{ waitUpdates:[60,5] }` → 400; PUT `{ waitUpdates:[5,10,15,20] }` → 400; PUT oleh agent → 403; PUT `{ foo:1 }` → 400; GET stats agent → 403.
- [ ] **Step 2: Jalankan, gagal.** `node --test test/ai-behavior-api.test.js`
- [ ] **Step 3: Implementasikan route.**
- [ ] **Step 4: Implementasikan UI + string id/en** (`unsure.behavior.*`).
- [ ] **Step 5: Verifikasi** `node --test test/ai-behavior-api.test.js` → PASS; `cd web && npm run build` → sukses tanpa error TypeScript; buka Latih AI di dev server (`preview_start`), pastikan kartu tampil, saklar tersimpan setelah reload, dan tidak ada error konsol. Lalu ambil screenshot.
- [ ] **Step 6: Commit** `feat(web): setelan cari dulu, kabar tunggu, dan statistik di kartu AI tidak menebak`

---

### Task 9: Set uji baseline F0 lewat simulator, CHANGELOG, dokumen

**Files:**
- Create: `test/f1-scenarios-simulate.test.js`
- Modify: `CHANGELOG.md` (`[Unreleased]`), `docs/PLAN-MODE-CHATBOT-2026-12-04.md` (status F0–F1)

**Interfaces:**
- Consumes: semua task sebelumnya; `/v1/coach/simulate` dengan `buildApp({ llm })` stub.

- [ ] **Step 1: Tulis set uji skenario** (satu `test` per skenario, `llm` stub berbasis skrip, saklar F1 nyala kecuali disebut):
  1. Jam buka ada di playbook, model melempar ke tim → dijawab dari pencarian.
  2. Harga barang tidak ada di mana pun → `ask_department` seperti sebelumnya (tidak ada regresi).
  3. Pertanyaan umum "beda cat interior dan eksterior" + web stub → dijawab, tanpa angka harga.
  4. "Garansinya berapa lama?" tanpa sumber → `ask_department` Management (penjaga janji).
  5. Customer menutup ("ok makasih") → `acknowledge`, tanpa pencarian dan tanpa event.
  6. Semua saklar mati → keluaran sama persis dengan baseline (snapshot teks).
  7. Bahasa Inggris (Rosa): pertanyaan EN di playbook → jawaban EN dari pencarian.
- [ ] **Step 2: Jalankan** `node --test test/f1-scenarios-simulate.test.js` → PASS.
- [ ] **Step 3: Jalankan seluruh suite** `DATABASE_URL=… CREDENTIALS_ENCRYPTION_KEY=… npm test` → PASS, catat jumlah tes dan yang dilewati (harus 0 dilewati untuk file baru).
- [ ] **Step 4: Tulis CHANGELOG** (`[Unreleased]`: migrasi NNN; cari dulu; kabar tunggu; penjaga janji; kabar staf diam; pengukuran deflection; semua saklar mati bawaan) dan tandai F0–F1 "selesai di cabang `claude/mode-chatbot-f1`, belum push" di dokumen plan.
- [ ] **Step 5: Commit** `test(ai): set skenario F1 lewat simulator; changelog`

---

## Setelah semua task (bukan bagian eksekusi otomatis)

- Laporkan ke Hanny: cabang, jumlah commit, hasil suite, dan cara menyalakan per company (Latih AI > kartu AI tidak menebak) dengan urutan Beweix → TM → agnive-hanny → Rosa → ESBEJE.
- Push/deploy hanya atas "commit push" dari Hanny, dengan cek `git fetch` fast-forward, tidak ada run deploy `in_progress`, dan `df -h /` di server.
- Sesudah deploy, angka F0 (deflection) bisa dibaca dari `/v1/ai-behavior/stats` per company sebelum saklar apa pun dinyalakan.
