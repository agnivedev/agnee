# Agnee Work History

Dokumen ini merangkum pekerjaan dan keputusan penting selama pengembangan awal
Agnee. Detail perubahan teknis per versi tetap dicatat di [`../CHANGELOG.md`](../CHANGELOG.md).

## 1. Arah produk

- Agnee diposisikan sebagai chatbot customer service dan sales berbasis WhatsApp.
- Domain dibagi menjadi `agnee.agnive.co` untuk landing page,
  `app.agnee.agnive.co` untuk aplikasi, dan `mcp.agnee.agnive.co` untuk endpoint MCP.
- Arsitektur dibuat sederhana untuk dikelola satu developer: frontend, backend,
  adapter WhatsApp, dan MCP berada dalam satu deployment terlebih dahulu.
- LLM bukan bagian wajib dari MCP. Backend dapat memilih OpenRouter atau model
  on-premise ketika fitur auto-reply dan analisis lead diaktifkan.
- n8n bersifat opsional untuk workflow dan integrasi; alur inti tidak bergantung
  kepadanya.

## 2. Brand dan pengalaman pengguna

- Identitas Agnee dikembangkan dari logo Agnive dengan positioning chatbot dan
  attribution “by Beweix”.
- UI customer desk memakai visual business glassmorphic yang tetap mengutamakan
  keterbacaan, responsive layout, dan navigasi yang familiar.
- Pola penggunaan WhatsApp Desktop dijadikan referensi: daftar percakapan,
  composer tetap, panel konteks lead, reply, status pesan, media viewer, call log,
  pinned/replied message navigation, dan lazy loading.
- Enter mengirim pesan; Shift+Enter membuat baris baru.
- Panel kiri dan kanan tetap, sedangkan area pesan menjadi area scroll utama.

## 3. WhatsApp dan percakapan nyata

- Login WhatsApp memakai QR dari linked devices dan status koneksi realtime.
- Inbox membaca chat, pesan, foto profil, media, quoted message, call event, serta
  status pending, sent, delivered, read, dan failed bila tersedia dari adapter.
- Media viewer mencakup popup, download, zoom, pan, dan dukungan gesture.
- Data sesi WhatsApp disimpan sebagai runtime data dan tidak dimasukkan ke Git.

## 4. Backend, MCP, dan keamanan

- Backend menyediakan API aplikasi, SSE untuk pembaruan UI, dan adapter WhatsApp.
- MCP mengekspos tools terkontrol untuk membaca percakapan, mengirim pesan, dan
  operasi lain yang diizinkan backend.
- OAuth 2.1 Authorization Code + PKCE disiapkan untuk client eksternal seperti
  ChatGPT, dengan discovery metadata, dynamic client registration, access token,
  dan rotating refresh token.
- Reverse proxy menangani HTTPS, domain routing, dan penerusan request ke service
  internal tanpa mengekspos port aplikasi langsung.

## 5. FAQ, funnel, dan penggunaan token

- Knowledge dipisahkan ke Markdown per kategori agar mudah direview dan diindeks.
- Retrieval hanya mengambil bagian relevan, bukan mengirim seluruh histori chat.
- Ringkasan lead, stage funnel, tags, dan structured facts digunakan untuk
  mengurangi token serta menjaga konsistensi jawaban.
- Guardrail melarang bot mengarang harga, SLA, timeline, atau kemampuan produk.
- Handoff ke sales dilakukan ketika lead siap, meminta manusia, atau pertanyaan
  berada di luar knowledge yang terkonfirmasi.

## 6. Deployment dan konsolidasi repository

- Target server adalah Radmond/Agnive, menggantikan referensi Hostinger lama.
- Runbook lokal dan server tersedia di [`SETUP.md`](../docs/SETUP.md).
- Pada 30 Agustus 2026, pekerjaan dari `Code/geeneeus-beweix` dikonsolidasikan ke
  repository canonical `Code/agnive/agnee`.
- Git history dan kode terbaru di repository canonical dipertahankan. Dokumen,
  knowledge, dan histori kerja yang belum ada dimigrasikan tanpa menimpa `.env`
  atau sesi WhatsApp aktif.

## 7. September sampai Oktober 2026

Ringkasan jalur besar. Rinciannya ada di [`../CHANGELOG.md`](../CHANGELOG.md).

- 14 September: frontend dipindah ke React/Vite (`web/`), migrasi database
  sampai 022. Insiden follow-up spam melahirkan tiga pengaman tindak lanjut.
