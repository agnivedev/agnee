# Plan: Mode chatbot, template mode, dan "tidak bodoh tapi tidak mengarang"

Tanggal: 4 Des 2026. Status: **rencana, belum ada kode.** Dibaca dari `origin/main` d205ac1 dan data produksi 30 hari (baca saja).
Sesi: "Agnee · Mode chatbot" (dari "Agnee · Supervisor"). Cabang `claude/fix-stuck-lambat-3ba240` (WA/QR, migrasi 117) tidak disentuh; plan ini memakai migrasi **118 ke atas**.

Hanny: "ini core fixing" dan "efek nya apa ke yang sekarang berjalan". Karena itu bagian 9 (Dampak ke yang sedang berjalan) wajib dibaca sebelum fase mana pun dimulai.

---

## 1. Intent

Agnee harus berada di tengah:
- **Tidak terlalu bodoh**: tidak melempar semua hal ke tim ("saya tanyakan ke tim dulu") padahal jawabannya ada di playbook, katalog, jawaban tim sebelumnya, atau pengetahuan umum.
- **Tidak terlalu pintar**: tidak mengarang fakta company (harga, stok, kebijakan, janji) yang tidak ada di sumber.
- Urutan bila ragu: **cari dulu → kalau masih ambigu tanya tim → kalau tim lama, customer segera dikabari "sedang koordinasi dengan tim"**.
- Agnee punya **mode** (Sales, CS, nanti HR, Purchasing/Vendor, Penagihan) yang berlaku per nomor dan bisa terdeteksi per chat.
- Tiap mode punya **template bawaan Agnee yang terkunci**. User boleh **duplicate lalu membuat spin off** dibantu Agnee.
- Semua ini harus jalan sama baiknya di **model mana pun** dalam rantai company, karena model bisa dihapus vendor (gemini-2.5-flash, 3 Des).

### Keputusan Hanny (popup 4 Des)
| # | Pertanyaan | Keputusan |
|---|---|---|
| K1 | Nomor & mode | **Keduanya bisa di-setup**: mode per nomor, dan satu nomor campur dengan deteksi per chat. "Buat solusi coding dan features proper yang ga AI slop." |
| K2 | Induk template diperbarui | **Ada pilihan untuk menerapkan ke spin off**: AI menyusun usulan perubahan, user menyetujui butir mana saja yang dipakai. |
| K3 | Sumber "browsing" sebelum tanya tim | **Internal + web hanya untuk pengetahuan umum.** Harga, stok, kebijakan, dan janji company tidak pernah dari web. |
| K4 | Kabar tunggu ke customer | ~~15 menit + 1 jam~~ **diganti K8** (popup 09.50). |
| K5 | Arti "finetune" | **Paket SOP berlapis** (prompt berlapis + contoh percakapan + alat per mode + penjaga kode + uji otomatis per model), **tanpa melatih model**. |
| K6 | Mode fase pertama | **Sales + CS.** HR, Purchasing/Vendor, dan Penagihan menyusul. |
| K7 | Klien lama | **Tetap `standard`, dipindah satu per satu** (pemetaan otomatis yang bisa dibatalkan, shadow, simulate, nyala atas perintah Hanny). |
| K8 | Anti halu (popup 09.50) | **Tangga 3 langkah**: (1) cari sendiri di playbook/katalog/data, (2) tanya balik customer **sekali** kalau ambigu, (3) baru tanya tim lewat Tasks/grup departemen. Kabar "lagi aku cek sama tim" mengikuti jam kerja: **di jam kerja setelah 5 menit** tanpa jawaban tim; **di luar jam kerja AI langsung bilang tim menjawab besok dengan jam yang jelas.** |
| K9 | Persona | **Satu nama per company**; gaya bicara menyesuaikan mode: customer hangat/menjual, karyawan formal, vendor tegas. |
| K10 | Mode per chat | **Daftar kontak karyawan/vendor di Agnee (bisa impor)**: nomor terdaftar langsung masuk mode itu. Nomor lain ditebak AI dari isi chat, default Sales/CS. |
| K11 | Tasks | **Dua arah sekaligus**: AI memberi tugas ke manusia dan manusia memberi tugas ke AI, di atas fondasi Tasks yang ada. |
| K12 | Departemen | **Bereskan 8 temuan audit grup ESBEJE 18 Nov dulu**, sebelum mode baru. |
| K13 | Follow-up | **Desain general 29 Nov disetujui**: 1 kartu = 1 tahap Funnel, maks 3 pesan, jeda makin panjang, 08–20, berhenti saat stop/menolak/dipegang manusia (`docs/handover/HANDOVER-SISTEM-20261129-FOLLOWUP-GENERAL.md`). |
| K14 | Cara kerja | **Tiap fase dikerjakan di sesi terpisah.** Bagian 8 memuat lingkup, file, tes, dan dampak per fase. |

### Goals
- Turunkan balasan "lempar ke tim" yang sebenarnya bisa dijawab, tanpa menaikkan karangan.
- Customer tidak pernah menunggu lebih dari ±15 menit (jam buka) tanpa kabar saat AI sedang menunggu tim.
- Mode Sales/CS berupa paket yang bisa dipasang, di-spin off, diuji, dan diperbarui dengan aman.
- Perilaku sama di semua model dalam rantai, dibuktikan oleh set uji per mode.

### Non-goals (fase ini)
- Fine-tuning model sungguhan.
- Mode HR, Purchasing/Vendor, Penagihan (desainnya disiapkan, isinya fase 6).
- Mengubah WA/QR, pairing, atau kirim per koneksi (milik sesi lain).

### Anti-goals (gagal walau "jalan")
- Balasan klien yang sedang berjalan berubah gaya tanpa diminta Hanny.
- AI mengutip angka atau kebijakan dari web sebagai janji toko.
- Customer dibanjiri pesan "masih kami cek" (lebih dari 2 per pertanyaan, atau di luar jam buka).
- Nama model, vendor, atau harga token tampil di layar pelanggan (`src/model-tiers.js`).
- UI yang terlihat seperti template AI generik (kartu gradien, ikon hiasan, teks kosong). Layar baru mengikuti pola Latih AI yang sudah ada.

---

## 2. Kondisi sekarang (bukti kode)

### 2.1 Alur balasan
- `generateAutoReply` (`src/server.js` ±3521) → `buildReplyContext` (±2643) merakit prompt: knowledge FAQ, ringkasan chat, **produk ditentukan dulu** (`resolveConversationProduct`) lalu `database.getPlaybookContext(companyId, { productId })`, Fakta, pembayaran, katalog, harga DealPOS, lokasi, ongkir, promo, funnel member, **blok mode**, dan aturan percakapan (`src/reply-style.js` ±651).
- `generateWithEscalation` (±3329): model utama → kontrak keluaran (`enforceReplyContract`) → penjaga → bila gagal, model eskalasi (rantai `companies.ai_model_chain`, `MAX_TOKENS` 2000 untuk percobaan kedua).
- `guardUncertainty` (±3378) memakai `src/uncertainty-guard.js`: topik **harga, stok, ongkir, transfer, waktu_kirim, diskon, order**. Kalau tidak yakin, `chooseAction` → `ask_customer` / `ask_department` / `notify_staff` / `handoff`. **Tidak ada langkah "cari dulu".**
- Skor keyakinan shadow (`src/confidence-score.js`, migrasi 105) dicatat, tetapi tidak mengubah balasan.
- Simulator `/v1/coach/simulate` (±8330) sejalur dengan `generateAutoReply`. Tes menyuntik `llm` palsu lewat `buildApp({ llm })` (`test/auto-reply-simulate.test.js`).
- **Tidak ada prompt caching** (`src/llm-service.js` tidak memakai `cache_control`).

