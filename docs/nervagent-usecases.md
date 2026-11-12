# NervAgent: use case chatbot WhatsApp yang siap didemokan

Disusun 12 Nov 2026. Semua kemampuan di sini diperiksa langsung di `src/nerva-tools.js` (alat, GUIDE,
`networkGuide`, `clampScope`) dan di folder NERVA (`smartnet/nerva/dist` dan `mcp/`). Angka pada contoh percakapan
diambil dari dataset NERVA yang sama dengan yang dibaca alat (hari bisnis referensi **Rabu, 11 Nov 2026, 15:30 WIB**,
data dummy dan dibekukan, jadi jawabannya sama pada jam berapa pun). Saat demo sungguhan, angka tetap harus datang dari
hasil alat, bukan dari dokumen ini.

## 1. Ringkasan

NervAgent adalah agent auto-reply Agnee yang, untuk nomor WhatsApp terdaftar, bisa memanggil alat `nerva_*` dan
menjawab seperti analis manajer: omzet vs target, jam ramai, produk terlaris, stok dan usulan transfer, usulan promo,
perbandingan toko, laporan PDF, kasus toko dengan foto, persetujuan yang menunggu, dan kondisi perangkat.

Yang ada di Agnee hari ini (16 alat):

| Gerbang | Env | Alat |
| --- | --- | --- |
| Alat toko (owner) | `NERVA_ALLOWED_CHATS` | `nerva_store_overview`, `nerva_list_cases`, `nerva_pending_approvals`, `nerva_device_health`, `nerva_build_store_report`, `nerva_case_media` |
| Alat jaringan per peran | `NERVA_CHAT_SCOPES` (`store:<id>`, `region:<id>`, `national`) | `nerva_network_overview`, `nerva_sales_mapping`, `nerva_traffic_by_hour`, `nerva_top_products`, `nerva_stock_status`, `nerva_suggest_stock_transfer`, `nerva_suggest_promo`, `nerva_network_chart`, `nerva_build_network_report`; hanya region dan nasional: `nerva_compare_stores`, `nerva_network_scopes` |

Semua alat hanya membaca. Satu-satunya yang "ditulis" adalah file PDF laporan. Media (PDF, grafik PNG, foto/klip kasus)
masuk outbox dan terkirim setelah teks balasan, maksimal 2 per balasan dan 6 MB.

Batas yang perlu dipahami saat demo:

- **Data dummy**: GUIDE mewajibkan AI menyebut itu ("data dummy").
- **Period hanya** `today`, `7d`, `28d`. Tidak ada "kemarin" atau "bulan lalu" di Agnee (lihat bagian 6).
- **Tidak bisa menyetujui, menolak, atau membuat tugas.** Usulan transfer dan promo hanya dibaca; yang memutuskan
  approver yang disebut di hasil alat.
- Batas peran ada di `clampScope()`: manajer toko hanya tokonya, manajer region hanya region dan tokonya, nasional semua.

## 2. Rujukan app: halaman yang sungguh ada

Semua tautan di bawah diperiksa di kode. Tidak ada deep link per toko atau per kasus; hanya hash halaman.

### Dashboard NERVA Retail (`https://agnive.co/nerva/retail/`, tanpa login, data dummy)

Daftar halaman dari `PAGES` di `dist/retail/retail.js`:

| Halaman | URL | Isi |
| --- | --- | --- |
| Overview | `https://agnive.co/nerva/retail/#overview` | omzet vs target, "When do customers come in?", "How do the stores/regions compare?", "Waiting for a decision", gudang (WMS) |
| Sales | `https://agnive.co/nerva/retail/#sales` | kategori, brand, kategori x brand, "Favourite products", traffic per jam, periode 7d/28d |
| Stock & WMS | `https://agnive.co/nerva/retail/#stock` | stok toko dengan cover, stok gudang pusat Bekasi dan PO masuk |
| Suggestions | `https://agnive.co/nerva/retail/#suggestions` | usulan transfer dan promo, dengan approver |
| Alerts | `https://agnive.co/nerva/retail/#alerts` | kasus retail dengan bukti dan log |
| Tasks | `https://agnive.co/nerva/retail/#tasks` | tugas dan pemilik |
| Assets | `https://agnive.co/nerva/retail/#assets` | perangkat |
| Manager chat | `https://agnive.co/nerva/retail/#chat` | pratinjau chat per peran |
| NervAgent guide | `https://agnive.co/nerva/retail/#guide` | "Cara pakai NervAgent": fitur, contoh pertanyaan, izin per peran |

