# P1 Departemen: status 8 temuan audit grup ESBEJE 18 Nov

Fase P1 dari `docs/PLAN-MODE-CHATBOT-2026-12-04.md` (bagian 8). Basis: `origin/main` `396b720` (6 Des 2026). Bukti produksi dibaca saja (psql lewat stdin ke `agnee-postgres-1`, tabel `department_questions`, `inbound_messages`, `outbound_replies`). Nomor chat disingkat 8 digit, tanpa nama customer.

## Data produksi
- `department_questions` hanya ada di ESBEJE (58 baris sepanjang masa). Terakhir dibuat 19 Nov 04.14 UTC; sejak itu AI ESBEJE mati dan WA utama `waiting_for_qr`, jadi tidak ada data baru setelah audit.
- 11–19 Nov: 26 pertanyaan; 7 answered (4 diteruskan ke customer), 18 unresolved, 1 expired.
- Company lain (Bull Babe, Beweix, Citilux, agnive-hanny, TM) tidak punya pertanyaan departemen. Perbaikan jalur departemen hanya terasa di ESBEJE; perbaikan balasan akhir (temuan 3, 4, 5, 8) berlaku untuk semua company.

## Tabel status

| # | Temuan | Status di `origin/main` | Bukti | Tindakan P1 |
|---|---|---|---|---|
| 1 | `isAutomatedSender` membisukan customer asli setelah `notification_template` | **Tertutup** oleh `462a6c5`: template silent hanya membuang teks yang berbau bot (`looksLikeBotFollowup`) | Chat `10383588` 16 Nov 22.33: `notification_template` dan teks "Pesan 20 kg pasir..." di detik yang sama, baru dibalas 17 Nov 11.19. Kode sekarang (`src/server.js` `isAutomatedSender`) melewatkan teks tanpa pola pemberitahuan | Tes regresi dengan kalimat asli itu |
| 2 | Relay jawaban staf salah konteks; pertanyaan lanjutan dijanjikan "saya teruskan" tanpa pertanyaan baru | **Masih ada** | Chat `15152644` 16 Nov: pertanyaan stok besi 8 mm dibuat 13.20; customer menyusul "Diameter full?" 13.21, `askDepartment` mengembalikan `already_asked` (topik sama) dan detail diameter tak pernah sampai ke grup. Jawaban "Ada yang varian merah" diteruskan sebagai "diameternya akan saya pastikan dulu" (janji lagi, bukan jawaban). Lalu "Baik" dibalas "Saya teruskan lagi ya pertanyaan diameter ... ke tim" tanpa pertanyaan baru | (a) detail lanjutan ditambahkan ke pertanyaan terbuka + kabar ke grup; (b) relay yang berjanji memastikan lagi ditolak/dibersihkan; (c) klaim "saya teruskan/tanyakan ke tim" tanpa tindakan dihitung `empty_promise` |
| 3 | Catatan internal bocor ke customer | **Masih ada** | Chat `96714241` 12 Nov 17.21: balasan memuat "Saya sudah menanyakan ke Management ... jangan kirim angka itu ke customer sebagai harga final". `leaksInternal` hanya dipakai di relay, tidak di balasan biasa | Penjaga akhir: kalimat untuk staf (menyebut "customer" orang ketiga, nama departemen, "jangan kirim ... ke customer") dibuang di balasan ke customer; kosong = tidak dikirim + staf diberi tahu |
| 4 | Balasan ganda: kalimat tunggu bertumpuk | **Masih ada** (sebagian) | Chat `69638633` 18 Nov 09.33: "saya pastikan dulu ketersediaan..." lalu `HOLDING_FALLBACK` ikut ditempel ("Baik kak, saya pastikan dulu ya supaya informasinya akurat..."). Akar: `WAITING` di `department-ask.js` tidak mengenal "pastikan". Kasus kedua (foto + "Ada gk" dibalas dua kali dalam 15 detik) = pesan beruntun foto + teks | (a) `pastikan/memastikan` dikenali sebagai kabar tunggu, kabar tunggu ganda dirapikan jadi satu. (b) Foto + teks beruntun: **tidak** di P1 (area penggabung pesan beruntun, butuh desain sendiri); dicatat di OUTSTANDING |
| 5 | Pelanggaran playbook | **Masih ada** | "Ada kebutuhan lain yang bisa saya bantu?" saat pertanyaan masih menggantung (`69638633` 09.06, `15152644` 13.42); "Halo kak, saya Agnes dari ESBEJE" diulang ke customer yang sudah chat kemarin (`28142409` 17 Nov 09.04); "Bisa kak" untuk diskon/cakar ayam custom (`22456684` 17 Nov 08.04, 08.05) | (a) tawaran bantuan kosong dibuang selama ada pertanyaan departemen terbuka di chat itu; (b) perkenalan dibuang bila AI sudah pernah membalas di chat itu. "Bisa kak" untuk diskon = penjaga janji, masuk **P2** sesuai plan |
| 6 | Playbook tanpa kebijakan toko | **Masih ada**, bukan kode | 18 unresolved di atas: titip ke security (`25567955`), hollow gypsum, isi pcs per batang lis gypsum, minimal order pasir/semen eceran (`10383588`), foto produk (`28142409`), besi telapak custom | **Isian Hanny** (lihat bawah). Tidak dikarang |
| 7 | Pertanyaan tak ditutup saat customer sudah ditangani manual | **Sebagian**: pengingat 4 jadi 2 (`462a6c5`); kabar "belum bisa dipastikan" ke customer sudah dilewati bila staf membalas. Pengingat ke grup tetap jalan | Penyapu (`startDepartmentQuestionSweeper`) tetap mengirim pengingat ke grup walau CS manusia sudah membalas chat setelah pertanyaan dibuat atau chat dipegang manusia | Penyapu menutup pertanyaan (status `expired`) dan tidak mengingatkan bila staf sudah membalas chat sejak pertanyaan dibuat atau chat dipegang manusia |
| 8 | Alamat desa tak terbaca OSM; alamat ditulis ulang per baris | **Masih ada** | Chat `28142409` 17 Nov 09.09: "Kp. Cisauk Rt.007/004 No 41 Ds. Situgadung Kec. Pagedangan" tak terbaca; balasan memecah "No. / 41, Ds. / Situgadung, Kec. / Pagedangan" karena pemecah kalimat memotong di titik singkatan | (a) pemecah kalimat bersama yang mengenal singkatan alamat (No., Ds., Kec., Kp., Jl., RT., dst.); (b) `cek_alamat` memecah "Kp./Ds./Kec." jadi bagian wilayah dan mencoba "desa, kecamatan" |