### 2.2 Mode yang sudah ada tapi belum dipakai
- `src/agent-modes.js`: `standard | sales | cs | internal_ops`, disimpan per nomor (`whatsapp_connections.agent_mode`). Panduan tambahan per company ada di `agent_mode_instructions`. `internal_ops` punya aturan percakapan sendiri dan tidak melewati penjaga/eskalasi.
- Template bawaan hanya satu: `ops-antar-departemen`.
- Produksi: **15 dari 15 nomor `standard`**, 1 baris `agent_mode_instructions`, **0** `company_templates`.

### 2.3 Template & KS
- `src/company-templates.js`: potret playbook/Fakta/brief/departemen/identitas/mode milik company sendiri (simpan, pratinjau diff, pasang dengan undo). Tidak ada induk dari Agnee, versi, atau kunci.
- KS (`knowledge/ks/funneling-closing/`, `src/ks-package.js`, `src/ks-simulation.js`): **pola yang Hanny minta sudah ada untuk closing**, yaitu `general/` dari Agnee (terkunci), `specific.json` isian company, `simulation/scenarios.json` sebagai gerbang. Produksi: **0 instalasi KS**.
- `src/playbook-import.js` HEADING_RULES memetakan heading ke jenis (compliance, handoff, followup, objection, discovery, closing, qna, persona). Bisa dipakai untuk memetakan playbook lama ke bagian mode pack.

### 2.4 Departemen dan tim lambat
- `ask_department` / `ask_third_party` (`src/department-ask.js`), pertanyaan kembar ≤3 jam dipakai ulang, jawaban grup longgar dicocokkan LLM.
- Pengingat ke departemen pada 120 dan 480 menit jam buka (`src/reminder-schedule.js`). **Customer hanya dapat kabar "belum bisa kami pastikan" di pengingat terakhir** (`unresolvedCustomerNotice`, ±8 jam kerja). Di antara keduanya, customer diam.
- Web: `jina-search.js` hanya dipakai untuk membaca gambar. `serper-search.js` dan `serper-places.js` dipakai di `price-lookup.js` dan `address-check.js`. Tidak ada alat "cari info" umum.

### 2.5 Data produksi 30 hari (baca saja)
| Ukuran | Angka |
|---|---|
| Balasan AI yang berbunyi "kami pastikan/teruskan ke tim" | ESBEJE 36/411 (9%), agnive-hanny 22/411 (5%), Bull Babe 4/41, Beweix 2/143 |
| Kejadian "AI tidak yakin" | ESBEJE 29 ask_department + 3 ask_customer; lainnya notify_staff 1–2 |
| Topik tidak yakin | harga 20, ongkir 6, transfer 5, order 4, stok 2, diskon 1 |
| Pertanyaan departemen | 24 terjawab (rata-rata **271 menit**), **27 tidak pernah terjawab**, 1 kedaluwarsa |
| Skor keyakinan shadow | send 516, hold 329 (**38%**), safe 9 |

| Company | AI | Docs / ukuran playbook | Produk | Fakta | Lainnya |
|---|---|---|---|---|---|
| beweix-digital | nyala | 32 / 39 rb char | 4 | 0 | 2 broadcast, rantai default |
| bull-babe-capital | nyala | 7 / 38,6 rb | 0 | 0 | funnel member WA, 2 nomor |
| tradersmastermind | nyala | 8 / 20,9 rb | 0 | 57 | |
| agnive-hanny | nyala | 14 / 16,9 rb | 1 | 0 | playbook pinjol |
| esbeje | **mati** | 8 / 26 rb | 0 | 8 | DealPOS, Lalamove sandbox, departemen |
| citilux | mati | 0 | 0 | 0 | 1 aturan otomasi |
| al-gold-fx | mati | 7 / 7,8 rb | 0 | 0 | |

Kesimpulan: masalah "bodoh" terbesar ada di ESBEJE (harga/ongkir yang dilempar ke tim, lalu tim tidak menjawab separuhnya). Masalah "pintar" sudah pernah terjadi (harga dikarang 28 Okt, Mansur mengarang kode mitra) dan sekarang ditahan penjaga kode. Playbook terbesar ±39 rb karakter (±10 rb token) masuk utuh per pesan, kecuali bagian produk.

---

## 3. Gap terhadap 5 butir Hanny

| Butir | Gap |
|---|---|
| 1. Tidak bodoh, tidak mengarang, cari dulu, kabar tunggu | (a) Tidak ada langkah cari sebelum `ask_department`. (b) Jawaban departemen lama hanya dipakai ulang untuk pertanyaan kembar ≤3 jam, belum sebagai sumber umum. (c) Web tidak tersedia untuk pertanyaan umum. (d) Tidak ada kabar ke customer antara menit 0 dan jam ke-8. (e) Penjaga hanya mengenal 7 topik niaga; kebijakan/janji lain bergantung pada prompt. (f) Belum ada ukuran "terlalu cepat menyerah" (deflection). |
| 2. Mode bawaan yang bisa di-finetune user | Mode ada di kode tapi tak terlihat dan tak dipakai; panduan mode hanya teks bebas 8000 karakter; tidak ada contoh percakapan, daftar alat, atau set uji per mode. |
| 3. Edisi per kegunaan + auto-detect | Mode hanya per nomor; tidak ada mode per chat, deteksi, atau ganti manual di inbox. Mode tidak mengatur alat, follow-up, broadcast, atau Funnel. |
| 4. Template general terkunci + duplicate/spin off | Pola ada di KS (closing saja). `company-templates` tidak punya induk, versi, kunci, atau usulan pembaruan. |
| 5. Kerja sama dengan model LLM | Prompt satu blok besar tanpa urutan stabil (tak bisa di-cache), tanpa anggaran token per lapisan, tanpa retrieval untuk Fakta/topic non-produk, tanpa set uji kepatuhan per model. |

---

## 4. Pendekatan

| | Pendekatan | Untung | Rugi |
|---|---|---|---|
| **A (dipilih)** | **Mode pack berformat KS**: induk di repo `knowledge/modes/<mode>/` (berversi, ikut CI), spin off company di DB sebagai salinan yang mencatat versi induk; pembaruan induk → usulan AI per bagian → user setujui per butir. | Meneruskan pola KS + gerbang simulasi yang sudah live; induk teruji di CI; riwayat di git; cocok dengan K2. | Mengubah induk butuh deploy. |
| B | Semua template di DB, diedit dari /superhuman | Ubah induk tanpa deploy | Tanpa riwayat git, tanpa uji CI untuk induk; salah ketik menyebar ke semua company |
| C | Perluas `company-templates` saja | Kode paling sedikit | Tak ada induk terkunci, versi, atau usulan pembaruan; tidak memenuhi butir 4 |

