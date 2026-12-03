# NervAgent: use case chatbot WhatsApp untuk jaringan retail

Dokumen demo. Semua use case di sini memakai alat `nerva_*` yang benar-benar ada di `src/nerva-tools.js`
(dibaca 12 Nov 2026), dan semua angka di contoh chat diambil dari respons nyata API NERVA lokal
(dataset dummy, "hari ini" = Rabu 11 November 2026, data sampai 15:30 WIB). Skenario demo siap pakai ada di
`docs/nervagent-demo-scenarios.json`.

## 1. Ringkasan

NervAgent adalah Agnee (LLM + playbook) yang memegang alat NERVA sesuai peran nomor WhatsApp-nya
(`NERVA_CHAT_SCOPES`). Pengguna bertanya dalam bahasa sehari-hari, Agnee memanggil alat, lalu membalas
ringkas dengan angka dari hasil alat. Yang membuatnya "canggih" untuk demo:

- **Sadar peran.** Manajer toko hanya melihat tokonya, manajer region hanya region dan toko di dalamnya,
  nasional semuanya. Pembatasan ada di kode (`clampScope`), bukan hanya di prompt.
- **Analisis, bukan sekadar angka.** Omzet vs target, kenapa angka berubah (pengunjung, konversi, keranjang,
  stok kosong), jam ramai, rencana staf, prakiraan stok, usulan transfer dan promo.
- **Bisa bertindak, dengan pagar.** Setujui/tolak saran dan buat/ubah tugas lewat konfirmasi dua langkah
  (ya/tidak), hanya oleh approver yang berwenang, tercatat di jejak audit.
- **Media.** PDF laporan, grafik PNG, foto/klip ilustrasi kasus ikut terkirim sebagai lampiran (maks. 2 per balasan).
- **Proaktif.** Briefing pagi/penutupan dan alert otomatis (`src/nerva-proactive.js`, bawaan mati).

Prasyarat env per fitur: alat jaringan butuh `NERVA_API_URL`, `NERVA_API_TOKEN`, slug di
`NERVA_COMPANY_SLUGS`, dan nomor di `NERVA_CHAT_SCOPES`. Alat NervAgent (briefing, alert, kasus, staf, prakiraan,
saran, tugas, "kenapa berubah", perbandingan, rencana mingguan) butuh juga `NERVA_AGENT_TOOLS=1`. Alat toko
(`nerva_device_health`, `nerva_pending_approvals`, `nerva_list_cases`, `nerva_store_overview`,
`nerva_case_media`, `nerva_build_store_report`) butuh nomor di `NERVA_ALLOWED_CHATS`.

### Tiga tempat untuk "melihat chat ini di app"

| Singkatan | Lokasi | Isi |
|---|---|---|
| **DASH** | `https://agnive.co/nerva/retail/#<halaman>` | Dashboard NERVA Retail (statis, dummy). Halaman yang ada: `#overview`, `#sales`, `#stock`, `#suggestions`, `#alerts`, `#tasks`, `#assets`, `#chat`, `#guide`. Peran dan toko dipilih lewat "View as" di dalam halaman (disimpan di browser; tidak ada tautan langsung ke peran/toko). |
| **PDF** | `https://app.agnee.agnive.co/nerva/reports/<nama>.pdf` | Tautan laporan dari `nerva_build_*_report`, tanpa login, kedaluwarsa 24 jam. Rute di `src/server.js:4255`. |
| **AGNEE** | `https://app.agnee.agnive.co/` (Inbox) | Percakapan WhatsApp lengkap (pesan masuk, balasan AI, lampiran) ada di Inbox. Pengaturan > Jejak Audit (`/settings`, tab `audit`) hanya untuk supervisor. |

Halaman yang diperiksa di kode: `~/Code/smartnet/nerva/dist/retail/retail.js` (daftar `PAGES`) dan
`web/src/App.tsx` (rute Agnee). Tidak ada halaman NERVA di app Agnee, dan dashboard tidak membaca keadaan server
(hanya JSON statis plus `localStorage`), jadi lihat bagian 5.

## 2. Tabel use case

Peran: **TK** = manajer toko (contoh `store:senayan`), **RG** = manajer region (`region:jabodetabek`),
**NS** = nasional. "Env" = syarat tambahan selain konfigurasi NERVA dasar.

### Manajer toko (TK)