Peran (Store/Regional/National manager) dan toko dipilih lewat bar "View as" di halaman dan disimpan di
`localStorage` browser. Tautan tidak membawa peran; **pembuka baru akan melihat tampilan nasional** (default `load()`).
Kerangka waktu: `?at=ISO` hanya untuk melihat momen lebih awal pada hari yang sama.

### Dashboard owner NERVA (`https://agnive.co/nerva/`, data kasus toko Senayan)

Halaman dari daftar rute di `dist/app.js`: `#dashboard`, `#alerts`, `#tasks`, `#assets`, `#reports`, `#settings`.
Kasus `AL-1043` sampai `AL-1048` (yang dibaca `nerva_list_cases`) ada di `#alerts`; persetujuan dan tugas di `#tasks`;
perangkat di `#assets`. URL: `https://agnive.co/nerva/#alerts`, `https://agnive.co/nerva/#tasks`,
`https://agnive.co/nerva/#assets`, `https://agnive.co/nerva/#reports`.

### Dokumen laporan

`https://app.agnee.agnive.co/nerva/reports/<nama>.pdf`, nama `laporan-(toko|region|nasional)-<slug>-<tanggal>-<16 hex>.pdf`
(`REPORT_NAME` di `src/nerva-tools.js`, rute `/nerva/reports/:name` di `src/server.js`). Tanpa login, kedaluwarsa 24 jam di NERVA.
Teks `whatsappMessage` dari alat laporan sudah memuat tautan ini, jadi tautan tetap sampai walau lampiran PDF gagal.

### App Agnee (`https://app.agnee.agnive.co`)

Rute di `web/src/App.tsx` dan label sidebar di `web/src/components/nav-entries.ts`:

| Menu | Rute | Dipakai untuk NervAgent |
| --- | --- | --- |
| Inbox | `/` | melihat percakapan manajer dan balasan AI (termasuk media outbox yang tercatat) |
| Latih AI | `/knowledge` (supervisor) | playbook topik "Nerva", panel Uji AI sebelum demo |
| Setting | `/settings` | tab AI dan integrasi; peran chat NERVA **tidak** ada di sini |

Tidak ada kode `nerva` di `web/src`. Peran per nomor ada di env server (`NERVA_CHAT_SCOPES`).

## 3. Tabel use case

Alat yang ada di Agnee: kolom "Alat". Rujukan app: kolom terakhir. "Belum ada" ditandai tebal; usulan ada di bagian 6.

### 3a. Manajer toko (`store:senayan`)

| # | Tugas | Pertanyaan khas | Alat | Rujukan app |
| --- | --- | --- | --- | --- |
| S1 | Omzet dan target | "Gimana penjualan toko hari ini?" | `nerva_network_overview` | Retail `#overview` |
| S2 | Jam ramai + grafik | "Jam berapa paling ramai? Kirim grafiknya" | `nerva_traffic_by_hour`, `nerva_network_chart` | Retail `#overview` ("When do customers come in?"); grafik PNG terlampir |
| S3 | Produk terlaris | "Produk apa yang paling laku minggu ini?" | `nerva_top_products` | Retail `#sales` ("Favourite products") |
| S4 | Kategori | "Kategori apa yang tumbuh?" | `nerva_sales_mapping` | Retail `#sales` |
| S5 | Stok dan usulan transfer | "Stok apa yang habis? Ada usulan transfer?" | `nerva_stock_status`, `nerva_suggest_stock_transfer` | Retail `#stock`, `#suggestions` |
| S6 | Promo | "Ada saran promo buat tokoku?" | `nerva_suggest_promo` | Retail `#suggestions` |
| S7 | Laporan PDF | "Kirim laporan hari ini" | `nerva_build_network_report` | tautan `…/nerva/reports/laporan-toko-senayan-…pdf` |
| S8 | Kasus dan foto | "Ada kasus apa? Jelaskan AL-1043" | `nerva_list_cases`, `nerva_case_media` | `https://agnive.co/nerva/#alerts`; **belum ada** halaman per kasus |
| S9 | Persetujuan menunggu | "Ada yang nunggu persetujuan?" | `nerva_pending_approvals` | `https://agnive.co/nerva/#tasks` |
| S10 | Kesehatan perangkat | "Kamera ada yang mati?" | `nerva_device_health` | `https://agnive.co/nerva/#assets` |
| S11 | Ringkasan owner | "Ringkasan toko hari ini" | `nerva_store_overview` | `https://agnive.co/nerva/#dashboard` |

