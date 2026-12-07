# P3 Follow-up general (7 Des 2026)

Status: selesai di cabang `claude/p3-followup-general-14b0cc` (basis `b09f8de`), di-push ke main 7 Des atas "commit push" Hanny (cek `gh run list`). Hanny 7 Des setuju arahan tahap umum yang baru ikut berlaku untuk TM.

Desain: `docs/handover/HANDOVER-SISTEM-20261129-FOLLOWUP-GENERAL.md` (disetujui 29 Nov) + keputusan Hanny 7 Des: kartu dipilih otomatis sesuai fitur aktif company; kartu dari tahap Funnel buatan company ditunda.

## Apa yang berubah

### Server
- `GET /v1/follow-up/settings` menambah:
  - `availableStages`: `inquiry` selalu; `summary` bila katalog aktif berharga (`catalog_items.price > 0`), DealPOS tersambung, atau ada pesan keluar berisi GRAND TOTAL 30 hari; `proforma` bila `dealposOrders.isUsable` atau ada `ai_sales_documents` proforma 30 hari; `payment` bila ada `payment_accounts` aktif, `companies.bank_account`, atau `companies.payment_link`. Fungsi murni: `follow-up-stage.availableStages`; kueri: `database.getFollowUpStageSignals` (baca saja, EXISTS per tabel).
  - `stageDefaults`: `offsetsHours` bawaan per tahap (untuk tampilan "Jadwal bawaan").
- Brief AI tahap `inquiry` (`src/follow-up-stage.js`) dibuat umum: label "customer berhenti membalas (belum ada rincian harga atau tagihan)"; pesan 1 = sebut singkat hal terakhir yang dibahas + SATU pertanyaan lanjutan sesuai playbook; pesan 2 = satu hal berguna dari playbook/fakta + tawarkan bantuan. Frasa "jumlah", "lokasi kirim", "stok, ukuran, waktu kirim", "barang" hilang. Brief tahap lain tidak berubah.
- Jadwal per tahap:
  - Migrasi `120_follow_up_plan_stage.sql`: kolom `follow_up_plans.stage` (NULL atau inquiry/summary/proforma/payment), indeks unik lama `(company_id, product_id)` diganti `(company_id, stage, product_id) NULLS NOT DISTINCT`.
  - `listDueFollowUps` / `getFollowUpState` mengirim `schedulePlans` (semua jadwal produk chat + umum) dan `productId`, bukan lagi satu `schedule`.
  - `follow-up-plan.pickSchedule`: (tahap, produk) → (tahap, umum) → baris lama tanpa tahap (produk, lalu umum) → `null` = jadwal bawaan tahap (offsetsHours + plafon harian).
  - `FollowUpScheduler.evaluate`: bila company punya jadwal tersimpan, tahap dibaca dulu lalu jadwalnya dipilih; bila tidak, jalur lama persis sama (cek murah dulu, tahap kemudian). `draft` dan `/v1/follow-up/send` memakai plafon dari jadwal yang benar-benar dipakai.
  - `PUT /v1/follow-up/plans` menerima `stage`. Untuk jadwal tahap: maks 3 pesan, satu per hari (400 bila dilanggar), jam digeser ke 08.00–20.00. Tanpa `stage` = jadwal lama (tetap bisa dihapus).

### Layar (Pengaturan > AI > Tindak lanjut lead yang diam, tab Jadwal)
- Satu kartu = satu tahap, hanya tahap yang tersedia. Judul tahap umum: "Customer berhenti membalas".
- Saklar tahap pindah ke kartu (dulu kotak centang di tab Aturan). Kartu yang dimatikan dipudarkan.
- Tanpa jadwal tersimpan: kartu menampilkan "Jadwal bawaan" (mis. "Pesan 1 · sekitar 6 jam setelah pesan terakhir kita", "Pesan 2 · hari ke-3") + tombol "Ubah jadwal".
- Jadwal sendiri: daftar pesan vertikal (Pesan n · H+d · jam · AI/Tulis sendiri · tujuan · arahan/isi), "+ Tambah pesan" sampai 3, jeda bawaan makin panjang (H+1, H+3, H+6), "Kembali ke jadwal bawaan".
- "Berlaku untuk": Umum (bawaan) atau produk; produk tanpa jadwal sendiri mengikuti Umum tahap itu.
- Satu tombol simpan: bar global "Simpan perubahan" menyimpan saklar dan jadwal sekaligus. Tombol "Simpan jadwal" dan editor lama per produk/hari (`FollowUpPlanEditor.tsx`) dihapus.
- Copy dinamis: intro menambah kalimat tahap hanya bila ada tahap rincian/proforma/pembayaran; kalimat "Selalu berhenti" menyebut pembayaran/bukti transfer hanya bila tahap payment tersedia; catatan tahap tersembunyi menyebut tahap dan fitur yang menyalakannya. Teks ID+EN di `web/src/lib/messages.ts` (`fu.card.*`, `fu.legacy*`, `fu.rulesIntro`, `fu.introStages`, `fu.stagesAlwaysPayment`).
- Baris jadwal lama tanpa tahap (bila ada) diberi pemberitahuan + "Hapus jadwal lama". Di produksi tabel ini kosong.
- Tidak ada nama model/vendor/harga di layar.