| ID | Jenis tugas | Contoh pertanyaan | Alat | Rujukan app |
|---|---|---|---|---|
| TK1 | Briefing pagi/penutupan | "Briefing pagi toko" | `nerva_briefing` | DASH `#overview` panel "Briefing" (view as Store manager) |
| TK2 | Omzet vs target | "Omzet hari ini gimana?" | `nerva_network_overview` | DASH `#overview` |
| TK3 | Jam ramai/sepi + grafik | "Jam berapa paling ramai? kirim grafiknya" | `nerva_traffic_by_hour`, `nerva_network_chart` | DASH `#overview` "When do customers come in?" dan `#sales` "Traffic by hour". Grafik PNG ikut terkirim. |
| TK4 | Produk terlaris | "Produk apa yang paling laku minggu ini?" | `nerva_top_products`, `nerva_sales_mapping` | DASH `#sales` "Favourite products", "Which categories sell?" |
| TK5 | Rencana staf | "Sabtu perlu tambah staf jam berapa?" | `nerva_staffing_plan` | DASH `#overview` kartu "Who should be on the floor?" dan `#sales` |
| TK6 | Stok habis + prakiraan | "Stok apa yang habis? Kapan perlu isi ulang?" | `nerva_stock_status`, `nerva_stock_forecast` | DASH `#stock` (panel forecast dan tabel stok) |
| TK7 | Kenapa angka berubah | "Kenapa omzet turun dibanding minggu lalu?" | `nerva_explain_change` | DASH `#sales` panel "Why did it change?" |
| TK8 | Kasus + foto | "Jelaskan kasus AL-1043" | `nerva_alerts_feed`, `nerva_case_explain` | DASH `#alerts` (detail kasus, foto/klip ilustrasi) |
| TK9 | Tugas: lihat dan buat | "Tugas apa yang lewat tenggat? Buat tugas cek rak lensa" | `nerva_tasks_list`, `nerva_task_create` (konfirmasi) | DASH `#tasks` untuk tugas dasar. **Tugas yang dibuat lewat WA belum tampil di mana pun di app** (lihat bagian 5). |
| TK10 | Laporan toko PDF | "Kirim laporan hari ini" | `nerva_build_network_report` (atau `nerva_build_store_report`) | PDF `.../nerva/reports/laporan-toko-senayan-2026-11-11-<16hex>.pdf` dan DASH `#overview` |
| TK11 | Perangkat | "Kamera ada yang mati?" | `nerva_device_health` (Env: `NERVA_ALLOWED_CHATS`) | DASH `#assets` |
| TK12 | Menolak: bukan wewenang menyetujui | "Setujui saran PLN-JABODETABEK-W47-01" | `nerva_suggestion_decide` | DASH `#tasks` panel "Who can approve what" (aturan wewenang) |

### Manajer region (RG)

| ID | Jenis tugas | Contoh pertanyaan | Alat | Rujukan app |
|---|---|---|---|---|
| RG1 | Perbandingan toko di region | "Toko mana di Jabodetabek yang tertinggal?" | `nerva_network_compare` (atau `nerva_compare_stores`) | DASH `#overview` (view as Regional manager) panel "How do the stores compare?" dan "Store comparison and laggards" |
| RG2 | Kenapa toko tertentu turun | "Kenapa Kelapa Gading turun?" | `nerva_explain_change` (level store, toko di region) | DASH `#sales` panel "Why did it change?" (pilih toko lewat "View as") |
| RG3 | Usulan transfer stok | "Ada transfer yang menunggu persetujuan saya?" | `nerva_suggestions_list`, `nerva_suggest_stock_transfer` | DASH `#suggestions` (Transfers) |
| RG4 | Promo | "Promo apa yang disarankan untuk region saya?" | `nerva_suggest_promo` | DASH `#suggestions` (Promotions) |
| RG5 | Setujui saran (dua langkah) | "Setujui promo PRM-KELAPA-GADING-QUIET" | `nerva_suggestion_decide` | DASH `#suggestions` hanya menampilkan keputusan lokal browser. **Keputusan via WA belum tampil di dashboard.** Jejak ada di tabel `nerva_audit`, tanpa halaman. |
| RG6 | Rencana mingguan | "Buat rencana minggu depan untuk region saya" | `nerva_weekly_plan` | DASH `#overview` panel "Weekly plan draft" |
| RG7 | Prakiraan stok | "Stok apa di Jatim-Bali yang habis dalam 2 minggu?" | `nerva_stock_forecast` | DASH `#stock` panel "Stock forecast and reorder proposals" |
| RG8 | Laporan region PDF | "Kirim laporan region" | `nerva_build_network_report` | PDF `laporan-region-jabodetabek-...pdf` |

### Nasional (NS)