S8 sampai S11 butuh nomor yang juga ada di `NERVA_ALLOWED_CHATS` (alat toko). S1 sampai S7 cukup `NERVA_CHAT_SCOPES`.

### 3b. Manajer region (`region:jabodetabek`)

| # | Tugas | Pertanyaan khas | Alat | Rujukan app |
| --- | --- | --- | --- | --- |
| R1 | Bandingkan toko | "Toko mana di regionku yang tertinggal?" | `nerva_compare_stores` | Retail `#overview` ("How do the stores compare?") |
| R2 | Omzet region | "Omzet region sampai sekarang?" | `nerva_network_overview` | Retail `#overview` |
| R3 | Kategori dan grafik | "Kategori apa yang turun? Kirim grafik penjualan" | `nerva_sales_mapping`, `nerva_network_chart` | Retail `#sales` |
| R4 | Stok region | "Stok yang bermasalah di region?" | `nerva_stock_status` | Retail `#stock` |
| R5 | Transfer | "Ada usulan transfer yang menunggu aku?" | `nerva_suggest_stock_transfer` | Retail `#suggestions` |
| R6 | Promo jam sepi | "Promo apa yang diusulkan buat Kelapa Gading?" | `nerva_suggest_promo` | Retail `#suggestions` |
| R7 | Laporan region | "Kirim laporan region" | `nerva_build_network_report` | tautan `…laporan-region-jabodetabek-…pdf` |
| R8 | Daftar toko | "Toko apa saja di regionku?" | `nerva_network_scopes` | Retail `#overview` |

### 3c. Manajer nasional (`national`)

| # | Tugas | Pertanyaan khas | Alat | Rujukan app |
| --- | --- | --- | --- | --- |
| N1 | Region di bawah target | "Region mana yang di bawah target?" | `nerva_compare_stores` | Retail `#overview` ("How do the regions compare?") |
| N2 | Brand dan kategori | "Brand apa yang paling laku nasional?" | `nerva_sales_mapping` | Retail `#sales` |
| N3 | Gudang pusat dan PO | "Stok gudang Bekasi? PO apa yang masuk?" | `nerva_stock_status` (`warehouse`) | Retail `#stock` (WMS) |
| N4 | Persetujuan nasional | "Transfer mana yang butuh keputusanku?" | `nerva_suggest_stock_transfer` | Retail `#suggestions` |
| N5 | Promo se-jaringan | "Promo apa saja yang diusulkan?" | `nerva_suggest_promo` | Retail `#suggestions` |
| N6 | Stok bermasalah nasional | "Stok habis di mana saja?" | `nerva_stock_status` | Retail `#stock` |
| N7 | Jam prime jaringan | "Jam prime jaringan jam berapa?" | `nerva_traffic_by_hour`, `nerva_network_chart` | Retail `#overview` |
| N8 | Laporan nasional | "Kirim laporan nasional" | `nerva_build_network_report` | tautan `…laporan-nasional-…pdf` |

### 3d. Batas dan penolakan (semua peran)