## Dampak ke klien
| Klien | Follow-up | Dampak |
|---|---|---|
| Tradersmastermind | NYALA (satu-satunya) | Jadwal, jumlah pesan, jam kirim, syarat berhenti TIDAK berubah (tidak ada `follow_up_plans`; tes per jam 4 hari membandingkan dengan jalur lama). Yang berubah: isi brief tahap umum (tidak lagi menyuruh menanyakan jumlah/lokasi kirim), jadi teks follow-up AI akan lebih umum. Layar menampilkan kartu sesuai fiturnya. |
| ESBEJE, Bull Babe, Beweix, agnive-hanny, Citilux, AL Gold FX | mati | Tidak ada pesan terkirim. Layar hanya menampilkan kartu yang relevan (Bull Babe tanpa katalog/rekening: hanya "Customer berhenti membalas"; ESBEJE dengan rekening: + pembayaran, + rincian bila katalog/DealPOS). |

Tahap yang disembunyikan tetap memakai saklar tersimpan dan jadwal bawaan bila chat sampai ke tahap itu (resolveStage tidak diubah).

## Cara uji
```bash
createdb -h /tmp agnee_p3_test
export DATABASE_URL="postgres://$USER@localhost/agnee_p3_test?host=/tmp" CREDENTIALS_ENCRYPTION_KEY=ci-test-key-not-used-in-prod
npm run check
npm test
dropdb -h /tmp agnee_p3_test
```
Hasil 7 Des 2026 (Postgres 16 lokal, DB sementara lalu `dropdb`): `npm run check` lulus; `npm test` 2062 lulus, 0 gagal, 0 dilewati.

Tes baru/ubah:
- `test/follow-up-general.test.js` (unit): `availableStages`, brief tahap umum tanpa frasa toko, `pickSchedule`, `normalizeStageDays`, keputusan penjadwal TM per jam selama 4 hari = jalur lama, TM di luar jam kirim tidak membaca tahap, jadwal tahap (hari kosong, pesan tulis-sendiri, habis), tahap tanpa jadwal → bawaan, penolakan tetap berhenti.
- `test/follow-up-general-routes.test.js`: `availableStages` lewat API (tanpa fitur, rekening + pesanan AI, setelan dokumen belum lengkap, sinyal gagal), `PUT` jadwal tahap (geser jam, tolak 4 pesan/2 sehari/tahap asing), draf follow-up company tanpa order (Bull Babe, stub LLM) lewat `buildReplyContext` yang sama dengan `generateAutoReply`, draf dengan jadwal tahap tersimpan (tulis-sendiri, tanpa model), dan sinyal fitur dari Postgres asli.
- `test/follow-up-plan-db.test.js` (Postgres): migrasi 120, pengumpulan `schedulePlans`, urutan pemilihan, timpa per tahap, CHECK tahap, hapus per baris.

Cek visual (dev server lokal, DB uji): company tanpa order hanya menampilkan kartu "Customer berhenti membalas"; company dengan rekening + katalog menampilkan umum + rincian + pembayaran; tambah pesan → bar global "1 bagian belum tersimpan" → Simpan menulis baris `stage = inquiry`; saklar tahap tersimpan lewat bar yang sama; pilihan produk; lebar 375 px tanpa gulir samping.

## Sisa pekerjaan
- Kartu dari tahap Funnel buatan company (ditunda keputusan Hanny 7 Des).
- Mode per chat mengatur apakah follow-up berlaku (CS = tidak), menunggu P8.
- Endpoint `POST /v1/follow-up/plans/ai-fill` masih ada tetapi tidak dipakai layar baru (format per hari/slot). Bisa disesuaikan ke 3 pesan per tahap bila Hanny mau "Isi pakai AI" kembali.
- Belum diuji dengan WhatsApp asli atau model asli (stub LLM saja).