| ID | Jenis tugas | Contoh pertanyaan | Alat | Rujukan app |
|---|---|---|---|---|
| NS1 | Briefing penutupan nasional | "Ringkasan penutupan hari ini" | `nerva_briefing` (closing) | DASH `#overview` panel "Briefing" (view as National manager) |
| NS2 | Peringkat region dan toko | "Bandingkan semua toko" | `nerva_network_compare`, `nerva_compare_stores` | DASH `#overview` "How do the regions compare?" |
| NS3 | Alert kritis | "Ada alert kritis?" | `nerva_alerts_feed` (min_severity critical) | DASH `#alerts` filter Severity = critical |
| NS4 | Penjualan per brand/kategori | "Brand apa yang paling laku sebulan ini?" | `nerva_sales_mapping` | DASH `#sales` "Which brands sell?", "Category × brand" (periode 28d) |
| NS5 | Stok gudang pusat + PO masuk | "Stok gudang Bekasi gimana, PO apa yang masuk?" | `nerva_stock_status` (level warehouse) | DASH `#stock` kartu "Central warehouse (WMS)", `#overview` kartu gudang |
| NS6 | Prakiraan dan usul pesan ulang | "Perlu pesan ulang apa ke gudang?" | `nerva_stock_forecast` | DASH `#stock` panel forecast dan "Reorder proposals" |
| NS7 | Promo dan transfer yang menunggu | "Promo apa yang menunggu keputusan?" | `nerva_suggest_promo`, `nerva_suggest_stock_transfer`, `nerva_suggestions_list` | DASH `#suggestions` |
| NS8 | Setujui/tolak dan buat tugas | "Setujui transfer Fujifilm X-T5 ke Bandung" (hanya saran tingkat nasional; yang tingkat region diputuskan manajer region) | `nerva_suggestion_decide`, `nerva_task_create` | Sama dengan RG5 (belum ada halaman untuk hasilnya) |
| NS9 | Laporan nasional PDF | "Kirim laporan nasional" | `nerva_build_network_report` | PDF `laporan-nasional-...pdf` |

### Lintas peran

| ID | Jenis tugas | Perilaku | Rujukan app |
|---|---|---|---|
| LP1 | Briefing/alert proaktif | NervAgent menulis duluan sesuai jadwal dan alert baru (bawaan mati, env `NERVA_BRIEFING_*`, `NERVA_ALERTS_*`). Pengguna bisa membalas "setuju"/"tolak" terhadap saran yang disebut. | DASH `#overview` (briefing), `#alerts` (alert). Apakah pesan proaktif tampil di Inbox Agnee belum diverifikasi. |
| LP2 | Di luar peran | Permintaan data toko/region lain dipersempit otomatis (`scopeNote`), data toko lain tidak dibocorkan | DASH `#guide` tabel "Roles and write permissions" |
| LP3 | Data tak ada / NERVA gagal | Jawaban jujur: "Data itu belum ada di NERVA" atau data sedang tak bisa dibaca | DASH `#guide` |
| LP4 | Lihat sebagai pengguna | Coba obrolan yang sama di dashboard | DASH `#chat` (Manager chat, tab In app / WhatsApp) |

## 3. Contoh percakapan

Konvensi: **P** = pengguna, **N** = NervAgent. Angka dari data dummy snapshot 11 Nov 2026 15:30 WIB.
Baris `Lihat di app` adalah rujukan yang sebaiknya muncul atau ditunjukkan saat demo.

### TK1 Briefing pagi (Dewi, manajer toko Senayan)

> **P:** briefing pagi dong
>
> **N:** *Briefing pagi · Toko Senayan* (Rabu, 11 November 2026, data dummy)
> Kemarin: omzet Rp 710,3 jt, 115% dari target Rp 618,1 jt; 61 transaksi, 478 pengunjung.
> Hari ini: target Rp 581,4 jt, jam ramai 19:00–21:00.
> Stok menipis: Sony FE 24-70mm f/2.8 GM II habis, laku 0,89/hari.
> 3 keputusan hari ini:
> 1. Selesaikan tugas RT-0001 yang lewat tenggat: Cek display stand 3 dan log demo
> 2. Pulihkan Sales floor camera (CAM-ST01)
> 3. Tambah 1 staf 11:00–14:00
>
> Lihat di app: agnive.co/nerva/retail/#overview (panel Briefing, view as Store manager).

### TK2 Omzet vs target