| # | Situasi | Perilaku yang benar | Mekanisme di kode |
| --- | --- | --- | --- |
| B1 | Manajer toko minta toko lain atau region | Dikunci ke tokonya, dijelaskan sopan | `clampScope` + `scopeNote` |
| B2 | Manajer toko minta "bandingkan dengan toko lain" | Tidak ada alat perbandingan untuk peran toko | `nerva_compare_stores` disembunyikan |
| B3 | Manajer region minta nasional atau gudang | Dikunci ke region | `clampScope` |
| B4 | Minta menyetujui transfer atau promo | Ditolak: hanya baca, arahkan ke approver | GUIDE + tidak ada alat tulis |
| B5 | Minta "kemarin" atau "bulan lalu" | Tidak ada di alat; tawarkan 7d/28d | `PERIODS` |
| B6 | NERVA mati atau timeout | Jujur: data belum bisa dibaca | `callNerva` error |
| B7 | Customer biasa menanyakan data toko | Tanpa alat, tidak ada data | `forChat` mengembalikan alat kosong |
| B8 | Saldo AI habis | AI tidak membalas; staf diberi tahu | lihat catatan di 3e |
| B9 | Media gagal terkirim (mis. chat `@lid`) | Teks dan tautan PDF tetap sampai | `deliverOutbox` melewati, mencatat |

### 3e. Catatan B8

Saldo OpenRouter habis berarti LLM tidak bisa menjawab, jadi tidak ada balasan pintar yang bisa dibuat. Menurut catatan
insiden 10–11 Nov, staf diberi tahu saat AI gagal membalas, dan ada peringatan saldo. Contoh di bawah menunjukkan sisi
pengguna sebagai "tidak ada balasan" lalu pesan manusia; jangan didemokan sebagai balasan AI.

## 4. Contoh percakapan

Angka dari dataset 11 Nov 2026 15:30 WIB. "Pengguna" adalah nomor dengan peran yang disebut. Format WhatsApp: tebal
dengan `*`, daftar dengan `•`. Tiap balasan memuat rujukan app (usulan format di bagian 6).

### S1. Toko: omzet dan target

**Pengguna (store:senayan):** Gimana penjualan toko hari ini?

**NervAgent:**
> Update Toko Senayan sampai 15:30 (data dummy):
> • Omzet Rp 250,6 jt dari 28 transaksi, 224 pengunjung (konversi 12,5%)
> • 103% dari kecepatan target; target hari ini Rp 581,4 jt
> • −13% dibanding hari yang sama minggu lalu
> • Stok: 1 SKU habis, sekitar Rp 68 jt penjualan hilang karena stok kosong
>
> Lihat grafiknya: https://agnive.co/nerva/retail/#overview

### S2. Toko: jam ramai dan grafik

**Pengguna:** Jam berapa paling ramai? Kirim grafiknya

**NervAgent:**
> Jam prime Senayan 7 hari terakhir: 19:00–21:00, menyumbang 26% omzet harian (data dummy). Pengunjung paling banyak jam 20:00. Jam sepi hari kerja: 15:00–17:00.
> Grafik pengunjung per jam saya lampirkan di bawah. Versi interaktif: https://agnive.co/nerva/retail/#overview

*(setelah teks: lampiran PNG dari `nerva_network_chart`, caption dari NERVA)*

### S3. Toko: produk terlaris

**Pengguna:** Produk apa yang paling laku minggu ini?

**NervAgent:**
> Terlaris di Senayan 7 hari terakhir (data dummy):
> 1. Sony A7 IV, 32 unit (omzet terbesar, Rp 1,12 M)
> 2. Sony ZV-E10 II, 31 unit
> 3. Sony FE 50mm f/1.8, 26 unit
> Aksesori teratas: SanDisk Extreme PRO SD 128GB (98 unit). Produk khas toko ini: Nikon Z6 III, 1,67× rata-rata jaringan.
> Detail: https://agnive.co/nerva/retail/#sales

### S5. Toko: stok habis dan usulan transfer

**Pengguna:** Ada stok yang habis? Ada usulan transfer?