- 16 sampai 17 September: insiden riwayat percakapan kosong (AI mengulang
  pertanyaan yang sama) dan nyaris mundurnya playbook produksi oleh seed;
  keduanya ditutup dengan penjaga di kode.
- 17 sampai 18 September: landing page pindah ke subdomain khusus
  `agnee.agnive.co` (nginx memproksi, bukan redirect), copy ditulis ulang dengan
  kerangka TOFU/MOFU/BOFU dan bahasa kasual, serta teks halaman masuk app.
- 20 sampai 21 September: audit menyeluruh (kode, konsep, komersialisasi)
  lewat tiga agen riset paralel. Tiga temuan critical diperbaiki: signature
  webhook Meta yang kosong lolos, setelan AI global lintas tenant (kini per
  company, migrasi 033), dan password plaintext di komentar migrasi 008. CI
  mendapat Postgres asli. Satu perbaikan CI (`eab0a51`) menjadi sebab insiden
  produksi 16 jam tanpa database (baris 21 September di bawah).
- 21 September: audit keamanan 12 temuan (enam Wajib dan Penting selesai),
  halaman `/privasi` dan `/ketentuan`, SLA tugas, dan insiden produksi berjalan
  16 jam tanpa database (kini produksi menolak start tanpa database).
- 22 September: jejak audit untuk tindakan yang akibatnya keluar dari Agnee, dan
  perbaikan Rotasi nomor.
- 3 Oktober: audit tuntas dan live (akun takeover ditutup, konsol Admin
  dibubarkan, Coach menjadi satu-satunya simulator).
- 7 Oktober: playbook per produk dan setelan identitas AI per company (Beweix
  memakai dua produk), Broadcast, jeda balasan dengan indikator mengetik,
  company AL Gold FX, insiden Postgres produksi hilang sekitar 4,5 jam (lihat
  [`SETUP.md`](../docs/SETUP.md), Troubleshooting), dan disk VPS penuh dua kali.
- 8 Oktober: foto customer masuk riwayat AI, balasan model yang terputus tidak
  lagi terkirim, dan Knowledge Source: paket template percakapan dengan
  simulasi sebagai gerbang aktivasi ([`knowledge-source.md`](../docs/knowledge-source.md)).
  Keputusan: tingkat penawaran ditentukan AI (bukan mesin status di kode),
  katalog paket kelak di Expertz dengan backend Node.
- 7 Oktober (audit lanjutan, P1): status WhatsApp multi-nomor ke baris yang
  benar, gerbang follow-up diperiksa ulang di bawah kunci baris, tautan "Masuk"
  landing page diperbaiki, dan copy landing ditulis ulang setelah membandingkan
  sales page Indonesia lain. Sebuah commit sempat membawa pekerjaan sesi lain
  (`playbook products`, bergantung migrasi yang belum ada); run CI dibatalkan
  sebelum deploy dan diperbaiki di `835cbef`.
- 8 Oktober (alert biaya): alert biaya AI per perusahaan lewat email dan
  WhatsApp, konsol dalam Rupiah (migrasi 050). Menjalankan ulang job deploy saat
  deploy lain berjalan membuat app produksi hilang sekitar 2 menit; disk VPS
  bolak-balik penuh. Pelajarannya di [`SETUP.md`](../docs/SETUP.md), Troubleshooting.
  Sorenya layar webnya jadi: tab Template di Latih AI (pasang, isi, simulasi,
  aktifkan).
- 8 Oktober (sore): nama model, vendor, dan harga AI disembunyikan dari
  pelanggan. Settings AI memakai tingkatan (Low/Medium/High/Top-end), API
  bertukar kunci tingkatan alih-alih id OpenRouter, field `model` disaring di
  semua respons non-superhuman, pesan error tidak lagi menyebut
  `OPENROUTER_API_KEY`, dan halaman Privasi tidak menyebut OpenRouter/UpCloud.
  Commit `4991eaf`, live; dua deploy berikutnya gagal disk penuh dan satu gagal
  label jaringan `agnee_net3`, server tetap sehat dan kini di `13a92d6`.
- 8 Oktober (sore, lanjutan): copy landing page memakai suara halaman masuk app
  ("Kamu offline. AI tetap online.", `5f97f60`, tanpa klaim 24x7). Saat
  deploy-nya, build Agnee dan Insight bersamaan menghabiskan disk sampai 0 byte
  dan produksi down ~12 menit (Postgres mati, endpoint jaringan hantu).
  Dipulihkan dengan menuntaskan deploy Insight, membuang image/cache lama,
  menyalakan Postgres, dan memindah stack ke `agnee_net3`; data utuh.
  Pencegahan: concurrency group `deploy-production` (`13a92d6`) dan pagar
  build-lain/sisa-disk di `deploy/remote-deploy.sh`.