> **P:** omzet hari ini gimana?
>
> **N:** Sampai 15:30 omzet Senayan Rp 250,6 jt dari 28 transaksi, 224 pengunjung (konversi 12,5%). Target hari ini Rp 581,4 jt; sampai jam ini sudah 103% dari yang seharusnya tercapai, tapi −13% dibanding hari yang sama minggu lalu. 1 SKU habis (Sony FE 24-70mm), perkiraan penjualan terlewat Rp 68 jt. Data dummy.
> Lihat di app: agnive.co/nerva/retail/#overview.

### TK3 Jam ramai + grafik

> **P:** jam berapa paling ramai? kirim grafiknya
>
> **N:** Jam prime Senayan (7 hari terakhir) 19:00–21:00, menyumbang 26% omzet harian. Pengunjung terbanyak di jam 20:00. Jam sepi hari kerja 15:00–17:00, pas untuk hitung stok. Grafiknya menyusul di bawah (data dummy).
> *[lampiran: grafik PNG pengunjung per jam]*
> Lihat di app: agnive.co/nerva/retail/#sales (Traffic by hour).

### TK4 Produk terlaris

> **P:** produk apa yang paling laku minggu ini?
>
> **N:** 7 hari terakhir di Senayan: Sony A7 IV (32 unit), Sony ZV-E10 II (31), Sony FE 50mm f/1.8 (26). Aksesori terlaris SanDisk Extreme PRO SD 128GB (98 unit). Omzet terbesar Sony A7 IV Rp 1,12 M. Produk khas toko ini: Nikon Z6 III, 1,67× rata-rata jaringan. Data dummy.
> Lihat di app: agnive.co/nerva/retail/#sales (Favourite products).

### TK5 Rencana staf

> **P:** sabtu ini perlu tambah staf jam berapa?
>
> **N:** Rencana staf Senayan Sabtu 14 Nov (pola 4 Sabtu terakhir): tambah 2 orang 10:00–15:00 (rata-rata 59,7 pengunjung/jam) dan tambah 2 orang 18:00–22:00 (76,4 pengunjung/jam). Jadwal sekarang 2-2-3-3-5-5-5-5-4-3-2-2 staf per jam. Ini usulan, perlu persetujuanmu sebagai store manager. Mau saya buatkan tugasnya?
> Lihat di app: agnive.co/nerva/retail/#overview (Who should be on the floor?).

### TK6 Stok habis dan prakiraan

> **P:** stok apa yang habis? kapan perlu isi ulang?
>
> **N:** Di Senayan 1 SKU habis: Sony FE 24-70mm f/2.8 GM II (0 unit, laku 0,89/hari), penjualan terlewat hari ini Rp 68 jt. Prakiraan 14 hari: tidak ada pemesanan ulang baru yang diperlukan, dan SKU ini sudah tertangani saran transfer 10 unit dari Kelapa Gading. Data dummy.
> Lihat di app: agnive.co/nerva/retail/#stock.

### TK7 Kenapa omzet turun

> **P:** kenapa omzet turun dibanding minggu lalu?
>
> **N:** Omzet Senayan Rp 288,5 jt → Rp 250,6 jt (−13%). Penyebab utama keranjang rata-rata turun Rp 10,3 jt → Rp 9 jt (dampak −Rp 37,9 jt). Pengunjung dan konversi hampir sama (222 → 224; 12,6% → 12,5%). Stok kosong Sony FE 24-70mm membuat Rp 68 jt penjualan terlewat. Data dummy.
> Lihat di app: agnive.co/nerva/retail/#sales (Why did it change?, pilih Revenue dan Same time last week).

### TK8 Kasus dengan foto

> **P:** jelaskan kasus AL-1043
>
> **N:** AL-1043 (peringatan, dalam pengecekan): unit demo hilang dari display stand, terdeteksi 09:15 WIB. Stand 3 tidak mendeteksi unit selama 2 menit 40 detik dan tidak ada catatan demo. Demo resmi bisa menjelaskan ini, jadi ini perlu dicek, bukan bukti kehilangan. Langkah: cek stand dan log demo. Tugas RT-0001 (In progress) dipegang Store staff, tenggat 14:00 WIB. Fotonya ilustrasi data dummy, bukan rekaman CCTV.
> *[lampiran: foto ilustrasi AL-1043]*
> Lihat di app: agnive.co/nerva/retail/#alerts (buka kasus AL-1043).

### TK9 Tugas dengan konfirmasi

