# SOP Stage Agnes (ESBEJE)

Sumber: MoM dan evaluasi dengan Manajemen BOD ESBEJE, 16 November 2026, serta catatan tulisan tangan "Stage Flow". Dokumen ini adalah rencana kerja. Belum ada yang diterapkan di kode.

## Keputusan

| Topik | Keputusan |
|---|---|
| Alur percakapan | 5 stage: Identitas, 6 tahap pembangunan, ruang ide, Invoice, PO |
| Yang dikerjakan sekarang | Stage 1 dan stage 2 saja |
| Invoice dan PO | Nanti dibuat lewat DealPOS |
| Arti PO | PO dari ESBEJE ke supplier |
| 6 tahap pembangunan | Versi resmi ESBEJE dari papan Daily Report: Pondasi dan Beton, Plester dan Dinding, Atap dan Plafon, Lantai, Pengecatan, Finishing tambahan |
| Pencarian internet | Serper, khusus sumber resmi |
| Ingatan AI | Tidak memakai memori model. Setiap balasan membaca database |

## Prinsip dari BOD

1. **Objektif, bukan subjektif.** Pengetahuan produk, tahap pembangunan, fitur produk, dan cara hitung harus berdasarkan rumus dan sumber resmi, bukan perkiraan AI.
2. **Urutan sumber saat AI tidak tahu:**
   1. Katalog DealPOS dan database Agnee.
   2. Playbook dan Fakta ESBEJE.
   3. Pencarian Serper, hanya ke situs resmi (produsen, pemilik merek, datasheet, SNI, PUPR). Ini gerbang terakhir sebelum bertanya ke Management.
   4. Tanya Management.
3. **Harga dan stok hanya dari DealPOS.** Tidak pernah dari internet.
4. **Database sebagai ingatan.** Sebelum membalas, AI membaca apa yang sudah dibahas di database. AI tidak bertanya ulang hal yang sudah dijawab customer, dan tidak memperkenalkan diri lagi di tengah percakapan.

## Alur stage

### Stage 1. Identitas

AI mengenali customer dengan 5W1H, satu pertanyaan per giliran, hanya untuk hal yang belum diketahui:

| Unsur | Yang dicari |
|---|---|
| Who | Perorangan, tukang, kontraktor, atau perusahaan |
| What | Apa yang dibangun atau diperbaiki, barang apa yang dicari |
| Where | Lokasi proyek atau alamat kirim |
| When | Kapan barang dibutuhkan |
| Why | Untuk pekerjaan apa (dipakai untuk menentukan tahap pembangunan) |
| How | Diambil sendiri atau dikirim, cara bayar |

Syarat bayar dicek sejak stage ini:

1. Pesanan jelas dan barang ada (stok dikonfirmasi).
2. Harga sepakat (diskon hanya dari Management).
3. Pengiriman jelas (alamat terbaca di peta, ongkir, jadwal).

### Stage 2. 6 tahap pembangunan

Customer dipetakan ke salah satu tahap. Dari tahap itu AI menyusun kebutuhan produk, cross-selling, dan upselling. Hitungan kebutuhan memakai rumus dengan asumsi dan toleransi waste yang disebut ke customer.

Nama 6 tahap berasal dari papan Daily Report ESBEJE. Daftar barang di tiap tahap berasal dari pengetahuan umum toko bangunan dan perlu dicek tim ESBEJE terhadap katalog. Penempatan pipa dan kabel di tahap 2 serta sanitair di tahap 6 adalah asumsi, karena papan tidak menyebut instalasi dan sanitair.