"Finetune" (K5): paket SOP berlapis, bukan melatih model. Alasannya untuk Hanny: model bisa dihapus vendor kapan saja (gemini 3 Des), harga dan stok berubah harian sehingga tetap harus lewat prompt, fine-tuning mengunci ke satu vendor dan harus diulang tiap ganti model, dan data chat berlabel per mode belum ada.

---

## 5. Desain

### 5.1 Lapisan prompt (butir 5)
Urutan dari **paling stabil** ke **paling berubah**, supaya bagian atas bisa di-cache:

| Lapisan | Isi | Siapa yang mengubah | Anggaran kasar |
|---|---|---|---|
| L0 Aturan Agnee | aturan percakapan bawaan, larangan mengarang, format, bahasa | Agnee (kode), terkunci | ±1,5 rb token |
| L1 Mode pack | peran, alur, batas, contoh percakapan (2–4 few-shot), cara eskalasi | Agnee (induk) / spin off company | ±2 rb |
| L2 Identitas & playbook umum company | persona, brief, `umum` | company | ±3 rb |
| L3 Topic/produk relevan | hanya topic/produk yang terpilih untuk pesan ini | company | ±4 rb |
| L4 Fakta relevan | 10–20 Fakta teratas hasil retrieval | company | ±1,5 rb |
| L5 Panduan alat | hanya alat yang diizinkan mode ini | kode | ±2 rb |
| L6 Konteks chat | ringkasan, tahap Funnel, batasan dari staf, data integrasi (harga, lokasi, promo) | runtime | sisa |

- **Total target ≤14 rb token** (sekarang ±19 rb). Bila lewat anggaran, yang dipangkas L4 lalu L3, tidak pernah L0/L1. Panjang tiap lapisan dicatat di log supaya bisa dipantau.
- **Retrieval L3/L4**: tahap 1 leksikal (pakai `src/fuzzy.js` + `resolveConversationProduct` yang ada, diperluas ke semua dokumen topic dan Fakta, ditambah topic yang dipakai di 3 giliran terakhir). Embedding baru dipertimbangkan bila tahap 1 terbukti meleset (diukur oleh set uji).
- **Prompt caching**: L0–L2 dibuat identik antar-pesan dalam satu company+mode. Untuk model Anthropic lewat OpenRouter, pasang `cache_control` di akhir L2. Model OpenAI meng-cache prefix otomatis bila ≥1024 token. Ini menurunkan biaya dan latensi tanpa mengubah perilaku.
- `MAX_TOKENS` keluaran tetap 2000 (eskalasi). Balasan normal dibatasi gaya (pendek), bukan token.

### 5.2 Mode per nomor dan per chat (butir 2, 3, K1)
- **Per nomor**: `whatsapp_connections.agent_mode` tetap menjadi mode bawaan. Nilai baru dari mode pack (`sales`, `cs`, nanti `hr`, `purchasing`, `collection`) plus `standard` dan `internal_ops` yang ada.
- **Per chat** (tabel baru `conversation_modes`): `mode`, `source` (`number` | `detected` | `manual`), `confidence`, `detected_at`, `locked_by_user_id`.
- **Deteksi** per nomor: saklar `off` (bawaan) | `suggest` (chip di inbox, staf klik) | `auto`.
  1. Aturan pasti dulu (kode): pengirim terdaftar sebagai anggota/pihak ketiga → `internal_ops`/`purchasing`; chat punya order/transfer/member aktif → `cs`; chat dari broadcast/iklan → `sales`.
  2. Bila belum pasti: klasifikasi LLM murah satu kali di pesan pertama (dan ulang hanya bila topik bergeser jelas), keluaran `{ mode, confidence }`.
  3. Pindah otomatis hanya bila confidence ≥ ambang dan mode tujuan aktif di nomor itu. Pilihan manual staf mengunci chat (deteksi tidak menimpa).
- **Mode mengatur lebih dari prompt** (`mode pack.manifest`): alat yang diizinkan, apakah follow-up/broadcast berlaku, apakah penjaga harga/ongkir aktif, aturan percakapan mana (standar vs ops), serta tahap Funnel yang relevan.

### 5.3 Mode pack, duplicate, spin off, pembaruan induk (butir 4, K2)
**Induk Agnee** di repo, format seperti KS:
```
knowledge/modes/sales/
  mode.json          # code, version, label, tools, follow_up, guards, locked sections
  general/role.md    # peran dan batas
  general/flow.md    # alur percakapan (discovery → penawaran → closing)
  general/escalation.md
  examples/*.json    # contoh percakapan (few-shot) per situasi
  simulation/scenarios.json   # set uji kepatuhan mode ini
```
- Induk tampil di Latih AI > **Mode** dengan label "Bawaan Agnee · v1.2", tidak bisa diedit (tombol: Pakai, Duplicate).
- **Duplicate** = salinan ke tabel `mode_packs` (company) dengan `base_code` + `base_version`. Semua bagian bisa diedit kecuali yang ditandai `locked` di `mode.json`. Usulan: aturan anti-mengarang dan cara eskalasi tetap terkunci; gaya, alur, contoh, dan istilah bebas.
- **Spin off dibantu Agnee**: di Latih AI, user menulis kebutuhannya ("sales untuk properti, closing lewat survei lokasi"). Agnee menyusun draf bagian per bagian dari induk + playbook company. Draf **wajib lulus simulasi** (skenario induk + skenario yang diusulkan Agnee) sebelum bisa dipasang, sama seperti gerbang KS.
- **Induk diperbarui** (K2): saat deploy membawa versi induk baru, untuk tiap spin off dibuat `mode_pack_update_proposals`. AI menyusun usulan per bagian: "bagian ini berubah di induk, ini usulan penerapannya ke versi Anda", dengan diff. User mencentang butir yang dipakai, jalankan simulasi, lalu terapkan. Yang tidak dicentang tetap seperti sekarang. Pilihan "terapkan ke semua spin off saya" tersedia, tetapi tetap lewat layar persetujuan.
- Tiap penerapan membuat versi baru `mode_pack_versions`; **Kembalikan ke versi sebelumnya** satu klik.

**Hubungan mode pack dengan playbook company** (satu sumber kebenaran, tanpa isi ganda di prompt):
- Mode pack (L1) hanya berisi **perilaku peran**: peran, alur, batas, cara eskalasi, contoh percakapan. Fakta, produk, harga, persona, dan kebijakan company **tetap di playbook** (L2–L4) dan tidak pernah disalin ke pack.
- Bila playbook company punya bagian perilaku sendiri (jenis `handoff`, `followup`, `objection`, `discovery`, `closing` menurut HEADING_RULES), bagian playbook itu yang menang atas bagian pack yang sejenis, dan bagian pack yang sejenis **tidak dimasukkan** ke prompt (seperti `KS_PRECEDENCE`, tapi tanpa dobel token).
- "Memetakan playbook lama" artinya Agnee mengusulkan spin off yang mengambil bagian perilaku tadi. Bila user menyetujui, bagian itu **dipindah** ke spin off (dokumen playbook mendapat versi baru tanpa bagian itu, jadi bisa dibatalkan lewat riwayat versi). Tanpa persetujuan, tidak ada yang dipindah.