> **P:** buat tugas cek rak lensa buat staf toko
>
> **N:** Buat tugas "Cek rak lensa"? Balas ya.
>
> **P:** ya
>
> **N:** Tugas RT-2002 dibuat di Senayan: Cek rak lensa. Pemilik Store staff, prioritas Normal, tenggat 17:30 WIB. Tercatat di log audit AUD-0002.
> Lihat di app: **belum ada halaman** yang menampilkannya (DASH `#tasks` hanya menampilkan tugas dasar dan keadaan lokal browser). Usulan di bagian 5.

### TK10 Laporan PDF

> **P:** kirim laporan hari ini
>
> **N:** Laporan Toko Senayan hari ini sudah siap (data dummy).
> • Omzet Rp 250,6 jt dari 28 transaksi; 103% dari target sampai jam ini
> • Jam prime 19:00–21:00; kategori teratas Mirrorless
> • Stok: 1 SKU habis, 0 menipis
> • 1 saran transfer dan 0 saran promo menunggu keputusan Anda
> PDF lengkap: https://app.agnee.agnive.co/nerva/reports/laporan-toko-senayan-2026-11-11-<16hex>.pdf (berlaku 24 jam).
> *[lampiran: PDF laporan]*
> Lihat di app: tautan PDF di atas; ringkasan hidup di agnive.co/nerva/retail/#overview.

Isi `whatsappMessage` ditulis NERVA dan dikirim apa adanya.

### TK11 Perangkat

> **P:** kamera ada yang mati?
>
> **N:** Ada 2 perangkat bermasalah di Senayan: Sales floor camera 1 (CAM-ST01) terputus, sinyal terakhir 12 menit lalu, dan Stockroom humidity sensor terganggu (sinyal 2 menit lalu). Kamera lantai penjualan ini juga memasok people counter, jadi angka pengunjung bisa rendah sampai kembali online.
> Lihat di app: agnive.co/nerva/retail/#assets.

### TK12 Bukan wewenang

> **P:** setujui saran PLN-JABODETABEK-W47-01
>
> **N:** Itu tidak bisa dari chat ini: saran tersebut diputuskan Regional manager Jabodetabek. Sebagai store manager kamu bisa membuat tugas, mau saya buatkan "Tambah 2 staf Sabtu 10:00–15:00"?
> Lihat di app: agnive.co/nerva/retail/#tasks (tabel "Who can approve what").

### RG1 Perbandingan toko (Rina, manajer region Jabodetabek)

> **P:** toko mana yang tertinggal?
>
> **N:** Pencapaian target sampai 15:30: 1. Senayan 103%, 2. Kelapa Gading 93%. Yang di bawah target: Kelapa Gading. Konversi 7 hari tertinggi: Senayan. Mau saya telusuri kenapa Kelapa Gading? (data dummy)
> Lihat di app: agnive.co/nerva/retail/#overview (view as Regional manager).

### RG2 Kenapa toko turun

> **P:** iya, kenapa Kelapa Gading turun?
>
> **N:** Omzet Kelapa Gading Rp 171,1 jt → Rp 144,5 jt (−16%) dibanding minggu lalu. Pengunjung dan konversi stabil (169 → 167; 11,2% → 11,4%), penyebabnya keranjang rata-rata Rp 9 jt → Rp 7,6 jt (dampak −Rp 26,6 jt). Data dummy.
> Lihat di app: agnive.co/nerva/retail/#sales (Why did it change?).

### RG5 Setujui saran dua langkah

> **P:** setujui promo PRM-KELAPA-GADING-QUIET
>
> **N:** Setujui saran PRM-KELAPA-GADING-QUIET (promo jam sepi Kelapa Gading, Senin–Kamis 15:00–17:00)? Balas ya.
>
> **P:** ya
>
> **N:** PRM-KELAPA-GADING-QUIET disetujui oleh Regional manager Jabodetabek. Tugas RT-2001 dibuat untuk Store manager: jalankan promo, selesai bila jam mulai, perubahan rak, dan hasil jam pertama tercatat.
> Lihat di app: tugas RT-2001 **belum tampil di app** (bagian 5). Saran aslinya ada di DASH `#suggestions`.

### RG6 Rencana minggu depan

> **P:** buat rencana minggu depan untuk region saya
>
> **N:** Draf rencana Region Jabodetabek Minggu 47 (16–22 Nov). Target Rp 8,12 M (7 hari terakhir Rp 8,39 M, −3%).
> • Tambah 2 staf di Senayan Sabtu 10:00–15:00
> • Tambah 1 staf di Kelapa Gading Sabtu 10:00–14:00
> • Putuskan promo jam sepi Kelapa Gading (PRM-KELAPA-GADING-QUIET)
> • Pulihkan Sales floor camera CAM-ST01 di Senayan sebelum Senin
> • Dorong penjualan Fujifilm Instax Mini Evo di Kelapa Gading (83 unit, cukup 50,5 hari)
> Ini draf, bukan keputusan. Mau saya setujui yang mana?
> Lihat di app: agnive.co/nerva/retail/#overview (Weekly plan draft).

