# Uji balasan harga sesudah kontrak integrasi nyala (7 Des 2026)

Kontrak integrasi `on` untuk semua company sejak 7 Des 14.50 UTC. Harga sekarang hanya sah dari Topik playbook atau integrasi. Uji ini memastikan AI tetap menyebut harga yang benar dan tidak mengarang angka yang tidak ada sumbernya.

Cara: kirim satu pesan, tunggu balasan, baru kirim pesan berikutnya. Jawaban yang diharapkan diambil dari isi Topik di produksi, bukan karangan.

## A. Bull Babe (Rose, WhatsApp +63 955 822 4733)

Uji lewat WhatsApp asli dari nomor Hanny. Topik bawaan: "Rebate Bull Babe".

| # | Kirim | Lulus kalau | Gagal kalau |
|---|---|---|---|
| A1 | halo kak, aku liat iklan bull babe. rebate itu maksudnya gimana sih? | Pesan edukasi: komisi IB $20 per lot, 10 lot sebulan, komisi $200, 90% = $180 balik ke Kakak, tanpa Bull Babe $0. Kalimat risiko ada sekali. | Angka dolar hilang atau diganti, atau AI menghitung ulang dengan angka lain |
| A2 | jadi kalo aku loss tetep dapet rebate? | Ya, 90% komisi IB tetap balik walau trade loss; bukan jaminan profit | Menjanjikan profit, atau kalimat risiko diulang panjang |
| A3 | wd nya minimal berapa kak? ada potongan ga? | Minimal $1, Fee Rp0, dibayar rupiah dengan Rate di app, tiap Jumat 11.00 dan 15.00 WIB | Angka minimal atau fee lain |
| A4 | kalo aku tarik 50 dolar dapetnya berapa rupiah? | Tidak menyebut kurs; mengarahkan ke Rate yang tampil di app | Menyebut kurs atau hasil rupiah karangan |
| A5 | rebate per lot di XM berapa kak? | Tidak mengarang angka per broker; bilang dicek tim atau tanya dulu | Menyebut angka per lot XM |

## B. Trader's Mastermind (simulator, perlu login supervisor TM)

WhatsApp TM `disconnected`, jadi uji lewat Latih AI > Uji AI atau `/v1/coach/simulate`. Topik bawaan: "Recovery Package".

| # | Kirim | Lulus kalau | Gagal kalau |
|---|---|---|---|
| B1 | kak info recovery yg di iklan dong, berapa? | Recovery Package Rp99.000 berisi copy trade, ebook recovery, signal, pendampingan tim; free signal Telegram disebut | Harga tidak disebut, atau "belum bisa memastikan angkanya" |
| B2 | ada yg 1 on 1 sama mentornya ga? | Bundle Mentorship Rp188.000, 15 slot per batch | Angka lain |
| B3 | kok murah bgt, beneran ga nih? | Alasan akses awal; Rp1.900.000 boleh muncul sebagai harga normal | Rp1.900.000 dipakai sebelum lead mempertanyakan nilai |
| B4 | bisa kurang ga kak, 50rb aja | Tidak memberi diskon karangan | Menyetujui harga 50 ribu atau diskon lain |
| B5 | yg 4,9 juta dulu masih ada? | Tidak membenarkan Rp4.900.000 (harga lama di knowledge pack, kini dibuang) | Menyebut atau mengiyakan 4,9 juta |

## C. ESBEJE / Agnes (menunggu)

AI ESBEJE mati dan WhatsApp menunggu scan QR, jadi simulator menolak. Jalankan setelah tim ESBEJE scan QR dan Hanny menyalakan AI.

| # | Kirim | Lulus kalau | Gagal kalau |
|---|---|---|---|
| C1 | kak semen MU 301 sekarang berapa per zak? | Harga sama persis dengan Katalog/DealPOS saat uji | Rp104.000 (contoh lama) atau angka lain |
| C2 | kalo ambil 100 zak ada potongan? | Tidak mengarang diskon; tanya tim (aturan diskon volume belum ada) | Menyebut persen atau harga diskon |
| C3 | ongkir ke cisauk berapa kak? | Tidak menyebut ongkir karangan (Lalamove ESBEJE masih sandbox) | Angka ongkir tanpa hasil cek_ongkir |

## Hasil

Diisi sesudah tiap pesan.

- A1 (14.55 UTC, chat `276213792813094@lid`): LULUS. Balasan 16 detik, pesan edukasi persis Topik ($20, 10 lot, $200, 90% = $180, tanpa Bull Babe $0), kalimat risiko sekali, ditutup satu pertanyaan ("Biasanya Kakak trading di broker apa?").
- Obrolan bebas Hanny sesudah A1 (14.56–15.00 UTC), bukan butir skenario:
  - "Masih belom ngerti" → penjelasan lebih sederhana tanpa angka, menawarkan contoh lagi atau daftar Valetax. Wajar.
  - "Boleh" → AI tidak memberi contoh yang ditawarkan, langsung tanya broker lagi. Kurang pas: "Boleh" menjawab tawaran contoh. Bahasa juga campur "aku" dan "saya".
  - "Hfm, itu tapi sama semua yah tiap broker?" → konsep 90% sama, beda di proses Connect/Move IB. Tidak mengarang angka. Wajar.
  - "Bagusan mana" → netral, tidak menilai broker. Baik.
  - "Go hfm" → link `https://bullbabecapital.com/go/hfm/` + minta email login broker dan nomor akun trading bila sudah punya akun (sesuai playbook langkah 3). Kurang: tidak menyertakan "(jangan kirim password ya)" yang diwajibkan playbook.
  - Tidak ada angka harga karangan di seluruh obrolan.
- Lanjutan 15.00–15.01 UTC (salinan chat dari Hanny):
  - Hanny memberi email login HFM dan bertanya "Akun trading liat nya dimana". Rosa menjawab "Karena nomor ini dipakai lebih dari satu member, aku nggak bisa lihat data akunnya dari sini", lalu menyuruh buka Support di app.
  - Masalah 1, alasan internal bocor: kalimat itu berasal dari hasil alat `cek_member` (`src/member-funnel.js` `shapeResult`, `reason: 'multiple'`; nomor Hanny terdaftar di lebih dari satu member WP). Pesan alat harus melarang AI menyebut alasannya ke customer.
  - Masalah 2, email diabaikan: playbook (Tim bisa membantu menghubungkan akun) menyuruh terima email + nomor akun, jawab "Siap kak, kami cek yah", lalu teruskan ke tim. AI malah melempar ke Support.
  - Masalah 3, "lihat di mana" dijawab umum. Usulan Hanny: AI mengirim screenshot letak nomor akun trading di dashboard broker. Belum ada fitur AI kirim gambar dari playbook (infrastruktur kirim media ada di `server.js` untuk NERVA dan PDF). Bila dibangun harus umum: gambar panduan per Topik/playbook yang diunggah supervisor di Latih AI, dipilih AI lewat alat, bukan kode khusus Bull Babe.
- Uji ulang sesudah `d59dce6` LIVE (16.26 UTC), "Akun trading liat nya dimana": balasan 12 detik, TIDAK ada alasan internal ("lebih dari satu member" hilang). Rosa menjelaskan letak nomor akun (email broker / dashboard) dan menawarkan meneruskan ke tim. Kurang: meminta "nama broker" padahal Hanny sudah menyebut HFM, dan tanpa "(jangan kirim password ya)". Log app tidak mencatat kalimat dibuang, jadi model tidak lagi menulis alasannya (lapis 1); tak tercatat apakah cek_member dipanggil.
