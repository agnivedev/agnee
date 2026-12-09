# Sumber — Pustaka Opit

| Isi | Sumber | Status |
| --- | --- | --- |
| Funnel, FAQ, persona, aturan keras, aturan grup, template EA, jadwal harian | `~/Code/pustakaopit/content/vip/PLAYBOOK-AGNEE-VIP-IB.md` (draft pemilik 10 Des 2026) | draft |
| Template setup, update hasil, rekap | `~/Code/pustakaopit/content/vip/FORMAT-SINYAL-VIP.md` (draft pemilik 10 Des 2026) | draft |
| Judul, subjudul, link ebook | `~/Code/pustakaopit/ebook/katalog.csv` kolom `judul`, `subjudul`, `link_mayar` | live (42 judul) |
| Cover ebook | `~/Code/pustakaopit/ebook/_v4-final/<KODE>/cover-v4.png` | ada untuk semua kode |
| Link IB | `https://ma.valetax-indonesia.com/p/2738429` (dikonfirmasi pemilik 10 Des 2026) | confirmed |
| Harga EA bZone Gold Dewa 0.5 | Playbook (Rp 899rb/bulan, 3 bulan Rp 2.427.300, 6 bulan Rp 4.584.900) | dari playbook |

## Perbedaan dengan draft dan alasannya
- Kalimat risiko di setup: draft format menulis "Edukasi bZone, bukan saran investasi. Trading berisiko, keputusan
  di tangan masing-masing." Aturan pemilik untuk Agnee mewajibkan kalimat persis "Edukasi, bukan saran investasi.
  Trading berisiko." Templat setup memakai kalimat wajib itu lalu "Keputusan di tangan masing-masing."
- Contoh caption album di playbook memakai manfaat dari iklan. Generator memakai kolom `subjudul` katalog
  (data nyata) supaya tidak ada teks karangan.

## Data yang belum ada (jangan dikarang)
- `{{PROSES_PINDAH_IB}}`: kebijakan Valetax untuk pindah IB. Sampai ada: handoff ke manusia.
- `{{MIN_DEPOSIT}}`: minimal deposit per jenis akun.
- `{{HARI_TIDAK_AKTIF}}` dan `{{HARI_TENGGANG}}` di aturan grup (usul 14 dan 7 hari, belum diputuskan).
- Status izin Valetax di Bappebti: belum dicek. Promosi BK hanya di grup tertutup, dengan kalimat risiko.
- Aturan setup bZone tertulis (sumber angka entry/SL/TP). Sampai ada: angka setup hanya dari trader pemilik.
- Penerima handoff manusia dan jam kerjanya.
- Forward test demo 4 minggu EA Dewa belum jalan; whitelist IB EA masih 0 akun.
