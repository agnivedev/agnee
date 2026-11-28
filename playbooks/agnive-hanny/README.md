# Playbook agnive-hanny

Dua cakupan:

| File | Cakupan |
| --- | --- |
| `umum.md` | Umum: DIAM. Semua yang bukan penagih pinjol tidak dibalas, diserahkan ke pemilik nomor |
| `pinjol.md` | Produk "Template Pinjol": membalas penagih. Direvisi 28 Nov 2026 jadi ~65% manusiawi, ~35% hukum |
| `produk.json` | Manifest (deskripsi produk dipakai AI untuk memilih template) |

## Keputusan revisi 28 Nov (arahan Hanny: 65% manusiawi, riset hukum + cara menangani)

- Urutan sikap: kemanusiaan, niat bayar, solusi (penjadwalan/cicilan tertulis), baru batas. Hukum hanya muncul bila ada ancaman, satu peringatan tenang.
- Cerminkan nada: penagih sopan dibalas hangat tanpa kata hukum; kasar dibalas tenang; mengiba/ditekan atasan diakui tanpa janji; melunak diberi terima kasih.
- Tidak berubah: larangan angka/tanggal, data pribadi, rekening pribadi/tautan, batas keluarga/karyawan, daftar serah ke manusia.
- Ditambah: Portal Tenaga Penagihan AFPI untuk memeriksa identitas penagih; tawaran keringanan dari penagih tidak langsung diterima (minta tertulis, pemilik nomor memastikan lewat kanal resmi); larangan penagihan ke kontak darurat/keluarga/kantor.
- Tidak dimasukkan karena belum terverifikasi: nominal denda (sumber bertentangan: Rp750 juta vs Rp200 juta pasca UU 1/2026), UU PDP (tak ditemukan sumber soal penagihan), klaim "penagihan berhenti 90 hari", klausul persetujuan konsumen untuk menagih di luar jam, nomor pasal POJK 40/2024.

## Sumber (riset 28 Nov 2026, dari ringkasan pencarian, bukan teks resmi; verifikasi ke teks resmi sebelum mengutip lebih jauh)

- Jam 08.00-20.00 Sen-Sab di luar libur nasional, Pasal 62 ayat (2) POJK 22/2023; ancaman/mempermalukan dilarang: Bisnis.com 9 Jan 2024, Okezone 1 Okt 2024, OJK menegaskan lagi Bisnis.com 7 Mei 2026.
- Penagihan hanya ke debitur, bukan kontak darurat/kantor; PUJK bertanggung jawab atas vendor: CNBC Indonesia 5 Mei 2026, babelinsight.id, Bisnis.com 19 Jan 2024.
- Sanksi administratif (tanpa nominal): marinews.mahkamahagung.go.id.
- UU ITE Pasal 29 jo. 45B (UU 1/2024), pidana 4 tahun; denda berbeda antarsumber: Hukumonline "Pasal 29 UU ITE", Hukumonline pengancaman via media elektronik.
- POJK 40/2024 (fintech lending: penagihan bertahap, tanggung jawab penyelenggara atas pihak ketiga, tanpa ancaman): CNBC Indonesia 29 Mar 2025, Bisnis.com.
- AFPI: kode etik, Portal Tenaga Penagihan (PTP), blacklist penagih, kontak 150505 / pengaduan@afpi.or.id: Bisnis.com 30 Okt & 17 Nov 2025, detik.com "cara nego ulang bunga dan cicilan pinjol".
- OJK 157 dan WA 081157157157 (= 0811-5715-7157): Bisnis.com 30 Okt - 5 Nov 2026.
- Cara menangani/negosiasi: Okezone 25 Jan 2025 (jujur soal kondisi, minta cicilan sesuai kemampuan, siapkan data), iuwashtangguh.or.id (restrukturisasi legal, minta nomor tiket), fame.grid.id (jangan langsung terima keringanan dari DC), Bisnis.com 1 Okt 2026 & 13 Feb 2026 (keringanan bukan penghapusan utang), medcom.id.
- Tidak ditemukan: thread Reddit/Kaskus dan video YouTube yang bisa dirujuk lewat pencarian; pola manusiawinya diambil dari artikel di atas.

## Memuat

```bash
scp playbooks/agnive-hanny/{umum.md,pinjol.md,produk.json} root@94.237.73.190:/opt/agnee/playbooks/agnive-hanny/
# lalu di /opt/agnee: load-playbooks.js playbooks/agnive-hanny (simulasi -> --apply -> simulasi 0 baris)
```
