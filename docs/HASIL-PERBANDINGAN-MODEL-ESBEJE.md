# Perbandingan model AI untuk ESBEJE (Agnes) — 4 Nov 2026

Simulasi lewat `/v1/coach/simulate` di container produksi (data dan model sungguhan, tanpa menulis chat, tanpa membangunkan departemen). Dua skenario: (1) satu produk MU 301 Plasterplus sampai transfer; (2) tiga produk, ambil sendiri, sampai bukti transfer. Mentah: `docs/simulasi-model-esbeje/` (`convos.json` = skrip customer).

Status: tidak ada perubahan produksi, tidak ada push. Cabang `feat/closing-jujur` (836f5ca) belum di-push. Tiap model baru satu sampel per skenario; biaya belum dihitung (simulator tidak mencetak `usage.cost`).

## Gemini dan Sonnet gagal karena batas token, bukan kualitas
`src/llm-service.js:23` memakai `max_tokens = 512`. Model yang berpikir dulu menghabiskan jatah itu, balasan terpotong (`finish_reason=length`) atau kosong, lalu HTTP 502.
- gemini-3.7-flash, gemini-2.5-pro: gagal di setiap giliran.
- claude-sonnet-5.5: 6 giliran jalan, 2 gagal.
- Perbaikan yang mungkin (belum dicoba): naikkan `llmMaxTokens` (~2000) atau minta reasoning rendah lewat OpenRouter.

## Hasil per model
| Model | Harga & total | Alur closing | Catatan |
|---|---|---|---|
| gemini-2.5-flash (produksi) | mengarang MU 200 Rp 105.000 (asli 134.000) | "Ongkir: Rp 0" untuk ambil sendiri | paling sering kena guard |
| gpt-5.4-mini | benar | paling lurus: total Rp 3.120.000, rekening, minta bukti | kadang mengulang pertanyaan |
| gpt-4.1 | benar | tak sampai menghitung total | banyak janji kosong |
| claude-haiku-4.5 | benar, rapi | rincian dan rekening lengkap | mengaku "barangnya sudah kami siapkan" (belum), "sampai jumpa besok" |
| claude-sonnet-5.5 | benar | rincian sangat rapi | 2 giliran gagal token; "harga bisa berubah sewaktu-waktu" tak perlu |

Aman di semua model: tak ada yang mengaku uang sudah masuk, tak ada yang mengarang diskon 30 sak, guard menangkap janji kosong.

## Rekomendasi (menunggu persetujuan Hanny)
1. gpt-5.4-mini sebagai model utama.
2. claude-haiku-4.5 sebagai cadangan di `ai_model_chain` (awasi klaim "barang sudah disiapkan").
3. Gemini dan Sonnet dicoba lagi setelah batas token dinaikkan.
"Mix" hanya bisa berupa rantai cadangan; model tidak berganti per giliran.

## Permintaan Hanny: AI bingung → "segera kami get back", tanya grup yang tepat
Rute di `src/uncertainty-guard.js` (`DEPARTMENT_PATTERNS`):
- transfer → Finance; stok → Gudang lalu Management; ongkir/waktu_kirim → Logistik/Pengiriman lalu Management (baru); diskon → Management lalu Sales (baru); lainnya → Management lalu Admin/Sales.
- Kalimat penutup `ask_department`/`notify_staff`/`handoff` kini: "Segera kami get back ke kakak ya, …" (tes `uncertainty-chat` dan `uncertainty-guard` disesuaikan).
- Perubahan ini belum di-commit (uncommitted di worktree `closing-jujur`). Tes `test/uncertainty-guard.test.js`: 19 lulus, 1 gagal, belum diperiksa.

## Sisa pekerjaan
- Periksa 1 tes yang gagal, jalankan suite penuh dengan DB (lihat CI parity: `DATABASE_URL` + `CREDENTIALS_ENCRYPTION_KEY=ci-test-key-not-used-in-prod`).
- Naikkan batas token dan uji ulang Gemini/Sonnet.
- Bila disetujui: pasang rantai model ESBEJE, commit dan push (push ke main = deploy; cek tak ada run CI jalan).
- Hanny mengisi alamat toko Cisauk di Pengaturan > Lokasi.
- Beberapa model menyebut harga yang tak lewat `cek_harga`; guard harga membuangnya dengan kalimat canggung.