- 8 Oktober, broadcast: daftar penerima Beweix hanya 2 nama karena Agnee baru
  mencatat 3 lawan bicara (rancangan, bukan kerusakan); dua bug yang ikut
  menyempitkan (nomor `@lid` tampil sebagai digit samaran, saringan 30 hari
  membuang chat tanpa catatan masuk) diperbaiki. Lalu impor chat WhatsApp ke
  Lead List dengan kategori dan broadcast per kelompok, live malam harinya
  (migrasi `049`). Impor pertama di Beweix menunggu login supervisor.
- 8 Oktober, copy landing page: hero dan band fitur disamakan dengan layar masuk
  app ("Kamu offline. AI tetap online."), `Ga ada yang kelewat` diganti `Ga ada
  chat yang dibiarin nganggur`, commit `5f97f60`. Deploy run itu gagal dua kali
  (`npm ci` ECONNRESET, lalu `Disk quota exceeded`) dan akhirnya ikut ter-deploy
  lewat run `4991eaf`, dicek langsung di `agnee.agnive.co/landing`. Malamnya
  disk server diperiksa: 87% (sisa 2,7 GB), `docker builder prune -af` hanya
  melepas sekitar 0,5 GB, jadi ruang kosong cuma cukup untuk satu build.
- 8 Oktober, alert biaya AI: kanal WhatsApp ditambahkan di samping email
  (`ff10f54`), dikerjakan di sesi yang kehabisan kuota lalu diselesaikan di sesi
  lain bersama pagar disk deploy (`fecf0c5`). Dinyalakan di produksi dengan
  `beweix-digital` sebagai pengirim dan nomor Beweix sendiri sebagai penerima
  (nomor supervisor tidak ada di database); `.env` lama dicadangkan di
  `/opt/agnee/.env.bak-wa`. App di-restart dengan `up -d --no-deps app`
  (sehat dalam 26 detik). Diuji dengan ambang Company sementara Rp 1.000: log
  `delivered:["whatsapp"], failed:[]` untuk `tradersmastermind` dalam ~90
  detik, ambang lalu dikembalikan (app di-restart dua kali). Pesan sampai di ponsel dan
  dikonfirmasi pemilik. Alert nyata belum ada.
- 9 Oktober, company Citilux: Hanny tidak punya akses SSH/UpCloud, jadi company
  dibuat lewat form signup web (paket Company, owner/supervisor
  `citilux2000@gmail.com`) dan agent CS `cscitilux@gmail.com` lewat Settings >
  Team. Skrip `scripts/create-company-user.js` (`10aad38`) disiapkan untuk jalur
  server (company + owner + agent, password acak dicetak sekali), belum dipakai.
  Form tambah anggota ternyata menampilkan error "reading 'reset'" walau anggota
  sudah terbuat (`event.currentTarget` null setelah `await`), diperbaiki di
  `8dad3e8`. Password awal dibuat di chat dan harus diganti pada login pertama.
- 9 Oktober, Latih AI lewat chat: Hanny minta dokumen playbook (Prohibitions,
  Persona, dst.) bisa diedit sebagai Markdown dan diubah lewat chat dengan AI,
  lalu diperluas ke seluruh Latih AI. Dua langkah: (1) tombol Edit + tab "Edit by
  chatting" per dokumen (`4234d7c`); (2) satu asisten chat untuk semua tab
  (`6b2fc68`). Keputusan yang dipegang: asisten hanya **mengusulkan**, pemilik
  menekan Terapkan, karena dokumen ini dibaca AI untuk semua customer. Diuji di
  browser dengan model sungguhan di company uji lokal. Temuan penting: batas
  `LLM_MAX_TOKENS=512` memotong penulisan ulang dokumen panjang (memengaruhi juga
  `/compile` dan `/revise` di produksi, kini 4.000 per panggilan); model
  Gemini Flash menebak id dan menyerah setelah satu error, jadi keadaan Latih AI
  dan skema template dimasukkan ke prompt dan alat dibuat toleran; sesudah
  jaringan OpenRouter putus-nyambung, jalur tanpa alat mengarang "usulan sudah
  siap", jadi dimatikan untuk asisten (`requireTools`). Belum dicoba: klik
  "Jalankan simulasi" dari kartu (memanggil AI puluhan kali), dan kecepatan serta
  isi playbook Al Gold yang panjang di produksi.