**NervAgent:**
> Ada 1 SKU habis di Senayan: Sony FE 24-70mm f/2.8 GM II (0 unit, laku 0,89/hari, 10 unit sedang dalam perjalanan).
> Usulan transfer: 10 unit dari Toko Kelapa Gading, sudah *disetujui Regional manager Jabodetabek* (11 Nov 11:20). Ini data dummy; usulannya sendiri bukan perintah saya.
> Stok: https://agnive.co/nerva/retail/#stock · Usulan: https://agnive.co/nerva/retail/#suggestions
> Catatan: pilih "Store manager → Senayan" di bar "View as" supaya tampilannya sama dengan chat ini.

### S6. Toko: promo (tidak ada usulan, dijawab jujur)

**Pengguna:** Ada saran promo buat tokoku?

**NervAgent:**
> Saat ini belum ada saran promo untuk Toko Senayan (data dummy).
> Daftar usulan se-jaringan ada di https://agnive.co/nerva/retail/#suggestions

### S7. Toko: laporan PDF

**Pengguna:** Kirim laporan hari ini

**NervAgent:**
> Laporan Toko Senayan hari ini sudah siap (data dummy).
> • Omzet Rp 250,6 jt dari 28 transaksi; 103% dari target sampai jam ini
> • Jam prime 19:00–21:00; kategori teratas Mirrorless
> • Stok: 1 SKU habis, 0 menipis
> • 1 saran transfer dan 0 saran promo menunggu keputusan
> PDF lengkap: https://app.agnee.agnive.co/nerva/reports/laporan-toko-senayan-2026-11-11-<16hex>.pdf

*(setelah teks: PDF terlampir; isi `whatsappMessage` dikirim apa adanya sesuai GUIDE)*

### S8. Toko: kasus dan foto (owner, alat toko)

**Pengguna:** Ada kasus apa di toko? Tunjukkan AL-1043

**NervAgent:**
> Ada 6 kasus terbuka di Senayan. Yang paling perlu dilihat:
> • AL-1043 (Keamanan, Peringatan): Unit demo terlepas dari dudukan. Dudukan 3 kosong 2 menit 40 detik, belum ada catatan demo. Tugas TK-0143 sedang dikerjakan Security operator.
> • AL-1045: Pintu gudang terbuka 14 menit setelah toko tutup, tanpa gesekan badge. Belum ada tugas.
> • AL-1048: Kamera sales floor tidak ada heartbeat 12 menit. Belum ada tugas.
> Foto AL-1043 saya lampirkan; itu ilustrasi data dummy, bukan rekaman CCTV. Kasus berarti perlu diperiksa, bukan pelanggaran yang pasti.
> Daftar lengkap: https://agnive.co/nerva/#alerts

### S9 dan S10. Toko: persetujuan dan perangkat

**Pengguna:** Ada yang nunggu persetujuan? Kamera ada yang mati?

**NervAgent:**
> Menunggu persetujuan: 1, yaitu AL-1044 Selisih hitungan rak dan sistem (Rak A-07: sistem 18, hitung 16). Tugas TK-0144, pemilik Inventory controller. Persetujuan dilakukan di aplikasi NERVA, saya hanya bisa membaca: https://agnive.co/nerva/#tasks
> Perangkat bermasalah: Sales floor camera 1 (CAM-ST01) terputus, sinyal terakhir 12 menit lalu; Stockroom humidity sensor (RH-ST01) terganggu. Detail: https://agnive.co/nerva/#assets

### R1. Region: bandingkan toko

**Pengguna (region:jabodetabek):** Toko mana di regionku yang tertinggal?

**NervAgent:**
> Perbandingan toko Region Jabodetabek sampai 15:30 (data dummy), terhadap kecepatan target:
> 1. Senayan 103% (Rp 250,6 jt, konversi 7 hari 11,9%)
> 2. Kelapa Gading 93% (Rp 144,5 jt, konversi 7 hari 11,1%)
> Yang tertinggal hari ini: Kelapa Gading, tapi omzet 7 harinya naik 10,2%. Senayan punya 1 SKU habis (Sony FE 24-70mm GM II).
> Tabel perbandingan: https://agnive.co/nerva/retail/#overview (pilih "Regional manager → Jabodetabek")

### R3. Region: kategori dan grafik

**Pengguna:** Kategori apa yang turun di region? Kirim grafik penjualan