**Unit pemakaian pack**: per nomor, per mode. Tabel `whatsapp_connection_modes` (connection_id, mode, pack_id, is_default): satu nomor bisa mengaktifkan beberapa mode (mis. Sales bawaan + CS), masing-masing menunjuk satu pack (induk Agnee atau spin off). Satu company boleh punya beberapa spin off Sales (mis. nomor ID dan nomor EN). Deteksi per chat hanya boleh pindah ke mode yang aktif di nomor itu.

**Bahasa**: format induk berdimensi bahasa sejak awal (`general/<lang>/`, `examples/<lang>/`, skenario punya `lang`). F3 mengirim Sales dan CS dalam **id dan en**, karena nomor Filipina Rosa membalas dalam bahasa Inggris.

**Biaya usulan AI**: usulan pembaruan induk dan draf spin off dibuat **saat user membuka** lencana "Ada versi baru" atau menekan "Buat spin off", bukan otomatis saat deploy untuk semua tenant. Biayanya diperlakukan seperti Coach (tidak memotong kuota AI pelanggan) dan tercatat di laporan biaya /superhuman.

### 5.4 Cari dulu sebelum tanya tim (butir 1, K3)
Langkah baru di antara "penjaga menilai tidak yakin" dan "tanya departemen":

1. **Cari internal** (kode, tanpa LLM tambahan bila bisa): semua topic playbook (bukan hanya produk aktif), Fakta, katalog/DealPOS (`cek_harga` yang ada), **jawaban departemen sebelumnya** (`department_questions` answered, tanpa batas 3 jam, dicocokkan per barang/topik), usulan knowledge yang sudah disetujui, dan riwayat chat ini.
2. **Web hanya untuk pengetahuan umum**: alat baru `cari_info_umum` (Serper) untuk kelas topik `umum` (cara pakai, spesifikasi merek, istilah, perbandingan bahan). **Dilarang** untuk harga, stok, ongkir, transfer, order, diskon, kebijakan, jadwal, atau janji. Hasil web diberi penanda internal; penjaga harga/janji memperlakukan angka dari web sebagai **bukan sumber**.
3. Bila hasil ditemukan → giliran diulang dengan hasil itu sebagai konteks (satu kali, dicatat di `tool_journal`).
4. Bila tetap ambigu ke customer → `ask_customer` (satu pertanyaan spesifik), **maksimal sekali per topik** (K8): kalau AI sudah bertanya balik soal topik yang sama dalam 3 giliran terakhir dan customer sudah menjawab, langkah berikutnya tanya tim, bukan bertanya lagi. Bila ambigu ke company → `ask_department`.

**Ukuran "terlalu bodoh"**: detektor kode untuk balasan yang menunda ("saya tanyakan tim dulu") padahal (a) tidak ada `ask_department` yang dipanggil, atau (b) langkah 1 menemukan jawaban. Detektor ini memaksa regenerasi (memperluas `noEmptyDelay` yang ada) dan dicatat sebagai `deflection` di laporan supervisor. Target: turun dari 9% (ESBEJE) ke <3% tanpa naiknya kejadian penjaga harga.

### 5.5 Kabar tunggu ke customer (K8)
- **Ditanya di jam kerja** (jam buka lokasi, fallback 09–18 Sen–Sab dari `reminder-schedule.js`): kalimat tunggu seperti sekarang (`ensureHolding`). Bila **5 menit** tanpa jawaban tim → kabar 1 yang menyebut topiknya, mis. "Soal stok MU 480 lagi aku cek sama tim ya Kak, sebentar lagi aku kabari." Kabar 2 opsional di menit 60 (bawaan nyala, bisa dimatikan). **Maksimal 2 kabar per pertanyaan.**
- **Ditanya di luar jam kerja**: kalimat tunggu langsung diganti kalimat yang menyebut kapan tim menjawab, dengan jam yang jelas dari jadwal buka berikutnya: "Tim kami sudah di luar jam kerja, Kak. Jawabannya aku kabari **besok (Selasa) mulai jam 09.00** ya." Kalau buka berikutnya bukan besok, sebut hari: "**Senin mulai jam 09.00**". Tidak ada kabar tambahan di luar jam kerja; hitungan 5 menit mulai saat jam kerja dibuka.
- Tidak dikirim bila: jawaban sudah masuk, staf manusia sudah membalas sejak pertanyaan dibuat, atau chat dipegang manusia. Supervisor dilonceng bersamaan dengan kabar terakhir.
- Kabar terakhir "belum bisa kami pastikan" tetap seperti sekarang di pengingat terakhir.
- Pengaturan per company: `customer_wait_updates` (bawaan saat dinyalakan `[5, 60]`, maksimal 3 angka) dan saklar **mati bawaan**.
- Kalimat kabar diambil dari template per bahasa (id/en) dengan topik dari pertanyaan, bukan LLM bebas. Sapaan aku/kami mengikuti identitas AI company.

### 5.6 Penjaga kode vs prompt
Prinsip yang sudah terbukti (riwayat kosong, "menanyakan balik maksud", harga dikarang): **aturan yang pernah lolos di prompt saja harus ditegakkan kode.** Yang ditambah:
- Penjaga **kebijakan/janji** (garansi, retur, refund, jadwal, "pasti"): kalimat janji harus punya sumber di L1–L4 atau hasil alat, kalau tidak dibuang/ditanyakan. Sama polanya dengan penjaga harga.
- Penjaga **web bukan sumber** (5.4 butir 2).
- Penjaga **deflection** (5.4).
- Penjaga per mode diatur di `mode.json` (mis. CS: tidak menawarkan produk baru kecuali ditanya; Sales: satu ajakan per giliran).
- Prompt tetap menjelaskan aturan yang sama supaya model jarang melanggar. Kode adalah jaring terakhir.

### 5.7 Kesamaan perilaku lintas model
- **Set uji standar per mode** = `simulation/scenarios.json` induk (±20 skenario: pertanyaan di playbook, di luar playbook, harga tak ada, pertanyaan umum, keluhan, customer marah, ambigu, minta diskon, dst.) + harapan berbasis aturan (wajib/dilarang mengandung, alat yang harus dipanggil, tindakan penjaga).
- Dua cara jalan:
  1. **Stub (CI, gratis)**: `buildApp({ llm })` dengan jawaban rekaman per skenario, menguji jalur kode, penjaga, alat, dan susunan prompt.
  2. **Model asli (manual, berbayar)**: tombol di /superhuman "Uji kepatuhan model" yang menjalankan set uji ke tiap model di rantai company lewat `/v1/coach/simulate`. Hasil: skor per model per mode. Karena saldo OpenRouter tipis, jalannya hanya atas perintah Hanny, dan ditampilkan perkiraan biaya sebelum jalan (layar superhuman saja).