## Isian Hanny (kebijakan toko ESBEJE, temuan 6)
Jawaban ini dimasukkan ke playbook ESBEJE supaya AI tidak bertanya ke Management:
1. Minimal order eceran pasir, semen, kerikil/batu korel (ada/tidak, berapa).
2. Barang boleh dititipkan ke security/satpam saat customer tidak di tempat?
3. Isi per kemasan: pcs per batang lis gypsum, m²/keping per dus keramik dan granit.
4. Foto produk: boleh dikirim? Siapa yang memotret, dan berapa lama?
5. Hollow gypsum dan barang lain di luar daftar DealPOS: dijual/tidak, cara pesan.
6. Besi telapak/cakar ayam custom (ukuran, kerapatan, stek): bisa dibuat? Harga dari siapa?
7. Diskon pembelian banyak: aturan atau siapa yang memutuskan (terkait OUTSTANDING "aturan diskon volume").

## Dampak per klien
- **ESBEJE (Agnes)**: semua fix berlaku saat AI dinyalakan lagi. Grup Management menerima pesan "tambahan dari customer" untuk pertanyaan yang masih terbuka, dan pengingat berhenti untuk chat yang sudah dipegang CS.
- **Bull Babe (Rosa/Rose), Beweix, agnive-hanny, TM**: tanpa pertanyaan departemen, jadi fix 2, 6, 7 tidak berlaku (penjaga "saya teruskan ke tim" hanya aktif bila company punya departemen yang bisa ditanya dan customer tidak minta manusia; Beweix "Baik, saya teruskan ke tim Agnee" aman). Berlaku: kabar tunggu tidak ganda, kalimat untuk staf dibuang, perkenalan tidak diulang, alamat tidak dipotong di singkatan, `cek_alamat` lebih kenal desa. Pola kalimat-untuk-staf sengaja sempit ("ke/kepada customer", "customer minta/menanyakan/sebelumnya"): balasan Beweix tentang Agnee ("hanya ke customer yang pernah membalas") dan balasan EN Rose tidak tersentuh.
- **Citilux, AL Gold FX**: AI mati, tidak terdampak.
- Saklar: tidak ada saklar baru (sesuai plan P1: perbaikan bug). Perubahan teks ke customer **[BREAKING ringan]**: lebih sedikit kalimat ganda dan kalimat untuk staf.

## Hasil (6 Des 2026, cabang `claude/p1-departemen-a68f40`; LIVE 6 Des `6496e1e`, run 47668840463)
| Temuan | Commit |
|---|---|
| 8b alamat dipotong | `e590b97` |
| 4a kabar tunggu ganda | `ea3c6b7` |
| 3 catatan staf, 5 tawaran/perkenalan | `5f02811` |
| 2a detail susulan | `aeb8e9e` |
| 2b relay berjanji lagi | `8019a6e` |
| 2c klaim meneruskan | `1a2b786` |
| 7 pertanyaan sudah ditangani staf | `ce8e595` |
| 8a alamat desa | `5f33674` |
| Temuan code review | `a943bb5` |

Tes: suite penuh dengan Postgres lokal 1905 tes, 1904 lulus; 1 gagal (`migrasi 066 aman dijalankan ulang`) lulus saat dijalankan sendiri (flaky DB bersama). Tes alur: `test/p1-departemen-flow.test.js` (WhatsApp `handleInboundMessage` dan `/v1/coach/simulate`, model di-stub).

Belum: foto + teks beruntun dibalas dua kali (4b); "Bisa kak" untuk diskon (P2 penjaga janji); kabar tambahan hanya ke grup departemen, tidak ke DM anggota; layar simulator menampilkan `kind: 'followup'` di daftar pertanyaan departemen apa adanya. Belum diuji model dan WA asli.

## Rencana implementasi
Rinci per langkah ada di `docs/superpowers/plans/2026-12-04-p1-departemen.md`.