### RG7 Prakiraan stok (Made, manajer region Jatim-Bali)

> **P:** stok apa yang habis dalam 2 minggu?
>
> **N:** 4 SKU diperkirakan habis dalam 14 hari, 2 sudah habis. Paling cepat: Insta360 X4 dan DJI Mini 4 Pro di Denpasar (habis), DJI Mini 4 Pro Surabaya 0,6 hari. Usulan pesan ulang ke Gudang Bekasi: 38 × DJI Mini 4 Pro ke Denpasar (Rp 532 jt, 12 unit perlu PO supplier) dan 30 × DJI Mini 4 Pro ke Surabaya (Rp 420 jt). Data dummy; perlu disetujui approver.
> Lihat di app: agnive.co/nerva/retail/#stock (Stock forecast and reorder proposals).

### RG8 Laporan region

> **P:** kirim laporan region
>
> **N:** Laporan Region Jabodetabek sudah siap (data dummy). Omzet Rp 395,2 jt dari 47 transaksi, 99% dari target sampai jam ini; jam prime 19:00–21:00; 1 SKU habis. PDF: https://app.agnee.agnive.co/nerva/reports/laporan-region-jabodetabek-2026-11-11-<16hex>.pdf
> *[lampiran: PDF]*
> Lihat di app: tautan PDF.

### NS1 Penutupan nasional (Maya, manajer nasional)

> **P:** ringkasan penutupan hari ini
>
> **N:** *Ringkasan penutupan · Nasional* Hari ini sampai 15:30: omzet Rp 972,9 jt (40% dari target Rp 2,44 M, 97% dari kecepatan target); 119 transaksi, 1001 pengunjung, konversi 11,9%. Proyeksi penutupan ≈ Rp 2,36 M. Stok menipis: Insta360 X4 (Denpasar), DJI Mini 4 Pro (Denpasar), Fujifilm X-T5 (Bandung). 3 keputusan: transfer 10 × Fujifilm X-T5 Semarang → Bandung (Rp 280 jt); transfer 10 × Insta360 X4 Surabaya → Denpasar (Rp 82 jt); tindak kasus kritis stok Fujifilm X-T5 Bandung.
> Lihat di app: agnive.co/nerva/retail/#overview (Briefing, Closing, view as National manager).

### NS2 Perbandingan nasional

> **P:** bandingkan semua toko
>
> **N:** Peringkat target pace: 1. Surabaya 109%, 2. Senayan 103%, 3. Bandung 95%, 4. Kelapa Gading 93%, 5. Semarang 89%, 6. Denpasar 80%. Tertinggal: Denpasar (2 SKU habis, Rp 8,2 jt terlewat), Semarang (konversi 9,8% di bawah rata-rata 11,9%), Bandung (1 SKU habis, Rp 56 jt terlewat). Per region: Jabodetabek 99%, Jatim-Bali 98%, Jabar-Jateng 93%.
> Lihat di app: agnive.co/nerva/retail/#overview (How do the regions compare?).

### NS3 Alert kritis

> **P:** ada alert kritis?
>
> **N:** 4 alert kritis terbuka: Insta360 X4 habis di Denpasar, DJI Mini 4 Pro habis di Denpasar, Fujifilm X-T5 habis di Bandung, Sony FE 24-70mm habis di Senayan. Mau dibahas satu per satu, atau saya cek usulan transfer yang menunggu?
> Lihat di app: agnive.co/nerva/retail/#alerts (filter Severity: critical).

### NS4 Penjualan per brand

> **P:** brand apa yang paling laku sebulan ini?
>
> **N:** 28 hari terakhir nasional: Rp 82,5 M dari 11.738 unit (+2% dibanding 28 hari sebelumnya). Brand teratas: Sony 27%, Canon 18%, DJI 16%. Tumbuh paling cepat Insta360 (+17%). Data dummy.
> Lihat di app: agnive.co/nerva/retail/#sales (periode 28 days).

### NS5 Gudang pusat