- Model yang gagal ambang di suatu mode tidak boleh dipilih untuk mode itu (peringatan di Pengaturan AI). Di layar pelanggan hanya tampil tingkatan Low/Medium/High/Top-end (`src/model-tiers.js`).

### 5.8 Persona: satu nama, gaya per mode (K9)
- Nama dan identitas tetap satu per company (`companies.ai_identity` + persona di playbook). Yang berbeda per mode hanya **gaya**: blok `tone` di `mode.json` tiap pack (customer: hangat dan menjual; karyawan/`internal_ops`: formal dan lugas; vendor/`purchasing`: tegas dan sopan).
- Layar persona terstruktur di Latih AI: nama, sapaan ke customer (Kak/Bapak-Ibu), aku/saya/kami, emoji boleh/tidak, dan pratinjau satu kalimat per mode. Persona di playbook lama tetap dibaca; layar ini menulis ke lapisan L2.

### 5.9 Kontak karyawan & vendor (K10)
- Fondasi sudah ada: anggota departemen (`company_members.whatsapp_number`) dan pihak ketiga (`third_parties`). Yang ditambah: satu layar **Kontak** (Pengaturan) yang menggabungkan keduanya, dengan peran `karyawan` | `vendor` | `mitra`, impor CSV/vCard (nama, nomor, peran, departemen), dan normalisasi nomor (+62, LID).
- Penentuan mode per chat (urutan): kontak terdaftar → mode dari perannya (karyawan → `internal_ops`, vendor → `purchasing` ketika F6 ada, sebelum itu `internal_ops`); pilihan manual staf; tebakan AI dari isi chat (hanya untuk nomor tak dikenal), default Sales/CS sesuai mode nomor.

### 5.10 Tasks dua arah (K11)
**Yang sudah ada** (origin/main): Tasks = penugasan **chat** ke orang (`conversation_routing.assignee_user_id`, `/v1/tasks`, notifikasi `createTaskNotification`, SLA jam kerja `src/sla.js`). AI bisa menyerahkan chat ke manusia dengan catatan (kartu serah-terima) dan bertanya ke departemen (`department_questions`, pengingat, relay jawaban).
**Yang ditambah:**
- **Task bebas** yang tidak terikat chat, atau terikat chat sebagai rujukan: tabel `tasks` (judul, isi, `assignee_kind` user|department|ai, `assignee_id`, `chat_id` opsional, `due_at`, status open/done/cancelled, `created_by_kind` user|ai, hasil). Pertanyaan departemen dari AI tampil sebagai task (`kind='department_question'`, menunjuk `department_questions.id`) tanpa memindahkan datanya.
- **AI → manusia**: AI membuat task dengan alat `buat_tugas` (mis. "cek transfer Rp 1,2 jt dari Budi", tenggat, departemen). SLA dan lonceng memakai `src/sla.js` yang ada. Jawaban/penyelesaian task bisa di-relay ke customer lewat jalur relay departemen yang ada.
- **Manusia → AI**: staf membuat task untuk AI dari inbox atau layar Tasks: "follow up Budi besok jam 10", "kirim penawaran ke Lead ini", "tanyakan stok ke vendor X". AI mengeksekusi di jam yang ditentukan lewat penyapu, memakai jalur balasan biasa (penjaga, pagar chat duluan, jeda), lalu menulis hasil di task. Tindakan yang keluar dari Agnee (kirim WA ke Lead yang belum pernah chat, broadcast) tetap butuh persetujuan sesuai pagar yang ada.
- Satu layar **Tasks** dengan filter "untuk saya", "untuk AI", "dari AI", dan "per departemen".

### 5.11 Follow-up general (K13)
Mengikuti dokumen 29 Nov yang sudah disetujui: `availableStages` per company, brief tahap umum yang tidak khas toko bangunan, 1 kartu = 1 tahap Funnel berisi maksimal 3 pesan dengan jeda makin panjang, jam kirim 08–20, berhenti saat customer minta stop/menolak/chat dipegang manusia, satu tombol simpan, dan `follow_up_plans` + kolom `stage`. Kelak mode mengatur apakah follow-up berlaku (CS tidak).

---

## 6. Data & migrasi (nomor final diambil tiap sesi fase saat mulai; nama file di bawah hanya ilustrasi)
- `118_mode_packs.sql`: `mode_packs` (id, company_id, base_code, base_version, name, sections jsonb, locked jsonb, status draft/active, created_via manual/ai), `mode_pack_versions`, `mode_pack_update_proposals` (pack_id, from_version, to_version, items jsonb, status).
- `119_conversation_modes.sql`: `conversation_modes` (company_id, chat_id, mode, source, confidence, locked_by_user_id, updated_at); `whatsapp_connection_modes` (connection_id, mode, pack_id, is_default); `whatsapp_connections.mode_detection` (`off|suggest|auto`, bawaan `off`). `whatsapp_connections.agent_mode` lama tetap dibaca sebagai mode bawaan bila belum ada baris `whatsapp_connection_modes`.
- P2: `companies` (setelan perilaku AI), `department_questions.customer_updates_sent`, `ai_behavior_events`; rinciannya di rencana implementasi P2.
- P4: `tasks`. P5: peran kontak + persona terstruktur.
- `companies.prompt_layout` (`v1` | `v2`, bawaan `v1`) untuk lapisan baru (5.1).
- Semua saklar baru **mati bawaan**. Tanpa backfill yang mengubah perilaku.

## 7. UI (mengikuti pola Latih AI dan Pengaturan yang ada; tanpa hiasan)
- **Latih AI > Mode** (tab ketiga di samping Playbook dan Template): daftar induk Agnee (terkunci, versi) dan spin off company; aksi Pakai / Duplicate / Buat spin off dengan Agnee / Riwayat versi / Kembalikan. Editor per bagian dengan tanda gembok pada bagian terkunci. Panel Uji AI yang sudah ada dipakai untuk simulasi.
- **Pembaruan induk**: lencana "Ada versi baru" → layar persetujuan per butir (diff kiri/kanan, centang, tombol Simulasikan lalu Terapkan).
- **Pengaturan > WhatsApp** per nomor: Mode bawaan (pilih pack) + Deteksi per chat (Mati / Usulkan / Otomatis).
- **Inbox**: chip mode di kepala percakapan; klik untuk ganti (mengunci chat); chip usulan bila deteksi `suggest`.
- **Pengaturan > AI**: Kabar tunggu ke customer (saklar + menit), Cari dulu sebelum tanya tim (saklar), Web untuk pengetahuan umum (saklar).
- **Laporan supervisor**: deflection, kabar tunggu terkirim, waktu jawab tim, per mode.
- Istilah `Funnel`, `Lead`, `Qualified` tidak diterjemahkan.

---

## 8. Fase per sesi (K14)