| No | Tahap | Barang utama | Cross-selling | Upselling |
|---|---|---|---|---|
| 1 | Pondasi dan Beton | Semen, pasir, batu kali, split, besi beton, kawat bendrat, triplek atau multiplek bekisting, kayu kaso, paku | Plastik cor, beton decking | Semen kemasan 50 kg, besi ukuran lebih besar, triplek bekisting tebal (12 sampai 18 mm) |
| 2 | Plester dan Dinding | Bata merah atau bata ringan, mortar perekat, mortar plester dan acian (MU), semen, pasir; pipa PVC dan kabel yang ditanam di dinding | Perekat bata ringan, waterproofing, lem pipa, pipa conduit | Mortar instan (MU) sebagai ganti adukan manual |
| 3 | Atap dan Plafon | Rangka baja ringan, genteng atau atap metal, gypsum atau GRC, rangka hollow atau metal stud, kompon | Sekrup baja ringan, list plafon, sekrup gypsum, talang | Gypsum tahan air untuk area lembap |
| 4 | Lantai | Keramik atau granit, perekat keramik, nat | Plin, waterproofing kamar mandi | Granit sebagai ganti keramik |
| 5 | Pengecatan | Cat dasar, cat dinding interior dan eksterior, plamir | Kuas, roller, amplas, nampan cat | Cat merek premium atau cat tahan cuaca |
| 6 | Finishing tambahan | Kloset, wastafel, kran, shower, toren, stop kontak, lampu | Selang fleksibel, seal tape, klem | Kloset duduk sebagai ganti jongkok, toren kapasitas lebih besar |

### Aturan kerja ESBEJE (papan Daily Report)

Aturan ini dipakai tim CS ESBEJE dan juga berlaku untuk AI.

**Do's**

- Target 1 hari 1 closing per orang.
- Tanya lokasi customer.
- Tanya kebutuhan: VK (volume kecil) atau VB (volume besar, pesanan di atas Rp5 juta).
- Tanya progres pembangunan customer (dipakai untuk menentukan tahap).
- Akhiri chat dengan pertanyaan.

**Don't**

- Jangan memakai kalimat negatif, misalnya "indent" atau "barang kosong". Pakai kalimat positif, misalnya menawarkan alternatif atau menyampaikan bahwa ketersediaan sedang dipastikan.

**VB di atas Rp5 juta**

Eskalasi berurutan: masukkan ke grup online, lalu SPV, lalu Head MD, lalu Pak John.

**Daily report**

- Sesi 1 pukul 06.45 sampai 13.00 dan sesi 2 pukul 13.00 sampai 21.00, dibagikan di grup online.
- Meeting coordination MD pukul 14.00 (OM / Head MD).

### Stage 3. Ruang ide

Masih kosong. Di kode hanya disiapkan slot stage tanpa perilaku.

### Stage 4. Invoice

Nanti, lewat DealPOS.

### Stage 5. PO

PO dari ESBEJE ke supplier. Nanti, lewat DealPOS.

## Rencana teknis stage 1 dan 2

1. **Status stage per chat di database.** Tiap chat menyimpan stage aktif, isian 5W1H, tahap pembangunan, barang yang dibahas, harga yang sudah disebut, alamat, dan status syarat bayar. Stage tersambung ke kolom Pipeline yang sudah ada.
2. **Kartu status di setiap balasan.** Kode menyusun ringkasan dari database dan memberikannya ke AI sebelum membalas. Penjaga di kode menahan pertanyaan ulang untuk hal yang sudah terisi.
3. **Rekomendasi per tahap.** Daftar tahap di atas dimuat sebagai data per company (bisa diubah tim ESBEJE), bukan ditulis mati di prompt.
4. **Alat cari sumber resmi (Serper).**
   - Hanya dipanggil bila katalog, playbook, dan Fakta tidak cukup.
   - Domain dibatasi ke daftar situs resmi.
   - Sumber dikutip, hasil di-cache.
   - Hasil berguna diusulkan sebagai Fakta untuk disetujui supervisor.
   - Kueri tidak memuat data customer.
   - Halaman `/privasi` diperbarui karena ada pihak ketiga baru.
5. **Tes.** Tiap bagian diuji dengan tes per fitur dan simulasi chat sebagai customer lewat `/v1/coach/simulate`, termasuk kasus nyata (semen 60 m², plafon, keramik B2B, triplek sekat).

## Yang dibutuhkan dari Hanny

- [ ] Kunci API Serper, dipasang di Pengaturan atau `.env` server (bukan lewat chat).
- [ ] Batas biaya Serper per bulan (usulan US$10).
- [ ] Pengecekan daftar barang per tahap oleh tim ESBEJE.- [ ] Isi ulang saldo OpenRouter (sekitar US$4,25 per 16 November 2026, di bawah batas aman US$5).

## Ditunda

- Isi stage 3 (ruang ide).
- Invoice dan PO lewat DealPOS.
- Sketsa peta pada catatan tulisan tangan (kemungkinan zona ongkir 1 sampai 4). Perlu dikonfirmasi saat stage 4 dikerjakan.