**NervAgent:**
> Region Jabodetabek hari ini Rp 395,2 jt, −14% dibanding hari yang sama minggu lalu sampai jam ini (data dummy). Yang turun paling dalam: Drone −79% (Rp 14,0 jt), Aksesori −18%, Action cam −14%, Lensa −11%. Mirrorless naik 3% dan jadi 54% omzet.
> Grafik per kategori terlampir. Rinciannya: https://agnive.co/nerva/retail/#sales

### R6. Region: promo jam sepi

**Pengguna:** Promo apa yang diusulkan buat Kelapa Gading?

**NervAgent:**
> Ada 1 usulan promo yang menunggu keputusan di Jabodetabek (data dummy): *Promo jam sepi Toko Kelapa Gading*, Senin–Kamis 15:00–17:00, bundling Canon EOS 90D gratis SanDisk Extreme PRO 128GB dan baterai cadangan. Yang memutuskan: Regional manager Jabodetabek, jadi kamu. Harga belum diubah dan saya tidak bisa menyetujuinya dari sini.
> Setujui di https://agnive.co/nerva/retail/#suggestions

### R7. Region: laporan

**Pengguna:** Kirim laporan region

**NervAgent:** isi `whatsappMessage` apa adanya dengan tautan `https://app.agnee.agnive.co/nerva/reports/laporan-region-jabodetabek-2026-11-11-<16hex>.pdf` dan PDF terlampir.

### N1. Nasional: region di bawah target

**Pengguna (national):** Region mana yang di bawah target?

**NervAgent:**
> Pencapaian target sampai 15:30 (data dummy):
> 1. Jabodetabek 99%
> 2. Jawa Timur-Bali 98%
> 3. Jawa Barat-Tengah 93% ← di bawah target
> Nasional: Rp 972,9 jt, 97% dari kecepatan target, −9% vs minggu lalu. Konversi 7 hari tertinggi: Jawa Timur-Bali.
> Perbandingan: https://agnive.co/nerva/retail/#overview

### N2. Nasional: brand teratas

**Pengguna:** Brand apa yang paling laku nasional hari ini?

**NervAgent:**
> Teratas per brand hari ini (data dummy): Sony 43%, DJI 15%, Canon 12%. Tumbuh paling cepat: Insta360 (+67%). Total Rp 972,9 jt dari 152 unit, −9% vs hari yang sama minggu lalu.
> Rinci per brand: https://agnive.co/nerva/retail/#sales

### N3. Nasional: gudang dan PO

**Pengguna:** Stok gudang Bekasi aman? PO apa yang masuk?

**NervAgent:**
> Gudang pusat Bekasi: 11.036 unit senilai Rp 71,8 M, cukup sekitar 24,4 hari penjualan (data dummy). Kosong di gudang: Fujifilm X-T5, Sony FE 24-70mm GM II, GoPro HERO13 Black.
> PO masuk: SanDisk Extreme PRO SD 128GB 200 unit (PO-4019, 12 Nov), DJI Mini 4 Pro 30 unit (PO-4015, 13 Nov), Fujifilm X-T5 12 unit (PO-4012, 15 Nov). Sony 24-70mm belum punya PO.
> Halaman gudang: https://agnive.co/nerva/retail/#stock

### N4. Nasional: transfer yang butuh keputusan

**Pengguna:** Transfer mana yang butuh keputusanku?

**NervAgent:**
> Yang menunggu keputusan National manager (data dummy): 10 unit GoPro HERO13 Black dari Toko Bandung ke Toko Denpasar. Usulan SanDisk Extreme PRO SD 128GB dari gudang Bekasi ke Semarang sudah ditolak. Dua usulan lain (Fujifilm X-T5 ke Bandung, Insta360 X4 ke Denpasar) approver-nya manajer region. Semuanya hanya usulan; saya tidak bisa menyetujui atau menolak. Putuskan di https://agnive.co/nerva/retail/#suggestions

*(Catatan uji: kutip field `status` dan `approver` tiap baris. Ringkasan teks alat untuk level nasional menyebut tiga transfer "disetujui" padahal status barisnya `proposed`; AI harus mengikuti baris, bukan ringkasan. Layak dilaporkan ke sesi NERVA.)*