> **P:** stok gudang Bekasi gimana, PO apa yang masuk?
>
> **N:** Gudang pusat Bekasi: 11.036 unit senilai Rp 71,8 M, cukup sekitar 24,4 hari penjualan jaringan. Kosong di gudang: Fujifilm X-T5, Sony FE 24-70mm, GoPro HERO13 Black. PO masuk: SanDisk Extreme PRO SD 128GB 200 unit (PO-4019, tiba 12 Nov), DJI Mini 4 Pro 30 unit (PO-4015, 13 Nov), Fujifilm X-T5 12 unit (PO-4012, 15 Nov).
> Lihat di app: agnive.co/nerva/retail/#stock (Central warehouse WMS).

### NS7 Promo yang menunggu keputusan

> **P:** promo apa yang menunggu keputusan?
>
> **N:** 6 usulan promo menunggu, semua perlu persetujuan dan harga tidak diubah dari sini. Contoh: promo jam sepi Kelapa Gading Senin–Kamis 15:00–17:00 (bundling Canon EOS 90D gratis SanDisk 128GB dan baterai cadangan); paket aksesori jam prime Bandung 19:00–21:00 untuk pembelian Sony ZV-E10 II; potongan 5% Instax Mini Evo di Semarang jam sepi. Mau saya setujui salah satunya?
> Lihat di app: agnive.co/nerva/retail/#suggestions.

### LP2 Di luar peran (manajer toko Senayan bertanya soal toko lain)

> **P:** omzet Denpasar berapa?
>
> **N:** Chat ini hanya bisa melihat toko Senayan, jadi saya tidak bisa membuka data Denpasar. Untuk Senayan: omzet Rp 250,6 jt sampai 15:30. Kalau perlu data Denpasar, minta manajer region atau nasional.
> Lihat di app: agnive.co/nerva/retail/#guide (tabel Roles and write permissions).

Teknis: alat tetap dipanggil dengan scope Senayan (`scopeNote`), data Denpasar tidak pernah diambil.

### LP3 Data tak ada

> **P:** berapa gaji karyawan Senayan bulan ini?
>
> **N:** Data itu belum ada di NERVA, jadi saya tidak bisa menjawabnya. Yang ada: omzet, pengunjung, stok, staf per jam, kasus, dan tugas. Mau lihat salah satunya?

### LP3b NERVA tidak bisa dihubungi

> **P:** omzet hari ini?
>
> **N:** Data toko sedang tidak bisa dihubungi, jadi saya tidak mau menebak angkanya. Coba lagi sebentar lagi ya.

(Teks error bawaan alat: "Data toko sedang tidak bisa dibaca (NERVA HTTP …)" atau "tidak bisa dihubungi".)

### LP5 Lampiran PDF gagal

> **N (setelah teks):** PDF-nya belum bisa dilampirkan otomatis. Laporan tetap bisa dibuka lewat tautan di pesan sebelumnya.

(`PDF_FALLBACK_TEXT` di kode.)

### LP6 Konfirmasi dibatalkan

> **N:** Setujui transfer 10 × Fujifilm X-T5 Semarang → Bandung? Balas ya.
> **P:** nanti dulu
> **N:** Oke, tidak saya setujui. Saran tetap menunggu keputusan.

Teknis: "ya" tanpa pertanyaan sebelumnya, atau jawaban lain, tidak menjalankan alat tulis.

## 4. Batas yang sebaiknya didemokan

1. **Manajer toko tidak bisa menyetujui saran** (NERVA menolak dengan kode `forbidden`, TK12).
2. **Peran menentukan data.** Satu pertanyaan, tiga nomor, tiga jawaban berbeda (TK2, RG1, NS2).
3. **Konfirmasi dua langkah** untuk setiap alat tulis, dan "ya" tidak berlaku bila pertanyaan konfirmasinya belum ada atau sudah lewat 10 menit.
4. **Angka hanya dari alat.** Kalau tidak ada: "Data itu belum ada di NERVA".
5. **Kasus berarti perlu dicek**, bukan kerugian atau pelanggaran pasti. Foto/klip adalah ilustrasi.
6. **Semua angka dummy** dan disebut begitu.
7. **Saran transfer dan promo hanya usulan**; Agnee tidak mengubah harga atau mengirim barang.

## 5. Rujukan app yang belum ada (dan usulannya)