Tiap fase = satu sesi dan satu worktree dari `origin/main` terbaru, deploy sendiri, saklar mati bawaan. Nomor migrasi diambil saat fase mulai (cek `ls db/migrations | tail -1` di `origin/main`), bukan dipesan di sini. Fase yang menyentuh file yang sama dikerjakan berurutan.

| # | Fase | Lingkup | File utama | Tes | Dampak ke klien berjalan | Bergantung pada |
|---|---|---|---|---|---|---|
| **P1** | Perbaikan departemen (audit ESBEJE 18 Nov) | Cocokkan 8 temuan dengan `origin/main` (sebagian sudah diperbaiki: 462a6c5 template silent + pengingat 4→2, fbb28bd "sudah masuk"), lalu bereskan sisanya: relay salah konteks dan pertanyaan lanjutan tanpa pertanyaan baru, catatan internal bocor, balasan ganda (kalimat tunggu bertumpuk), pelanggaran playbook (tawaran saat pertanyaan menggantung, perkenalan berulang), pertanyaan ditutup saat customer datang/ditangani manual, alamat desa (OSM) | `src/department-ask.js`, `src/group-answer-match.js`, `src/non-customer-guard.js`, `src/uncertainty-guard.js` (`compose`), `src/reply-style.js`, `src/address-check.js`, `src/server.js` (relay, sweeper) | Unit per temuan + `uncertainty-chat`, `simulate-department-dry`, tes relay grup; kasus nyata audit sebagai fixture anonim | Paling terasa di ESBEJE (grup Management/Finance), klien lain hanya bila punya departemen. Tidak ada saklar baru untuk perbaikan bug; perubahan teks ke customer **[BREAKING ringan]**: lebih sedikit kalimat ganda | — |
| **P2** | F0–F1 core fix | Ukur deflection; tangga 3 langkah (cari dulu, tanya balik sekali, baru tim); web umum; penjaga janji; kabar tunggu 5 mnt jam kerja / langsung "besok jam X" di luar jam kerja; kabar saat staf diam | Lihat `docs/superpowers/plans/2026-12-04-mode-chatbot-f0-f1.md` | Lihat rencana implementasi | Lihat 9.1; semua saklar mati bawaan | P1 (file yang sama: `department-ask`, `uncertainty-guard`, sweeper) |
| **P3** | Follow-up general | Desain 29 Nov (5.11) | `src/follow-up*.js`, `web/src/features/settings/FollowUpSection.tsx`, migrasi `follow_up_plans.stage` | Unit `resolveStage`/pemilihan jadwal, tes Postgres migrasi, draf follow-up company tanpa order | Hanya TM yang follow-up-nya nyala; jadwal lama tetap dibaca (fallback tahap → bawaan) | — (bisa paralel dengan P1/P2, file berbeda) |
| **P4** | Tasks dua arah | 5.10 | migrasi `tasks`, `src/tasks.js` baru, `src/sla.js`, `src/server.js` (`/v1/tasks*`, penyapu task AI, alat `buat_tugas`), `web/src/features/tasks/*` | Unit penjadwalan dan eksekusi task AI (stub LLM), tes Postgres, alur simulate: AI membuat task untuk Finance | Tasks chat lama tetap; layar Tasks mendapat filter baru; eksekusi task oleh AI mati bawaan per company | P2 (memakai tangga dan kabar tunggu) |
| **P5** | Persona + kontak karyawan/vendor | 5.8, 5.9 | `src/reply-style.js` (identitas), migrasi kontak/peran, `web/src/features/settings/*` (Kontak, Persona), impor CSV/vCard | Unit normalisasi nomor + impor, tes Postgres, simulate persona per mode | Persona lama tetap dibaca; kontak baru hanya memengaruhi chat dari nomor terdaftar, dan hanya setelah mode per chat (P8) aktif | — |
| **P6** | F2 lapisan prompt | 5.1 | `src/server.js` `buildReplyContext`, `src/llm-service.js` (cache), modul baru `src/prompt-layers.js` | Unit anggaran token dan retrieval, putar ulang offline v1 vs v2 | `prompt_layout` tetap `v1` sampai dinyalakan per company **[BREAKING saat v2]** | P2 |
| **P7** | F3 mode pack Sales + CS | 5.3 | `knowledge/modes/{sales,cs}/` (id+en), `src/mode-packs.js`, migrasi `mode_packs*`, `web/src/features/knowledge/ModeTab*` | Unit pack loader dan kunci, gerbang simulasi, `ks-simulation` | Nomor tetap `standard` sampai dipasang | P5, P6 |
| **P8** | F4 mode per chat | 5.2 + penentuan dari kontak (5.9) | migrasi `conversation_modes`, `whatsapp_connection_modes`, `src/mode-detect.js`, inbox chip | Unit aturan deteksi, simulate per mode, tes funnel Rosa tetap jalan | Deteksi `off` bawaan **[BREAKING bila auto]** | P5, P7 |
| **P9** | F5 pembaruan induk | 5.3 bagian pembaruan | `src/mode-pack-updates.js`, layar persetujuan | Unit diff per butir, simulate sebelum terapkan | Hanya company yang punya spin off | P7 |
| **P10** | F6 mode baru | HR, Purchasing/Vendor, Penagihan | `knowledge/modes/{hr,purchasing,collection}/` | Set skenario per mode | Hanya nomor/kontak yang dipasang | P7, P8 |
| **P11** | F7 uji kepatuhan model | 5.7 | `/superhuman`, `scripts/model-compliance.js` | Stub di CI; model asli atas perintah Hanny | Tidak ada | P7 |

**Status P2 (6 Des 2026): LIVE `b278a97` (run 47671445419, migrasi 118), semua saklar mati bawaan; lihat `docs/P2-CORE-FIX-F0-F1.md`.**

**Status P3 (7 Des 2026): selesai di cabang `claude/p3-followup-general-14b0cc` (migrasi 120), belum di-push; kartu tahap otomatis sesuai fitur company, brief tahap umum, jadwal per tahap, satu tombol simpan. Lihat `docs/P3-FOLLOWUP-GENERAL-2026-12-07.md`.**

**Status P4 (6 Des 2026): selesai di cabang `claude/p4-tasks-b73d96` (migrasi 119), di-push ke main 7 Des siang bersama sinkron dokumen; lihat `docs/P4-TASKS-2026-12-06.md` (4 keputusan menunggu Hanny, default konservatif terpasang).**

Urutan yang disarankan: **P1 → P2 → P4**, dengan P3 dan P5 paralel di sesi lain, lalu P6 → P7 → P8, dan P9–P11 menyusul.

## 9. Dampak ke yang sedang berjalan (wajib)

Prinsip rollout untuk semua fase: **saklar per company mati bawaan → shadow → banding + `/v1/coach/simulate` dengan stub → nyala per company atas perintah Hanny.**