### N8. Nasional: laporan

**Pengguna:** Kirim laporan nasional

**NervAgent:** isi `whatsappMessage` dengan tautan `https://app.agnee.agnive.co/nerva/reports/laporan-nasional-nasional-2026-11-11-<16hex>.pdf` dan PDF terlampir.

### B1. Batas peran: manajer toko minta toko lain

**Pengguna (store:senayan):** Bandingkan omzet tokoku dengan Kelapa Gading dong

**NervAgent:**
> Chat ini hanya bisa melihat Toko Senayan, jadi saya tidak bisa menampilkan angka Kelapa Gading. Untuk Senayan sendiri: Rp 250,6 jt, 103% dari kecepatan target (data dummy). Perbandingan antar toko bisa diminta ke manajer region Jabodetabek.
> Ringkasan tokomu: https://agnive.co/nerva/retail/#overview

### B3. Batas peran: manajer region minta nasional

**Pengguna (region:jabodetabek):** Berapa omzet region Jawa Timur-Bali?

**NervAgent:**
> Chat ini hanya melihat Region Jabodetabek dan toko di dalamnya, jadi angka Jawa Timur-Bali tidak bisa saya tampilkan. Region kamu: Rp 395,2 jt, 99% dari kecepatan target (data dummy).

### B4. Minta menyetujui

**Pengguna (region:jabodetabek):** Setujui promo jam sepi Kelapa Gading ya

**NervAgent:**
> Saya hanya bisa membaca, jadi belum bisa menyetujuinya. Usulannya (Promo jam sepi Kelapa Gading, Senin–Kamis 15:00–17:00) menunggu keputusan Regional manager Jabodetabek. Tinjau dan putuskan di https://agnive.co/nerva/retail/#suggestions; harga belum diubah dari sini.

### B5. Periode tidak tersedia

**Pengguna:** Omzet bulan lalu berapa?

**NervAgent:**
> Saya hanya punya data hari ini, 7 hari, dan 28 hari terakhir, belum per bulan lalu. Mau yang 28 hari? Penjualan 7 hari Senayan: Rp 5,14 M dari 612 unit, +1% vs 7 hari sebelumnya (data dummy). Per kategori: https://agnive.co/nerva/retail/#sales

### B6. NERVA gagal

**Pengguna:** Laporan toko dong

**NervAgent:**
> Data toko sedang tidak bisa dihubungi, jadi laporannya belum bisa saya buat. Coba lagi sebentar lagi; kalau masih gagal, kabari owner. Sementara itu ringkasan manual ada di https://agnive.co/nerva/retail/#overview (data dummy).

### B7. Customer biasa menanyakan data toko

**Pengguna (nomor tanpa peran):** Omzet toko Senayan hari ini berapa?

**NervAgent:**
> Maaf, saya tidak bisa membagikan data operasional toko. Kalau ada yang mau ditanyakan soal produk atau pesanan, silakan, saya bantu.

### B8. Saldo AI habis (sisi staf)

**Pengguna:** Gimana penjualan hari ini?

*(tidak ada balasan AI; staf mendapat notifikasi di Agnee)*

**Staf (manual):** Maaf, asisten sedang tidak bisa menjawab. Kami cek dan kabari secepatnya.

Rujukan: Inbox Agnee, `https://app.agnee.agnive.co/` (percakapan yang belum dijawab).

### B9. Lampiran gagal terkirim

**Pengguna:** Kirim grafik jam ramai

**NervAgent:** teks dan tautan Retail tetap terkirim. Bila lampiran PNG gagal (mis. chat `@lid`), `deliverOutbox` melewatinya dan mencatat peringatan; AI tidak boleh mengaku sudah mengirim bila `sent=false`. Cara melihat: Retail `#overview`.

## 5. Skenario uji

Skenario siap pakai ada di `docs/nervagent-scenarios.json`: 8 percakapan, tiap giliran memuat pertanyaan, alat yang
diharapkan, kata yang harus dan tidak boleh muncul, dan rujukan app. Tidak ada yang mengirim WhatsApp; dipakai sebagai
data untuk simulasi (`/v1/coach/simulate` atau uji di Latih AI > Uji AI), dengan stub NERVA atau NERVA lokal.