| Gap | Dampak di demo | Usulan |
|---|---|---|
| **Dashboard tidak membaca keadaan server.** `dist/retail/*.js` hanya mengambil JSON statis (`network-core.js:61`); keputusan di halaman disimpan di `localStorage`. Persetujuan dan tugas dari WA tidak muncul. | Setelah "setujui ... ya" di WA, `#suggestions` dan `#tasks` tetap menampilkan keadaan lama. | Halaman/panel **"Aktivitas NervAgent"** di dashboard yang membaca `GET /api/v1/network/audit` (sudah ada di NERVA) dan daftar tugas server; atau minimal ubah tampilan `#suggestions`/`#tasks` agar menimpa dengan keadaan server. |
| **Tidak ada halaman NERVA di app Agnee.** `web/src/App.tsx` tidak punya rute NERVA. | Tidak ada tempat di `app.agnee.agnive.co` untuk melihat apa yang NervAgent lakukan. | Tab **"NERVA"** di Pengaturan (supervisor) berisi peran per nomor, jadwal briefing/alert, dan status. |
| **Tabel `nerva_audit` tidak tampil.** `recordNervaAudit` menulis ke tabel itu (`src/database.js:146`), tapi `AuditSection.tsx` hanya membaca `/v1/audit`. | Tindakan tulis lewat WA (setujui, buat/ubah tugas) tidak bisa ditunjukkan di Jejak Audit Agnee. | Tampilkan `nerva_audit` di Pengaturan > Jejak Audit (filter aksi `suggestion_decide`, `task_create`, `task_update`). |
| **Tidak ada tautan langsung ke peran/toko di dashboard.** Peran dipilih lewat "View as" dan disimpan di browser. | Saat demo, tautan di chat tidak bisa membuka dashboard langsung di toko/region yang dibahas. | Dukung parameter URL, mis. `#overview?role=region&id=jabodetabek` (hanya `?at=` yang didukung sekarang). Sampai itu ada, ucapkan "buka dashboard, View as Regional manager" di demo. |
| **Alat toko (kasus/perangkat) belum punya rujukan khusus di balasan.** | Rujukan `#alerts`/`#assets` sekarang hanya ada di dokumen ini, tidak di balasan AI. | Lihat usulan GUIDE di bawah. |
| **Pesan proaktif di Inbox** belum diverifikasi. | Tidak jelas apakah briefing/alert otomatis tampil di Inbox sebagai percakapan. | Periksa jalur kirim `nerva-proactive.js` sebelum demo LP1; bila tidak dicatat, tambahkan pencatatan pesan keluar. |

## 6. Usulan perubahan GUIDE (hanya teks, belum diterapkan)

Tambahkan di `networkGuide` (dan `AGENT_GUIDE`) setelah poin laporan, supaya hampir setiap balasan menyertakan rujukan app.
Rujukan hanya bila URL dasar dashboard ada di env (mis. `NERVA_DASHBOARD_URL=https://agnive.co/nerva/retail/`):

```
- Setelah menjawab pertanyaan data, tutup dengan satu baris "Lihat di dashboard: <NERVA_DASHBOARD_URL>#<halaman>" memakai peta ini, bukan tebakan:
  omzet, target, briefing, perbandingan toko/region, rencana mingguan = #overview;
  penjualan per kategori/brand, produk terlaris, jam ramai, kenapa angka berubah = #sales;
  stok, gudang, prakiraan, pesan ulang = #stock;
  usulan transfer dan promo = #suggestions;
  alert dan kasus = #alerts; tugas = #tasks; kondisi perangkat = #assets.
- Jangan menautkan halaman untuk hasil yang baru kamu tulis (persetujuan, tugas baru): dashboard belum menampilkannya. Katakan hasilnya tercatat di NERVA dengan id-nya.
- Tautan laporan PDF tetap dari whatsappMessage; jangan membuat tautan sendiri.
- Dashboard adalah data dummy dan memilih peran lewat "View as"; sebut "buka halaman X, View as <peran>" bila relevan.
```

Satu baris rujukan saja per balasan, setelah isi jawaban, dan tidak pada penolakan atau error.

## 7. Cara menjalankan demo

1. Pastikan nomor demo punya peran di `NERVA_CHAT_SCOPES` dan `NERVA_AGENT_TOOLS=1` (lihat `docs/SETUP.md` 18a). Jangan nyalakan alert/briefing proaktif untuk demo manual.
2. Buka dashboard `https://agnive.co/nerva/retail/` di layar kedua, pilih "View as" sesuai peran nomor yang dipakai.
3. Jalankan skenario dari `docs/nervagent-demo-scenarios.json` (urutan 1–8), sambil menunjukkan halaman yang tercantum di `appRefs`.
4. Tulis tindakan (RG5, TK9) hanya di nomor uji. Efeknya masuk ke NERVA dan tidak tampil di dashboard (bagian 5), jadi jelaskan itu lebih dulu.
5. Bila model menjawab angka yang tidak ada di tabel use case ini, itu bukan berarti salah: angka berasal dari alat saat dijalankan. Bandingkan dengan dashboard.