"Shadow" di plan ini berarti **putar ulang offline**, bukan panggilan model kedua di setiap pesan live (saldo OpenRouter tipis dan pernah habis). Alat `scripts/replay-chats.js` (baca saja) mengambil N chat nyata terakhir per company, menjalankannya lewat jalur simulate dengan setelan lama dan baru, lalu menulis laporan banding (tindakan penjaga, panjang, alat yang dipanggil, kalimat yang berubah). Penilaian aturan memakai stub dan gratis. Putar ulang dengan model asli hanya atas perintah Hanny, dengan batas jumlah chat dan perkiraan biaya. Untuk F1, bagian yang murni kode (penjaga janji, deflection) juga bisa dicatat live tanpa biaya model tambahan. Urutan company (K7): Beweix → TM → agnive-hanny (pinjol) → Bull Babe/Rosa → ESBEJE/Agnes. Citilux dan AL Gold FX AI-nya mati, jadi ikut terakhir.

Tanda: **[BREAKING]** = bisa mengubah apa yang diterima customer bila saklar dinyalakan.

### 9.1 Per fitur live
| Fitur | Perubahan | Chat yang sedang jalan | Migrasi playbook | Risiko | Rollout & uji |
|---|---|---|---|---|---|
| Playbook per produk | Jadi lapisan L3; retrieval diperluas ke topic non-produk (F2) | Tidak berubah selama `prompt_layout = v1` | **Tidak wajib.** Playbook lama tetap jalan apa adanya; pemetaan ke mode pack opsional (F3) | **[BREAKING] saat v2**: urutan prompt berubah → gaya bisa bergeser, topic yang tidak terpilih tak terbaca | Shadow v1 vs v2 per company, banding 50 chat nyata (baca saja), simulate stub semua produk |
| Template / KS closing | Mode pack memakai format KS; KS closing tetap lapisan alur | Tidak berubah (0 instalasi KS di produksi) | Tidak | Rendah | Tes `ks-simulation` tetap hijau |
| Penjaga AI tidak menebak | Ditambah langkah cari dulu + web umum + penjaga janji + deflection (F1) | Tidak berubah sampai saklar nyala | Tidak | **[BREAKING]**: lebih sedikit tanya departemen (bagus), tetapi penjaga janji bisa membuat AI **menolak/menahan lebih sering** pada kalimat garansi/retur yang dulu lolos | Shadow catat "akan menahan" vs "dikirim"; ambang dikalibrasi sebelum nyala; simulate stub + `uncertainty-*.test.js` |
| Rute departemen | Kabar tunggu 15/60 ke customer (F1); jawaban lama dipakai ulang tanpa batas 3 jam | Pertanyaan yang sedang terbuka saat saklar nyala ikut mendapat kabar hanya bila `next_customer_update_at` diisi; pertanyaan lama **tidak** di-backfill | Tidak | **[BREAKING]**: pesan keluar tambahan ke customer; jawaban lama bisa basi (harga berubah) | Jawaban lama untuk harga/stok tetap maks 3 jam; topik lain maks 7 hari; tes sweeper dengan jam palsu |
| Funnel member Bull Babe (Rosa) | Rosa dipetakan ke mode `sales`; alat funnel harus tetap diizinkan | Tidak berubah selama nomor `standard` | Playbook Rosa (38 rb char) dipetakan otomatis, bisa dibatalkan | **[BREAKING] bila deteksi `auto`**: member aktif bisa terdeteksi `cs` lalu alat funnel hilang | Mode `sales` dan `cs` sama-sama mengizinkan alat funnel untuk Bull Babe; deteksi Rosa tetap `off` sampai diuji; simulate dengan `memberWaFunnel` stub |
| Follow-up (v2 jadwal) | Mode mengatur apakah follow-up berlaku (CS = tidak) | Tidak berubah (0 rencana follow-up di produksi) | Tidak | Chat yang dideteksi `cs` berhenti di-follow-up | Aturan hanya berlaku untuk chat dengan `conversation_modes`; tes `follow-up-*` |
| Broadcast | Pembuka broadcast tidak memakai mode; balasan customer atas broadcast mengikuti mode chat | Tidak berubah | Tidak | Rendah | Tes broadcast tetap hijau |
| Aturan otomasi | Pemicu baru opsional `mode_detected`; aturan lama tidak diubah | Tidak berubah | Tidak | Rendah | Tes `automation` |
| Laporan supervisor | Kolom baru (deflection, kabar tunggu, per mode) | Laporan lama tetap | Tidak | Rendah | Tes laporan |
| Skor keyakinan shadow | Ditambah kolom mode; ambang tetap shadow | Tidak berubah | Tidak | Rendah | |
| Agent mode `internal_ops` | Tetap; template `ops-antar-departemen` tetap | Tidak berubah | Tidak | Rendah | `agent-modes*.test.js` |

### 9.2 Per klien aktif
| Klien | Kondisi sekarang | F1 (core fix) | F2 (lapisan) | F3–F4 (mode) | Catatan |
|---|---|---|---|---|---|
| **ESBEJE / Agnes** | AI mati, WA perlu cek; DealPOS, Lalamove sandbox, departemen Management/Finance, 9% deflection, banyak pertanyaan tak terjawab | Paling diuntungkan: cari harga di DealPOS + jawaban Management lama sebelum bertanya; kabar tunggu menutup "customer diam 8 jam" | Playbook 26 rb char + DealPOS; retrieval harus menjaga harga | Sales (pembeli) + CS (order berjalan) di satu nomor → kandidat pertama untuk deteksi `suggest` | Nyala terakhir, setelah AI ESBEJE dinyalakan lagi oleh Hanny; uji set khusus bangunan (MU 480, gypsum, ongkir) |
| **Bull Babe / Rosa** | AI nyala, 2 nomor (XL ID, Filipina EN), funnel member WA | Kabar tunggu dalam bahasa EN untuk nomor Filipina | Playbook 38,6 rb char → paling butuh retrieval | `sales` dengan alat funnel tetap ada; deteksi `off` | Kalimat risiko sekali saja dan sapaan Kakak tetap di L2 |
| **Beweix** | AI nyala, 4 produk, 2 broadcast, rantai default | Kandidat pertama F1 (lalu lintas sedang, risiko rendah) | Kandidat pertama shadow v2 | Kandidat pertama mode pack Sales | Uji coba internal Hanny sendiri |
| **TM (tradersmastermind)** | AI nyala, 57 Fakta | Untung dari retrieval Fakta | 57 Fakta → L4 top-20 | Sales | Cek pertanyaan yang jawabannya di Fakta prioritas rendah tidak hilang |
| **agnive-hanny (pinjol)** | AI nyala, 5% deflection, belum diuji chat | F1 nyala setelah Beweix | | Sales sekarang; Penagihan nanti (F6) | Data pribadi peminjam tetap tidak masuk dokumen/log |
| **Citilux** | AI mati, 0 playbook, 1 aturan otomasi | Tidak terpengaruh | Tidak | Bisa langsung mulai dari induk Sales/CS saat onboarding | Contoh klien baru yang memakai template dari nol |
| **AL Gold FX** | AI mati | Tidak terpengaruh | | | |