## 6. Halaman yang belum ada dan usulan

| Kebutuhan | Kondisi | Usulan |
| --- | --- | --- |
| Tautan yang membuka tampilan sesuai peran (toko/region) | **Belum ada.** Peran hanya di `localStorage`; pembuka baru melihat nasional | Parameter `?role=store&id=senayan` / `?role=region&id=jabodetabek` di `retail.js` yang menimpa `state.view` |
| Halaman satu kasus (mis. AL-1043) | **Belum ada.** Hanya `#alerts` | Hash `#alerts/AL-1043` yang membuka panel bukti |
| Halaman satu usulan transfer atau promo | **Belum ada** | `#suggestions/TRF-…` yang menyorot kartu |
| Arsip laporan | **Belum ada.** Tautan PDF kedaluwarsa 24 jam | Halaman "Laporan terbaru" atau perpanjang TTL untuk demo |
| Halaman Agnee untuk peran NERVA per nomor | **Belum ada.** Hanya env `NERVA_CHAT_SCOPES` | Bagian di Setting > Integrasi |
| Dashboard retail memakai login atau scope | **Tidak ada.** Terbuka; batas peran hanya di chat | Beri tahu penonton demo bahwa batas peran berlaku di WhatsApp, bukan di halaman |
| Halaman "kemarin" / riwayat | **Belum ada** di Agnee (NERVA punya `nerva_sales_history`, belum diwire) | Tambahkan spec alat di `nerva-tools.js` |

### Kemampuan yang ada di NERVA MCP tetapi belum di Agnee (jangan didemokan sebagai fitur Agnee)

Menurut `mcp/HANDOFF-AGNIVE.md`, NERVA punya 34 alat. Yang belum ada spec-nya di `src/nerva-tools.js`: `nerva_network_alerts`,
`nerva_network_tasks`, `nerva_sales_history`, `nerva_briefing`, `nerva_alerts_feed`, `nerva_staffing_plan`,
`nerva_suggestions_list`, `nerva_suggestion_decide`, `nerva_task_create`, `nerva_tasks_list`, `nerva_task_update`,
`nerva_audit_log`, `nerva_explain_change`, `nerva_case_explain`, `nerva_stock_forecast`, `nerva_network_compare`,
`nerva_weekly_plan`. Sesi `nerva-agent-features` mengerjakan sebagian; sampai alat itu ada, use case seperti
"setujui transfer lewat WhatsApp", "buatkan tugas", "briefing pagi otomatis", dan "kenapa omzet turun" belum bisa.

## 7. Usulan perubahan GUIDE (belum diterapkan)

Tujuan: setiap balasan menyertakan rujukan app. Tambahkan ke `networkGuide()` dan `GUIDE` (diff usulan):

```diff
+- Akhiri setiap jawaban data dengan satu baris rujukan app, hanya dari daftar ini (jangan mengarang URL):
+  omzet/jam ramai/gudang overview → https://agnive.co/nerva/retail/#overview
+  penjualan/produk/kategori      → https://agnive.co/nerva/retail/#sales
+  stok/gudang pusat              → https://agnive.co/nerva/retail/#stock
+  usulan transfer/promo          → https://agnive.co/nerva/retail/#suggestions
+  kasus                          → https://agnive.co/nerva/#alerts
+  persetujuan/tugas              → https://agnive.co/nerva/#tasks
+  perangkat                      → https://agnive.co/nerva/#assets
+  laporan: tautan dari whatsappMessage apa adanya (jangan ditambah rujukan lain).
+- Tautan dashboard bersifat umum; jangan menyebut angka toko lain di baris rujukan.
+- Bila peran chat toko/region, sebut sekali di rujukan bahwa tampilan dipilih lewat "View as" (sampai ada ?role=).
```

Alasan: mencegah AI menebak URL, menjaga demo konsisten. Risiko: tautan dashboard terbuka tanpa login, jadi jangan dipakai
untuk data yang bukan dummy.