- 10 Oktober, AL Gold FX: playbook ditulis ulang dari arahan Hanny ("start from
  ini, fokus"). Asisten bernama Mansur, asisten virtual Bang Al (`ai_identity =
  chatbot`), hanya membahas live trade Zoom khusus member, copy trade yang akan
  datang (manual dan auto expert), dan cara gabung lewat link broker Valetax,
  ditambah bagian SEMENTARA "Bang Al sakit, live lagi Senin 12 Oktober" yang
  harus dihapus setelah live jalan (`bc12ac7`). Bagian Closing ("sampai jumpa di
  live trade") ditempel Hanny lewat Latih AI, lalu repo disamakan.
- 10 Oktober, hari pertama Mansur live: sekitar 100 balasan dalam 40 menit
  setelah Bang Al mengumumkannya. Mansur mengarang jawaban di percakapan
  sungguhan, yang terberat "kode mitra Valetax bisa dikosongkan" (merugikan IB
  Bang Al), juga "modal didepositkan di awal" dan "sudah aku sampaikan ke tim".
  Larangan umum di playbook tidak cukup; yang menghentikannya bagian tanya jawab
  "Pertanyaan yang jawabannya belum tertulis" dengan contoh per situasi
  (`a91c73c`). Sejak itu perubahan playbook dimuat langsung ke server tanpa
  deploy (`scp` ke `/tmp` lalu `load-playbooks.js`), commit `[skip ci]`.
- 10 Oktober malam, "AI mati-hidup": halaman WhatsApp AL Gold FX macet
  berulang. Akarnya batas container app 0,75 CPU dan 1,5 GB untuk empat nomor
  (memori menyentuh plafon 12.641 kali dalam 16 menit, 2 OOM-kill, CPU tertahan
  di 70% periode). Dinaikkan live ke 1,75 CPU dan 2,5 GB dengan `docker update`
  tanpa restart, lalu `compose.yml` disamakan (`1f9c116`). Ditambah penjaga yang
  memeriksa tiap nomor sendiri tiap menit (`b703965`) dan penyusul yang membalas
  pesan yang masuk saat nomor terputus, karena whatsapp-web.js tidak menembakkan
  event untuknya (`19a7fff`, `e31771a`). Satu chat keluarga Bang Al di nomor itu
  dipindah ke mode Human.
- 11 Oktober: pesan beruntun dibalas sekali (balasan yang sudah tersusun
  ditahan kalau ada pesan customer yang lebih baru; `1a3378f`). Dua bug di
  penjaga tahap tersambung membuat Citilux tertahan di "authenticated" dua kali:
  `getState()` tanpa batas waktu (`7962bd0`), dan restart yang tidak menjadwal
  pengawasan untuk client pengganti (`4c5b357`). Sesudahnya deploy tidak lagi
  me-restart nomor mana pun dan keempat nomor siap dalam 42 sampai 86 detik
  (dulu sekitar 3 menit).
- 11 Oktober, broadcast dengan pembuka per penerima (`7a539d3`, migrasi `051`):
  AI menulis satu kalimat yang menyambung ke percakapan terakhir tiap orang,
  pesan broadcast dikirim persis di bawahnya, dengan pratinjau tiga contoh
  sebelum kirim. Diminta untuk menyapa ulang chat AL Gold FX yang belum dibalas
  selama Bang Al sakit. Uji dengan model sungguhan menemukan model mengklaim
  menjawab ("soal copy trade, ini infonya") di atas pesan yang membahas hal
  lain; ditutup lewat prompt dan penjaga di kode.
- Masih terbuka per 11 Oktober: "aku teruskan ke tim" dari Mansur belum memberi
  tahu siapa pun (notifikasi WhatsApp ke owner dan leader menunggu nomor
  mereka), isi kolom kode mitra Valetax belum dikonfirmasi, dan bagian SEMENTARA
  di playbook AL Gold FX perlu dihapus setelah live Senin berjalan.

## Referensi

- [`../README.md`](../README.md) — cara mulai dan navigasi dokumentasi.
- [`../PROJECT.md`](../PROJECT.md) — arsitektur serta ruang lingkup produk.
- [`SETUP.md`](../docs/SETUP.md) — setup lokal, server, OAuth, MCP, dan troubleshooting.
- [`../knowledge/README.md`](../knowledge/README.md) — FAQ, funnel, dan reply policy.
- [`../CHANGELOG.md`](../CHANGELOG.md) — perubahan teknis per versi.
- [`knowledge-source.md`](../docs/knowledge-source.md) — Knowledge Source: paket template percakapan.