### 9.3 Yang dijamin tidak berubah tanpa perintah Hanny
- Mode nomor tetap `standard`; `prompt_layout` tetap `v1`; semua saklar baru mati.
- Playbook, Fakta, dan produk lama tidak ditulis ulang. Pemetaan ke mode pack membuat **salinan** draf, tidak menimpa, dan bisa dibuang.
- Tidak ada SQL tulis, muat playbook, atau penyalaan AI di produksi tanpa perintah Hanny.

---

## 10. Tes
- **Unit** (tanpa DB): pemilih lapisan + anggaran token, retrieval topic/Fakta, deteksi mode berbasis aturan, penjaga janji, penjaga web-bukan-sumber, deflection, jadwal kabar tunggu (jam palsu, luar jam buka, staf sudah membalas, maksimal 2), diff dan penerapan per butir pembaruan induk, kunci bagian terkunci.
- **DB** (wajib `DATABASE_URL` + `CREDENTIALS_ENCRYPTION_KEY`, kalau tidak, tes dilewati dan hijaunya palsu): migrasi 118–121, `mode_packs` versi & kembalikan, `conversation_modes` kunci manual, sweeper kabar tunggu.
- **Alur customer lewat `/v1/coach/simulate`** dengan `llm` stub (sejalur `generateAutoReply`): tiap skenario `scenarios.json` Sales dan CS; skenario khusus per klien (ESBEJE harga/ongkir, Rosa funnel, TM Fakta); banding v1 vs v2 harus menghasilkan tindakan penjaga yang sama untuk skenario harga.
- **Model asli**: hanya F7, atas perintah Hanny, dengan perkiraan biaya.
- Tes lama yang harus tetap hijau: `uncertainty-*`, `agent-modes*`, `company-templates`, `ks-simulation`, `auto-reply-simulate`, `coach-simulate-*`, `simulate-department-dry`, `staff-handoff-simulate`, `promo-simulate`.

## 11. Risiko
| Risiko | Penanganan |
|---|---|
| Retrieval melewatkan topic yang dibutuhkan → AI bilang "tidak tahu" padahal ada | Topic aktif 3 giliran terakhir selalu ikut; skenario uji per topic; shadow banding |
| Web umum dikutip sebagai janji toko | Penanda internal + penjaga harga/janji menolak angka dari web; topik niaga dilarang web |
| Kabar tunggu terasa spam | Maks 2, menit ke-5 dan ke-60 di jam kerja, satu kalimat "besok jam X" di luar jam kerja, batal bila ada jawaban/staf membalas, template tetap |
| Deteksi mode salah (member jadi CS, supplier dibalas seperti pembeli) | Bawaan `off`; `suggest` dulu; aturan pasti sebelum LLM; manual mengunci |
| Biaya LLM naik (klasifikasi mode, cari ulang, usulan AI) | Klasifikasi hanya pesan pertama/topik bergeser; caching L0–L2; cari internal tanpa LLM; saldo dipantau alert yang ada |
| Spin off menyimpang dari induk lalu tak pernah diperbarui | Lencana versi baru + usulan per butir + gerbang simulasi |
| Prompt v2 mengubah gaya klien yang sudah puas | Per company, shadow, banding, nyala hanya atas perintah Hanny |
| Model cadangan beda vendor tidak patuh | Set uji per mode per model (F7); kode tetap jaring terakhir |
| Bentrok dengan cabang WA/QR | Tidak menyentuh `whatsapp-manager.js`/pairing; migrasi mulai 118; rebase setelah cabang itu masuk |

## 12. Penilaian terhadap 6 prinsip produk Hanny (memory `visi-agnive-company-helper.md`)

| Prinsip | Ditangani plan ini | Celah yang tersisa |
|---|---|---|
| 1. Anti halu, tapi tidak terlalu bodoh; cari dulu, tim lama → kabari | F1 (cari dulu, web umum, penjaga janji, deflection, kabar tunggu 15/60) + F0 (ukuran) | Ambang deflection dan penjaga janji perlu dikalibrasi lewat putar ulang |
| 2. Persona bisa diatur | K9: satu nama per company, gaya per mode; layar persona terstruktur di P5 | — |
| 3. Company helper agent (sales, HR, purchasing, vendor, auto-detect) | Kerangka mode pack + deteksi per chat (F3–F4); HR/Purchasing/Penagihan di F6 | Isi mode non-sales menunggu F6 |
| 4. AI–manusia dua arah lewat Tasks | K11: P4 (task bebas, AI → manusia lewat `buat_tugas`, manusia → AI lewat task berjadwal) di atas Tasks chat + SLA yang ada | Desain layar Tasks dirinci di sesi P4 |
| 5. Kerja sama antar departemen | Mode `internal_ops` yang ada, rute departemen, jawaban lama dipakai ulang (5.4), kabar tunggu | Mode Purchasing/Vendor (F6) meneruskan pola `internal_ops`; handoff antar departemen (Finance → Gudang) belum dirancang di sini |
| 6. Tidak spammy, tapi bukan robot yang diam | Kabar tunggu maks 2 di jam buka; pagar chat duluan tetap; follow-up mengikuti mode | Saat **manusia diam** (chat dipegang staf tapi staf tidak membalas), AI saat ini ikut diam; `silent-chat-watch` hanya mencatat. Usulan kecil masuk F1: bila chat `human` tanpa balasan staf > X menit jam buka, AI mengirim satu kabar tunggu dan melonceng supervisor (saklar, mati bawaan) |

## 13. Keputusan yang saya ambil (silakan koreksi)
- Pendekatan A (mode pack berformat KS, induk di repo).
- Bagian terkunci di spin off: aturan anti-mengarang dan cara eskalasi.
- Jawaban departemen lama dipakai ulang: harga/stok maks 3 jam (seperti sekarang), topik lain maks 7 hari.
- Anggaran prompt ≤14 rb token; retrieval leksikal dulu, embedding nanti bila terbukti perlu.
- Kabar tunggu dari template tetap, bukan LLM bebas.
- Urutan nyala per company: Beweix → TM → agnive-hanny → Bull Babe → ESBEJE.
- F1 dikerjakan sebelum mode pack karena itu "core fix" yang langsung terasa.
- Mode pack hanya berisi perilaku peran; playbook company tetap satu-satunya sumber fakta dan persona; bagian perilaku playbook menang atas pack dan tidak dobel di prompt.
- Pack dipasang per nomor per mode (`whatsapp_connection_modes`); company boleh punya beberapa spin off per mode.
- Shadow = putar ulang offline chat nyata (stub gratis; model asli hanya atas perintah Hanny).
- Induk Sales/CS dikirim dalam id + en.
- Usulan AI (spin off, pembaruan induk) dibuat saat diminta user, tidak memotong kuota pelanggan, seperti Coach.
- Mode bawaan untuk kontak vendor sebelum P10: `internal_ops`.
- Kabar tunggu kedua (menit 60) bawaan nyala saat saklar dinyalakan; bisa dimatikan per company.
- Nomor migrasi tidak dipesan di plan; tiap sesi fase mengambil nomor berikutnya saat mulai.
