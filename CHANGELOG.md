## [Unreleased]

### Added
- Aturan percakapan bawaan Agnee (semua company, `src/reply-style.js`), keputusan Hanny 16 Des 2026:
  - Aturan 22: jangan bilang sesuatu "tidak ada di data/informasi/catatan"; jawab sebisanya dengan saran aman atau teruskan ke tim.
  - Aturan 23: kata-kata untuk formulir atau pihak lain diberi 1-2 contoh pendek yang positif dan relevan dengan bisnis company, tanpa klaim, angka, janji, atau menjelekkan pihak lain, lalu bilang isinya bebas asal singkat.
  - Playbook Bull Babe (`umum.md`, gaya jawaban) mendapat versi khususnya: edukasi, komunitas, pendampingan; tanpa rebate/komisi.
- Rosa: contoh alasan Transfer IB di form broker kini menyebut nilai positif Bull Babe Capital (edukasi, komunitas), 1-2 pilihan, isinya bebas asal singkat; tanpa rebate/komisi/angka (playbook `bull-babe-capital/umum.md`, semua broker).
- Rosa temuan 5-7 simulasi funnel 16 Des 2026 (semua broker):
  - **Email lain:** "daftar broker pakai email lain" diarahkan untuk mengubah email akun broker di app (menu Broker / wizard Hubungkan) lalu dicek ulang otomatis. Teruskan ke tim hanya bila sesudah itu tetap belum terhubung.
  - **Pindah ke IB lain demi rebate:** akui alasannya, jelaskan 90% komisi IB + Network Reward, ajak bandingkan angka di menu Rebate, satu ajakan Move IB. Tanpa janji angka.
    - Penjaga `order_claim` tidak lagi menganggap "rebate yang sudah tercatat" sebagai klaim pesanan. Sebelumnya ia menambah "detail pesanannya saya belum bisa memastikan" ke jawaban retensi.
    - Susulan: menu Rebate disebut tanpa link, dan satu-satunya link di pesan dipakai untuk ajakan Move IB. Aturan "satu link per pesan" membuat model membuang ajakannya.
  - **Saldo saat pindah IB:** aturan Valetax "Ganti Mitra" hanya disebut bila broker member Valetax; bila brokernya belum diketahui, jawab aturan umum.
  - Simulasi melaporkan balasan "aku teruskan ke tim" sebagai serah-terima (`handoff.reason = ai_forward_claim`). Di produksi kalimat itu sudah memicu kabar ke nomor tim dan kartu serah-terima.
  - Tes: `simulate-customer-message` (+1), `member-wa-funnel` (+1).
- Rosa menjawab sebisanya atau meneruskan ke tim, dan tidak pernah bilang "belum tercatat di informasiku" (16 Des 2026, chat uji: "Asalan transfer nya apa" / "alasan transfer di web vantage diisi apa" dijawab dengan contoh alasan yang menyebut rebate, kalimat "belum tercatat di informasiku", em dash, dan "kabari aku").
  - Pagar akhir balasan (`src/customer-reply-final.js`, semua company): em dash diganti koma (en dash rentang tidak disentuh). Kalimat "belum tercatat di informasiku" / "tidak ada di data saya" / "di luar informasiku" (ID/EN) dibuang, sisa saran tetap terkirim; tanpa sisa, balasan asli tetap terkirim.
  - Playbook `bull-babe-capital/umum.md` (izin eksplisit Hanny, "kasih di playbook"): baris "Jangan menebak" di Larangan diubah dan blok baru "Jawab sebisanya atau teruskan ke tim" ditambah. Isinya: pertanyaan ringan dijawab dengan saran netral (alasan Transfer IB: "Ingin bergabung dengan komunitas dan layanan IB Bull Babe Capital.", tanpa rebate), salah ketik dijawab kemungkinan terbesar, uang/saldo/aturan broker tak tertulis/akun diteruskan ke tim, status akun dengan waktu relatif, tanpa "kabari aku" sesudah pindah IB, tanpa em dash.
  - Pagar link panduan pindah IB (`ensureGuideLink`) hanya membuang "aku teruskan ke tim" bila member bertanya soal jalur pindah IB dan bukan soal uang/saldo/akun; dulu ia juga membuang jawaban tim untuk pertanyaan berisiko dan memotong kutip penutup isian alasan transfer.
  - Tes: `test/customer-reply-final.test.js` (+2).
- Rosa (funnel member, semua broker) menyebut status cek akun broker yang nyata, bukan tebakan (uji WA asli 16 Des 2026: member Vantage dijawab "pindah IB dulu ... kabari aku kalau sudah diajukan", padahal robot sudah mencari akunnya 15 menit sebelumnya dengan hasil belum ketemu).
  - `cek_member` meneruskan hasil cek otomatis terakhir per akun pending dari WordPress: `hasil_cek` (kalimat aman), `dicek_terakhir`, `cek_berikutnya`, `status_cek`. Waktunya relatif dan sengaja perkiraan ("sekitar 15 menit lalu", "kemarin sekitar jam 20", WIB) lewat `src/relative-time.js`. Waktu mentah tidak ikut JSON ke model. WordPress lama tanpa field ini = jawaban lama.
  - Pesan siap kirim "akun tercatat" menyebut status + waktu, lalu satu langkah sesuai hasil: `not_found` dengan akun lama/di IB lain = pindah IB, `not_found` dari daftar link = cek email yang dipakai daftar; `other_partner` = pindah IB; `no_account` = buka akun live; `confirm` = buka email konfirmasi; `error` = tanpa langkah.
  - Broker yang disebut di pesan ini menang untuk giliran ini saja ("akun PU Prime saya belum terhubung" di chat tersimpan Vantage). Pagar link panduan tidak lagi menempel link Transfer IB broker funnel saat member bertanya soal broker lain.
  - "Kabari aku kalau sudah diajukan" dihapus dari pesan pindah IB (ID/EN, semua broker) dan arahan. Penggantinya: begitu broker menyetujui, sistem mendeteksi sendiri dan member dapat email "terhubung"; tanpa janji kabar lewat WhatsApp. Dua baris sumber playbook `bull-babe-capital/umum.md` (jalur `broker_move` dan "Move IB sudah diajukan") diselaraskan.
  - Uji tanpa member asli: `/v1/coach/simulate-customer` dan alat MCP `simulate_customer_message` menerima `memberSnapshot` (bentuk jawaban WordPress), HANYA di dryRun supervisor, tanpa cache dan tanpa memanggil server member. Pengecualian akun uji/owner di produksi tidak berubah.
  - Penjaga "AI tidak menebak" tidak lagi membaca status akun ("akun PU Prime Kakak sudah tercatat") sebagai klaim pesanan (`order_claim`), yang dulu menggantinya dengan "detail pesanannya saya belum bisa memastikan". Kalimat yang menyebut pesanan/order tetap dijaga. Semua company.
  - Tes: `test/relative-time.test.js`, `test/member-funnel.test.js`, `test/member-wa-funnel.test.js`, `test/member-three-path-flow.test.js` (Postgres: jalur produksi + snapshot hanya di simulasi), `test/mcp-simulate-customer.test.js`. Sisi WordPress: hannyfx20/bullbabe#151.
- Alat MCP `simulate_customer_message` + rute `POST /v1/coach/simulate-customer` (supervisor-only, masuk `SERVICE_ROUTES`): menguji balasan persona AI (mis. Rosa) tanpa HP dan tanpa mengirim apa pun ke WhatsApp. Rute ini menjalankan `generateAutoReply` yang sama dengan balasan sungguhan dalam mode `meta.dryRun`, bukan salinan logika: efek samping (routing, task, kartu serah-terima, kabar tim, kuota AI, tulis funnel, jejak perilaku/keyakinan, aksi NERVA, pengajuan `ajukan_connect`, ingatan barang/ongkir per chat) dilewati dan hanya dilaporkan. Input `text`, `chatId` opsional (riwayat WA/DB, profil lead, tahap funnel chat itu), `history` opsional (skenario dari nol), `ignoreRouting`. Keluaran: `reply`, `silent` + `reasons` ([DIAM], routing human, stuck loop, catatan staf, kontrak keluaran), `handoff`, `guideImages` (gambar panduan dan gambar funnel yang AKAN dikirim), `toolCalls`, `model` (label tingkatan) + `fallback` (dijawab model cadangan). Perbedaan sengaja dengan produksi: alat pesanan DealPOS dan tanya pihak ketiga tidak ditawarkan, tanya departemen dan buat_tugas hanya dicatat. Tes: `test/simulate-customer-message.test.js` (balasan sama dengan produksi untuk input sama, nol tulisan DB/kiriman WA) dan `test/mcp-simulate-customer.test.js`.
- Penerima pemberitahuan serah-terima tim (`companies.handoff_notify_numbers`) kini bisa dikelola tanpa SQL, semua company, hanya owner/admin/supervisor company itu: `GET/POST/DELETE /v1/handoff-team` dan `POST /v1/handoff-team/test` (pesan uji, jeda 20 dtk per company), kartu "Penerima pemberitahuan tim" di Pengaturan > Tim. Validasi nomor E.164 (08…/+62… dinormalkan ke `+62…`) dan ID grup `…@g.us`; duplikat lintas format ditolak (409), maks 10 penerima, entri lama yang rusak tetap bisa dihapus. Grup menampilkan nomor pengirim dan peringatan (`no_sender`, `sender_disconnected`, `not_member`, `unverified`, `group_unsupported`; tombol "Periksa koneksi grup" memeriksa keanggotaan sungguhan). Perubahan atomik (`database.mutateHandoffNotifyNumbers`, baris company dikunci) dan tercatat di audit (`handoff_team.added|removed|test_sent`). Server mengirim `code`, layar menerjemahkan (id/en). Tes: `test/handoff-team.test.js` (dua company, daftar kosong, peran, audit, balapan di Postgres).

### Changed
- Customer yang chat duluan selalu dibalas (semua company): chat mode manusia (serah-terima "minta bicara dengan orang", penugasan panel) yang pesan masuk terakhirnya, ditulis sesudah chat dipegang manusia, tidak dibalas siapa pun (staf di Agnee atau dari HP) selama 30 menit kini kembali ke AI, lalu AI menjawab pesan yang menunggu (`database.listWaitingHumanChats`, `returnWaitingHumanChats` di penyapu tiap menit; company yang AI-nya mati dilewati). Dulu hanya pengambilalihan otomatis yang dikembalikan, jadi chat uji 15 Des diam 3,5 jam. AI tetap tidak memulai chat (pagar `no_inbound` tidak berubah).
- Funnel Bull Babe, isi WA = isi email: isian wizard Hubungkan broker per broker mengikuti `BBFX_Broker_Fields` (nomor akun trading wajib hanya PU Prime, HFM, Dupoin, KVB; Dupoin/KVB menyebutnya UID; broker lain cukup email login, nomor boleh menyusul) di sambutan 2 langkah, pesan cek IB, dan pesan sesudah pindah IB (`wizardFields`). Pertanyaan "kenapa belum terhubung" dijawab dengan tiga penyebab yang sama dengan email 72 jam (belum daftar lewat link Bull Babe, email lain, masih di IB lain).
- Tanpa dobel: bila riwayat percakapan sudah memuat link daftar broker, link wizard, video, atau langkah pindah IB (termasuk sambutan), prompt mendapat catatan "SUDAH TERKIRIM": jawab pertanyaannya saja tanpa mengulang blok langkah atau menempel ulang link (`repeatNote`, jalur produksi dan simulator). Gambar kedua dst. dalam satu kiriman diberi keterangan pendek bernomor (`restCaptionText`).
- Funnel Bull Babe (semua broker; beda broker hanya lewat data): Rosa tidak lagi meminta email login broker atau nomor akun trading lewat chat. Bila `cek_member` menunjukkan akun broker sudah tercatat (Processing dengan email/nomor, atau Connected), funnel masuk langkah baru `akun_tercatat`: jawab status (tercatat, dicek otomatis, biasanya terhubung sendiri sesudah broker memprosesnya, tanpa janji waktu) dan larang minta data ulang, wizard ulang, atau `ajukan_connect` untuk broker itu (`recordedAccountFrom`, `recordedAccountText`, `arahan_akun` di hasil `cek_member`). Akun yang belum tercatat diarahkan ke wizard `https://app.bullbabecapital.com/#connect`; `ajukan_connect` dari chat kini jalan terakhir (member sudah menulis email sendiri atau tidak bisa membuka wizard). Data yang tetap ditulis member langsung dicek (tidak ada lagi langkah "minta pelengkap"). Nomor akun boleh menyusul bila broker memintanya; MT4/MT5 tidak diwajibkan. `SAFE_NEXT` (data member tidak terbaca / nomor dipakai beberapa member) tidak lagi menyuruh minta data lewat chat. Playbook `bull-babe-capital/umum.md`: 14 baris sumber yang menyuruh mengumpulkan data lewat chat diperbaiki dan kalimat kabur "beberapa broker mensyaratkan posisi terbuka ditutup dulu" dihapus (aturan PU Prime tetap di tabel broker).
- "Customer minta bicara dengan orang" (task + pemberitahuan berkonteks ke grup/nomor tim) kini terbukti generik untuk semua company: tidak ada ID grup, nama grup, nomor, persona, atau brand tertentu di jalurnya; tujuan hanya dari `companies.handoff_notify_numbers`, koneksi pengirim hanya milik company itu. Pemicu ditambah Bahasa Inggris ("can I speak to someone", "real person", "customer service", "call me", "connect me to a human"). Company tanpa owner/supervisor aktif memakai anggota aktif mana pun sebagai pemegang chat dan task. Nomor/grup tim kosong: task tetap dibuat dan pemberitahuan dilewati dengan log info; tidak ada penerima yang sampai: log warn. Tes dua company (satu dengan grup, satu tanpa) dan tes koneksi company lain yang anggota grup tidak pernah dipakai.

### Changed
- Pemberitahuan serah-terima ke grup/nomor tim (`buildNotice`/`notifyHandoff`, semua jalur: janji AI "aku teruskan", customer minta manusia, AI tidak yakin, bukti transfer) kini memuat konteks di ATAS: ringkasan percakapan yang sudah ada (`conversation_summaries`, tanpa memanggil model), lalu 8 chat terakhir berlabel Pelanggan/AI/Tim lama ke baru (tiap pesan maks 200 karakter, total sekitar 1500), baru identitas customer, inti permintaan, dan ajakan membalas. Kode 4-8 digit dan nilai setelah password/kata sandi/pin/otp disaring ("[disaring]"); nomor HP penuh tetap tampil. Ringkasan/chat gagal atau lambat (>1,5 dtk) = pemberitahuan tetap terkirim tanpa konteks. Baris "Asisten membalas" untuk permintaan bicara dengan orang kini berisi balasan yang benar-benar dikirim ke customer, bukan kalimat generik. Metode baru `database.listRecentChatTurns`.
- Task "Customer minta bicara dengan orang" kini memuat konteks untuk penangan yang belum tahu apa-apa (15 Des 2026, permintaan Hanny; berlaku untuk semua company): `Ringkasan:` (conversation_summaries yang sudah ada, tanpa memanggil model baru; dilewati bila belum ada), `Tahap:` (kualifikasi lead bila ada), `Percakapan terakhir:` (maks 8 pesan berlabel Pelanggan / AI / Tim, urut lama ke baru, 200 karakter per pesan, total ~1500), `Inti permintaan:` dan `Yang diharapkan:`. Kode/OTP 4-8 digit dan kata sandi disaring dari kutipan. Gagal mengambil konteks tidak menunda atau menggagalkan task. Memakai `buildContext`/`redactSecrets` di `src/handoff-notice.js` (sama dengan pemberitahuan WhatsApp), tanpa helper kedua. Satu-satunya pembuat task serah-terima adalah `createHumanRequestTask`.

### Fixed
- Kirim ke grup WhatsApp (mis. grup tim "Bull Babe BOD" sebagai tujuan `handoff_notify_numbers`, 15 Des 2026): bila pemilik grup (tempelan tersimpan atau pesan masuk terakhir) tidak siap, `waConnForOutbound` memakai nomor ready lain yang memuat grup itu (daftar chat tersimpan, lalu satu `getChatById`), dan tidak lagi menempelkan grup ke nomor yang mati. Tempelan lama ke nomor mati tidak membuat grup macet. Tanpa anggota yang siap, tetap ditolak dengan nama pemiliknya. Chat non-grup tidak berubah.

### Fixed
- Rosa (nama persona, 15 Des 2026, keputusan Hanny): playbook `umum.md` bagian persona dan aturan bahasa Inggris: percakapan Indonesia memakai "Rosa", percakapan Inggris/internasional memakai "Rose". Hanya ejaan nama yang berubah; aturan lain tidak disentuh.
- Customer minta bicara dengan orang (UAT S9 Bull Babe, 15 Des 2026: "bisa ngobrol sama orangnya langsung?" dibalas "Bisa, Kak." tanpa task dan tanpa pemberitahuan): `requestsHumanAgent` kini juga mengenali "orangnya/staf/petugas/tim" setelah kata bicara/ngobrol/telepon, "telepon aja", dan "kamu bot ya?". Jalur serah-terima yang sudah ada kini juga membuat task prioritas tinggi untuk supervisor penerima chat (satu task terbuka per chat, notifikasi di aplikasi) dan memanggil pemberitahuan WhatsApp ke nomor tim internal (kosong sampai Hanny mengisi `handoff_notify_numbers`; customer tidak pernah dihubungi duluan).

### Fixed
- Tes `telegram-posts-db` ("live: album unggahan…") tidak lagi bergantung pada tanggal hari ini: posting yang baru terkirim memakai `posted_at` jam DB asli, sehingga setelah jam asli melewati tanggal tetap di tes (15 Des 2026) anggaran laju per menit penuh dan item 429 tak pernah diambil. Hanya tes yang berubah, kode produksi tidak.
- Rosa (password saat Sign up, 14 Des 2026): playbook `umum.md` masih memakai alur lama "atur password lewat link email"; sejak 6 Des password dibuat di form Sign up (Password + Konfirmasi), akun jadi sesudah kode OTP, email "akun jadi" tanpa link atur password. Baris alur Sign up, Login, kasus "sudah daftar belum hubungkan" dan bagian lupa password/link kedaluwarsa diperbarui; link atur password hanya tersisa untuk akun yang dibuat lewat chat dan email yang sudah terdaftar. Perlu muat playbook (`load-playbooks.js --apply`) setelah merge.
- Rosa (Ultima): Ultima masuk `STATIC_GUIDES` (14 Des 2026): pindah IB lewat Profile > Transfer IB/CPA kode IB 33823763, gambar contoh portal keluarga VT Markets (`similar`, "tampilan di Ultima bisa sedikit berbeda"), TANPA link halaman (URL Transfer IB Ultima tidak ada di sumber lokal, tidak dikarang), plus kalimat cadangan "tanya support Ultima lewat Support > Create New Ticket" tanpa "teruskan ke tim". Manifest situs bullbabe bertentangan (halaman Support + form tiket, `ultima.jpg` = form tiket); keputusan Hanny tetap Transfer IB (B).
- Rosa (pesan bebas pindah IB): pesan yang menyebut broker + pindah IB tanpa teks tombol ("sudah punya akun PU Prime, kayaknya masih nyangkut di ib lain", "pindah ke HFM aja") kini mengganti broker dan mengaktifkan jalur pindah IB (link + gambar) lewat `detectFreeMove`; `accountPath` tidak lagi mewajibkan flag prefill untuk `answers.jalur`. `ensureGuideLink` membuang kalimat "belum punya link langsung" dan "aku teruskan ke tim" bila broker punya link panduan.
- Rosa (S9 revisi): permintaan "jelaskan lebih detail, atau telepon saya" kini dijawab isinya (tolak telepon satu kalimat, lalu jelaskan alur broker/tahap terakhir). `cek_member` tidak lagi menyeret ke status akun/kredensial kecuali pesan itu menanyakannya (`NEUTRAL_NEXT`); `CALL_RULE` menyuruh menjawab isi permintaan; pagar telepon tidak lagi menjatuhkan kalimat penolakan "belum bisa telepon".

### Added
- **Caption foto mengikuti bahasa chat, belum deploy.** T3 15 Des: chat Inggris mendapat caption foto pindah IB berbahasa Indonesia karena `state.lang` hanya ditetapkan di pesan pertama/prefill. Kini tiap pesan masuk yang bahasanya yakin (`detectLanguageConfident`, hitungan kata yang sama dengan `detectLanguage`) memperbarui `lang` baris funnel; pesan netral ("ok", angka, nama broker) tidak mengubah. Caption foto pindah IB (`guideImagePlan`), foto buka akun, dan teks funnel memakai `state.lang`; caption foto sambutan memakai `lead.language`.
- **Foto buka akun tidak terkirim dua kali (sambutan + AI), belum deploy.** Retest T2: penanda `guide_open_sent` sambutan ditulis di baris funnel nomor@c.us, sedangkan jalur AI membaca baris chat @lid, jadi AI mengirim ulang foto yang sama. Kini `claimOpenGuide`/`releaseOpenGuide` memasang penanda di semua alamat chat orang itu (c.us + @lid dari `lid_phone_map`) SEBELUM foto dikirim (klaim; dilepas bila tak ada foto terkirim) dan sambutan melewati bila alamat mana pun sudah bertanda (AI lebih dulu).
- **Sambutan pendaftar baru (popup) kini disusul foto buka akun broker, belum deploy.** UAT T2 14 Des: template WP terkirim tanpa foto buka akun dan tanpa penjelasan web app. Sesudah sambutan teks terkirim (lead `accountStatus=new`, tanpa step, chat sudah chat duluan), Agnee mengirim 1-2 foto buka akun broker pilihan (fallback `STATIC_OPEN_GUIDES`, atau `guide_open_image_urls` bila datang) lewat `deliverImages`, dengan keterangan: app = web app di browser (Chrome/Safari, tanpa unduhan), login email dan password yang dibuat saat Sign up. Sekali per broker per chat (`answers.guide_open_sent`, sama dengan gambar buka akun AI); broker tanpa foto = tidak kirim; gagal hanya dicatat. Teks WordPress tidak diubah. Temuan: AI tak membalas sesudah template karena nomor WhatsApp utama sedang putus saat balasan dikirim (log: "Nomor ... tidak tersambung"), bukan ditekan sengaja.
- **Alat MCP `whatsapp_delete_chat` (reset kontak uji).** Memanggil `POST /v1/chats/:chatId/wa-delete` yang sama dengan layar: hanya supervisor,
  `confirm:true` dan `connectionId` wajib, grup (`@g.us`) ditolak (di alat dan di server), audit `chat.wa_delete` tercatat. Hanya menghapus chat di sisi nomor itu:
  tanpa kirim pesan, tanpa logout, DB tidak disentuh. Hanya ditawarkan ke koneksi dengan izin tulis (`whatsapp:write`). Rute itu ditambahkan ke `SERVICE_ROUTES`
  (kunci layanan tetap bertindak sebagai anggota nyata dengan perannya, jaringan internal saja).

### Fixed
- **Pagar "kredensial sudah dikirim" (S7) tidak lagi menimpa teks tombol broker baru (retest …2800 18.17, 14 Des 2026).**
  Riwayat berisi email+nomor akun dari tes lama, lalu tombol "sudah punya akun Exness, tapi masih di IB lain" dijawab "Email dan nomor akunnya sudah saya terima".
  Kini pagar hanya aktif bila pesan TERBARU soal status akun atau berisi email/nomor akun (bukan teks tombol), dan kredensial sebelum teks tombol broker
  mana pun tidak dihitung (jalur baru). Berlaku juga untuk arahan `cek_member` (`credentialsShared`).
- **Rosa: pindah IB Exness/HFM/KVB/Dupoin/Valetax dari chat @lid kini benar-benar membawa panduan (retest #33/#34 gagal, 14 Des 2026).**
  Bukti dari produksi (state `member_chat_funnel`, riwayat `outbound_replies`): broker dan jalur sudah benar, tetapi (1) arahan khusus Valetax
  ("tulis menu persis Ganti Mitra ... JANGAN ...") ikut dipasang ke SEMUA broker dengan `sameAccount:false` (akibat #33), (2) arahan umum broker "terpandu tim"
  (KVB, Dupoin) menyuruh "kirim link daftar ... Aku teruskan ke tim ya" berlawanan dengan pesan pindah IB, dan (3) model meniru balasan lama
  ("belum kucek langsung / aku teruskan ke tim") dari riwayat chat. Kini arahan Valetax hanya untuk Valetax, broker support punya arahan sendiri, arahan
  terpandu-tim disaring bila jalur pindah IB tercatat, dan pagar akhir mengganti balasan model dengan pesan siap kirim (link + langkah) saat member baru menekan
  tombol "sudah punya akun X, tapi masih di IB lain" dan link itu belum pernah terkirim.
- **Rosa: link panduan pindah IB ikut balasan walau model menulis ulang tanpa link (balasan VT Markets, retest …2800).**
  `requiredGuideLink`/`ensureGuideLink`: bila langkah sekarang = pindah IB, ada link (WP atau fallback statis), balasan menjelaskan pindah IB tapi tanpa link,
  dan link itu belum pernah dikirim di percakapan, satu baris "Buka halaman ... di sini: <link>" ditambahkan (jalur nyata dan simulator).
- **Rosa: member yang menekan tombol broker lain di chat yang sama kini pindah broker (retest …2800, 14 Des 2026).**
  Akar: `brokerFromChat` tidak pernah menimpa broker yang sudah tercatat, jadi setelah "belum punya akun PU Prime" broker chat tersangkut di
  PU Prime: jawaban Valetax tanpa link Mitra Saya/gambar `valetax.jpg` dan "jelaskan lebih detail" menjelaskan PU Prime. Baru
  `brokerFromPrefill`: teks terkunci tombol situs menggantikan broker, kecuali broker datang dari WP/form (`answers.wp.broker`); jawaban per-broker
  lama (`ib_status`, `cek_*`, `sudah_pindah_ib`) dibuang saat pindah.
- **Rosa: pindah IB Exness/HFM/KVB/Dupoin kini dijawab dengan panduan, bukan "belum kucek, aku teruskan ke tim" (S3-S5, 14 Des 2026).**
  Chat @lid yang belum terpetakan ke WP memakai `STATIC_GUIDES` + `MOVE_IB`, dan keempat broker itu tak punya entri. Ditambah
  entri (link + 1 gambar, salinan manifest situs bullbabe PR #137; jalur = minta support broker memindahkan ke IB Bull Babe
  Capital, tanpa kode IB karangan, tanpa janji "akun tetap sama") dan keterangan gambar khusus support. Tabel Plan B di
  `umum.md` untuk keempat broker disesuaikan. Mahadana tetap "teruskan ke tim"; Ultima tidak diubah (manifest dan `MOVE_IB` bertentangan).
- **Rosa tidak lagi meminta ulang email + nomor akun yang sudah dikirim (S7, 14 Des 2026).**
  Akar: hasil `cek_member` untuk chat @lid tanpa nomor selalu membawa arahan "minta email dan nomor akun, lalu 'kami cek yah', teruskan ke tim"
  (`SAFE_NEXT`) walau datanya sudah ada. Kini arahan sadar-data (`DATA_SENT_NEXT`: jawab jujur, pengecekan berjalan otomatis, hasil di app tab
  Connect, tanpa janji waktu) dan pagar akhir `src/credentials-reask-guard.js` membuang permintaan ulang dan "kami cek yah / aku teruskan ke tim".
- **Rosa, pindah IB Valetax: tidak lagi menulis "Tetapkan Akun" + "akun dan balance tetap sama" (tes WA 14 Des).** Pesan siap kirim sudah benar (Ganti Mitra); modelnya menulis ulang memakai kalimat umum tabel/contoh Plan B. Kini: kalimat "balance tetap sama" di playbook dikecualikan untuk Valetax, guidance funnel melarangnya, dan `customer-reply-final` mengganti "Tetapkan Akun" jadi "Ganti Mitra" pada jawaban pindah IB serta membuang janji akun/balance sama bila menu Mitra Saya disebut.
- **Rosa tidak lagi mengiyakan telepon atau berjanji "teruskan ke tim" saat customer minta ditelepon (S9, 14 Des 2026).**
  Customer: "atau telepon saya aja"; Rosa: "Bisa, Kak ... saya teruskan konteks ini ke tim terkait agar Anda tidak perlu mengulang".
  Akar: tidak ada jalur telepon, dan model memparafrase baris playbook "aku teruskan ke tim ya" tanpa pagar. Baru `src/call-request-guard.js`
  (generik, bukan per company): aturan prompt giliran itu + pagar akhir di `customer-reply-final` yang membuang kalimat iya-telepon / janji
  dihubungi / klaim meneruskan ke tim, diganti kalimat jujur "belum bisa telepon, bantuan lewat chat WhatsApp ini".
- **Valetax pindah IB kini membawa link Mitra Saya + gambar Ganti Mitra walau WP tidak mengirimnya (S1, 14 Des 2026).**
  `STATIC_GUIDES` (fallback statis untuk chat @lid yang belum terpetakan ke WP) tidak punya entri `valetax`. Ditambah
  (link `ma.valetax-indonesia.com/user/settings/partner`, `valetax.jpg`) dan label link Valetax jadi "halaman Mitra Saya (Ganti Mitra)", bukan "Transfer IB".
- **Event `chat_started` tidak lagi menimpa broker pilihan form (kasus #900097: Valetax di form, tercatat HFM karena teks chat).**
  `chatStartedData` hanya mengirim broker dari WP (`answers.wp.broker`); broker tebakan teks chat tidak dikirim. Teks chat
  hanya mengisi broker bila kosong (`brokerFromChat`), dan broker dari WP menang atas isian dari chat (`rememberWpStage`).
  Penimpaan di sisi WP ada di `bullbabe` `plugin/bull-babe-fx-social/modules/agnee-funnel.php:213` (`record()`), belum diubah.

### Added
- **Link dan gambar per topik dari WP (PR situs #140), belum deploy.** Pembaca field `guide_<topik>_link_url`/`guide_<topik>_image_urls` (account_number, kyc, deposit), `guide_portal_url`, `guide_app_url`, dan `guide_app_<menu>_image_urls` (withdraw, broker, friends, ganti_akun, connect) di `wpStageInfo` dan `cek_member` (`guide_topics`, tak tampil ke model). `topicImagePlans`: gambar topik dikirim sebagai foto hanya saat topik memang dijelaskan (pesan member atau langkah funnel), sekali per topik per broker per chat (`answers.guide_topic_sent`), keterangan "Contoh ..."; WP kosong = tanpa gambar/link, tanpa fallback statis; link topik masuk catatan prompt hanya bila tidak kosong. Link tutorial KYC KVB belum ditulis karena belum datang dari WP.
- **Rosa boleh mengarahkan cara deposit ke akun broker, belum deploy.** Deposit = menyetor ke akun trading di broker (bukan ke Bull Babe). Larangan lama "jangan mendorong deposit" dipersempit jadi tanpa mendesak, nominal, atau janji profit; Rosa menjelaskan singkat cara deposit di portal broker, menyertakan link deposit hanya bila ada di playbook/catatan funnel/kiriman sistem (tanpa menebak URL), menyebut gambar menyusul hanya bila ada, selain itu jujur + "Aku teruskan ke tim ya" (`DEPOSIT_RULE_ID`, bagian playbook "Cara deposit ke akun broker" perlu `--apply` Hanny). Pembaca field `deposit` dari WP menunggu nama field dari sesi situs.
- **Aturan umum link dan gambar di setiap instruksi Rosa, belum deploy.** Selain link web app: tiap langkah yang menyuruh ke suatu halaman memuat URL langsung bila ada; bila ada gambar panduan Rosa menyebut contohnya menyusul; bila tidak ada link/gambar jujur + "Aku teruskan ke tim ya", tanpa mengarang URL (`LINK_RULE_ID` di konteks funnel dan GUIDE; playbook `umum.md` perlu `--apply` Hanny). Audit tempat tanpa link/gambar dilaporkan di PR.
- **Aturan link web app di setiap sebutan "app"/Connect/wizard, belum deploy.** Tes live 14 Des: Rosa menulis "buka app lalu Connect account" tanpa link, dikira aplikasi mobile yang diunduh. Kini tiap pesan atau arahan yang menyebut app / Connect account / wizard Hubungkan broker WAJIB memuat `https://app.bullbabecapital.com/#connect` dan penjelasan "web app di browser (Chrome/Safari, login pakai email Bull Babe), bukan aplikasi yang diunduh dari App Store/Play Store" (`appLink`, `withAppLink` di member-wa-funnel.js; `nextStep`, GUIDE, tindak lanjut, sambutan bertahap, teks bawaan server ditegakkan di kode). Larangan di prompt: jangan "buka app" tanpa link, jangan sebut download/install. Playbook `umum.md` (aturan baru + contoh kalimat) diperbarui: perlu `--apply` Hanny. Template broker_signup dari WP (plugin situs, agnee-funnel.php/notify) tidak diubah di repo ini.
- **Fallback statis gambar buka akun terisi (6 broker), belum deploy.** Tes live 12 Des: chat @lid belum terpetakan ke member WP tidak mendapat foto buka akun karena WP kosong dan fallback sengaja kosong. `STATIC_OPEN_GUIDES` kini salinan manifest situs #139 `open.images` (vantage, puprime, ultima, vtmarkets, valetax, exness; urutan persis); kiriman WP `guide_open_image_urls` tetap menang. Gambar ikut langkah yang membawa link daftar: `broker_signup` atau `daftar_broker` (alur tanya-jawab).
- **Gambar "buka akun baru" (broker_signup) + rute Valetax Ganti Mitra, belum deploy.** (1) Jalur akun baru mengirim gambar contoh halaman buka akun, sekali per broker per chat, dengan penanda `guide_open_sent` terpisah dari `guide_image_sent` (pindah IB). Sumber: kiriman WP `guide_open_image_urls` (tahap broker_signup, host `bullbabecapital.com`, maks 3, lewat jalur kirim foto/dokumen yang sama); fallback statis `STATIC_OPEN_GUIDES` sengaja KOSONG sampai nama berkas ada di manifest situs. (2) `MOVE_IB.valetax` kini "Ganti Mitra" (memindahkan seluruh aktivitas akun ke mitra baru) dan tidak lagi menjanjikan "akun tetap sama"; "Tetapkan Akun" di portal Valetax membuat akun trading BARU di bawah mitra lain, hanya untuk akun baru di bawah Bull Babe. Playbook `umum.md` (bagian ganti MT4 ke MT5) diselaraskan: perlu `--apply` Hanny.
- **Jalur broker_check (tahu-tidaknya IB) diputuskan di kode, belum deploy.** Tes live 11 Des 2026: member mengirim email + nomor akun, Rosa menjawab "Siap kak, kami cek yah" lalu diam (tanpa cek, tanpa `ib_status`). Akarnya: langkah cek diserahkan ke model lewat arahan (panggil cek_member, catat_funnel) dan model memilih kalimat janji dari playbook / catatan "alat ajukan_connect belum aktif" ("kami cek yah"); `answers` baris funnel chat uji tidak pernah berisi `ib_status`. Perbaikan: begitu pesan member memuat email dan/atau nomor akun di jalur broker_check, kode memutuskan: lengkap -> cek lewat lookup `cek_member` yang sama (sinkron), Connected untuk broker itu -> `bull_babe`, tak Connected / tak ditemukan -> `belum`, lookup gagal / tanpa nomor terpetakan -> `tidak_bisa_dicek`; hasilnya langsung jadi langkah di balasan yang SAMA (hubungkan, atau pindah IB + link + foto), tanpa janji. Hanya satu data -> minta yang kurang SEKALI, lalu cek dengan yang ada. Isi email tidak disimpan (hanya penanda `cek_email`/`cek_akun`/`cek_minta`). Kalimat "kami cek yah" dihapus dari arahan funnel kode; playbook `umum.md` baris 97/115/121 masih memuatnya (perlu keputusan + `--apply` Hanny). Simulator ikut jalur yang sama tanpa tulis DB.
- **Panduan pindah IB VT Markets (link + 2 gambar), belum deploy.** `STATIC_GUIDES.vtmarkets` = link `myaccount.idvtmarkets.com/profile/transfer-ib-affiliate` + `vt-markets.jpg`, `vt-markets-2.jpg` (persis manifest situs PR bullbabe#133); keterangan gambar menyebut contoh dari portal satu keluarga yang tampilannya bisa sedikit berbeda. Id WP `vt-markets` sudah terpetakan ke `vtmarkets`. Ultima sengaja tanpa panduan (route Transfer IB tak ada di portalnya). **Live setelah PR situs #133 live**, supaya gambar bisa diunduh.
- **Kirim gambar sebagai FOTO: akar masalah ditemukan, belum deploy.** Gambar pindah IB sampai sebagai dokumen (fallback #23) karena Chromium produksi jalan dengan `--blink-settings=imagesEnabled=false` (mode hemat memori, 6 Des). Terbukti di Chrome 146 headless: dengan flag itu `new Image()` dari blob/data URL tidak pernah memicu load maupun error (timeout), tanpa flag langsung load; `createImageBitmap` tetap jalan. WhatsApp Web menyiapkan foto lewat `prepRawMedia().waitForPrep()` (diduga memakai `Image`, belum dilihat langsung), jadi foto menggantung sedangkan dokumen/PDF lolos. Perbaikan: env `WA_CHROMIUM_IMAGES=1` menyalakan gambar lagi (flag hemat lain tetap), bawaan TIDAK berubah (memori). Tanpa itu, kiriman gambar langsung dokumen tanpa menunggu timeout; dengan itu: foto (20 dtk) -> dokumen (20 dtk), log tiap langkah. Batas waktu per percobaan kini 20 dtk.
- **Gambar pindah IB: kirim dibatasi waktu, cadangan dokumen, log jelas, belum deploy.** Tes live 11 Des 20.00 WIB: teks benar (link + link app) tapi gambar tak sampai, tanpa log apa pun. Bukti dari log prod: kirim lampiran lewat WhatsApp Web menggantung sampai `Runtime.callFunctionOn timed out` (protocolTimeout 240 dtk) pada 13.04 UTC; bukan penanda "sudah dikirim" (baris funnel tak punya `guide_image_sent`), bukan unduhan (curl dari server: 200, 18 KB dan 20 KB), dan antrean terisi (tes lokal). Perbaikan: tiap percobaan kirim 45 dtk; gagal/timeout dicoba sekali sebagai dokumen (jalur seperti PDF NERVA); log info/warn tiap langkah (dijadwalkan / dilewati karena penanda / diunduh / terkirim / gagal). Belum terbukti di WA asli. Reset penanda satu chat (hanya bila gambar sudah terkirim sebelumnya): `UPDATE member_chat_funnel SET answers = answers - 'guide_image_sent' WHERE company_id = '<company>' AND chat_id = '<chat>';`
- **Rosa jalur 2/3 tidak lagi bergantung WP mengenali member, belum deploy.** Tes live 11 Des (nomor XL, chat `@lid`): prefill "masih di IB lain" dibalas AI dari contoh Plan B tanpa link/gambar. Akar: `accountPath` hanya mengakui jalur dari teks prefill bila WP/lookup mengenali member (`wp`, `memberStatus=exists`, `lookupFound`, atau tahap `signup`); chat `@lid` tanpa nomor, member belum terdaftar, atau WP belum ter-deploy = semua kosong, jadi lolos ke alur umum. Kini teks prefill saja cukup. Fallback statis per broker (salinan manifest situs: Vantage, PU Prime) untuk link Transfer IB dan gambar bila WP tidak mengirim; data WP menang. Teks langkah pindah IB kini memuat link app `app.bullbabecapital.com/#connect`; contoh Plan B di `umum.md` tak lagi menyuruh memilih opsi tanpa link.
- **Rosa mengirim gambar panduan pindah IB (jalur broker_move/broker_check), belum deploy.** Permintaan Hanny 11 Des 2026. WordPress mengirim `guide_image_url` (gambar di bullbabecapital.com) bersama tahap; Agnee mengunduhnya (hanya https://bullbabecapital.com, maks 1 MB, timeout 8 dtk, jpeg/png/webp dicek di header dan isi, redirect hanya ke URL yang lolos aturan sama) dan mengirimnya sebagai lampiran WA dengan keterangan singkat (ID/EN) SETELAH teks langkah pindah IB, sekali per broker per chat (penanda `answers.guide_image_sent`). Kontrak WP diperluas (11 Des, temuan tes nomor XL): `guide_link_url` (link halaman Transfer IB, masuk ke teks: "Buka halaman Transfer IB di sini: <link>"), `guide_image_url` (pertama) dan `guide_image_urls` (maks 3, dikirim berurutan, keterangan di gambar pertama). Tanpa link dan gambar, teks menutup dengan "balas aku di sini atau tanya support <broker>", tanpa rujukan "di bawah". Playbook `umum.md` (Plan B + jalur broker_move) disesuaikan. Gagal unduh/kirim hanya dicatat di log. Field kosong = tanpa gambar, jadi aman dideploy lebih dulu dari situs. Kode: `src/member-guide-image.js`, `guideImagePlan` di `member-wa-funnel.js`, jalur kirim `sendRemoteGuideImage` di `server.js`.
- **`POST /v1/chats/:chatId/wa-delete` (supervisor), belum deploy.** Menghapus satu chat dari WhatsApp Web sebuah nomor (`chat.delete`), tanpa logout dan tanpa kirim pesan. Wajib `confirm: true` dan `connectionId`; grup ditolak; tercatat di audit (`chat.wa_delete`). Dibuat untuk reset kontak tes (11 Des 2026): daftar chat dan riwayat AI dibaca dari sesi WA, bukan DB.
- **Rosa: tiga jalur akun broker (belum punya / masih di IB lain / tidak tahu IB), belum deploy.** Keputusan Hanny 10 Des 2026.
  Tiga teks prefill (ID+EN, toleran huruf/spasi/koma) dikenali dengan `path` `new | other_ib | unknown_ib`; tahap WP baru
  `broker_move` dan `broker_check` ditangani seperti `broker_signup` (event senyap, `cek_member`, sambutan langkah password).
  `broker_move`: langkah pindah IB khusus broker itu (Valetax, PU Prime, VT Markets, Vantage, Ultima; selain itu "aku teruskan
  ke tim", tanpa mengarang jalur), lalu wizard Hubungkan broker; tanpa link daftar baru. `broker_check`: minta email login
  broker dan nomor akun, cek lewat `cek_member`, lalu wizard Hubungkan (terbaca di bawah Bull Babe) atau langkah pindah IB
  (belum terbaca / tidak bisa dicek, dikatakan jujur). `catat_funnel` mendapat `ib_status` dan `sudah_pindah_ib`. Tanpa
  migrasi (jalur disimpan di `answers.jalur`). Playbook `umum.md` bagian discovery diperbarui (perlu dimuat bersama deploy).
  Tes: `test/member-wa-funnel-tiga-jalur.test.js`, `test/member-three-path-flow.test.js`.
- **Posting grup Telegram terjadwal dengan persetujuan, belum deploy.** Per company: item dengan jam kirim tepat
  (zona company), HTML Telegram (`parse_mode` HTML, angka dalam `<code>`), album foto (`sendMediaGroup`), templat yang
  disetujui sekali, dan mode uji `dry_run` (bawaan bot baru; tidak memanggil Telegram). Setup trading (`kind: setup`)
  selalu draft dan hanya bisa disetujui orang setelah Entry/SL/TP dan kalimat risiko terisi (dijaga juga CHECK DB).
  Kata terlarang per company + larangan janji hasil bawaan menahan posting. Laju per grup (album dihitung per foto),
  429 ikut `retry_after`, kedaluwarsa setup 2 jam. Bot boleh disambung tanpa webhook (`webhook:false`) untuk token yang
  juga dibaca alat lain. Layar: Pengaturan > Kanal, kartu "Jadwal posting grup" dan "Templat". Migrasi 127. Skrip
  `scripts/telegram-daily-plan.js` menyusun antrean harian dari rencana + katalog ebook. Tenant draft
  `knowledge/clients/pustakaopit/` (Puspa, grup Pustaka Opit VIP). Detail: `docs/TELEGRAM.md`.
- **Alert saldo Classai (cadangan AI).** Pemantau biaya kini juga membaca saldo Classai (`GET /v1/account`) tiap jam
  dan setiap kali cadangan dipakai (paling sering tiap 5 menit). Di bawah `CLASSAI_LOW_BALANCE_CREDITS` (bawaan 100 jt
  kredit = Rp15.000) atau tak terbaca 3 kali beruntun, kirim alert lewat kanal alert biaya (WA/email), diulang tiap 6 jam.
- **Cadangan Classai mengikuti tingkatan model company, belum deploy.** Saat saldo OpenRouter habis, model cadangan
  dipadankan dengan model utama pilihan company: Low -> `deepseek-v4-flash`, Medium A/C -> `qwen3.7-plus`, Medium B/D
  -> `gpt-6-luna`, High -> `claude-haiku-4.5` dan Top -> `claude-sonnet-5` (model yang sama). Eskalasi ("supervisor"
  saat balasan pertama bermasalah) memakai rantai eskalasi (`claude-haiku-5.5`); bila itu model yang baru menjawab,
  naik ke `CLASSAI_ESCALATION_MODEL` (bawaan `claude-sonnet-5.5`). Semua model lolos uji panggil alat lewat Classai.
- **Cadangan Classai saat saldo OpenRouter habis, belum deploy.** Bila OpenRouter menolak karena kredit (HTTP 402 /
  "requires more credits"), balasan otomatis, Coach, ringkasan, alat (tool calling) dan baca gambar (bukti transfer,
  `media_read`) pindah ke Classai Router (`router.classai.id`, saldo rupiah, format Anthropic Messages, model bawaan
  `claude-opus-5.5`) dengan prompt, riwayat, dan alat yang sama; model lain di rantai tidak dicoba lagi (saldo yang
  sama habis). Galat model biasa tetap lewat rantai OpenRouter seperti dulu. Biaya dicatat ke company seperti biasa
  (model `classai/<id>`, kredit dikonversi ke USD, tetap tersembunyi dari pelanggan), dan alert saldo OpenRouter tetap
  berbunyi walau balasan selamat. Aktif hanya bila `CLASSAI_API_KEY` diisi (model: `CLASSAI_FALLBACK_MODEL`);
  alternatif `ANTHROPIC_API_KEY` untuk API Anthropic langsung. Dependensi baru `@anthropic-ai/sdk` 1.14.0.
- **Pengaturan > Kanal (dulu "Nomor WhatsApp").** Tab ini kini memuat WhatsApp dan bot Telegram berdampingan,
  karena Telegram adalah kanal chat, bukan integrasi data. Kartu Telegram: sambung token BotFather (format dicek
  sebelum dikirim), saklar bot/DM/grup, link VIP Mayar, posting terjadwal dengan bauran, dan antrean konten.
  Tiap galat route `/v1/telegram*` kini membawa `code`; layar menerjemahkannya, jadi tampilan English tidak
  memuat teks Indonesia dari server.
  Channel terdeteksi otomatis: saat bot dijadikan admin, channel itu muncul di kartu VIP dan Posting untuk
  diklik (tabel `telegram_chats` di migrasi 126), jadi supervisor tidak perlu mencari ID `-100...` sendiri.
- **Kanal Telegram (bot per company), belum deploy.** Agnee kini bisa terhubung ke bot Telegram per company (tanpa
  company bawaan, tanpa kode khusus company): DM dibalas AI lewat `generateAutoReply` yang sama dengan WhatsApp
  (persona/playbook, penjaga, kuota dan biaya AI), grup hanya dibalas bila bot disebut atau dibalas, pembayaran
  sukses dari webhook Mayar membuat pembeli bisa mengklaim email -> link undangan channel VIP sekali pakai
  (`member_limit=1`, 24 jam; satu email hanya satu akun Telegram), posting terjadwal ke channel dari antrean dengan
  bauran 60% tips / 25% ebook / 15% affiliate (tanpa pengulangan, affiliate selalu berlabel "link affiliate"), dan
  eskalasi refund/gagal bayar/akses gagal lewat jalur serah-terima yang sudah ada. Migrasi
  `126_telegram_channel.sql` (juga menambah provider `telegram` di `inbound_messages`); rute `/v1/telegram*` (hanya
  supervisor) dan webhook publik `/webhook/telegram/:key`, `/webhook/telegram-mayar/:key`. Token bot terenkripsi.
  Dokumen: `docs/TELEGRAM.md`. Tes: `test/telegram-posting.test.js`, `test/telegram-channel.test.js`,
  `test/telegram-routes-db.test.js` (Postgres asli, jaringan Telegram ditiru). Belum diuji dengan token/Mayar/model
  asli.

### Changed
- **Bull Babe Tahap 4 "dorong trading": tindak lanjut WA sesudah Connected diganti satu tahap `connected_no_trade`.**
  Spec Hanny 4 Des (TEMPLATE-ALUR-FUNNEL): "Kak, sudah coba trading di akun {Broker}? Begitu ada trade, rebate-nya
  langsung kelihatan di app" maksimal 3 kali, hari ke-1, ke-3, ke-7 sesudah Connected (jeda 24 j, 48 j, 96 j dari
  kirim sebelumnya), berhenti begitu ada trade. Tahap lama `connected_no_deposit` dan `deposit_no_trade` (minta
  balasan SUDAH DEPOSIT/SUDAH TRADING) dihapus; balasan itu tetap dicatat bila member menulisnya. Berhenti bila
  sambutan `first_trade` sudah ada, member bilang sudah buka posisi, atau WP mengirim tahap `trading`.
  Kontrak WP baru: tahap `trading` (trade pertama kebaca) di `/webhook/event`, alias `connected` (tahap tidak mundur),
  disimpan di `answers.wp`; Rosa tidak lagi menanyakan deposit/posisi ke member yang sudah trading. Tindak lanjut WA
  tetap mati sampai `MEMBER_FOLLOWUP_ENABLED=1`. WA tanpa nama member (runner tidak menyimpan nama). Tes di
  `test/member-follow-up.test.js`, `test/member-funnel.test.js`, `test/member-wa-funnel.test.js`.
- Saran balasan "/" kini sejalur dengan balasan otomatis: balasan pendek customer ("oke", "ya") memakai instruksi yang sama (`shortReplyPrompt`, satu sumber untuk keduanya), dan jendela riwayat ke model 10 pesan (14 untuk KS/NERVA) dengan sisanya lewat ingatan DB, sama seperti AI biasa. Alat berefek samping tetap tidak diberikan.

### Fixed
- Saran "/" lama tidak lagi muncul sesudah customer membalas: cache saran per chat kini ikut penanda aktivitas terakhir chat dan dibuang bila berubah.

- **Gambar panduan: AI bisa mengirim screenshot ke customer (semua company, data per company).** Permintaan Hanny
  7 Des sesudah uji Rosa: customer bertanya "akun trading lihatnya di mana" dan hanya dapat jawaban umum. Layar baru
  Latih AI > Gambar panduan: supervisor mengunggah PNG/JPG/WebP (maks. 3 MB, 60 per company) dengan judul, "Kapan
  dipakai", keterangan, dan saklar aktif. Jenis berkas dibaca dari isinya, bukan dari klaim browser. Di tiap giliran
  AI, judul + "Kapan dipakai" gambar aktif masuk prompt dan alat `kirim_gambar` ditawarkan; gambar yang dipilih
  dikirim sebagai lampiran SETELAH teks balasan (maks. 2 per balasan, gambar yang sama tidak dikirim ulang ke chat
  yang sama dalam 6 jam) dan dicatat di riwayat sebagai "[Gambar panduan: judul]". Cloud API belum punya jalur
  media: dilewati dengan catatan log. Simulator (`/v1/coach/simulate`) menampilkan `guideImages` tanpa mengirim.
  Migrasi `125_guide_images.sql`; rute `GET/POST/PATCH/DELETE /v1/guide-images` (ubah hanya supervisor) dan
  `GET /v1/guide-images/:id/file`. Tes: `test/guide-images.test.js`, `test/guide-images-db.test.js`.

- **Rosa tidak menanyakan ulang yang sudah dijawab, dan pengingat password selalu ikut.** Uji ulang 7 Des: Rosa
  meminta "nama broker-nya" padahal customer sudah menjawab "Go hfm", dan meminta email login tanpa "(jangan kirim
  password ya)". Pagar akhir (`src/customer-reply-final.js`, semua company): pertanyaan tentang hal yang sudah
  ditanya, dijawab customer, dan diakui AI dibuang; permintaan data login (email/akun/login) yang tidak menyebut
  password diberi "(jangan kirim password ya)" / "(please don't send your password)". Tes di
  `test/customer-reply-final.test.js` dan simulate di `test/internal-leak-guard.test.js`.

- **Alasan internal dari alat tidak lagi sampai ke customer (semua company).** Uji Hanny 7 Des: Rosa menulis
  "Karena nomor ini dipakai lebih dari satu member, aku nggak bisa lihat data akunnya dari sini", menyalin hasil
  alat `cek_member`, lalu menyuruh buka Support padahal customer sudah mengirim email brokernya. Dua lapis baru
  (`src/internal-leak-guard.js`): (1) field `rahasia` di hasil alat tidak dikirim ke model (`llm-service`);
  (2) pagar akhir di `finalizeForCustomer` (chat WhatsApp, simulator, tugas AI) membuang kalimat yang menyalin
  >= 4 kata dari `rahasia`/`alasan`/`error` hasil alat, >= 5 kata dari larangan untuk AI ("Jangan sebut/klaim/
  menebak ..."), atau menyebut nama alat (`cek_member`, `buat_proforma`, ...). Kalau yang tersisa hanya sapaan,
  balasan tidak dikirim dan staf diberi tahu (jalur yang sama dengan catatan staf). Data dari alat yang memang
  untuk customer (harga, link, "Sampaikan: ...") tidak dibandingkan. `cek_member`: alasan "nomor dipakai beberapa
  member", nomor tak terbaca, dan server mati pindah ke `rahasia`; langkah berikutnya sesuai playbook: minta email
  login broker + nomor akun trading "(jangan kirim password ya)", jawab "Siap kak, kami cek yah", teruskan ke tim.
  Tes: `test/internal-leak-guard.test.js` (unit, llm-service, chat sungguhan, simulate).

- **Saran balasan "/" tetap jalan saat saklar "AI aktif" company dimatikan.** Saklar itu hanya mengatur balasan
  otomatis ke customer; saran untuk staf (staf yang membaca dan menekan Kirim) tidak lagi ikut tertolak. Di produksi
  (7 Des) company dengan `ai_settings.enabled=false` hanya melihat "AI belum bisa dipakai saat ini. Hubungi tim Agnee."
  Gerbang di `POST /v1/chats/:chatId/reply-suggestions` kini: lolos bila AI aktif, atau bila alasan penolakannya hanya
  saklar company (`reason: 'off'`) dan model tersedia di tingkat platform. Tetap ditolak 503: paket berhenti / company
  ditutup, credit habis, dan AI mati di tingkat platform. Tak ada balasan otomatis yang terkirim lewat rute ini.

- **Pemindahan harga dari playbook Umum ke Topik + Topik bawaan (persiapan kontrak integrasi untuk semua company).**
  (1) Topik bawaan: kolom `playbook_products.is_default` (migrasi 124, paling banyak satu per company). Bila percakapan
  belum jelas membahas Topik lain, AI membaca Topik bawaan, jadi pertanyaan langsung "berapa harganya?" tetap mendapat
  harga dari Topik saat kontrak `on`. `resolveConversationProduct` (`src/server.js`) memakai bawaan sebagai cadangan
  (tidak disimpan ke `chat_products`); company dengan satu Topik bawaan tidak memanggil penebak Topik. Latih AI >
  Playbook: bintang di chip Topik, tombol "Jadikan bawaan"/"Lepas bawaan" (PATCH `isDefault`). Seed: `"default": true`
  di `produk.json`. (2) Skrip umum `scripts/move-prices-to-topic.js`: membaca rencana JSON per company
  (`playbooks/harga-ke-topik/*.json`), dry-run dengan diff, cadangan JSON sebelum menulis, satu transaksi per company,
  idempoten, rollback dari cadangan, mode `--seed` untuk folder seed, dan `--audit`. Menolak rencana bila ada angka uang
  yang tersisa di Umum/Fakta tanpa alasan (`keep`) atau hilang tanpa tujuan (`drop`). Tanpa cek slug di kode; beda per
  company hanya di berkas rencana. (3) Rencana untuk TM (Topik "Recovery Package"), Bull Babe (Topik "Rebate Bull
  Babe", termasuk angka dolar), dan ESBEJE (contoh Rp 104.000 diganti placeholder; ambang Rp 5 juta dibiarkan). Seed
  `playbooks/bull-babe-capital/` dan `playbooks/esbeje/umum.md` sudah diperbarui. Data produksi BELUM diubah; cara
  menjalankan di `docs/KONTRAK-INTEGRASI.md` bagian 12c. Tes `test/move-prices-to-topic.test.js` (Postgres: apply,
  cadangan, ulang, rollback) dan `test/topik-bawaan.test.js` (alur `/v1/coach/simulate` dan jalur chat). Belum di-push/deploy.

- **Harga hanya dari Topik playbook atau integrasi, sama untuk semua company (aturan Hanny 7 Des).** Saat kontrak
  integrasi `on`, penjaga harga hanya menerima angka dari data integrasi/terstruktur (DealPOS, katalog, promo, hasil
  alat) dan dari bagian `## PLAYBOOK TOPIK` yang aktif; bagian Umum, Fakta, brief, dokumen, KS, dan panduan mode bukan
  sumber harga. `getPlaybookContextParts` (`src/database.js`) memisahkan teks Umum dan Topik; `src/price-source.js`
  menyusun sumber harga ketat dan blok prompt `## SUMBER HARGA` (hanya ikut saat kontrak `on`). Saklar per company
  `allow_playbook_prices` dibuang dari kode; migrasi 123 menetralkan kolomnya untuk semua company (belum di-drop,
  menunggu semua kontainer memakai kode baru). Latih AI > Playbook bagian Umum menampilkan peringatan non-blokir bila
  dokumen memuat angka harga (`web/src/features/knowledge/price-detect.ts`). Saat kontrak mati/shadow perilaku balasan
  tidak berubah. Tes `test/integration-playbook-prices.test.js` (alur `/v1/coach/simulate`),
  `test/price-source-rule.test.js` (Postgres + migrasi 123), `test/price-detect.test.js`. Belum di-push/deploy.

- **Kontrak integrasi: keputusan Hanny 7 Des diterapkan.** (1) Pemasangan mencatat `installer_kind` (`agnive`|`vendor`)
  dan `signature_key_id`; v1 hanya tim Agnive yang memasang, alur vendor-pasang-sendiri per company didokumentasikan
  sebagai fase berikut tanpa mengubah format paket. (2) Company yang diikutkan di `INTEGRATION_CONTRACT_COMPANIES`
  langsung `on`; `slug:shadow` hanya untuk debug; `INTEGRATION_CONTRACT=off` jadi saklar darurat. (3) `owner.email`
  paket DealPOS = support@agnive.co. (4) Saklar per company `allow_playbook_prices` (migrasi 122, bawaan MATI; ESBEJE
  dinyalakan oleh migrasi): saat kontrak `on` dan saklar mati, playbook/KS/panduan mode tidak lagi dihitung sebagai
  sumber harga oleh price-guard. (5) `manifest.signature` (Ed25519) opsional, v1 hanya cek bentuk. Tes
  `test/integration-playbook-prices.test.js`. Belum di-push/deploy.

- **Pasang integrasi: tabel `integration_installs` (migrasi 121) + kartu "Pasang integrasi" di Pengaturan > Integrasi.**
  Paket zip deklaratif dipasang per company: tim Agnive (platform admin) mengunggah dan memeriksa paket (validator +
  fixture, id bawaan ditolak); supervisor mengisi kredensial (dienkripsi pgcrypto, nilai rahasia tidak pernah dikirim
  balik), uji koneksi ke vendor, menyalakan, dan mencabut. Pasang ulang = kembali `pending` + mati, kredensial dipertahankan.
  Galat alat saat dipakai AI dicatat ke `last_error_code` dan tampil ke supervisor tanpa mematikan integrasi. AI tetap
  hanya memakai integrasi bila saklar `INTEGRATION_CONTRACT` menyala untuk company itu (mati bawaan). Audit baru
  `integration.installed` / `integration.removed`. Rute `/v1/integrations/installed*`; tes `test/integration-installs.test.js`
  (rute, alur customer lewat `/v1/coach/simulate`, Postgres). Belum di-push/deploy.

- **Kontrak integrasi v1.0: aturan baku + paket zip untuk integrasi pihak ketiga (fondasi, saklar MATI bawaan).**
  Dokumen `docs/KONTRAK-INTEGRASI.md`: empat aturan wajib (angka/status hanya dari integrasi, alat hanya bila tersambung,
  penjaga kode untuk angka/status tanpa sumber, galat = kabar tunggu + tanya departemen), isi paket zip (`manifest.json`,
  `guide.id.md`, `fixtures/*.json`, ikon PNG), panggilan HTTP deklaratif tanpa kode, batas keamanan, aturan coding, dan
  keputusan yang menunggu Hanny. Kode: `src/integration-contract.js` (validator manifest + pembaca zip aman: tanpa kode,
  anti bom zip/traversal/symlink/`__proto__`, fixture wajib lulus, sha256), `src/integration-runtime.js` (https +
  allow-list host + tolak alamat privat lewat DNS + tanpa redirect + batas waktu 15 dtk + batas 1 MB, rahasia dilarang di
  URL dan disensor dari hasil, galat jadi kode pendek), `src/integration-guard.js` (penjaga generik: uang dalam mata uang
  apa pun, persen, jam, status, angka berkata kunci), `src/integration-registry.js` (gating alat per company, blok prompt
  "DATA INTEGRASI", jalur galat). `buildReplyContext` memanggil registri lewat `integrationContext`; `guardContract`
  berjalan sesudah `guardUncertainty` di `generateAutoReply` dan `/v1/coach/simulate` (respons simulator punya field baru
  `integration`, null bila saklar mati). Jejak galat masuk "AI tidak menebak" topik `integrasi`. DealPOS didaftarkan
  sebagai integrasi bawaan (`integrations/dealpos/`, binding `native`, 7 fixture); tes membuktikan alat, prompt, dan
  balasan DealPOS identik dengan saklar mati maupun hidup. Saklar env: `INTEGRATION_CONTRACT=off|shadow|on` (bawaan
  `off`) + `INTEGRATION_CONTRACT_COMPANIES`. Belum ada tabel pemasangan maupun layar unggah zip, jadi menyalakan saklar
  belum mengubah klien mana pun. `Dockerfile` kini menyalin `integrations/` ke image. Tes baru: `integration-contract`, `integration-runtime`, `integration-guard`,
  `integration-contract-simulate`.

- **Rosa Bull Babe: pesan WA disejajarkan dengan funnel sekarang (T1 2 langkah, robot registrasi mati sejak 3 Des 2026).**
  Follow-up `no_broker_signup` #2 dan seluruh tahap `no_account_number` tidak lagi meminta nomor akun dikirim ke chat;
  arahnya wizard Hubungkan broker `app.bullbabecapital.com/#connect` + video (`member-follow-up.js`, penanda baru `{app}`
  `{video}`, maks satu link per pesan). Arahan AI `daftar_broker`/`nomor_akun` dan `GUIDE` di `member-wa-funnel.js` sama:
  `ajukan_connect` hanya cadangan bila member minta dibantu lewat chat. Sambutan langkah `password` untuk pendaftar form
  (password dibuat sendiri sejak bullbabe PR #113) = template T1 dengan link `/go/<broker>/`; "Atur password" hanya untuk
  akun dari chat (`member_chat_funnel.member_status = created`). Event member menerima `broker` opsional untuk link itu.
  `legacyWelcomeText` tidak lagi meminta nomor MT4/MT5 lewat chat. Teks bawaan event `registered` tanpa bahasa era robot.
  **Lead-verify** (`/webhook/lead-verify`) kini memakai pagar yang sama dengan event member: nomor STOP dan nomor yang
  belum pernah chat (`outbound_requires_inbound`) tidak dikirimi konfirmasi; lead tetap terverifikasi, konfirmasi yang
  ditahan dicoba lagi di kiriman verifikasi berikutnya. Respons punya hitungan baru `skipped`.
- **P3 Follow-up general: kartu tahap otomatis sesuai fitur company, brief tahap umum, jadwal per tahap (migrasi 120).**
  `GET /v1/follow-up/settings` kini mengirim `availableStages` dan `stageDefaults`. Tahap `inquiry` (sekarang bernama
  "Customer berhenti membalas") selalu ada; `summary` bila katalog aktif berharga, DealPOS tersambung, atau ada rincian
  GRAND TOTAL 30 hari; `proforma` bila pesanan AI DealPOS siap (`dealposOrders.isUsable`) atau ada proforma 30 hari;
  `payment` bila ada rekening aktif, `bank_account`, atau `payment_link`. Saklar tahap tersimpan dan `resolveStage`
  tidak berubah: tahap tersembunyi tetap berjalan dengan jadwal bawaannya. Brief AI tahap umum tidak lagi khas toko
  bangunan (tanpa "jumlah", "lokasi kirim", "stok, ukuran, waktu kirim"): sebut hal terakhir yang dibahas lalu satu
  pertanyaan lanjutan sesuai playbook **[BREAKING ringan: isi follow-up tahap umum berubah untuk company yang
  follow-up-nya nyala (Tradersmastermind); jadwal, jumlah, dan syarat berhenti tidak berubah]**. Pengaturan > AI >
  Tindak lanjut, tab Jadwal: satu kartu = satu tahap (hanya tahap yang tersedia), saklar tahap di kartu, daftar pesan
  vertikal (maks 3, satu per hari, jam 08.00–20.00, H+1 = besok), "+ Tambah pesan", pilihan "Berlaku untuk" (Umum atau
  produk), satu tombol simpan lewat bar global (tombol "Simpan jadwal" editor lama dihapus beserta editor per
  produk/hari). Data: kolom `follow_up_plans.stage` + indeks unik `(company_id, stage, product_id)`; jadwal untuk satu
  chat dipilih (tahap, produk) → (tahap, umum) → baris lama tanpa tahap → jadwal bawaan tahap
  (`follow-up-plan.pickSchedule`). `PUT /v1/follow-up/plans` menerima `stage` dan menolak lebih dari 3 pesan atau dua
  pesan sehari (400). Company tanpa jadwal tersimpan (semua company per 7 Des 2026, `follow_up_plans` kosong di
  produksi) tetap lewat jalur keputusan lama, dibuktikan tes per jam selama 4 hari. Status: `docs/P3-FOLLOWUP-GENERAL-2026-12-07.md`.

- **P4 Tasks dua arah AI–manusia (migrasi 119, SEMUA saklar mati bawaan per company).** Tabel `tasks` (task bebas, pemegang
  user/departemen/AI, chat opsional, tenggat, hasil, status eksekusi AI). AI → manusia: alat `buat_tugas` (departemen,
  tenggat dari SLA jam kerja, lonceng ke anggota, tak kembar, maks 3 terbuka per chat; saklar `ai_task_create`).
  Manusia → AI: supervisor membuat task untuk AI di layar Tasks; penyapu 60 dtk mengeksekusi lewat konteks balasan yang
  sama dengan follow-up (saklar `ai_task_run`, batas harian bawaan 10) dan menulis hasil di task; tidak dikirim bila chat
  dipegang staf, customer STOP, nomor belum pernah menulis (pagar chat duluan SELALU berlaku), kuota/AI mati, atau model
  ragu (`[DIAM]`); galat: 3 percobaan lalu `failed`. Pertanyaan departemen tampil sebagai task virtual baca-saja
  (`kind='department_question'`, tanpa memindah data). API `GET/POST /v1/tasks/items`, `PATCH /v1/tasks/items/:id`,
  `GET/PUT /v1/tasks/settings` (supervisor saja untuk saklar; isolasi antar company; audit). Layar Tasks: tab Chat
  (lama), Untuk saya, Untuk AI, Dari AI, Per departemen. Simulator mencatat tugas yang AKAN dibuat (`tasks` di respons).
  Tasks chat lama tidak berubah. Penjaga ketidakyakinan tidak lagi menimpa balasan setelah `buat_tugas`. Status:
  `docs/P4-TASKS-2026-12-06.md`.

- **P2 core fix F0–F1: AI mencari dulu sebelum melempar ke tim, mengabari customer saat tim/staf lambat, dan menahan
  janji kebijakan tanpa sumber (migrasi 118, SEMUA saklar mati bawaan per company).**
  F0 (selalu jalan, hanya mencatat): balasan yang melempar ke tim ("saya tanyakan ke tim dulu") dicatat di
  `ai_behavior_events` (`kind='deflect'`), terbaca di `GET /v1/ai-behavior/stats`; teks balasan tidak berubah.
  F1 (per company, Latih AI > "AI tidak menebak" > "Sebelum menyerahkan ke tim", atau `PUT /v1/ai-behavior/settings`,
  supervisor saja, audit `ai_behavior.changed`): (1) *cari dulu* (`ai_search_first`): sebelum `guardUncertainty`, di
  balasan sungguhan, `/v1/coach/simulate`, dan saran "/", jawaban dicari di playbook, Fakta, jawaban departemen segar
  (harga/stok ≤ 3 jam, lain ≤ 7 hari) dan riwayat balasan toko, lalu regenerasi satu kali tanpa alat; angka dari
  pencarian internal sah sebagai sumber; (2) *web umum* (`ai_web_general`, butuh `SERPER_API_KEY`): hanya pengetahuan
  umum tanpa topik niaga/kebijakan, ditandai `[INFO UMUM DARI WEB]` dan bukan sumber harga; (3) *tanya balik sekali*:
  customer yang sudah ditanyai balik untuk topik itu dinaikkan ke departemen/staf; (4) *penjaga janji*
  (`ai_promise_guard`): garansi/retur/tukar/refund/"dijamin" tanpa sumber atau dengan durasi beda ditahan, alasan
  `policy_claim`, topik `kebijakan` ke Management; (5) *kabar tunggu* (`customer_wait_updates`, bawaan [5, 60] menit
  jam buka): penyapu 60 dtk, klaim atomik, dilewati bila chat dipegang manusia atau staf sudah membalas, template tetap
  id/en, kabar terakhir melonceng supervisor; pertanyaan yang dibuat di luar jam kerja langsung memakai "besok (Selasa)
  mulai jam 09.00"; (6) *staf diam* (`human_silence_minutes`): chat dipegang manusia dan belum dibalas dikabari ke
  customer dan melonceng assignee + supervisor, satu kabar per pesan customer, hanya jam buka. Tes: `ai-behavior-db`,
  `deflection-guard`, `answer-search`, `wait-updates*`, `search-first-chat`, `ai-behavior-api`,
  `f1-scenarios-simulate`. Status dan cara menyalakan: `docs/P2-CORE-FIX-F0-F1.md`.

- **Inbox: saran "/" tidak lagi galat "belum ada pesan customer", dan panel percakapan menampilkan status memuat
  (Bull Babe 4 Des 2026).**
  Akar: pesan customer yang masuk saat nomor putus (Bull Babe tanpa inbound 30 Nov–2 Des; "Mau tau dlu" 01 Des)
  di luar jendela penyusul 60 menit tidak pernah tercatat di `inbound_messages`, dan WhatsApp yang baru tertaut
  ulang hanya memuat jendela pesan terbaru. Saran "/" membaca DB saja, jadi chat `17953063989287@lid` yang DB-nya
  cuma berisi balasan staf ditolak. Kini `/v1/chats/:chatId/reply-suggestions` menggabungkan riwayat DB dengan
  WhatsApp bila DB belum cukup (tanpa pesan customer, atau tim sudah membalas sesudahnya; 20 pesan, batas 8 dtk,
  termasuk pesan terakhir di metadata chat; duplikat dihitung sekali), dan bila pesan
  terakhir dari tim atau chat belum punya pesan customer sama sekali memberi saran follow-up (`followUp: true`,
  kepala panel "Follow-up, customer belum membalas sejak: …"). Galat yang tersisa hanya chat tanpa pesan apa pun
  (`suggest.empty`, ID/EN). `fullConversation` kini membawa `ts`. Balasan AI otomatis tidak diubah: ia sudah
  memakai ingatan DB di samping riwayat WhatsApp, jadi tes alur `/v1/coach/simulate` tidak berubah; jalur saran
  dites lewat rute dengan model tiruan.
  Panel percakapan (klik chat `56028116861164@lid` dulu kosong total): endpoint baru
  `/v1/chats/:chatId/stored-messages` (riwayat DB, bentuk pesan UI, `stored: true`) diminta bersamaan dengan
  `/messages`; pesan DB yang tidak dimuat WhatsApp disisipkan sesuai waktunya (catatan "sebagian dari riwayat
  tersimpan"). Status bertahap dengan progress bar tak tentu: "Memuat percakapan…", setelah 5 dtk "Masih
  menghubungi WhatsApp…", "Menampilkan riwayat tersimpan…" bila DB datang lebih dulu; gagal/lewat 45 dtk = pesan
  jelas + Coba lagi (riwayat DB tetap tampil bila ada); kosong sungguhan = "Belum ada pesan". Pesan tersimpan
  tidak bisa dikutip/disunting. Panel lead menampilkan "Memuat informasi lead…" selagi riwayat/ringkasan belum
  termuat, bukan "0 intent". Sisa: pesan yang masuk saat nomor putus lebih dari 60 menit tetap tidak tercatat di
  DB (perlu backfill di jalur penyusul WhatsApp).
- **P1 departemen: temuan audit grup ESBEJE 18 Nov ditutup** (status, bukti produksi, isian Hanny:
  `docs/P1-DEPARTEMEN-2026-12-04.md`; rencana: `docs/superpowers/plans/2026-12-04-p1-departemen.md`).
  Detail susulan customer ("Diameter full?") ditambahkan ke pertanyaan departemen yang masih terbuka (maks 3,
  grup diberi pesan berkode sama) alih-alih ditelan `already_asked`; relay jawaban staf yang berjanji
  "saya pastikan dulu" dicoba ulang lalu hanya isi jawabannya yang dikirim; klaim "saya teruskan ke tim" tanpa
  pertanyaan terbuka dihitung `empty_promise` (hanya company yang punya departemen, bukan saat customer minta
  manusia); penyapu menutup pertanyaan customer (status `expired`, tanpa pengingat) bila CS sudah membalas chat
  atau chat dipegang manusia. Pagar akhir baru `src/customer-reply-final.js` (generateAutoReply dan
  `/v1/coach/simulate`): catatan untuk staf ("ke customer", "ke Management") dibuang, tawaran "ada kebutuhan
  lain?" dibuang selama pertanyaan departemen terbuka, perkenalan tidak diulang bila AI sudah membalas di chat
  itu. Kabar tunggu tidak ganda ("pastikan" dikenali). Pemecah kalimat bersama `src/sentences.js`: alamat tidak
  lagi dipotong di "No.", "Ds.", "Kec.". `cek_alamat` mencoba "desa, kecamatan" untuk alamat kampung/desa.
  Tanpa saklar dan tanpa migrasi. **[BREAKING ringan]**: lebih sedikit kalimat ganda/kalimat untuk staf ke
  customer, untuk semua company. Temuan 1 (`isAutomatedSender`) sudah tertutup `462a6c5` (tes regresi
  ditambah); "Bisa kak" untuk diskon masuk P2 (penjaga janji); foto + teks beruntun dibalas dua kali belum.

- **Bull Babe: pendaftar baru sesudah OTP langsung diberi link daftar broker, bukan "Processing" (kasus 3 Des 2026 23.57).**
  Pendaftar yang menekan Kirim teks terkunci "saya mau mendaftar akun Valetax" dibalas "Akun Valetax Kakak masih
  Processing" lalu ditanya soal rebate, padahal akun brokernya belum ada (sign up di situs membuat baris akun
  placeholder berstatus pending). Kini funnel WA punya langkah `broker_signup`: balasan pertama memakai template
  T1 (arahan Hanny 4 Des, `TEMPLATE-ALUR-FUNNEL-20261204.md` di repo bullbabe): "Tinggal 2 langkah", link daftar
  `/go/<broker>/` pakai email yang sama, wizard Hubungkan broker `app.bullbabecapital.com/#connect`, video cara
  hubungkan, dan kalimat bahwa langkah lengkap juga dikirim ke email; tanpa tanya-jawab edukasi. Pesan ini
  pengecualian aturan satu link per pesan. Sambutan Connected kini "tinggal trading seperti biasa, rebate dari
  tiap lot dicatat otomatis" (Tahap 3). Kontrak dengan WordPress: tahap `broker_signup` (+ `broker`, `broker_url`)
  diterima di sinkron tahap (`/webhook/event`, dicatat sebagai `signup`), di respons event (disimpan di
  `member_chat_funnel.answers.wp`, tanpa migrasi), dan di cek_member. Sebelum WP ter-deploy: tahap `pending` +
  teks terkunci + tanpa nomor akun diperlakukan sama (Agnee membaca cek_member sekali, cache 60 detik). Akun
  pending tanpa nomor di cek_member tidak lagi berlabel Processing. Tahap lain (`no_account` tanpa teks terkunci,
  `pending` hasil Hubungkan akun, `connected`, `trading`) tidak berubah. Playbook `bull-babe-capital/umum.md`
  disesuaikan (perlu dimuat ulang di produksi).

- **Nomor WhatsApp kedua "off terus" (Bull Babe XL 4 Des): akar OOM, bukan bug multi-nomor.** Chromium kedua yang
  sinkron membuat LXC 2 GB kehabisan memori (`oom_kill` naik, `Page crashed!` 4x dalam 6 menit). Chromium kini lebih
  hemat (RSS lokal 334–434 → 237–262 MB, `WA_CHROMIUM_LEAN=0` untuk mematikan), Chromium baru tidak dinyalakan saat
  memori host kurang (`src/memory-gate.js`, cgroup LXC di-mount ke `/host-cgroup`), crash saat memori tipis atau crash
  kedua dalam 10 menit tidak di-restart (nomor menunggu memori, pemulih menyalakannya lagi). Layar: dialog dan tab nomor
  menyebut "server kekurangan memori"; tab nomor yang tidak tersambung menampilkan chat tersimpan dari DB, bukan
  "Belum ada percakapan"; panel lead kosong saat tidak ada chat terpilih. Detail: `docs/AUDIT-STUCK-LAMBAT-2026-12-04.md`.

- **Audit stuck/lambat 4 Des 2026: 13 perbaikan** (detail, bukti, dan yang sengaja tidak diperbaiki:
  `docs/AUDIT-STUCK-LAMBAT-2026-12-04.md`).
  Stuck: nomor WhatsApp berstatus `error` kini dicoba lagi otomatis (`src/wa-error-recovery.js`: satu nomor per
  putaran, hanya saat tak ada nomor lain yang sedang tersambung, jeda 10 menit sampai 2 jam; kasus Bull Babe XL
  3 Des); client pengganti setelah `disconnected` lewat `startFor` (watchdog + penjaga tuli) dan gagal initialize
  tercatat `error` di DB; webhook pesan masuk yang gagal tidak lagi membatalkan balasan AI; antrean follow-up tidak
  lagi tersumbat chat yang belum jatuh tempo (snooze `not_yet`/`outside_send_window`/`day_cap_reached`/`clock_skew`);
  pemantau biaya tidak bisa mati karena flag `running`; `statement_timeout` 60 dtk di pool Postgres
  (`DATABASE_STATEMENT_TIMEOUT_MS`, migrasi tanpa batas).
  Lambat: riwayat WhatsApp untuk balasan AI dibatasi 20 dtk lalu jatuh ke riwayat DB (dulu bisa 2x240 dtk);
  `getCompanyConfig` satu SELECT di jalur biasa (dulu ±6 round trip, ±3x per pesan); migrasi 117 menambah indeks
  `outbound_replies (company_id, chat_id, created_at)` dan `inbound_messages (created_at)`; pack knowledge disimpan
  5 menit (dulu `readFileSync` tiap pesan); penyusul balasan setelah nomor pulih memproses 3 chat sekaligus;
  batas waktu baca link Maps menutup body. Laporan supervisor yang sebagian terkirim tidak diulang utuh tiap jam.

- **Dialog Connect WhatsApp menampilkan fase yang sebenarnya, dengan progress.** Tidak ada lagi "QR is not available"
  atau "QR kedaluwarsa" untuk LOGOUT: tiap fase (memeriksa, menyalakan, QR + hitung mundur, menautkan, sinkron %,
  tersambung, kedaluwarsa, gagal + sebab + langkah, antre) punya teks ID/EN; bar terukur untuk hitung mundur QR,
  sinkron, dan antrean, sisanya indikator tak terukur. Server: 404 `qr_not_ready` membawa fase, status membawa alasan
  putus dan sisa umur QR, batas QR tidak lagi tertahan `destroy()` yang menggantung, event QR dari client lama
  diabaikan, logout dari "Ganti nomor" tidak dilaporkan sebagai dikeluarkan HP, pemulih nomor error menunggu pairing
  yang sedang berjalan. Sinkron yang lambat di host sibuk tampil dengan waktu berjalan dan penjelasan jujur, dan
  watchdog tidak lagi me-restart sinkron yang masih bergerak (batas 5 menit dihitung dari kemajuan terakhir, batas
  total 20 menit); penyusul balasan menunggu Chromium lain selesai sinkron. Detail:
  `docs/AUDIT-STUCK-LAMBAT-2026-12-04.md` bagian Dialog Connect WhatsApp.

- **Balasan keluar dari nomor yang memegang chat, bukan nomor utama (insiden Bull Babe 3 Des 2026 23.40).**
  Pesan masuk lewat whatsapp-web.js tidak pernah menempelkan chat ke nomor penerimanya, jadi kiriman pertama
  (MCP, staf, atau AI) untuk chat di nomor kedua dipilih rotasi dan keluar dari nomor utama; `read_conversation`
  juga membaca nomor utama dan kembali kosong. Kini: pesan masuk menempelkan chat ke nomor penerima (idempoten);
  chat yang belum menempel memakai pemiliknya (nomor pesan masuk terakhir di `inbound_messages`, atau satu-satunya
  nomor yang memuat chat itu di daftar chatnya) untuk kirim dan baca; pemilik yang tidak siap ditolak 503 dengan
  namanya, tidak pindah ke nomor utama. `POST /v1/messages/send` dan alat MCP `send_whatsapp_message` menerima
  `connectionId` opsional (404 bila bukan milik company, 409 bila bertentangan dengan pemilik chat) dan respons
  menyebut `connectionId` pengirim. Nomor baru (`to`) tanpa `connectionId`: rotasi seperti dulu. Tempelan yang
  sudah salah di produksi tidak diubah otomatis.

- **Error yang dulu hilang tanpa jejak kini tercatat dan tidak mematikan alur (audit produksi 3 Des 2026).**
  Log "Inbound message handling failed" kini memuat company, nomor, chat, dan tipe pesan. Balasan AI ditandai
  sebagai kiriman Agnee sebelum dikirim, jadi galat setelah pesan keluar tidak lagi membuatnya terbaca sebagai
  balasan staf dari HP yang memindahkan chat ke mode manusia. Follow-up ke chat yang nomornya terputus ditunda
  30 menit (tanpa memanggil model), tidak lagi dihentikan permanen sebagai `undeliverable`; galat tick penjadwal
  follow-up dicatat. Galat OpenRouter menyertakan status HTTP (halaman HTML 502/524 tidak lagi jadi
  "Unexpected token"). Saldo OpenRouter yang tidak terbaca dicatat, dan 3 kali beruntun dikirim sebagai alert
  "tidak terbaca" (dulu dianggap aman). Tes `nerva-tools` dan `non-customer-inbound` mematikan jeda balasan
  (dulu 5-60 dtk acak per pesan, >2 menit dan flaky).

- **AI tidak lagi membalas Saluran WhatsApp (`@newsletter`), siaran (`@broadcast`), dan Status.** 21 Nov sampai
  2 Des 2026 AI `agnive-hanny` mengirim 328 balasan ke Saluran yang diikuti nomornya (1.414 pesan masuk) dan
  menghabiskan saldo OpenRouter semua company. Pesan dari pengirim itu kini dibuang di pendengar pesan
  (`isNonConversationSender`, `src/whatsapp-manager.js`) sebelum dicatat atau dijawab. Tes:
  `test/whatsapp-non-conversation.test.js`. Audit lengkap: `docs/AUDIT-PRODUKSI-2026-12-03.md`.

- **Pagar "chat duluan": pesan otomatis tidak memulai chat ke nomor yang belum pernah menulis (semua company).**
  Aturan Hanny 3 Des 2026, supaya nomor WhatsApp tidak mudah diblokir. Sambutan lead dari form, notifikasi/sambutan
  member dari WordPress (`/webhook/event`), dan tindak lanjut funnel member ditahan (`reason: 'no_inbound'`) bila
  nomor itu belum pernah mengirim pesan masuk (dicek lewat chat `@c.us` dan `@lid` yang dipetakan ke nomornya).
  Saklar per company di Pengaturan > WhatsApp ("Hanya hubungi nomor yang sudah chat duluan"), bawaan NYALA
  (migrasi 116 `outbound_requires_inbound`); gagal baca riwayat = tahan. Broadcast tidak terpengaruh.
- **Event `chat_started` ke WordPress Bull Babe dikirim begitu pesan masuk pertama tercatat**, tanpa menunggu AI.
  Dulu hanya keluar dari jalur balasan AI, jadi AI mati/ditahan atau saldo habis = pagar WP (bullbabe PR #104)
  menahan semua WA. Penanda `chat_started_sent_at` yang sama dipakai kedua jalur (sekali per chat).
  Tes: `test/outbound-requires-inbound.test.js`.

- **Sesi login WhatsApp tidak lagi dibuang karena server sesak.** Sebelumnya tiap nomor berstatus `error` yang dibuka
  ulang lewat dialog QR langsung dipindahkan ke folder `-stale-`, walau errornya hanya Chromium kehabisan CPU/RAM
  ("Page crashed!", "auth timeout", timeout WS endpoint). 3 Des 2026 sesi XL Bull Babe terbuang 6 kali dan Citilux
  sekali; tiap kali nomor minta scan QR ulang. Kini `quarantineIfCorrupt` mempertahankan profil untuk galat sementara
  (maks 3 percobaan beruntun tanpa `ready`, penghitung direset saat `ready`); galat lain tetap dikarantina seperti
  dulu. Tes: `test/whatsapp-karantina-sesi.test.js`.

- **Dialog QR: "Menunggu giliran" menggantikan pesan error saat nomor lain sedang pairing.** Server tetap menyiapkan
  satu QR sekaligus (RAM), tapi dialog tidak lagi berhenti dengan teks error. Ia menampilkan antrean dengan
  perkiraan waktu (hitung mundur), mencoba lagi otomatis tiap 15 detik, dan langsung menampilkan QR begitu giliran
  lepas; tombol "Coba sekarang" tetap ada. Bila yang memegang giliran adalah nomor lain di akun yang sama, dialog
  menyebut nomor itu dan memberi tombol "Scan <nomor> dulu". Nomor company lain tidak pernah disebut: jawaban 409
  `qr-refresh` hanya memuat `holderConnectionId` untuk company sendiri (`pairingBusyBody`, `pairingSlotHolder` di
  `src/whatsapp-manager.js`), plus `retryAfterSec`.

- **Model `google/gemini-2.5-flash` dihapus OpenRouter (3 Des 2026).** Semua balasan AI company yang rantainya hanya
  model itu (Bull Babe/Rosa, agnive-hanny, Trader's Mastermind, Citilux, AL Gold) gagal "no provider serves this
  model", begitu juga ringkasan chat (502) dan baca foto (`describeImage`) di SEMUA company karena default-nya
  ditulis di kode. Rantai lima company diganti di DB ke `openai/gpt-5.4-mini` + `anthropic/claude-haiku-4.5`
  (seperti ESBEJE) dan `OPENROUTER_MODEL` di `.env` server diganti; di kode default `LlmService`, `describeImage`,
  dan `config.openrouterModel` kini `openai/gpt-5.4-mini`, tingkatan `mid-d` dipetakan ke `openai/gpt-5.4-mini` supaya default tetap tampil sebagai tingkatan, bukan "custom".

- **Inbox: ganti tab nomor tidak lagi menggantung.** `useInbox` menjadwalkan ulang pemuatan daftar memakai closure
  lama (nomor/filter sebelumnya), sehingga ganti tab nomor saat satu muat masih jalan menampilkan daftar nomor
  yang salah; jawaban usang juga bisa menimpa daftar baru. Sekarang jadwal ulang memakai versi terbaru, jawaban
  usang dibuang, dan setelah daftar nomor baru tiba percakapan teratasnya otomatis dibuka (panel pesan tidak
  tertinggal di percakapan nomor lain / "loading" terus).

- **Batas CPU app diturunkan ke 1.0 di `compose.yml` (sementara).** Host produksi (kontainer LXC) turun ke 1 vCPU
  pada 3 Des 2026; `cpus: 1.75` membuat `docker compose up` gagal (`Range of CPUs is from 0.01 to 1.00`) setelah
  app lama dihentikan, sehingga run deploy 47060398499 gagal dan app mati sampai dinaikkan manual. Kembalikan 1.75
  bila host kembali >= 2 vCPU.

- **Batas Chromium pairing WhatsApp (insiden 3 Des 2026).** Membuka dialog QR Bull Babe menyalakan Chromium
  Rosa dan XL sekaligus; tidak ada yang scan, keduanya terus di-restart, host tersumbat (load 255) dan Chromium
  tenant lain crash. Sekarang:
  - `POST /v1/whatsapp/qr-refresh` menjawab 409 bila nomor lain (company mana pun) masih menyiapkan QR; satu
    pairing on-demand sekaligus. Sesi yang di-resume saat boot tidak dihitung.
  - Chromium yang QR-nya tidak di-scan dimatikan setelah 4 menit (`WA_QR_IDLE_MS`), status `disconnected`,
    dialog menampilkan "QR kedaluwarsa" dan berhenti polling sampai tombol ⟳ ditekan.
  - Dialog tidak lagi menulis "WhatsApp sudah terhubung, memulihkan" untuk nomor yang belum pernah tersambung.

- **Saran balasan AI di inbox: ketik `/` di kotak balasan kosong.** Tiga saran muncul di atas kotak
  (Rekomendasi, Singkat, Alternatif); ↑↓ atau 1-3 memilih, Enter memasukkannya ke kotak, Esc menutup. Tidak ada
  yang terkirim otomatis: staf membaca dan menyunting dulu, lalu menekan Kirim. Saran bisa dibuat ulang.
  - `POST /v1/chats/:chatId/reply-suggestions` (semua anggota tim, termasuk agent yang belum mengambil alih chat).
    Saran utama lewat jalur balasan otomatis: playbook, alat baca (harga, stok, katalog, lokasi), kontrak
    keluaran, penjaga harga, penjaga "tidak yakin" (mode dry-run, tidak mencatat skor atau bertanya ke departemen).
    Alat berefek samping (tanya departemen, pesanan, kurir, serah chat, funnel) tidak ikut.
  - Dua saran lain adalah tulisan ulang dari saran utama; yang memuat angka atau link yang tidak ada di saran
    utama dibuang (`src/reply-suggestions.js`), supaya harga tak diperiksa tidak lolos lewat varian.
  - Riwayat dari DB (`fullConversation`), pesan customer beruntun digabung, dan balasan staf yang sudah terkirim
    ikut dibaca. Jatah 300 saran per company per jam. Chat grup ditolak.
  - Ikut diperbaiki: di `composeAutoReply`, riwayat cadangan dari DB (saat riwayat WhatsApp kosong) memanggil `x(dbTurns)`,
    nama yang tidak ada di lingkup itu (ReferenceError yang tertelan catch, jadi riwayat tetap kosong); kini memakai
    `chatRecall.historyFromTurns`.

- **Funnel WhatsApp Bull Babe (plan 1 Des 2026), mati bawaan (migrasi 115).** Sisi Agnee dari funnel
  "Daftar → WA Rosa → akun dari chat → daftar/pindah IB → Connect → deposit → trading → rebate → share":
  - Deteksi teks prefill `saya mau mendaftar akun <Broker>` / `I want to register a <Broker> account`
    (`src/member-wa-funnel.js`): broker dicatat di percakapan (`member_chat_funnel`), bahasa EN = balasan
    full English. Chat tanpa prefill menanyakan broker dulu.
  - Tanya-jawab plan 9.2 sebagai catatan prompt (pertanyaan berikutnya + arahan per jawaban, satu pertanyaan
    per pesan) dan alat `catat_funnel`; jawaban dikirim ke WP sebagai event `qualified`. Event `chat_started`
    (pesan pertama) dan `deposit_reported` ("SUDAH DEPOSIT" atau `sudah_deposit`) ke `POST bb/v1/agnee/event`.
  - Alat `daftar_member` (`src/member-create.js`) → `POST bb/v1/agnee/member-create`: nomor dari JID, email
    dibacakan dan disetujui di pesan baru (ditegakkan kode), saran salah ketik domain, idempotency per
    chat+email, maks 3 submit/hari, email mentah dibuang setelah selesai. Status created/exists/email_taken.
    Penilai persetujuan `isApproval` kini juga mengenali jawaban Inggris ("yes, that's correct").
  - Sambutan step baru dari WP: `first_trade`, `first_rebate`, `share_invite` (urut setelah `connected`) dan
    `idle_14` (berdiri sendiri, sekali), ID + EN, tanpa intro pendaftaran.
  - Tindak lanjut per tahap (`src/member-follow-up.js`): chat tanpa email, belum daftar broker, belum kirim
    nomor akun, connected belum deposit, deposit belum trading, rebate belum share; maks 3 per tahap,
    08.00-20.00 WIB, jeda acak stabil, jarak 20 jam antar pesan, berhenti saat STOP/dipegang manusia;
    templat tetap ID/EN (tanpa model). Terpisah dari `FollowUpScheduler` supaya tenant lain tidak tersentuh.
  - Playbook `bull-babe-capital/umum.md`: alur pesan prefill + tanya-jawab, pesan edukasi tanpa vs lewat
    Bull Babe dengan satu simulasi umum (D9) ID/EN, link `/go/<broker>/`, langkah daftar dan pindah IB,
    status proses per broker (TMGM ditunda), larangan tambahan.
  - Perbaikan yang ditemukan simulasi (`scripts/sim-bullbabe-funnel.js`, transkrip
    `docs/SIMULASI-FUNNEL-WA-BULLBABE.md`): selama funnel aktif, balasan pendek ("iya", "ok") tidak lagi
    masuk jalur balasan-pendek tanpa alat (YA untuk daftar_member/ajukan_connect bisa hilang bila riwayat
    kosong); `ajukan_connect`, `daftar_member`, `catat_funnel` masuk `SIDE_EFFECT_TOOL` sehingga eskalasi
    tidak mengulang giliran yang sudah memanggilnya (berlaku juga untuk ajukan_connect yang sudah ada);
    jawaban "belum" (deposit/posisi) tidak ditanyakan ulang; teks edukasi dan tanggapan broker tak didukung
    dikembalikan `catat_funnel` sekali (`sampaikan_dulu`).
  - Arahan Hanny 1 Des "satu jalur": satu link atau satu pertanyaan per pesan (maks dua pilihan), tiap
    tindak lanjut berakhir dengan satu aksi, "SUDAH TRADING" dikenali sesudah Connected, dan pengingat
    Rosa ditahan 20 jam sesudah pesan yang dipicu WordPress (`member_funnel.last_event_at`).
  - Env (semua kosong = mati): `MEMBER_FUNNEL_WA_ENABLED=1`, `MEMBER_FOLLOWUP_ENABLED=1`,
    `MEMBER_FUNNEL_COMPANY`, `MEMBER_EVENT_URL`, `MEMBER_CREATE_URL` (bawaan diturunkan dari
    `MEMBER_CONNECT_URL`), `MEMBER_FUNNEL_SECRET` (bawaan `MEMBER_CONNECT_SECRET`).

- **Saklar Aktif/Nonaktif per nomor WhatsApp promosi di /superhuman.** Field `active` (boolean) per entri
  `companies.promo_numbers`; data lama tanpa field ini dianggap aktif (tanpa migrasi). Nomor nonaktif tetap
  tersimpan dan terlihat di konsol (pill abu, baris memudar), tapi tidak keluar di
  `GET /v1/public/promo-numbers/:slug`. Bahasa yang semua nomornya nonaktif tidak ditulis di respons, jadi
  situs jatuh ke `default`. Bentuk respons publik tidak berubah (`{numbers:{lang:[digit...]}}`), plugin
  WordPress Bull Babe tidak perlu diubah. `active` selain boolean ditolak 400. Tes di
  `test/promo-numbers.test.js`.

- **Laporan supervisor tidak lagi membakar model saat nomor WhatsApp terputus (migrasi 114).** Sebelumnya
  laporan yang gagal kirim disusun ulang tiap putaran sweeper (10 menit), termasuk ringkasan chat oleh
  model, lalu gagal di langkah kirim. Produksi: laporan Citilux tidak terkirim sejak 20 Nov (WhatsApp utama
  `waiting_for_qr`) dan 15–27 Nov tercatat ±3.600 panggilan `supervisor_report`. Kini nomor dicek dulu tanpa
  efek samping (`outboundNotReadyError`, tidak menempelkan percakapan ke nomor mana pun); bila tidak siap,
  laporan tidak disusun dan dicek lagi putaran berikutnya. Gagal lain dijeda sejam (`retry_after`).
  Penyebab dan sejak kapan dicatat (`last_error`, `last_failed_at`), tampil merah di Pengaturan > Laporan,
  dan dikosongkan saat laporan berhasil terkirim. Peringatan log sekali per penyebab, bukan tiap 10 menit.
  "Kirim sekarang" saat nomor terputus menjawab 409 dengan nama nomornya. Kunci teks `report.lastSent`
  yang hilang dari kamus ditambahkan.

- **Nomor WhatsApp promosi per bahasa, diedit di /superhuman (migrasi 113).** Kolom `companies.promo_numbers`
  (JSONB: bahasa → daftar nomor berurutan prioritas, kunci `default` untuk bahasa lain). Kartu baru
  "Nomor WhatsApp promosi" di detail company: banyak bahasa, banyak nomor, urutan ↑ ↓, validasi format
  internasional (8-15 angka, tanpa 0 di depan), tercatat di jejak audit (`platform.company.updated`).
  Situs membaca lewat `GET /v1/public/promo-numbers/:slug` (publik, hanya angka, cache 60 dtk). Rancangan:
  `docs/RANCANGAN-NOMOR-PROMOSI.md`. Sisi WordPress menyusul di branch bullbabe terpisah.

- **Bull Babe: Rosa mengajukan Connect account dari chat (alat `ajukan_connect`, migrasi 112).** Member
  yang mengirim email login broker dan nomor akun trading di WhatsApp bisa diajukan ke Connect account
  tanpa membuka app. Dua langkah yang ditegakkan di kode: preview (tanpa menulis apa pun, ringkasan
  tersamar) lalu submit hanya setelah member membalas persetujuan jelas di pesan berikutnya. Tanpa
  password/OTP (ditolak), nomor WhatsApp dari chat, idempotency key stabil, batas 10 preview/jam dan
  3 submit/hari, audit di tabel `member_connect_requests` (data mentah dihapus setelah selesai). Mati
  bawaan: aktif hanya bila `MEMBER_CONNECT_ENABLED=1`, `MEMBER_CONNECT_URL`, `MEMBER_CONNECT_SECRET`
  (terpisah dari secret baca) terisi dan `cek_member` aktif. Butuh endpoint `bb/v1/agnee/connect` di
  plugin WordPress Bull Babe (belum deploy); rancangan di `docs/DESAIN-BULL-BABE-TAHAP3-CONNECT.md`.

- **Balasan otomatis WA Business/robot tidak dijawab AI (28 Nov, semua company).** QA Bull Babe
  lewat simulator: "Terima kasih telah menghubungi kami... jam operasional 09.00-17.00" dibalas
  "Siap Kak." dan "Ini adalah pesan otomatis" dibalas perkenalan. Kini `autoReplyReason` di
  `src/non-customer-guard.js` mengenali pola Indonesia/Inggris (pesan otomatis, automated message,
  di luar jam operasional, terima kasih telah menghubungi ... kami, kami akan segera membalas) dan
  `isAutomatedSender` melewatinya tanpa memanggil model; alasannya dicatat di log. Hanya berlaku bila
  pesan tidak berisi "?", kata orang pertama, atau kata tanya/permintaan, jadi "terima kasih sudah
  menghubungi saya, kapan rebate masuk?" tetap dijawab. `/v1/coach/simulate` sejalur
  (`skipped: 'auto_reply'`). Tes: `non-customer-guard`, `non-customer-inbound`, `auto-reply-simulate`.

- **Ongkir: kendaraan Lalamove ditentukan Management (migrasi 100).** Setelan baru di Settings >
  Integrasi > Lalamove: "Kendaraan ditentukan oleh" Management atau AI (bawaan AI, tidak ada
  perubahan untuk company yang ada). Mode Management:
  - `cek_ongkir` tidak lagi memilih kendaraan; ia meminta `tujuan` dan `barang`, lalu **bertanya ke
    departemen Management** (grup WhatsApp/anggota) dengan daftar kendaraan dari API Lalamove
    (`GET /v3/cities`: nama dan muatan maksimum, mis. Motor 20 kg, MPV 200 kg, Van 600 kg, Pick-up
    800 kg, Engkel box 2 ton, Engkel bak 2,5 ton, CDD 5 ton, Fuso 8 ton; kendaraan antar-kota tidak
    ikut). Customer diberi tahu ongkirnya dipastikan dulu, tanpa angka.
  - Jawaban Management ("engkel box", "2 motor", boleh dari grup atau web) dibaca di
    `src/lalamove-vehicles.js` menjadi kode kendaraan dan jumlah (1-10; angka kode pertanyaan
    `#abc123` tidak terbaca sebagai jumlah); ongkir dihitung ke Lalamove dari titik jemput ke tujuan
    dan hasilnya disusun jadi balasan ke customer. Jawaban tak dikenali ("container" tidak ada di
    Lalamove, dua jenis sekaligus) membuka lagi pertanyaan dan membalas grup dengan pilihan yang sah.
  - Kendaraan yang dipilih tersimpan per chat (`department_questions.kind/payload`) dan dipakai
    hitungan berikutnya, termasuk proforma; `barang_berubah` memastikan ulang bila pesanan berubah.
  - Tanpa departemen Management yang bisa dihubungi, alat memakai kendaraan bawaan (tidak menggantung).
    Simulator hanya menampilkan pertanyaan yang akan dikirim. Chat customer tetap hanya mode production.
  - Tes: `lalamove-vehicles.test.js`, `vehicle-management.test.js` (alur nyata dari pesan masuk sampai
    balasan), tambahan di `delivery-quote-routes.test.js`. Playbook ESBEJE disesuaikan.

- **AI belajar dari jawaban departemen (28 Okt).** Jawaban staf Management, Finance, dan departemen
  lain atas pertanyaan AI (`ask_department`), lewat grup WhatsApp atau web, dulu hanya diteruskan ke
  satu customer. Kini, bila saklar "AI belajar dari chat" company menyala, jawaban itu dinilai model
  murah (purpose `knowledge_check`): aturan yang bisa dipakai ulang (kebijakan, harga/promo, jadwal
  kirim, syarat retur, jam) menjadi USULAN `submitted` di Latih AI > Usulan dari Chat; urusan satu
  transaksi (stok saat ini, "transfer sudah masuk", ongkir satu order, janji ke satu customer)
  dibuang. Tidak ada yang masuk playbook tanpa simulasi dan persetujuan supervisor.
  - Keputusan akhir di kode (`src/department-learning.js`), bukan di prompt: `validateCandidate`
    (tanpa nomor/email/rekening/klaim hasil), topik transfer lolos hanya bila rumusannya memuat aturan
    umum, duplikat (sidik, Fakta serupa, usulan serupa yang menunggu digabung, pernah ditolak),
    batas 6 usulan per jam dan 25 menunggu. Pertanyaan kendaraan Lalamove dan `kind <> 'general'`
    tidak pernah dipelajari (tahan kolom `kind` yang belum ada).
  - Kartu tinjauan memuat kasus berurutan: pesan customer, pertanyaan AI ke departemen, siapa menjawab
    + kapan + isi persis, usulan Tanya-Jawab yang bisa disunting, catatan bentrok, simulasi sebelum/
    sesudah. Tautan ke chat customer sumber dan ke chat grup departemen; lencana "Dari Management" dan
    filter per asal.
  - Migrasi `101_knowledge_dari_departemen.sql`: `knowledge_proposals` + origin `department`,
    `department_question_id` (unik), nama departemen, pertanyaan AI, jawaban persis, penjawab, kanal.
  - Tes: `test/department-learning.test.js` (unit), `test/department-learning-routes.test.js`
    (Postgres asli, jawaban grup + web, `/v1/coach/simulate`).

- **Fix: AI tidak lagi mengarang harga (ESBEJE, 28 Okt).** Customer menulis "dinding retak perlu
  diperbaiki", AI membalas MU 100 Base Plester Rp 75.000 dan MU 301 Plasterplus Rp 90.000; harga
  DealPOS sebenarnya Rp 116.400 dan Rp 104.000. Akarnya: prompt hanya memuat barang yang namanya
  cocok dengan pesan customer (ESBEJE punya ±10 ribu item), "dinding retak" tidak cocok dengan
  satu barang pun, jadi tidak ada harga di prompt dan model mengisinya dari ingatan walau playbook
  melarang. Dua lapis:
  - **Alat `cek_harga`** (`src/price-lookup.js`): model mencari harga barang yang disebut
    playbook (mis. "MU 100 Base Plester") di katalog/daftar harga POS sebelum menyebut harga.
    Dengan model asli, balasan pertama kini langsung memuat harga asli.
  - **Penjaga di kode** (`src/price-guard.js`, dipasang di `enforceReplyContract`): setiap angka
    rupiah di balasan harus punya sumber (prompt, hasil alat giliran itu, kata customer). Yang
    tidak ada sumbernya ditulis ulang oleh model sekali, lalu kalimatnya dibuang. Turunan sah:
    kelipatan harga dengan jumlah yang disebut ("12 sak"), dan total = jumlah angka lain di balasan
    (harga + ongkir). Kelipatan tanpa jumlah yang disebut tidak sah: aturan yang lebih longgar
    meloloskan "Rp 48.000" lewat 12 x "Rp 4.000" dari teks promo di prompt dasar.
  - Jalur: balasan otomatis, simulator Coach, simulasi template KS, simulasi usulan knowledge.
  - Tes: `price-guard.test.js`, `price-routes.test.js` (kasus ESBEJE lewat `/v1/coach/simulate`).

- **Uji AI: saran balasan tidak lagi menyalin balasan yang sudah benar.** Penilai dulu selalu
  mengisi "A better reply would be", jadi balasan lulus 5/5 pun mendapat saran yang sama persis
  dan tombol Terima/Biar AI putuskan/Tolak. Kini saran dibuang di kode bila sama dengan balasan
  (abaikan huruf besar/kecil dan tanda baca) atau bila balasan lulus dengan semua nilai 5; prompt
  juga membolehkan saran kosong. Perbaikan kedua: peringatan nilai penilai di simulasi saran
  mencari verdict `fail`, padahal nilainya `pass`/`revise`, jadi tak pernah terhitung. Tes:
  `test/judge-suggestion.test.js`.

- **Jam buka per hari di Pengaturan > Lokasi (migrasi 099).** Tiap hari: buka (satu atau dua
  rentang jam, mis. 08.00–12.00 dan 13.00–17.00), buka 24 jam, atau tutup; ada pintasan "Buka
  24 jam setiap hari" dan "Salin Senin ke semua hari", plus catatan bebas (libur, istirahat).
  Server membuat teks rapi ("Senin–Jumat 08.00–17.00; Sabtu 24 jam; Minggu tutup. <catatan>")
  dan menyimpannya di `opening_hours`, jadi AI, tombol bagikan lokasi, dan alat toko terdekat
  ikut tanpa diubah. Lokasi lama yang hanya berisi teks tetap terbaca; teksnya jadi catatan.
  - **AI mendapat status "sekarang buka/tutup, buka lagi …"** yang dihitung di kode dari jadwal
    dan zona waktu company (rentang lewat tengah malam ikut hari sebelumnya), bukan ditebak dari teks.
  - API: `openingSchedule` ({ days: { mon..sun: { state: open|closed|24h, ranges } } } atau null)
    dan `openingNote`; `openingHours` teks lama tetap diterima sebagai catatan tanpa jadwal.
  - Tes: `opening-hours.test.js`, tambahan di `locations-routes`, `store-locations` (termasuk
    chat "sekarang buka?" lewat `/v1/coach/simulate`).

- **Tindak lanjut per tahap funnel closing** (`src/follow-up-stage.js`). Tahap dibaca dari data
  tersimpan: (a) tanya barang/harga lalu diam, (b) rincian + grand total terkirim belum dijawab,
  (c) proforma `open`, (d) menunggu pembayaran (invoice DealPOS, atau rekening/link bayar terkirim
  sesudah rincian), (e) pertanyaan ke departemen/pihak ketiga belum dijawab = ditahan, customer
  tidak ditagih. Jadwal per tahap dari pesan terakhir kita: (a) 6 jam + hari ke-3; (b)-(d) 3 jam,
  besok, lusa. Penundaan customer mengikuti katanya ("nanti/besok" 24 jam, "lusa" 48, "minggu
  depan" ±7 hari, "bulan depan" ±30 hari; berlaku juga untuk kirim manual); yang melewati 3 hari
  jadi SATU pengingat di waktu itu tanpa mengutip angka rincian lama, "tahun depan" menghentikan
  rangkaian (`deferred`). Prompt diberi waktu relatif dari data (zona company); teks yang
  memperkenalkan diri lagi atau menyebut waktu yang tidak cocok ("minggu lalu" untuk rincian 5 jam
  lalu) ditulis ulang. Berhenti sendiri saat
  bukti transfer masuk / customer bilang sudah transfer / kirim foto sesudah tagihan
  (`payment_sent`), customer menolak (`declined`), atau chat dipegang agent. Isi pesan menyebut
  barang, jumlah, grand total, dan nomor dokumen persis dari data; teks model yang memuat angka
  atau nomor dokumen di luar data, atau hampir sama dengan follow-up sebelumnya, ditulis ulang
  sekali lalu dibuang. Plafon bawaan company baru 1,1,1 (sebelumnya 5,3,2; baris yang sudah ada
  tidak diubah). Saklar per tahap di Pengaturan > AI dan Latih AI. Chat yang belum jatuh tempo
  ditunda (`snoozed_until`) supaya tidak mengisi tiap tick. Migrasi 098.

- **Uji AI: aksi atas "balasan yang lebih baik".** Di bawah saran penilai ada tiga tombol: Terima
  perbaikan, Biar AI putuskan, Tolak. Saran disaring jadi satu Fakta (pertanyaan + jawaban, bisa
  disunting), disimulasikan sebelum/sesudah, baru Terapkan ke playbook (sumber `simulation`).
  "Biar AI putuskan" boleh membuang saran yang cuma soal gaya dan menjelaskan alasannya; saran
  dengan "Rp ..." kosong, data pribadi, atau klaim hasil ditolak di kode. Terapkan butuh simulasi
  segar (30 menit, di memori) untuk isi yang sama dan tidak terblokir aturan gaya. Rute
  `/v1/coach/suggestion/{draft,simulate,apply}` (supervisor), tanpa migrasi, tidak butuh saklar
  "AI belajar dari chat". Tombol juga ada di Tinjau chat asli bila pesan customer terekam.
  Tes: `test/coach-suggestion.test.js`, `test/coach-suggestion-routes.test.js`.

- **Ribbon yang mengikuti tag DealPOS.** Di Kelola ribbon, tiap ribbon manual punya isian "Ikuti
  tag DealPOS" (saran dari tag yang pernah terlihat). Item yang memuat tag itu di DealPOS otomatis
  mendapat ribbon; melepas isian menghapus pasangan otomatisnya, pasangan manual bertahan. Tag
  ada di `/Product/Detail` (satu permintaan per produk), jadi ditarik di latar HANYA selama ada
  ribbon yang memakainya: yang terlaris lebih dulu, ribbon dipasang tiap batch, sisa antrean
  tampil di dialog. Migrasi 079 (`catalog_tags.pos_tag`, `catalog_items.pos_product_id`).
- **Audit setelan -> balasan AI lewat /v1/coach/simulate** (`test/coach-simulate-settings.test.js`):
  pembayaran (link/rekening/keduanya/tidak ada), identitas AI, playbook, saklar katalog, lokasi
  (gudang tak bocor), dan saklar ongkir.

- **Katalog: tampilan tabel, saringan, urutan, dan satuan dari UOM DealPOS.**
  - Tombol Kartu/Tabel (pilihan diingat di peramban). Tabel: kolom Nama, Kategori, Merek, Harga
    (setelah diskon, harga coret, persen), Satuan, Ribbon, Terjual, Sumber; kepala kolom bisa
    diklik untuk mengurutkan; klik ribbon di baris menyaring ke ribbon itu.
  - Urutan: nama, harga (setelah diskon), terlaris, diskon terbesar, kategori, terakhir berubah.
    Saringan: jenis (produk/jasa), kategori (dengan jumlah), ada/tanpa harga, status (tampil ke
    AI/tersembunyi/hilang dari POS), sumber, plus tombol "Hapus filter". Cari kini juga
    mencocokkan merek. Chip ribbon berwarna dan berjumlah, satu klik menyaring.
  - **Satuan dari UOM:** `/Variant/Detail` DealPOS memberi `UOMName` dan merek; ditarik satu
    permintaan per varian di latar belakang (resumable, yang berribbon dan terlaris lebih dulu,
    ±13 jam untuk 10.900 varian di ESBEJE). Satuan yang sudah diisi tim tidak ditimpa;
    varian tanpa UOM ditandai selesai. Halaman menampilkan sisa antrean.
  - **Jasa disesuaikan:** tanpa angka terjual, satuan manual (placeholder "jam, sesi, paket"),
    harga kosong menampilkan catatan harga ("mulai dari ...").

- **Pesan kurir Lalamove dari chat (🚚 di kotak balasan).** Agen yang memegang chat menempel
  link Google Maps atau koordinat customer, memilih titik jemput dan kendaraan, melihat ongkir,
  mengisi nama dan HP penerima, lalu memesan lewat layar konfirmasi (production: "order
  sungguhan, memotong saldo"; sandbox: order uji). Pengirim = penanggung jawab lokasi jemput
  (wajib terisi). Titik antar harus pasti (nama daerah ditolak), satu harga hanya jadi satu order,
  harga kedaluwarsa 5 menit. Daftar order menyegarkan status dari Lalamove, bisa dibatalkan, dan
  link pelacakan disisipkan ke kotak balasan. Audit `delivery.order_placed` dan
  `delivery.order_canceled` (tanpa nomor customer). Tanpa webhook: status disegarkan saat
  daftar dibuka. Migrasi 078.
- **Outlet DealPOS dihubungkan ke Lokasi.** `/Outlet` DealPOS hanya berisi ID, nama, dan kode
  (tanpa alamat), jadi Lokasi tetap sumber alamat; di form Lokasi ada pilihan "Outlet DealPOS"
  bila DealPOS tersambung. Belum dipakai untuk stok atau harga per toko: API DealPOS yang
  dicoba tidak punya endpoint stok. Migrasi 077.
- **Merek dan tag bawaan DealPOS** (`/Product/Detail`) ditarik untuk item Best Seller dan
  Promo saja (paling banyak 80 permintaan per sinkron), merek tampil di katalog untuk AI.
  Tag di ESBEJE berjenis stok ("Normal", "Consignment"), jadi tag disimpan tapi tidak jadi ribbon.
- **Tarikan harga ganda dipensiunkan:** selama katalog dipakai AI, `/Variant` tidak ditarik lagi
  (puluhan permintaan di batas 48/181 dtk); sinkron katalog `/Product` menggantikannya. Daftar
  harga lama tetap ditarik bila katalog dimatikan untuk AI.
- **Harga DealPOS terverifikasi ke respons asli (ESBEJE, 27 Okt):** `UnitPrice` adalah harga
  jual (harga beli ada di `UnitCost`); `SellingPrice` tidak ada di respons. Komentar yang
  menyebut UnitPrice bisa harga beli diperbaiki.

- **Inbox: tombol 📍 di kotak balasan menyisipkan lokasi toko atau produk katalog.** Teks
  (nama, alamat, jam buka, link peta; atau nama, harga setelah diskon, catatan harga)
  disisipkan ke kotak balasan, bukan langsung dikirim: agen membaca dan menekan Kirim sendiri.
  Hanya lokasi "Customer boleh datang langsung"; nomor penanggung jawab tidak ikut.
- **Alat MCP `search_catalog` dan `list_locations`** (hanya baca; rute `GET /v1/catalog/items`
  dan `GET /v1/locations` masuk daftar rute kunci layanan).
- **/privasi menyebut DealPOS dan Lalamove** di tabel pihak ketiga, lengkap dengan data yang dikirim.

- **AI membaca Pengaturan > Lokasi.** Alamat, jam buka, link peta, dan catatan toko masuk
  prompt (bagian "LOKASI TOKO"), jadi customer yang tanya "alamatnya di mana / buka jam
  berapa" dijawab dari data, bukan "saya pastikan dulu". Hanya lokasi "Customer boleh datang
  langsung" yang ikut; gudang, nama, dan nomor penanggung jawab (data pengirim kurir) tidak
  pernah sampai ke AI. Jam buka kosong dilarang ditebak. Dengan dua toko atau lebih ada alat
  `cari_toko_terdekat` (lokasi customer dari pin, link Google Maps, atau nama daerah; jarak
  garis lurus). `cek_ongkir` punya parameter `dari_toko` supaya ongkir dihitung dari toko
  terdekat, bukan hanya titik jemput bawaan. Tes: `test/store-locations.test.js` (termasuk
  customer lewat `/v1/coach/simulate`).

- **Katalog produk & jasa + ribbon (menu baru "Katalog", /katalog).** Bisa berdiri sendiri
  (item diisi tangan: produk atau jasa, harga boleh kosong + catatan harga seperti "mulai dari")
  atau tersambung ke POS, sekarang DealPOS: `/Product` ditarik per varian (nama, kode,
  kategori, harga, diskon, gambar, tanggal rilis) setelah tarikan harga tiap 6 jam dan lewat
  tombol "Sinkron sekarang". Field milik POS terkunci di Agnee; deskripsi untuk AI, satuan,
  catatan harga, ribbon manual, dan tampil/sembunyi milik Agnee dan tidak ditimpa sinkron.
  Item yang hilang dari POS ditandai, tidak dihapus. Migrasi 076.
  - **Ribbon**: bawaan Unggulan (manual), Best Seller, Promo, Baru, plus ribbon buatan sendiri
    dengan warna dan catatan untuk AI. Dari DealPOS otomatis: Best Seller = N terlaris dalam
    D hari (`/Report/ProductSold` per varian, butuh hak Report VIEW; kalau ditolak, katalog tetap
    masuk dan Best Seller dibiarkan), Promo = diskon > 0, Baru = rilis dalam N hari. Ribbon bisa
    juga dipasang manual ke item POS dan bertahan saat sinkron.
  - **AI membaca katalog** (saklar "Dipakai AI saat membalas", nyala bawaan): katalog ≤ 40 item
    dikirim utuh; lebih besar, hanya item ber-ribbon "diutamakan" + yang cocok dengan pesan.
    Harga diskon dihitung, jasa tanpa harga disebut apa adanya. Kalau katalog sudah memuat item
    DealPOS, daftar harga DealPOS lama tidak ikut lagi (isinya sama). Item POS hanya dibaca
    selama koneksi DealPOS menyala.
  - Semua anggota tim boleh melihat; mengubah hanya supervisor (server menegakkan).
  - CSP `img-src` kini mengizinkan `https:` supaya gambar produk dari CDN POS tampil.
- **AI belajar dari chat (migrasi 090, mati secara bawaan per company).** Balasan CS di inbox
  yang memuat informasi baru ditawarkan sebagai usulan knowledge; tidak ada yang masuk playbook
  tanpa persetujuan supervisor dan simulasi.
  - **Deteksi menumpang di ringkasan chat** (`summary`), bukan panggilan AI baru: transkrip kini
    memakai label `Tim (AI)` / `Tim (CS)` / `Broadcast` (dari `outbound_replies`; yang diketik di
    HP dianggap CS) dan prompt ringkasan meminta kolom `knowledge`. Hanya baris `Tim (CS)` yang
    boleh jadi sumber, supaya karangan AI tidak kembali jadi "pengetahuan". Saklar mati: prompt dan
    label ringkasan sama persis seperti sebelumnya.
  - **Saringan di kode** (`src/knowledge-proposals.js`): panjang, data pribadi (telepon, email,
    deret angka 10+), klaim hasil/risiko (`findClaimViolations`), bukan informasi, sudah ada di
    Fakta, sidik pertanyaan yang pernah ditolak/ditutup/diajukan, dan jeda 10 menit setelah "Bukan".
    Satu chip per chat (indeks unik parsial).
  - **Alur**: chip di bawah bubble CS ("Ajarkan ke AI" / "Bukan") atau tombol manual "Jadikan
    knowledge" di bubble → dialog sunting → cek bentrok (Fakta serupa lalu model; duplikat ditutup
    sendiri) → lonceng ke semua supervisor/admin/owner dan satu WhatsApp gabungan per 2 menit
    ke nomor mereka → tab baru **Latih AI > Usulan dari Chat**: simulasi sebelum vs sesudah
    (usulan ditempel sementara ke akhir playbook lewat `extraPlaybook`, tidak disimpan), Terapkan
    hanya setelah ada simulasi (ditegakkan di `applyKnowledgeProposal`, satu transaksi), Tolak
    dengan alasan. Menyunting usulan menghapus simulasinya. Pengusul dikabari keputusan di lonceng.
  - Diterapkan sebagai Fakta dengan asal baru `chat` (CHECK `playbook_facts.source` diperluas).
    Jejak audit: `knowledge.applied`, `knowledge.rejected`, `knowledge.learning_toggled`
    (metadata hanya id, tanpa isi).
  - API: `GET/PUT /v1/knowledge/settings`, `GET /v1/chats/:chatId/knowledge-suggestions`,
    `POST/PATCH /v1/knowledge-proposals`, `/:id/submit|dismiss|simulate|apply|reject`,
    `GET /v1/knowledge-proposals[/:id]` (agent hanya melihat usulannya sendiri). Event SSE `knowledge`.
  - Tes: `knowledge-proposals.test.js` (logika), `knowledge-proposals-db.test.js` dan
    `knowledge-proposals-routes.test.js` (Postgres asli; di-skip tanpa `DATABASE_URL`).

- **Laporan supervisor: tiap chat follow-up kini berisi ringkasan, alur chat, chat terakhir,
  dan usulan Agnee.** Blok per chat: "Ringkasan", "Alur chat" (maksimal 4 giliran terakhir,
  mis. "1. Customer: … / 2. CS: …", ditulis model; tanpa model dari pesan apa adanya),
  "👉 *Chat terakhir dari Customer* — belum dibalas 6 hari: "…"" atau "dari CS/AI (2 jam lalu)
  — menunggu balasan customer", "Status: tahap · dipegang siapa", dan "💡 *Usulan Agnee:* …".
  Pembicara dibedakan Customer / CS (agent atau dari HP) / AI. Isi percakapan diambil sampai
  10 pesan terakhir, tidak lagi terpotong di awal periode 7 hari.

- **Laporan supervisor: blok "perlu perhatian" di paling atas.** Tepat di bawah judul dan
  waktu, sebelum angka: "⚠️ AI membalas customer: *MATI*" bila AI company dimatikan (tidak
  diulang di "Saat ini"), lalu "🔴 *SEGERA DIBALAS (N)*" berisi tiap customer yang menunggu
  balasan kita (nama, lama menunggu, isi singkat; maksimal 10 baris). Di daftar follow-up, chat
  itu ditaruh paling depan dan diberi 🔴. Penanda baru `{attention}` di template bawaan;
  template buatan sendiri tanpa penanda itu tetap mendapat baris AI mati di "Saat ini".

- **Fix: laporan supervisor jujur soal siapa yang membalas (temuan laporan Citilux 21–23 Okt).**
  - **Balasan yang diketik tim langsung di HP/WhatsApp Web kini tercatat** (tabel baru
    `phone_replies`, migrasi 069). Sebelumnya hanya kiriman lewat Agnee yang tercatat, jadi
    customer yang sudah dibalas dari HP tetap "menunggu balasan 5 hari" dan "Dibalas tim" selalu 0.
    Hanya chat customer yang dicatat (customer pernah mengirim pesan ke company itu); kiriman
    Agnee sendiri dikenali dari id pesan atau chat + isi yang sama, dan tidak ikut. Tabel
    terpisah supaya review mode, daftar chat, dan riwayat tidak berubah.
  - **Chat yang tampak menunggu dicek langsung ke WhatsApp saat laporan dibuat**: kalau pesan
    terakhir ternyata dari kita, chat itu tidak masuk daftar follow-up (kecuali lead panas). Ini
    juga menutup balasan HP sebelum migrasi 069.
  - **Pesan sistem WhatsApp tidak dihitung sebagai pesan customer** (`notification_template`,
    `e2e_notification`, dsb.). Di Citilux 30 hari: 174 pesan / 65 customer ternyata 46 / 13;
    102 notifikasi dari 51 chat muncul saat nomor pertama kali disambungkan.
  - **AI company yang dimatikan disebut di "Saat ini"**, chat ditulis "Dipegang Tim", bukan
    "Dipegang AI · Tim (AI belum membalas)". Ringkasan isi dan langkah berikutnya tetap ditulis
    AI (saklar "AI membalas customer" tidak mematikan AI laporan; paket berhenti/credit habis tetap).
  - **Spam, penawaran jasa ke kita, salah sambung, dan ucapan penutup** ("oke", "siap ka")
    tidak ditampilkan, hanya dihitung di catatan akhir. Lead panas tetap tampil.
  - **Periode pembanding yang kosong tidak dibandingkan**: "30 hari — belum ada data periode
    sebelumnya" tanpa "(+174)" di semua baris. Periode tanpa chat cukup satu baris.

- **Laporan supervisor: hanya chat yang perlu di-follow up, dan daftarnya dipecah jadi pesan
  tersendiri bila panjang.** Bagian "Chat yang perlu di-follow up (N)" kini hanya memuat chat
  yang butuh tindakan: customer menunggu balasan manusia (dipegang agent, atau dipegang AI
  tetapi sudah lebih dari 2 jam tak membalas), lead panas/closing, atau prioritas tinggi. Chat
  yang sudah dibalas dan masih dingin/hangat, yang selesai/batal, dan grup tidak ikut.
  - Sampai 25 chat. Kalau tidak muat di satu pesan WhatsApp (3.800 karakter), pesan pertama berisi
    angka lengkap, lalu daftar chat menyusul sebagai pesan kedua (dan ketiga, keempat), penomoran
    lanjut; maksimal 3 pesan daftar, sisanya ditulis "Dan N chat lain…". Pesan dikirim berurutan.
  - Ringkasan isi ditulis model per batch 8 chat (jawaban 25 chat sekaligus mudah terpotong
    jadi JSON rusak); satu batch gagal tidak mengosongkan batch lain.
  - Catatan: bila pesan kedua gagal terkirim setelah pesan pertama, putaran ulang mengirim ulang
    semuanya.
- **Laporan supervisor memuat semua periode sekaligus, dengan pembandingnya.** Tidak ada lagi
  pilihan periode di "Kirim sekarang": laporan (manual maupun terjadwal) selalu berisi
  **hari ini (sampai saat dikirim)**, **kemarin**, **7 hari** dan **30 hari**, tiap angka
  dengan selisih terhadap periode sebelumnya, mis. "Pesan masuk: 157 (+20)". Pembanding hari
  ini = kemarin sampai jam yang sama; kemarin = sehari sebelumnya; 7/30 hari = 7/30 hari
  sebelumnya. Ada blok "Saat ini" (chat menunggu balasan kita). Jadwal hanya menentukan
  KAPAN dikirim. Chat penting dan topik terbanyak memakai 7 hari terakhir.
  - Template bawaan: `{overview}` menggantikan `{stats}`; judulnya "Laporan Chat" dan
    `{period}` kini waktu laporan dibuat. `{inbound}`, `{stats}`, dst. = angka 7 hari.
  - Pratinjau template memakai angka contoh untuk semua periode.
- **Fix: laporan supervisor tidak membaca pesan WhatsApp Web.** WhatsApp Web menyimpan
  pesan teks bertipe `chat` (Cloud API: `text`), dan dua query laporan hanya menerima
  `text`. Akibatnya untuk company WhatsApp Web bagian "Chat yang perlu diperhatikan"
  selalu "Belum ada ringkasan" dan "Yang paling banyak dibahas" tidak pernah muncul.
  Id `@lid` tanpa nomor terpetakan kini ditulis "Customer WhatsApp (nomor tersembunyi)",
  bukan "+148…" yang bukan nomor telepon.
- **Laporan supervisor memuat detail chat dan bisa dikirim untuk hari ini/kemarin/7/30 hari.**
  Template bawaan kini diakhiri bagian "Chat yang perlu di-follow up". Tiap chat: **isi** (ringkasan
  apa yang customer minta dan hal pentingnya), **status** (tahap pipeline, siapa yang
  ditunggu dan sudah berapa lama, siapa yang memegang) dan **tindakan oleh siapa**.
  - Urutan: closing/panas, customer menunggu balasan, prioritas tinggi, ditangani
    manusia. Chat selesai/batal dan grup tidak ikut. Ada juga angka "Menunggu balasan kita".
  - Status dan penanggung jawab dihitung dari data (`src/report-chats.js`): AI yang
    memegang chat tapi >2 jam tak membalas menjadi "Tim (AI belum membalas)", lead
    panas yang dipegang AI menjadi "Tim (lead panas)". Model hanya menulis ringkasan isi
    dan satu langkah berikutnya, untuk semua chat dalam SATU panggilan; bila AI mati atau
    gagal dipakai ringkasan lama / pesan terakhir customer dan tindakan bawaan.
  - Penanda template baru: `{chat_details}` dan `{waiting}`; template yang tidak memuat
    `{chat_details}` tidak mengambil data chat dan tidak memanggil model.
  - Tes: `report-chats.test.js`, `supervisor-report*.test.js` (termasuk query di Postgres asli).
- **Isi pesan laporan supervisor bisa diganti (template dengan penanda).** Satu template
  per perusahaan di Pengaturan > Tim > Laporan hasil chat > "Isi pesan laporan":
  penanda `{name}`, `{company}`, `{frequency}`, `{period}`, `{inbound}`, `{chats}`,
  `{new_chats}`, `{ai_replies}`, `{human_replies}`, `{handoffs}`, `{hot_leads}`,
  `{stats}` (semua angka sebagai daftar), `{topics}` (judul + topik, kosong bila tak
  ada). Klik penanda untuk menyelipkan, Pratinjau dengan angka contoh, Kembalikan
  bawaan. Bawaan menghasilkan laporan yang sama seperti sebelumnya.
  - Migrasi 056 `companies.report_template` (NULL = bawaan). Server menolak penanda
    tak dikenal dan template > 1.500 karakter; menyimpan teks yang sama dengan
    bawaan berarti kembali ke bawaan. Nilai penanda dinetralkan dari tanda format
    WhatsApp dan tidak diganti dua kali.
  - API: `GET/PUT /v1/reports/template`, `POST /v1/reports/template/preview`;
    audit `report.template_changed`. Laporan contoh kini berlabel di baris pertama.
- **Laporan contoh supervisor memakai 7 hari terakhir dan berlabel CONTOH.** Sebelumnya
  contoh memakai periode jadwal (mis. kemarin), sehingga di hari sepi isinya hanya
  "Tidak ada percakapan". Laporan terjadwal tidak berubah.
- **Satu akun Agnee bisa menjadi anggota beberapa company.** Di Pengaturan > Tim,
  "Tambah anggota" cukup diisi email: kalau akunnya sudah terdaftar di Agnee, ia
  langsung masuk ke company ini dan akunnya (password, nama) tidak disentuh.
  Email yang belum terdaftar ditolak ("minta orangnya mendaftar dulu"); membuat
  akun baru tetap bisa dengan mengisi nama dan password. Menimpa password akun
  yang sudah ada tetap mustahil (celah ambil alih akun 3 Okt tetap tertutup).
  - Migrasi 055 (`users.last_company_id`): login membuka company yang terakhir
    dipakai, bukan selalu yang tertua. Tabel undangan dari 055 tidak dipakai.
  - Pagar: staf platform tidak bisa ditambahkan, plafon anggota dicek di dalam
    transaksi (baris company dikunci), yang sudah anggota aktif ditolak, yang
    pernah dinonaktifkan diaktifkan lagi dengan peran baru. Audit
    `team.member_added` memuat `existingAccount: true`.
  - Pemilih company di sidebar/rail dan di kartu Akun (muncul bila lebih dari satu
    company; ganti = muat ulang). API: `GET /v1/auth/companies`,
    `POST /v1/auth/switch-company` (keanggotaan dicek ulang di DB; cookie baru
    mempertahankan masa berlaku lama).
  - Tes: `company-members-*.test.js`. Catatan: sesi MCP/OAuth mengikuti company
    terakhir dipakai saat login.
- **Isi pesan laporan supervisor bisa diganti (template dengan penanda).** Satu template
  per perusahaan di Pengaturan > Tim > Laporan hasil chat > "Isi pesan laporan":
  penanda `{name}`, `{company}`, `{frequency}`, `{period}`, `{inbound}`, `{chats}`,
  `{new_chats}`, `{ai_replies}`, `{human_replies}`, `{handoffs}`, `{hot_leads}`,
  `{stats}` (semua angka sebagai daftar), `{topics}` (judul + topik, kosong bila tak
  ada). Klik penanda untuk menyelipkan, Pratinjau dengan angka contoh, Kembalikan
  bawaan. Bawaan menghasilkan laporan yang sama seperti sebelumnya.
  - Migrasi 056 `companies.report_template` (NULL = bawaan). Server menolak penanda
    tak dikenal dan template > 1.500 karakter; menyimpan teks yang sama dengan
    bawaan berarti kembali ke bawaan. Nilai penanda dinetralkan dari tanda format
    WhatsApp dan tidak diganti dua kali.
  - API: `GET/PUT /v1/reports/template`, `POST /v1/reports/template/preview`;
    audit `report.template_changed`. Laporan contoh kini berlabel di baris pertama.
- **Laporan contoh supervisor memakai 7 hari terakhir dan berlabel CONTOH.** Sebelumnya
  contoh memakai periode jadwal (mis. kemarin), sehingga di hari sepi isinya hanya
  "Tidak ada percakapan". Laporan terjadwal tidak berubah.
- **Satu email bisa ada di beberapa company (undangan + pilih company).** Menambah
  anggota dengan email yang sudah punya akun di company lain tidak lagi ditolak
  dan tidak pernah menyentuh password-nya (celah ambil alih akun 3 Okt tetap
  tertutup): jadi **undangan**. Password dikosongkan atau diabaikan; pemilik
  email melihat undangannya setelah login dan menerimanya sendiri (tanpa email,
  SMTP belum diisi). Menerima memindahkan sesi ke company itu.
  - Migrasi 055: peran `supervisor` di CHECK undangan, `declined_at`, indeks
    undangan menurut email, `users.last_company_id` (login membuka company yang
    terakhir dipakai, bukan selalu yang tertua).
  - Pagar: undangan hanya untuk akun yang sudah ada (`NO_ACCOUNT` bila belum),
    staf platform tidak bisa diundang, plafon anggota dicek saat mengundang dan
    saat menerima (baris company dikunci), maks 20 undangan menunggu per company
    dan 5 per email lintas company, berlaku 14 hari, hanya pemilik email yang bisa
    menerima/menolak, keanggotaan aktif tidak dinaikkan/diturunkan undangan.
  - API: `GET/DELETE /v1/team/invitations`, `GET /v1/auth/invitations`,
    `POST /v1/auth/invitations/:id/accept|decline`, `GET /v1/auth/companies`,
    `POST /v1/auth/switch-company` (keanggotaan dicek ulang di DB; cookie baru
    mempertahankan masa berlaku lama).
  - UI: daftar "Undangan menunggu jawaban" + Batalkan di Pengaturan > Tim,
    kartu undangan Terima/Tolak setelah login, pemilih company di sidebar/rail
    dan di kartu Akun (muncul bila lebih dari satu company; ganti = muat ulang).
  - Jejak audit: `team.invitation_sent|accepted|declined|revoked` (diterima/ditolak
    dicatat di company pengundang). Tes: `company-invitations-*.test.js`.
  - Catatan: sesi MCP/OAuth mengikuti company terakhir dipakai saat login.

- **Broadcast bisa ke seluruh isi Lead List.** Penerima tidak lagi dibatasi pada
  yang pernah chat: kontak yang hanya pernah kita kirimi, terlihat di ponsel,
  atau pembeli Mayar yang belum chat ikut tampil (`origin`), tidak tercentang
  bawaan, dan dibuang server kecuali pemilik mengakui risikonya. Penerima
  Mayar-saja memakai chatId `<nomor>@c.us`. Penyusun broadcast punya panel
  "Impor dari Lead List" dengan saringan Lead List; Lead List juga punya tombol
  "Broadcast ke yang tampil". Daftar dibawa lewat sessionStorage, bukan URL.
  Batas 1.000 penerima per broadcast dicabut (plafon 300/hari dan jam kirim
  tetap). Memulai impor chat WhatsApp kini tercatat di jejak audit.
- **Laporan hasil chat berkala ke supervisor.** Tiap supervisor (owner/admin/
  supervisor) diatur sendiri: sehari sekali, seminggu sekali, sebulan sekali,
  atau tidak dikirim, dan ke nomor WhatsApp mana. Dikirim dari nomor WhatsApp
  company pukul 08.00 zona waktunya (harian = kemarin, mingguan = tiap Senin
  untuk 7 hari terakhir, bulanan = tiap tanggal 1 untuk bulan lalu). Isinya:
  pesan masuk, customer aktif/baru, balasan AI dan tim, diambil alih tim, lead
  panas/closing, dan 3-5 topik terbanyak (ringkasan AI; dilewati kalau AI mati).
  - Migrasi 054 `supervisor_report_settings`. Tanpa baris = tidak dikirimi.
  - UI: Pengaturan > Tim > "Laporan hasil chat" (supervisor saja), dengan
    tombol "Kirim contoh sekarang". API: `GET /v1/reports/supervisors`,
    `PUT /v1/reports/supervisors/:userId`, `POST .../:userId/test`.
  - Server mati saat 08.00 tidak menghilangkan laporan (dikirim begitu hidup);
    jadwal sebelum laporan dinyalakan tidak dikejar. Gagal kirim dicoba lagi tiap 10 menit.
  - Tes: `supervisor-report*.test.js` (jadwal/zona waktu, rute, SQL di Postgres asli).

- **Verifikasi lead oleh robot Anduman: `POST /webhook/lead-verify`.** Menutup
  alur lead website: setelah lead mendaftar di broker, hasil bacaan portal IB
  (email/nomor account) dicocokkan dengan lead, ditandai terverifikasi, pipeline
  pindah ke `closing`, dan satu WhatsApp konfirmasi dikirim. Pintu tertutup (404)
  sampai `LEAD_VERIFY_SECRET` diisi.
  - Tabel baru `website_leads` (migrasi 053): profil lead per submission, diisi
    `/webhook/lead`. Status `new` -> `verified`, `confirmation_sent_at` mencegah
    konfirmasi ganda; klaim verifikasi atomik (hanya satu pemanggil yang menang).
  - Pencocokan per broker (alias `Blueberry Markets` = `blueberry`), maksimal 500
    baris per permintaan, 200 konfirmasi per jam. Respons hanya angka.
  - `scripts/lead-verify-push.mjs` mengirim hasil `playbook_runner` Anduman.
  - Tes: `test/lead-verify.test.js` (10) dan `test/website-leads-db.test.js` (5,
    Postgres sungguhan). Seluruh suite dengan database: 563 tes lolos.

- **Webhook lead dari website: `POST /webhook/lead`.** Form landing page (Fluent
  Forms di WordPress) mengirim lead baru ke sini. Agnee mencatat lead di pipeline
  (pipeline `warm`; lead yang sudah ada tidak diturunkan) dan mengirim satu pesan sambutan WhatsApp ke nomor yang diisi
  orangnya, lewat nomor company penerima. Pintu tertutup (404) sampai
  `LEAD_WEBHOOK_SECRET` dan `LEAD_WEBHOOK_COMPANY` diisi.
  - Tanda tangan HMAC-SHA256 atas `${timestamp}.${body}` di `x-agnive-signature`,
    `x-agnive-timestamp` ditolak bila selisih lebih dari 5 menit. `API_KEY`
    layanan tidak berlaku di rute ini.
  - Aman terhadap kiriman ulang: submission yang sama tidak mengirim dua kali,
    nomor yang sama disapa paling banyak sekali per 24 jam, nomor yang berhenti
    dari broadcast tidak disapa, dan maksimal 60 sambutan per jam.
  - Lead tetap tercatat walau WhatsApp belum tersambung atau di luar jendela 24
    jam Cloud API; hasilnya `welcomed:false, reason:'send_failed'` dengan status
    200 supaya pengirim tidak mengulang terus.
  - Pesan sambutan tidak menyebut angka rebate; isinya menyesuaikan sudah/belum
    punya account dan bahasa (`id`/`en`). Tes: `test/lead-webhook.test.js`.

- **Seluruh Latih AI bisa diubah lewat satu chat (9 Okt, `6b2fc68`).** Tombol
  "Train by chat" di pojok halaman Latih AI (semua tab) membuka asisten yang
  membaca dan mengusulkan perubahan untuk playbook (8 dokumen), fakta
  terkonfirmasi, skenario latihan, brief perusahaan, dan template KS (pasang,
  isi, simulasi, aktifkan/matikan). Asisten **hanya mengusulkan**: tiap usulan
  jadi kartu dan baru berlaku setelah Terapkan, yang memanggil rute simpan biasa
  (jadi peran supervisor, batas ukuran, dan gerbang aktivasi KS tetap berlaku).
  File yang tidak bisa lewat chat: unggah/hapus di "Brief & files".
  - Rute `POST /v1/train/chat` (`src/train-assistant.js`), hanya supervisor,
    memakai jatah Coach per jam dan berhenti bersama paket (`ai-suspended-plan`).
    Alat baca: `overview`, `list_playbook`, `read_playbook`, `list_facts`,
    `read_brief`, `list_scenarios`, `list_templates`, `read_template`. Alat
    usul: `propose_playbook_edit`, `propose_fact`, `propose_fact_delete`,
    `propose_scenario`, `propose_scenario_delete`, `propose_brief`,
    `propose_template_install`, `_fill`, `_simulate`, `_activate`.
  - Dokumen yang sudah ada diubah lewat `edits` (replace, insert_after, delete,
    append, prepend) yang diterapkan server ke isi asli; model tidak menulis ulang
    dokumen panjang, jadi bagian lain tetap persis. Dokumen lebih dari 7.000
    karakter hanya boleh lewat `edits` (keluaran alat dipotong 8.000 karakter).
  - Ringkasan keadaan Latih AI (id fakta, skenario, template, skema isian)
    ikut di system prompt tiap giliran. Tanpa itu model menebak id dan sering
    mengulang; satu pesan berisi tiga permintaan dulu 67 detik, kini sekitar 4.
  - Isian template: harga "Rp 2.000.000" dinormalkan jadi 2000000, kategori
    objek yang dikirim sebagai teks dibungkus ke kolom satunya, dan bentuk yang
    salah di kategori yang diubah dikembalikan ke model beserta bentuk yang
    benar. Usulan ganda untuk hal yang sama dalam satu giliran digabung.
  - Log `train chat` mencatat nama alat dan error-nya (tanpa isi dokumen).
  - Test: `test/train-assistant.test.js` (14), `test/playbook-chat-edit.test.js`
    (5); rute baru masuk `test/ai-suspended-plan.test.js`.
- **`llm-service`: batas token per panggilan, banyak alat sekaligus, tanpa
  jawaban cadangan palsu, ulang untuk error jaringan (9 Okt, `6b2fc68`).**
  - `context.maxTokens` (maks 8.000) menimpa `LLM_MAX_TOKENS` (512) untuk
    pekerjaan yang menulis ulang dokumen. **Perbaikan bug:** `/v1/playbooks/:kind/compile`
    dan `/revise` memakai batas 512, sehingga dokumen panjang (playbook Al Gold)
    ditolak sebagai "cut off"; keduanya kini 4.000.
  - `context.maxToolCalls` (bawaan 4, maks 12) menaikkan jumlah panggilan alat
    yang dilayani per putaran; sisanya dulu ditolak dan model mengulang.
  - `context.requireTools`: bila jalur dengan alat gagal, tidak ada jawaban tanpa
    alat sebagai cadangan. Dipakai asisten Latih AI, karena balasan tanpa alat
    di sana bisa mengaku "usulan sudah disiapkan" padahal tidak ada kartu.
  - `TypeError: fetch failed` (jaringan putus) diulang sekali pada model yang
    sama dengan koneksi baru, dan penyebabnya (`err.cause`) ikut di log. Berlaku
    juga untuk balasan ke customer. Error dari penyedia tidak diulang.
- **Edit playbook sebagai Markdown dan ubah lewat chat per dokumen (9 Okt,
  `4234d7c`).** Tab Dokumen punya tombol Edit (textarea Markdown, Tulis/Pratinjau,
  simpan lewat `PUT /v1/playbooks/:kind`) dan tab "Edit by chatting" yang meminta
  `POST /v1/playbooks/:kind/revise`: AI mengusulkan dokumen baru, baris yang
  berubah ditandai, dan baru tersimpan setelah Terapkan. Renderer Markdown kini
  mengenali heading level 1 sampai 6 dan garis pemisah (dulu `######` tampil
  mentah); renderer dan perbandingan baris dipindah ke
  `web/src/features/knowledge/DocMarkdown.tsx`. Memuat ulang setelah simpan atau
  terapkan tidak lagi melompat ke dokumen terisi pertama.

- **Form tambah anggota tim tidak lagi error palsu (9 Okt).** Setelah anggota
  berhasil dibuat, form menampilkan "Cannot read properties of null (reading
  'reset')" karena `event.currentTarget` sudah null setelah `await`; elemen form
  kini dipegang sebelum permintaan (`8dad3e8`, `TeamSection.tsx`).
- **Skrip `scripts/create-company-user.js` (9 Okt).** Membuat company baru +
  owner (+ satu agent bila `--agent`) dengan password acak yang dicetak sekali,
  untuk dijalankan di server (`10aad38`). `--plan personal` ditolak bila ada
  agent karena plafonnya 1 pengguna.

- **Alert biaya AI lewat email dan WhatsApp (8 Okt).** Perusahaan yang biaya AI
  30 harinya melewati ambang paket (Rp 50.000 Personal, Rp 1.650.000
  Company/Lifetime; `AI_COST_ALERT_IDR_PERSONAL` / `_COMPANY`, kurs 16.500)
  memicu alert ke `/superhuman` (lencana "Biaya tinggi") dan ke dua kanal
  opsional, dianggap terkirim bila minimal satu berhasil. Layanan tenant tidak
  dihentikan. Email (`COST_ALERT_EMAIL_TO`, SMTP) sudah di main sejak `7f3389f`;
  kanal WhatsApp (`ff10f54`) mengirim lewat `sendOutbound` dari satu company
  (`COST_ALERT_WA_COMPANY`) ke nomor staf (`COST_ALERT_WA_TO`, `08xx`/`62xx`,
  dipisah koma). Teks disusun satu kali di `buildAlertMessage`. Test: logika
  kanal, kombinasi dua kanal (+ uji mutasi), dan wiring `server.js`; 31 lulus.
  - **Aktif di produksi 8 Okt:** `beweix-digital` mengirim ke nomor Beweix itu
    sendiri (chat "Pesan ke diri sendiri"), karena nomor pribadi supervisor tidak
    tersimpan di database. Handler inbound mengabaikan `fromMe`, jadi tidak ada
    balasan AI; kekurangannya notifikasi dering sering tidak muncul. Terkirim
    pada uji dengan ambang sementara (lihat di bawah); belum ada alert nyata. SMTP masih kosong.
    **Diuji ujung ke ujung 8 Okt:** ambang Company diturunkan sementara ke
    Rp 1.000, app di-recreate, dalam sekitar 90 detik log mencatat
    `delivered:["whatsapp"], failed:[]` untuk `tradersmastermind` (satu pesan
    ringkasan lewat `beweix-digital`); ambang lalu dikembalikan dari cadangan
    `.env`. Pesan sampai di
    ponsel dan dikonfirmasi pemilik: judul "Agnee: biaya AI tinggi", satu
    baris per company (nama, paket, biaya, persen dari ambang), "Layanan tidak
    dihentikan", dan tautan `/superhuman`.
  - Pengirim harus company milik sendiri, bukan nomor pelanggan: balasan staf
    masuk ke inbox company pengirim dan AI-nya bisa menjawab.
  - Penanda `companies.cost_alert_notified_at` (migrasi `050`): pengingat tiap 7
    hari selama masih di atas ambang, dan reset otomatis begitu turun di bawah
    ambang sehingga lonjakan berikutnya dikabari lagi. Tenant `status` selain
    `active` dilewati. Tanpa kanal apa pun alert tidak ditandai terkirim (jadi
    langsung terkirim begitu kanal dipasang) dan peringatan di log hanya keluar
    sekali. Dependensi baru: `nodemailer`. Jalur `nodemailer` asli diuji ke
    server SMTP palsu lokal.

### Added

- **Broadcast: pembuka yang disesuaikan dengan percakapan tiap orang (11 Okt).**
  Saklar baru di langkah Pesan. AI membaca percakapan terakhir tiap penerima
  (dari WhatsApp, cadangannya catatan Agnee) dan menulis satu kalimat pembuka
  yang menyambung ke obrolan itu, misalnya minta maaf karena telat membalas
  pertanyaannya; pesan broadcast dikirim persis di bawahnya, jadi link dan angka
  tidak bisa berubah. Penjaga di kode menolak pembuka yang memuat angka, link,
  kata janji, `{}`, lebih dari dua kalimat, atau diakhiri titik dua; chat yang
  isinya hanya sapaan tidak diberi pembuka. Tombol "Lihat 3 contoh" menyusun
  pembuka untuk tiga penerima sungguhan sebelum kirim (tidak memotong kuota).
  Migrasi `051`, route `POST /v1/broadcasts/personal-preview`, purpose AI
  `broadcast_personal`. Diuji dengan model sungguhan di lokal.
- **Impor chat dari WhatsApp ke Lead List, dikelompokkan.** Agnee hanya tahu
  percakapan yang lewat sejak nomor tersambung, sedangkan Inbox membaca daftar
  chat langsung dari ponsel. Akibatnya Lead List dan broadcast tampak hampir
  kosong untuk nomor yang sudah lama dipakai (Beweix, 8 Okt: 3 lawan bicara di
  database). Tombol "Impor dari WhatsApp" (supervisor) membaca daftar chat dari
  nomor yang sudah tersambung dan memasukkan tiap kontak perorangan ke Lead List
  dengan tiga kategori baru: **Hubungan** (pernah membalas / belum terlihat
  membalas), **Keaktifan** (30 hari / 31 sampai 90 hari / lebih lama), dan
  **Label WhatsApp** (label WhatsApp Business, kosong untuk akun biasa); produk
  ditebak lewat `resolveConversationProduct` yang sudah ada. Isi pesan tidak
  disalin. Kolom dan saringan ikut ke XLSX dan CSV. Migrasi `049`.
  - Satu proses paling banyak 300 chat dengan jeda 250 ms, yang sudah terimpor
    dilewati, jadi "semua" tercapai bertahap dan tidak menghantam halaman
    WhatsApp yang sedang melayani customer. Berhenti sendiri kalau nomor
    terputus atau delapan chat gagal dibaca beruntun. Satu impor se-server pada
    satu waktu. Tiap chat ditempelkan ke nomor tempat ia dibaca.
  - Memakai ulang `getChatsForUi` dan `getMessagesForUi`, dua pembaca yang
    sudah punya fallback untuk serialisasi whatsapp-web.js yang gampang gagal,
    alih-alih menulis kode puppeteer baru di koneksi pelanggan yang hidup.
  - **Belum pernah dijalankan terhadap WhatsApp sungguhan.** Diuji dengan klien
    palsu (446 test lolos, termasuk test database) dan layar di database lokal;
    impor pertama di Beweix layak dipantau.
  - Live di produksi 8 Oktober (digabung `0346222`, ikut terbawa deploy
    `4991eaf`; run Actions milik merge ini merah karena disk server penuh saat
    build, bukan karena kode). Migrasi `049` sudah diterapkan, tabel
    `imported_contacts` kosong sampai impor pertama.
- **Broadcast bisa dipilih per kelompok.** Composer punya saringan Hubungan dan
  Label WhatsApp di samping tahap lead, hari, dan produk. Kontak yang belum
  terlihat membalas TIDAK terpilih bawaan; memilihnya memunculkan peringatan dan
  konfirmasi risiko, dan server membuang mereka kecuali permintaan membawa
  `acceptUnproven: true` (konfirmasi di layar saja bisa dilewati lewat API).
  Jumlah yang diikutkan dicatat di jejak audit `broadcast.started`.

- **Indikator "sedang mengetik…" selama jeda.** Di bagian AKHIR jeda, bukan
  sepanjang jeda: empat puluh detik berturut-turut "mengetik" terlihat janggal,
  dan WhatsApp sendiri memadamkannya di 25 detik. Lamanya mengikuti panjang
  balasan (60 ms per karakter, dijepit 1,5–20 detik, dan dipotong oleh sisa
  jeda), jadi cukup satu kali nyalakan tanpa loop penyegar yang bisa tertinggal
  menyala kalau prosesnya mati. Sisa jeda di bawah 1,5 detik tidak ditampilkan
  (kedipan, bukan mengetik), dan jeda yang dimatikan tidak memunculkannya.
  Kosmetik murni: gagal menyala tidak menunda atau menggagalkan balasan, dan
  kegagalannya dicatat satu kali per company per 10 menit supaya tak membisu
  selamanya tapi juga tak membanjiri log.
  Dua jalur provider, mekanismenya jujur berbeda:
  - **whatsapp-web.js** (satu-satunya yang dipakai produksi): `sendStateTyping()`
    lalu `clearState()` di chat yang sama.
  - **Cloud API**: satu panggilan `status:"read"` + `typing_indicator:{type:"text"}`
    ke `/messages`, memakai id pesan MASUK. Bentuknya dicocokkan dengan
    dokumentasi Meta, yang menyebut versi API v25.0, sedangkan pengiriman pesan
    kita di v20.0 — jadi panggilan ini memakai versi terpisah dan pengiriman
    pesan tidak ikut pindah. Meta tidak punya panggilan "padamkan"; padam saat
    balasan terkirim atau setelah 25 detik.
  Indikator dipadamkan SEBELUM pemeriksaan "agent mengambil alih", dan
  pemeriksaan itu juga dilakukan SEBELUM menyalakannya: agent yang mengambil
  alih di masa diam tidak menyisakan "mengetik…" dari bot yang sudah digantikan.
  Diuji ujung-ke-ujung lewat webhook Cloud API bertanda tangan dengan stub di
  sisi Meta: indikator muncul di akhir jeda memakai id pesan masuk, lamanya
  = min(panjang balasan, sisa jeda); pengambilalihan di masa diam tidak
  memunculkannya sama sekali; Meta menolak → balasan tetap keluar tepat waktu
  dan satu peringatan tercatat; jeda dimatikan → tak ada indikator. Setiap
  jaminan inti punya tes yang terbukti merah kalau jaminannya dirusak.
  **Yang BELUM terbukti: jalur whatsapp-web.js belum pernah dijalankan di
  WhatsApp sungguhan** (hanya dengan objek tiruan), dan itu jalur produksi.
  Metodenya ada di v1.34.7 dan dokumentasinya menyebut 25 detik. Memeriksanya:
  kirim satu pesan dari ponsel ke nomor yang terhubung dan lihat apakah
  "mengetik…" muncul menjelang balasan; log `Indikator mengetik gagal
  ditampilkan` berarti ia gagal diam-diam.

- **Jeda sebelum setiap balasan otomatis**, default 5–60 detik, dipilih acak
  dan **lebih sering cepat**. Balasan yang selalu keluar dalam hitungan detik
  dengan kecepatan seragam terbaca sebagai mesin oleh customer, dan pola
  seragam itu juga yang paling mudah dikenali WhatsApp. Berlaku untuk jawaban
  AI, balasan serah-terima, ack, dan konfirmasi STOP; balasan yang diketik
  agent, follow-up, dan broadcast tidak lewat sini (agent memang sedang
  menunggu; dua lainnya punya tempo sendiri). Setelan per company di
  Settings → AI: saklar, jeda tercepat (0–120 dtk), jeda terlama (1–300 dtk).
  **Default HIDUP untuk semua company begitu dideploy** (migrasi 047) —
  permintaannya memang setiap balasan harus berjeda; yang tak mau
  mematikannya dari Settings.
  Bentuk sebaran: `min + (max-min) × acak³`. Dengan 5–60 detik, ~57% balasan
  keluar dalam 15 detik, separuhnya dalam ~12 detik, dan hanya ~23% yang lewat
  30 detik. Eksponennya tetap, bukan setelan — yang diatur supervisor adalah
  batasnya.
  Tiga hal yang membuatnya lebih dari `setTimeout`, semuanya diuji (dan
  masing-masing punya tes yang terbukti merah kalau jaminannya dirusak):
  1. **Jeda dihitung dari saat pesan customer masuk**, bukan dari saat balasan
     siap. Waktu AI menyusun jawaban (1–3 detik) sudah terpakai; kalau
     ditumpuk di atas jeda, "5 detik" berarti 5 + waktu AI.
  2. **Balasan satu chat keluar berurutan.** Dua pesan beruntun menghasilkan
     dua jeda acak; tanpa antrean, balasan kedua bisa menyalip yang pertama.
     Bonus: balasan kedua baru disusun setelah yang pertama terkirim, jadi AI
     membacanya di riwayat dan tidak mengulang. Menunggu pendahulu dibatasi
     120 detik supaya satu panggilan yang menggantung tidak membisukan chat.
  3. **Agent mengambil alih selama jeda → balasan AI yang menunggu dibuang**
     dan tidak tercatat sebagai terkirim. Yang dibandingkan adalah mode chat
     sesaat setelah balasan siap dengan mode setelah jeda, bukan mode saja:
     balasan serah-terima ("saya teruskan ke tim") disusun justru ketika chat
     sudah pindah ke manusia, dan itu harus tetap terkirim.
  Diverifikasi ujung-ke-ujung lewat webhook Cloud API bertanda tangan (balasan
  keluar ditangkap stub, bukan dikirim ke Meta): 8 chat serentak dengan jeda
  3–15 dtk terkirim di 3,2–13,1 dtk dan bervariasi; jeda dimatikan 1,4–2,4 dtk;
  pengambilalihan di detik ke-5 dari jeda 12 dtk membatalkan balasan; permintaan
  bicara dengan manusia tetap dibalas setelah 3,0 dtk.
  Rentang divalidasi di tiga lapis: skema API, perbandingan dengan nilai yang
  tersimpan (satu permintaan boleh hanya membawa satu ujung), dan CHECK di
  database.

- **Broadcast: saklar "Variasi kata oleh AI"** dengan penjelasan (?). Tiap
  penerima mendapat kalimat yang sedikit berbeda dengan arti sama, supaya
  ratusan pesan identik dari satu nomor tidak mudah ditandai spam. Penjaganya
  di kode, bukan di prompt: variasi dibuang dan pesan asli yang dikirim kalau
  angka (harga, persen, tanggal, jam), link, jumlah `{nama}`, atau kata batas
  waktu (sampai/sebelum/setelah/mulai) berubah, atau panjangnya meleset di luar
  60–150%. AI gagal atau kuota AI habis juga jatuh ke pesan asli. Satu variasi
  memotong 1 kuota AI (jalur yang sampai ke customer). Teks yang benar-benar
  diterima tiap customer disimpan (`sent_body`) dan bisa dibaca per penerima di
  halaman detail. Migrasi `046`.
  Uji coba dengan model sungguhan (gemini-2.5-flash) di prompt pertama: 5/5
  lolos penjaga angka, tapi nadanya berubah jadi bahasa brosur dan "sampai 31
  Oktober" bergeser jadi "sebelum 31 Oktober". Prompt diubah ke "ubah sedikit,
  gaya sama", dan penjaga kata batas waktu ditambahkan; percobaan ulang 5/5
  dengan nada santai yang utuh.
- **Company AL Gold FX dengan CS Tari** (`playbooks/al-gold-fx/`, pack
  `knowledge/clients/al-gold-fx`). Playbook umum untuk sapaan dan tanya jawab:
  Tari kocak ala trader gold tapi dengan batas tertulis (satu candaan per pesan,
  nol candaan saat customer rugi, komplain, atau membahas pembayaran), tidak
  menyebut harga, profit, atau winrate, tidak memberi arah gold atau entry,
  dan tidak membocorkan teknik zone Bang Al. Diuji 20 percakapan lewat
  simulator Coach dengan model sungguhan; hasil dan keputusan di README folder.
- `.claude/launch.json`: konfigurasi "Agnee Dev (port bebas)" untuk menjalankan
  server lokal kedua saat port 4100/4101 dipakai sesi lain.

- **Broadcast: satu pesan ke banyak customer** (`/broadcast`, supervisor saja).
  Sebelumnya fitur ini tidak ada sama sekali; kata "broadcast" di kode hanya
  nama fungsi SSE. Penerima diambil dari customer yang pernah chat ke company
  (inbound, lead, atau routing), disaring per tahap lead, chat terakhir, dan
  produk, lalu bisa dicentang satu per satu. Grup, nomor yang hanya pernah kita
  kirimi, dan lead Mayar yang belum pernah chat tidak pernah ikut. Daftar
  penerima dibekukan saat dibuat; server menyaring ulang setiap `chatId` kiriman
  browser terhadap daftar sah company itu.
  Tempo WhatsApp Web: satu pesan per 20–45 detik (acak), jam 08.00–20.00 waktu
  company, plafon 300 per hari per company. Cloud API: jeda 1–2 detik, plafon
  1.000, dan hanya ke customer yang chat dalam 24 jam (aturan Meta tanpa
  template). `{nama}` diganti nama kontak yang dibersihkan dari emoji, atau
  "Kak". Kalimat "Balas STOP…" ditempel di akhir secara bawaan; customer yang
  menerima broadcast lalu membalas STOP/BERHENTI dikeluarkan dari semua
  broadcast berikutnya dan dibalas sekali dengan kalimat tetap, bukan oleh AI.
  Pengirim mengklaim penerima sebelum mengirim; klaim yang tidak selesai dalam
  5 menit jadi "tidak pasti" dan tidak dikirim ulang (pelajaran insiden
  follow-up 14 Sep). Nomor terputus mengembalikan penerima ke antrean dan
  menjeda broadcast; lima gagal beruntun juga menjeda. Bisa dijadwalkan,
  dijeda, dilanjutkan, dibatalkan. Pesan broadcast tercatat di
  `outbound_replies` dengan penulis `broadcast` (bukan `human`, supaya tidak
  membanjiri antrean nilai Coach dan tidak dihitung "sudah dibalas" oleh SLA),
  dan berlabel "Broadcast" di inbox. Jejak audit baru: `broadcast.started`,
  `broadcast.cancelled`, `broadcast.opt_out_removed`. Migrasi `045`.
  Diuji: 22 tes baru (logika tempo/jam/STOP, putaran pengirim, rute dan
  gating peran, SQL di Postgres termasuk isolasi company), alur lengkap di
  peramban lokal termasuk 375px, dan putaran pengirim sungguhan terhadap DB
  lokal dengan fungsi kirim tiruan. Belum pernah mengirim ke WhatsApp asli.
- **Satu company bisa punya beberapa produk, masing-masing dengan playbook
  sendiri.** Company yang menjual beberapa layanan (Beweix: BeweiX AI CGI dan
  Bewei Express) hanya punya satu set playbook, jadi harga, alur, dan larangan
  satu layanan terbaca saat customer bertanya soal yang lain. Sekarang ada
  playbook umum (berlaku untuk semua) ditambah satu set per produk. Migrasi
  `043` menambah `playbook_products`, `playbook_docs.product_id`, dan
  `chat_products`, serta menukar indeks unik `(company, kind)` menjadi
  `(company, product, kind)`. Semua `ON CONFLICT` di kode, seed, dan ekspor
  ikut dipindah.
  Produk percakapan ditentukan berurutan: pilihan manual tim di Inbox, nama
  produk disebut utuh, tebakan yang sudah tersimpan, lalu model menebak dari
  deskripsi produk (jawab 0 kalau ragu). Kalau tetap tidak jelas, AI membaca
  playbook umum plus katalog produk dan bertanya satu hal. Tebakan otomatis
  tidak pernah menimpa pilihan manual. Follow-up memakai aturan follow-up
  milik produk percakapan itu.
  Train AI mendapat pemilih produk dan impor dokumen playbook (Markdown, Word,
  PDF, teks) yang memecah bagian berdasarkan judul dan menampilkan hasilnya
  untuk ditinjau sebelum disimpan.
  Diuji sebelum deploy: migrasi dijalankan terhadap skema produksi (dump skema
  saja) dengan data tiruan, 8 dokumen sebelum dan sesudah dengan checksum
  identik; UI dicoba di peramban termasuk 375px; enam tes DB baru.
- **Cara AI memperkenalkan diri jadi setelan per company** (Pengaturan, tab AI &
  Follow-up). Aturan bawaan butir 7 menyuruh AI tidak pernah menyebut dirinya
  AI atau bot untuk semua tenant. Pilihan `team_member` mempertahankan itu dan
  teksnya identik byte demi byte dengan sebelumnya. Pilihan `chatbot` melarang
  mengaku manusia dan menyuruh AI mengaku chatbot kalau ditanya. Migrasi `044`.
  Pada "Kamu ini bot ya?" dengan model sungguhan, mode `team_member` menjawab
  menghindar dan satu kali menyebut dirinya asisten virtual (melanggar
  aturannya sendiri), sedangkan mode `chatbot` menjawab jujur. Sampelnya kecil.
- **Playbook Beweix Digital** di `playbooks/beweix-digital/`: satu playbook
  umum dan satu per layanan, disusun dari dua dokumen pemilik. Nila untuk
  BeweiX AI CGI, Shinta untuk Bewei Express, konsultasi awal gratis.
  `scripts/load-playbooks.js` memuat folder itu ke company dengan pemecah bagian
  yang sama dengan impor di Train AI. Default-nya simulasi, `--apply` menulis,
  dan jalan kedua tidak mengubah apa pun.

- **Knowledge Source (KS), tahap 1: format paket dan simulasi.** Paket template
  percakapan yang bisa dipasang ke company: General Knowledge (nada, alur,
  larangan), skema isian Specific Knowledge (tangga penawaran dan cara
  memesan), dan skenario simulasi. `src/ks-package.js` memuat dan memeriksa
  paket serta menyusun prompt; `src/ks-simulation.js` memainkan skenario
  dengan customer berskrip dan memeriksa hasilnya (tingkat ditawarkan
  berurutan, harga karangan, mengejar setelah STOP, dan seterusnya). Paket
  pertama, KS-01 Funneling Closing, ada di `knowledge/ks/funneling-closing/`
  dengan enam skenario. Spesifikasi dan pembagian tugas dengan Expertz di
  `docs/knowledge-source.md`.
- **Knowledge Source (KS), tahap 2: terpasang, aktif, dan disimulasikan.**
  Tabel `ks_installs` (migrasi 048) menyimpan salinan paket dan isian
  Specific Knowledge per company, dan rute `/v1/ks/*` (hanya supervisor)
  mengurus katalog, pasang, isian, simulasi, aktivasi, dan lepas. Paket baru
  boleh aktif setelah isiannya lengkap dan simulasi terakhir lulus untuk
  isian yang berlaku; mengubah isian mematikannya lagi. Paket aktif masuk
  prompt balasan nyata, dengan jendela riwayat 12 pesan. Simulasi berjalan di
  latar belakang lewat jalur balasan yang sama dengan produksi, paling banyak
  3 kali per jam per company. Dengan model sungguhan (gemini-2.5-flash) 4 dari
  4 putaran lulus 6 dari 6 skenario setelah dokumen alur diperketat; putaran
  awal menangkap garansi "30 hari" yang dikarang dan akun Instagram yang
  salah satu hurufnya. Cek baru `only_known_references` menangkap link dan
  akun yang tidak ada di data.
- **Knowledge Source, tahap 3: layar web.** Tab baru "Template" di halaman
  Latih AI (`/knowledge#template`, supervisor saja). Katalog paket dengan tombol
  Pasang, lalu tiga langkah per template: isi data usaha (form dibentuk dari
  skema paket, jadi template baru tidak butuh kode layar baru), jalankan
  simulasi (kemajuan "n dari 6 selesai", hasil per skenario dengan cek dan
  transkrip yang bisa dibuka), lalu aktifkan lewat konfirmasi. Tombol aktifkan
  terkunci dengan alasan yang diterjemahkan (`blockedCode` dari server) sampai
  isian lengkap dan simulasi terakhir lulus. Diverifikasi di browser dengan
  model sungguhan dan akun uji lokal: pasang, isi dari contoh, simpan,
  simulasi 6 dari 6, aktifkan, dan balasan Coach pada percakapan dua giliran
  langsung menawarkan Paket Lengkap Rp 2.500.000 dari data usaha; tampilan
  ponsel 375 px tanpa scroll horizontal; Indonesia dan Inggris. Belum diuji di
  chat WhatsApp nyata.

### Changed
- **Konsol `/superhuman` menampilkan semua biaya dalam Rupiah.** Biaya tetap
  tersimpan USD (`ai_usage_logs.cost_usd`, itu yang ditagih OpenRouter);
  tampilannya dikonversi dengan `USD_IDR_RATE` (bawaan 16.500, tebakan, bukan
  kurs resmi). Kurs dan ambang ikut di tiap respons `/v1/superhuman/*` supaya
  angka konsol selalu sama dengan isi alert, dan `costAlert` per tenant dihitung
  server, bukan browser. Angka di bawah Rp 100 diberi satu desimal supaya
  pemakaian nyata tidak tampak gratis. `scripts/test-auto-reply.js` sengaja
  tetap USD: alat engineer yang dibandingkan dengan dashboard OpenRouter.
- **Tautan di landing page.** "Masuk" dan "Coba Gratis" menuju
  `app.agnee.agnive.co` (dan `/?signup=1`), bukan `/`. Layar daftar terbuka
  langsung kalau URL membawa `?signup=1`. Copy landing sempat ditulis ulang 7
  Okt setelah membandingkan Jubelio, Mengantar, majoo, Kledo, dan Fonnte
  (headline polos, pain point berupa benda nyata, CTA datar; membuang antitesis,
  punchline, metafora, dan 44 em-dash); suaranya kemudian disamakan dengan
  halaman masuk app. Dua klaim yang tidak ada fiturnya ikut dibuang: tenant
  belum punya tampilan rincian biaya AI, jadi "bisa kamu lihat sendiri kapan
  saja" dan fitur berbayar "Rincian token dan biaya AI" diganti "Biaya AI
  dicatat per perusahaan". Pedomannya ada di `DESIGN.md`, bagian Suara copy.
- **Playbook AL Gold FX ditulis ulang: asisten Mansur** (`playbooks/al-gold-fx/`).
  Fokus tiga hal dari Hanny: live trade Zoom khusus member, copy trade yang akan
  datang (manual dan auto expert), dan cara gabung lewat link broker Valetax.
  Ditambah catatan sementara: Bang Al dirawat di rumah sakit, live lagi Senin
  12 Oktober 2026. Pack `al-gold-fx` berganti nama asisten ke Mansur, dan
  `ai_identity` company jadi `chatbot` karena Mansur memperkenalkan diri sebagai
  asisten virtual. Kelas, grup VIP, dan indikator tidak lagi ditawarkan. Bagian
  Closing (10 Okt): ujungnya daftar Valetax, ditutup "sampai jumpa di live trade".
- **Nama model, vendor, dan harga AI tidak lagi tampil ke pelanggan (8 Okt).**
  Settings AI menampilkan tingkatan: Low-end A/B/C, Medium-end A/B/C/D (bawaan),
  High-end, dan Top-end AI model, tanpa harga masuk/keluar. Klien dan server
  hanya bertukar kunci tingkatan (`low-a`, `mid-d`, `high`, `top`, dan `custom`);
  id OpenRouter asli tinggal di `src/model-tiers.js`, jadi tidak muncul di nilai
  `<option>` maupun respons `GET`/`PATCH /v1/admin/ai-settings` (`modelChain`,
  `defaultModel`). Rantai lama berisi id di luar daftar dikirim sebagai `custom`
  dan dipulihkan sesuai urutan saat disimpan, jadi membuka lalu menyimpan halaman
  tidak menulis ulang rantai. Hook `onSend` mengganti nilai `"model":"..."` di
  semua respons selain `/v1/superhuman/*` dengan label tingkatan (coach,
  playbook, insight, simulasi KS ikut mengirim field itu walau web tidak
  memakainya). Teks "urutan biaya" di penjelasan Settings dibuang. Halaman
  Privasi menyebut "penyedia layanan AI" dan "penyedia cloud (Singapura)", bukan
  nama vendornya. Konsol `/superhuman` tetap menampilkan model asli (hanya untuk
  platform admin). Tes baru: `test/model-tiers.test.js`; commit `4991eaf`.
- Deploy produksi mengantre lewat concurrency group `deploy-production`: dua push
  berdekatan tidak lagi membangun image di server bersamaan (8 Okt disk penuh dan
  Postgres produksi mati karena itu). Run yang menunggu tidak dibatalkan paksa.
- Landing page memakai suara halaman masuk app: "Kamu offline. AI tetap online.",
  "AI dan CS kamu, satu inbox", "Tiap balasan ketahuan siapa yang nulis: AI atau
  kamu". Menyapa pembaca langsung, bukan membingkai CS sebagai pihak ketiga. Tanpa
  "24x7"/"24 jam" dan tanpa "Ga ada yang kelewat" (bisa dibuktikan salah saat server
  atau WhatsApp putus); larangannya tercatat di komentar kepala LandingPage.tsx.
  Commit `5f97f60`, tayang lewat deploy `4991eaf` (run sendiri gagal `npm ci`
  ECONNRESET lalu `Disk quota exceeded`, rerun-nya dibatalkan concurrency group
  karena push lebih baru). Terverifikasi di halaman live.
- Pemeriksaan disk server 8 Okt malam: 87% sebelum, 86% sesudah `docker builder
  prune -af` (hanya sekitar 0,5 GB bebas, sisa cache dipakai image yang jalan).
  Ruang kosong 3,0 GB cukup untuk satu build; pembersihan cache tidak lagi
  menolong. Lihat `docs/SETUP.md`, Deploy macet atau gagal build.

- **Teks yang jadi tidak benar diperbarui.** Aturan di halaman broadcast, di
  layar penerima, dan di landing page semuanya menyatakan nomor yang tidak
  pernah menghubungi tidak bisa dikirimi. Sekarang: bawaannya hanya yang pernah
  membalas, dan sisanya hanya ikut kalau dipilih sendiri dan risikonya disetujui.

### Fixed
- **Penjaga tahap tersambung tetap mengawasi nomor setelah me-restart-nya (11 Okt).**
  Restart oleh penjaga tidak menjadwalkan pemeriksaan untuk client baru, jadi
  client baru yang hang di "authenticated" tidak pernah diawasi lagi (Citilux
  tertahan dua kali). Sekarang client baru diawasi dengan jatah 5 menit sendiri,
  restart paling banyak dua kali sebelum ditandai error, dan "helper halaman
  belum dimuat" baru dianggap masalah setelah 60 detik; dulu keempat nomor
  di-restart di setiap deploy karena dicek terlalu cepat.
- **Nomor yang hang setelah "authenticated" tidak lagi tertahan selamanya (11 Okt).**
  Penjaga tahap tersambung memanggil `getState()` tanpa batas waktu; halaman
  Citilux yang hang membuat penjaga itu diam tanpa log dan batas 5 menit tidak
  pernah tercapai. Setiap panggilan ke halaman kini dibatasi 15 detik, dan saat
  batas 5 menit habis nomor dicoba restart sekali (dengan jatah 5 menit baru)
  sebelum ditandai error.
- **Pesan beruntun dibalas sekali (11 Okt).** Customer yang menulis "Halo" lalu
  "cara gabung?" dalam sedetik dulu menerima dua balasan yang sama-sama
  memperkenalkan diri, karena balasan kedua disusun tanpa melihat yang pertama.
  Balasan yang sudah tersusun kini ditahan kalau ada pesan customer yang lebih
  baru di chat itu; balasan terbaru disusun dengan riwayat semua pesan beruntun.
  Kalau pesan terbaru tidak menghasilkan balasan (stiker, chat pindah ke
  manusia), yang ditahan tetap dikirim, kecuali agent sudah mengambil alih.
  Konfirmasi STOP dan kalimat serah-terima tidak pernah hilang. Log: "Balasan
  ditahan: customer mengirim pesan baru, dijawab sekaligus".
- Penjaga halaman WhatsApp menunggu ping 15 detik (dulu 8) sebelum menganggap
  halaman macet, supaya halaman yang hanya sibuk tidak di-restart.
- **Batas container app dinaikkan ke 1,75 CPU dan 2,5 GB (10 Okt).** Dengan
  0,75 CPU dan 1,5 GB, empat nomor WhatsApp berebut sumber daya: memori menyentuh
  plafon 12.641 kali dalam 16 menit (2 proses dimatikan kernel) dan CPU tertahan
  di 70% periode, sehingga halaman WhatsApp AL Gold FX tidak menjawab dan nomornya
  di-restart berulang ("AI mati-hidup"). Diterapkan live dengan `docker update`
  tanpa restart; `compose.yml` disamakan supaya deploy berikutnya memakainya.
- **Pesan yang masuk saat nomor terputus kini tetap dibalas AI (10 Okt).**
  whatsapp-web.js tidak menembakkan event untuk pesan yang tiba saat nomor
  restart (deploy atau halaman macet), jadi customer itu tidak pernah dibalas.
  30 detik setelah nomor siap, chat pribadi yang pesan terakhirnya dari customer
  dalam 60 menit sebelum siap dilewatkan ke jalur pesan masuk biasa (paling
  banyak 40 chat, jeda 1 detik, AI company harus menyala, mode manusia tetap
  dilewati). Log: "Pesan yang masuk saat nomor terputus diproses".
- **Penjaga halaman WhatsApp macet memeriksa sendiri tiap menit (10 Okt).**
  Dulu halaman yang macet hanya ketahuan saat ada yang membuka inbox, dan jeda
  antar-restart 10 menit. Di hari pertama Mansur (AL Gold FX) nomornya macet
  dua kali dalam lima menit: daftar chat basi 20 detik per muat dan pesan masuk
  tidak tercatat 18.42–18.50. Sekarang setiap nomor siap di-ping tiap 60 detik,
  restart hanya kalau dua ping berjarak 20 detik gagal, jedanya 3 menit.

- **Produksi down ~12 menit, 8 Okt 06:48–07:00 UTC (Postgres tidak terjangkau).**
  Build Agnee dan deploy Insight jalan bersamaan dan mengisi disk server 20 GB
  sampai 0 byte. Deploy Insight terhenti setelah build sebelum `up -d`, jadi
  image lamanya (1,9 GB) tetap terpakai; Postgres Agnee `Exited (1)` tanpa log,
  dan Docker meninggalkan endpoint hantu `agnee-postgres-1` di `agnee_net2`.
  Dipulihkan atas izin pemilik: deploy Insight dituntaskan (`up -d --no-deps`
  tiga layanan Insight), image dan build cache lama dibuang (~5,5 GB),
  Postgres dinyalakan (recovery WAL bersih), dan stack dipindah ke jaringan
  baru `agnee_net3` (override kini `external: true`). Data utuh: 641 pesan
  masuk, terakhir 03:35 UTC, tidak ada pesan masuk selama gangguan. Satu
  langkah pemulihan memperpanjang gangguan beberapa menit: melepas jaringan
  container yang sedang mati membuat `start` berikutnya jalan tanpa jaringan.
  Pencegahan: concurrency group deploy dan pagar disk di `remote-deploy.sh`.
- **Pesan 503 "AI mati" membocorkan nama variabel env.** Saat mesin AI
  platform belum aktif, API menjawab "Periksa OPENROUTER_API_KEY" ke browser
  pelanggan; sekarang "AI belum bisa dipakai saat ini. Hubungi tim Agnee."
  Pesan paket berhenti tidak berubah.
- **Balasan model yang terputus di tengah kalimat ikut terkirim.** OpenRouter
  mengembalikan isi setengah jadi dengan `finish_reason: "error"` saat
  penyedia modelnya terputus, dan `"length"` saat batas token habis; layanan
  model menerima keduanya begitu saja. Ketahuan di simulasi KS dengan
  gemini-2.5-flash: 2 sampai 3 dari sekitar 35 panggilan per putaran
  terputus ("...tanpa meng"). Sekarang terputus berarti diulang sekali pada
  model yang sama, lalu pindah ke model berikutnya, dan kalau semuanya gagal
  tidak ada balasan otomatis (percakapan jatuh ke manusia) alih-alih
  potongan kalimat. Di produksi (model dan batas token yang sama) tidak
  terlihat balasan terpotong dari 242 balasan AI 30 hari terakhir, jadi
  frekuensinya di sana kemungkinan lebih rendah, tapi penjaganya berlaku
  untuk semua company.
- **Jendela riwayat ke model hanya 5 pesan** walau server menyiapkan 10.
  Tetap 5 untuk obrolan biasa; pemanggil bisa menaikkannya lewat
  `historyLimit` (KS memakai 12).
- **Daftar penerima broadcast menampilkan digit id samaran sebagai "nomor".**
  Chat berbentuk `@lid` membawa id samaran WhatsApp, bukan nomor telepon. Lead
  List sudah menyelesaikannya lewat `fillLidPhones`, daftar broadcast tidak, dan
  `displayPhone` jatuh ke digit id itu, jadi di company yang `lid_phone_map`-nya
  masih kosong (Beweix, 8 Okt: kosong, dan ketiga chatnya `@lid`) layar
  menampilkan deretan angka yang terlihat seperti nomor telepon tapi bukan.
  Sekarang server ikut menyelesaikan nomornya (20 per permintaan, hasilnya
  disimpan), dan layar menulis "nomor belum terbaca" alih-alih menebak.
- **Customer yang tersaring hilang tanpa jejak di layar broadcast.** Saringan
  bawaan "chat terakhir dalam 30 hari" membuang chat yang tidak punya catatan
  pesan masuk (hanya `lead_states`), padahal layarnya sudah punya label
  "chat lama" untuk baris seperti itu. Beweix punya 3 calon penerima, layar
  menampilkan 2, tanpa tanda apa pun. Sekarang ada catatan "N customer lain
  tersaring" beserta petunjuk mengubah saringannya. Saringan bawaannya sengaja
  TIDAK diubah: itu pengaman agar tidak mengirim ke orang yang sudah lama diam.
- Test regresi di `test/broadcast-routes.test.js`: gagal tanpa perbaikan server,
  lolos dengannya.

- **AI tidak tahu customer sudah mengirim foto.** Riwayat untuk model membuang
  semua pesan tanpa teks, jadi foto, dokumen, dan pesan suara customer tidak
  ada di matanya. Di chat uji Beweix 7 Okt playbook mengajak "boleh kirim
  foto", customer mengirim foto, lalu AI menanyakan produknya lagi dan
  menjawab "tidak menemukan informasi produk" saat ditegur. Sekarang pesan
  customer yang hanya berisi berkas masuk riwayat sebagai penanda
  (`[Customer mengirim foto]`), dan aturan bawaan nomor 13 meminta AI
  mengakui berkas itu sudah masuk dan dilihat tim, bukan meminta ulang atau
  berpura-pura tahu isinya. Berlaku untuk semua company. Playbook BeweiX AI
  CGI diubah: nama produk diminta lewat tulisan, foto hanya tambahan.
  Belum ditangani: foto tanpa teks apa pun tetap tidak memicu balasan.

### Outstanding

- **Kurs `USD_IDR_RATE` 16.500 adalah tebakan**, bukan kurs resmi. Atur di
  `.env` server sesuai kurs sebenarnya; ambang Rupiah mengikutinya.
- **Alert tidak menandai per kanal.** Kalau satu kanal berhasil dan yang lain
  gagal, tenant ditandai terkabari dan kanal yang gagal tidak dicoba ulang
  (hanya tercatat di log). Sengaja, supaya kanal sehat tidak dikirimi ulang
  tiap jam.
- **`PATCH /v1/admin/ai-settings` masih menerima id model mentah** (klien lama
  yang belum refresh). Id itu tersimpan apa adanya dan dibaca balik sebagai
  `custom`, jadi tidak bocor ke browser, tapi pelanggan yang membuat request
  sendiri masih bisa menyetel model di luar daftar. Penyaring `model` di
  `onSend` baru diuji sebagai fungsi, belum lewat rute asli di produksi.
- **Jaringan Docker yatim `agnee_default` dan `agnee_net2` masih tertinggal.**
  Deploy `13a92d6` sudah hijau setelah override diberi `external: true` dan satu
  container `Created` sisa `up -d` yang gagal dihapus; app dan mcp menjalankan
  `13a92d6`. Membuang kedua jaringan yatim butuh restart daemon Docker, yang ikut
  menghentikan stack Insight. `agnee-cost-dry` (sesi lain) masih di `agnee_net2`.
- **Knowledge Source belum diuji di chat nyata.** Layar webnya sudah ada,
  tapi hasil simulasi (4 dari 4 putaran lulus) memakai satu model dan dokumen
  yang disetel terhadap skenario yang sama. Pesan penahan aktivasi dari API
  tetap berbahasa Indonesia; layar menerjemahkannya lewat `blockedCode`.
- **Backend Expertz (Node) belum dimulai.** `expertz.agnive.co` membalas 502
  per 8 Oktober; repo Laravel `be` tidak berisi kode Expertz. Paket KS dibaca
  dari `knowledge/ks/` sampai ada. Paket pihak ketiga butuh sanitasi sebelum
  boleh masuk prompt.
- **Link dan @akun yang dikarang tidak dijaga di jalur balasan nyata.** Hanya
  simulasi KS yang menangkapnya (cek `only_known_references`).
- **Foto tanpa teks tidak memicu balasan** (`generateAutoReply` berhenti kalau
  `body` kosong). Menjawabnya berisiko balasan ganda untuk album.
- **Broadcast bisa mendarat di chat yang baru aktif.** Di uji Beweix 7 Oktober
  dua broadcast masuk ke percakapan yang baru berjalan, dengan copy yang
  menjanjikan jam telepon yang tidak ada di playbook. Belum ada aturan
  "jangan broadcast ke chat aktif".
- **Pesan masuk 11:47 sampai 16:32 UTC pada 7 Oktober tidak tercatat di
  database** (insiden Postgres pertama). Stack kini di `agnee_net3`; jaringan
  yatim dibahas di butir di atas.
- **Deploy Insight di server yang sama tidak memakai pagar disk Agnee.** Pagar
  `remote-deploy.sh` hanya mencegah Agnee memulai build; build Insight yang
  dimulai sesudahnya tetap bisa menghabiskan disk.
- **`privasi@agnive.co` dan penghapusan data 90 hari** dijanjikan di halaman
  hukum tapi belum punya mekanismenya.
- **Balasan yang sedang menunggu jeda hilang kalau server restart.** Jedanya
  hidup di memori satu proses, jadi deploy atau crash dalam jendela 5–60 detik
  setelah pesan masuk membuat customer itu tidak pernah dibalas — tak ada
  antrean tahan-restart. Dulu jendelanya hanya waktu AI menyusun (beberapa
  detik); jeda memperlebarnya sampai batas atas. Deploy di jam sepi atau
  setelah jam kerja mengurangi risikonya, dan baru layak dibangun antrean
  tahan-restart kalau ini terbukti memakan korban.
- **Cloud API: agent mengambil alih SAAT indikator sedang menyala.** Meta tak
  punya panggilan "padamkan", jadi "mengetik…" bertahan sampai pesan agent
  terkirim atau 25 detik (paling lama 20 detik dari penyalaan). whatsapp-web.js
  tidak mengalami ini karena `clearState()`. Pengambilalihan di masa diam
  sebelum indikator menyala sudah dicegah.
- **Cloud API: mengetik juga menandai pesan customer SUDAH DIBACA** (centang
  biru), karena Meta menyatukan keduanya dalam satu panggilan. Itu terjadi
  beberapa detik setelah pesan masuk, sebelumnya tidak. Sudah disebut di teks
  Settings; belum ada setelan untuk mematikannya terpisah dari jeda.
- **Dua pesan beruntun masih menghasilkan dua balasan**, kini berurutan dan
  yang kedua membaca yang pertama, tapi tidak digabung jadi satu jawaban.
  Menggabungkannya (debounce: tunggu customer selesai mengetik) adalah
  perubahan perilaku yang lebih besar dan belum diminta.
- **Konfirmasi STOP broadcast ikut dijeda** (5–60 dtk). Tidak berbahaya, tapi
  customer yang menulis "stop" menunggu konfirmasinya selama itu.
- **Ekspor playbook ke repo hanya untuk playbook umum.** Playbook produk belum
  punya jalur balik dari database ke berkas.
- **Fakta terkonfirmasi, dokumen unggahan, dan skenario simulasi masih satu set
  per company**, bukan per produk.
- **Belum ada deteksi permintaan berhenti dihubungi.** Customer yang bilang
  "stop" dijawab bahwa ia tidak akan dihubungi lagi, tetapi follow-up berikutnya
  bisa terpasang lagi. Follow-up Beweix harus tetap mati.

### Added

- **Blok penutup funnel di landing page.** Banner CTA lama cuma menawarkan satu
  jalan (coba gratis) ke semua pembaca, jadi yang belum siap beli tidak punya
  apa-apa selain pergi. Diganti `FunnelPenutup`: tiga pintu disusun menaik
  menurut komitmen (ebook, webinar, coba 7 hari) sebagai baris bertumpuk yang
  penekanannya ikut naik, bukan tiga kolom sejajar yang membuat ketiganya
  terlihat setara. Ditutup blok FOMO yang memakai selisih harga yang memang
  berlaku (Rp 8.900.000 dikurangi Rp 3.900.000), bukan hitung mundur palsu.
- **`DESIGN.md`** berisi arah desain yang dibaca dari palet yang sudah berjalan,
  lengkap dengan dial ENERGY 2 / RHYTHM 2 / MOTION 1 dan aturan jujur yang
  selama ini cuma hidup di komentar kode.
- **`anti-slop/audit-001-2026-10-07.md`**, audit 12 temuan plus tindak lanjutnya.

### Added

- **Broadcast dijual di landing page.** Satu section baru setelah Ringkasan &
  label, ditulis sebagai empat aturan main dan bukan sebagai janji hasil: cuma
  ke customer yang pernah chat, jeda acak 20 sampai 45 detik dengan jam kirim
  08.00 sampai 20.00 dan maksimal 300 per hari, STOP dihormati, dan variasi
  kata oleh AI yang angka, harga, dan link-nya dijaga kode. Tiap angka dicek ke
  barisnya (`TEMPO.whatsapp_web` dan `JAM_KIRIM` di `src/broadcast.js`,
  `Database.listBroadcastAudience`, `broadcastGuard` di `src/server.js`) dan
  dicatat di komentar tepat di atas datanya. Masuk juga ke daftar fitur kedua
  kartu harga, karena tidak ada gerbang paket di broadcast, hanya peran
  supervisor.
- **FAQ "Broadcast bisa bikin nomor saya diblokir?"** Jawabannya sengaja tidak
  menjanjikan aman: risikonya tidak nol, WhatsApp yang menentukan, dan yang
  Agnee lakukan mengurangi risikonya, bukan menghilangkannya.

### Changed

- **Deploy menolak membangun kalau server tidak siap.** `deploy/remote-deploy.sh`
  sekarang menunggu build lain di server selesai (misalnya deploy Insight;
  maksimal `DEPLOY_BUILD_WAIT_SECONDS`, bawaan 900) dan membatalkan deploy
  sebelum build kalau sisa disk di bawah `DEPLOY_MIN_FREE_MB` (bawaan 2048),
  setelah sekali mencoba `docker image prune`. Build yang tidak dimulai tidak
  merusak apa pun: container lama tetap melayani. Pendeteksi build berjangkar
  pada program docker/docker-compose, jadi `grep "docker build"` milik orang
  yang sedang memeriksa server tidak ikut menahan deploy (diuji di server: 4
  bentuk build tertangkap, `grep`, `up -d`, dan `builder prune` tidak).
- **Harga promo dikunci selama langganan jalan tanpa putus.** Landing page tidak
  menjawab pertanyaan yang pasti muncul di kepala pembaca ("harga ini naik bulan
  depan?"), dan jawaban yang menggantung lebih merugikan konversi daripada
  jawaban apa pun. Diputuskan 2026-10-07: yang daftar sebelum kuota 100 penuh
  tetap bayar harga promo selama langganannya tidak putus; berhenti lalu mulai
  lagi setelah kuota penuh berarti harga normal. Ditulis di tiga tempat (Lead
  harga, blok penutup, dan FAQ "Harga promonya naik bulan depan?") dan dicatat
  di komentar kode supaya perubahannya tidak ketinggalan satu tempat.
  Ini janji komersial, bukan fakta dari kode: sistem tidak menyimpan harga dan
  tidak menagih otomatis, jadi hanya orang yang menagih yang bisa menepatinya.

### Fixed

- **Tombol "Masuk" di `agnee.agnive.co` tidak ke mana-mana.** Di hostname itu
  path `/` selalu me-render landing page, jadi `href="/"` hanya memuat ulang
  halaman yang sama; CTA "Coba Gratis" (`/?signup=1`) sama. Diarahkan ke
  `app.agnee.agnive.co`.
- **Status WhatsApp nomor kedua menimpa baris nomor utama.** Manager mengirim
  `connectionId` sebagai argumen ke-4, tapi callback di `server.js` hanya
  menerima tiga argumen dan `updateWhatsappStatus` menulis ke
  `connection_key = 'whatsapp-main'`. Nomor kedua yang putus membuat DB
  mencatat nomor utama putus, dengan nomor telepon yang salah. Sekarang
  `connectionId` dipakai di `WHERE`, dengan `company_id` tetap ikut supaya id
  koneksi company lain tidak bisa disentuh. Tanpa `connectionId` tetap jatuh ke
  nomor utama (company bernomor tunggal). Tes Postgres asli, terverifikasi gagal
  di kode lama.
- **Gerbang follow-up diperiksa ulang di bawah kunci baris.** `draft()`
  memutuskan dari snapshot baris lalu menunggu LLM beberapa detik; tick otomatis
  dan tombol kirim manual bisa lolos dari snapshot yang sama.
  `recordFollowUpSend` sekarang mengunci `follow_up_state` (`FOR UPDATE`) lalu
  memeriksa ulang jarak minimum, plafon harian, dan status berhenti; jalur yang
  kalah ditolak bersih (409 di jalur manual) tanpa mengirim dan tanpa
  menghentikan rangkaian. `draft()` membawa gap dan plafon yang dipakainya
  supaya jalur manual (jarak dipersingkat) tidak ditolak keliru. **Koreksi
  severity:** audit awal menyebutnya bisa mengirim dobel, padahal
  `follow_up_sends_slot_key` (migrasi 022/024) sudah menolak slot yang sama;
  dampak nyatanya error unique-violation mentah yang terbaca "undeliverable"
  atau 502, bukan pesan ganda.
- **Semua tombol WhatsApp gagal kontras, 1,98:1.** Teks putih di atas `#25d366`,
  di enam tombol yang semuanya CTA konversi utama. Hijaunya dipertahankan karena
  dia penanda kanal, teksnya yang diganti jadi `#0c1912`: 9,10:1 normal dan
  7,30:1 saat hover. Ketemu lewat sapuan kontras menyeluruh, bukan tebakan
  pasangan warna seperti audit pertama.
- **Eyebrow berhenti memakai mono huruf besar berjarak lebar**, bentuk yang
  diulang sepuluh kali di halaman. Jumlahnya turun jadi lima: yang cuma
  mengulang judul di bawahnya dibuang.
- **Pil promo di atas judul utama** diganti garis pendek dan teks, motif yang
  sama dengan sampul ebook. Isinya tetap, bentuk badge-nya hilang.
- **"Cara kerja" berhenti jadi tiga lingkaran bernomor di tiga kolom**, jadi
  tiga baris berurut dengan garis pemisah. Jumlah langkahnya tetap tiga, karena
  langkahnya memang tiga.
- **Harga berhenti jadi tiga kolom sejajar.** Personal dan Company ditagih
  bulanan dan memang bisa dibandingkan berdampingan. Lifetime sekali bayar, jadi
  dia bukan kolom ketiga melainkan pilihan lain, dan pindah ke barisnya sendiri.
- **Kartu pendukung dapat hierarki.** "Data tiap perusahaan terpisah" jadi kartu
  utama selebar dua kolom: tiga kartu lain menyebut kemudahan, yang satu ini
  menjawab keberatan yang menahan orang membeli.
- **Dua CTA generik diganti**: "Daftar sekarang" jadi "Ambil kursi webinar",
  "Hubungi kami" jadi "Minta penawaran white label".
- **Badge "Paling banyak diambil tim" adalah klaim tanpa data.** Badge di kartu
  Company menyatakan perilaku pelanggan yang datanya tidak ada di mana pun. Pola
  yang sama dengan testimoni karangan yang sudah dibuang, cuma bentuknya badge.
  Diganti "Buat tim CS", yang menyebut isi paket seperti dua badge lainnya.
- **Nomor urut 01-15 gagal kontras di dua mode.** Terang 2,13:1 dan gelap
  2,85:1, dua-duanya jauh di bawah ambang WCAG AA 4,5:1. Warna penggantinya
  diambil dari palet yang sudah ada: 5,65:1 dan 6,10:1.
- **Target sentuh di bawah 44px.** Navbar "Masuk" 38px, logo 28px, sebelas
  tautan footer 17-18px, tombol WhatsApp footer 40px. Semua dinaikkan ke 44px ke
  atas; jarak antar baris footer dipindah dari `gap` ke padding supaya footer
  tidak ikut memanjang dua kali lipat.
- **Tidak ada penanda fokus keyboard sama sekali.** Halaman tidak pernah
  menghapus `outline`, tapi outline bawaan peramban nyaris tidak terlihat di
  band gelap, jadi orang yang menyusuri halaman dengan Tab kehilangan jejak
  persis di tempat tombolnya. Dua konstanta `FOKUS` dan `FOKUS_GELAP` dipasang
  di seluruh tombol, tautan, dan tombol FAQ.


### Added

- **Daftar periksa onboarding untuk supervisor baru** (`OnboardingDialog`).
  Wizard lama hilang saat pindah ke React, dan `POST /v1/auth/onboarded` sejak
  itu tidak dipanggil siapa pun. Setiap langkah (sambungkan WhatsApp, isi
  playbook, atur pembayaran, tambah tim) dicentang dari keadaan sebenarnya;
  "Selesai" disimpan per akun di server. Migrasi `041` menandai semua akun lama
  sudah onboarded, jadi hanya pendaftar baru yang melihatnya.

- **Identitas akun Mayar di layar Settings.** Section "Tarik lead dari
  Mayar" sebelumnya cuma menampilkan label generik "Mayar" begitu
  terhubung — tidak ada cara tahu akun/bisnis Mayar MANA yang tersambung,
  beda dari OneDrive (nama file) atau Google Sheets (judul spreadsheet).
  Mayar tidak punya endpoint profil merchant publik, tapi API key-nya
  sendiri berbentuk JWT dan CLI resmi Mayar (`mayar whoami`) membaca
  identitasnya dari situ, bukan lewat panggilan API — ditiru dengan
  `decodeApiKeyIdentity()` di `src/mayar-sync.js` (murni parsing lokal,
  tidak ada request tambahan). Nama/email disimpan sekali saat connect
  (migrasi `037_mayar_account_identity.sql`) dan ditampilkan di section-nya.
  Best-effort: kalau key-nya bukan JWT atau klaimnya tidak dikenal, jatuh
  ke label generik seperti semula — tidak pernah gagal connect karena ini.

### Changed

- **Fitur yang dobel dijadikan satu.** Hasil audit 3 Okt: kemampuan yang sama
  tersebar di beberapa layar dengan perilaku yang saling berbeda.
  - **Halaman Admin dibubarkan.** Setelan AI pindah ke Settings → AI &
    Follow-up, jejak audit jadi tab Settings → Jejak Audit, brief dan file ke
    Latih AI. Daftar Tim (sudah ada di Settings) tidak lagi tampil dua kali.
    `/admin` dialihkan ke `/settings#ai`. Ubin status Admin yang menampilkan
    saklar dan model AI *global* — bertentangan dengan saklar company di
    bawahnya — ikut hilang. `GET /v1/admin/ai-settings` sekarang memisahkan
    saklar company (`enabled`) dari hasil akhirnya (`effective` + `reason`),
    dan layar menjelaskan kenapa AI berhenti walau saklarnya menyala.
  - **Latih AI (`/knowledge`) jadi satu rumah** dengan tab Playbook, Coach &
    simulasi (pindahan dari Settings), dan Brief & file (pindahan dari Admin).
    `/settings#coachSection` dialihkan ke `/knowledge#coach`.
  - **Playground Admin dihapus** (`/v1/admin/playground/*`, `/v1/admin/config`).
    Playground membangun prompt sendiri, jadi balasannya bukan yang diterima
    customer. Coach simulasi menggantikannya, dan sekarang ikut memakai alat
    yang sama dengan balasan WhatsApp sungguhan (alat Agnive Hub).
  - **Satu cara menugaskan lead.** Tombol "Teruskan ke tim penjualan" dan
    `POST /v1/chats/:id/assign` (teks bebas "Sales team", menimpa judul lead)
    dihapus; penugasan memakai routing ke agent seperti di panel inbox.
  - **Dialog Leads hanya mengirim yang berubah.** Dulu selalu menyimpan
    ringkasan (AI lalu menganggapnya dikoreksi manusia) dan stage (usulan AI
    terhapus), dan menutup diri walau simpan stage gagal. Daftar agent yang
    bisa dipilih juga mengikuti aturan inbox.
  - **Kontak dan Funnel dihapus dari nav.** Keduanya versi lemah dari Leads
    (direktori kontak) dan Pipeline (funnel).
  - **Paket & kuota satu definisi** (`lib/plan.ts`, `QuotaBar`): ambang 80/90%
    sama di banner inbox, kartu Paket, dan konsol platform. Kartu Paket kini
    menampilkan semua plafon (AI, anggota, nomor) dan tanggal akhir trial;
    plafon 0 berarti tanpa batas, bukan "500".
  - **Pack knowledge diubah dari konsol platform** (dulu hanya lewat SQL),
    dibatasi ke pack yang memang ada. Tanggal trial yang tidak valid ditolak
    400, bukan 500 dengan pesan Postgres mentah.
  - Komponen inbox `FollowUpSection` diganti nama `ManualFollowUp` supaya tidak
    tertukar dengan section Follow-up di Settings.
  - **Satu aturan "dipegang agent lain"** (`heldByOtherAgent` /
    `visibleToSession`) untuk inbox, Lead List, pipeline, dan gerbang chat —
    dulu ditulis ulang di setiap rute. Satu renderer Markdown sebaris
    (`InlineText`) dan satu fungsi inisial avatar untuk seluruh app.
  - **Satu helper untuk siklus hidup integrasi** (`registerIntegrationLifecycle`):
    sinkron, jeda, dan putus untuk OneDrive, Google Sheets, dan Mayar — dulu
    sembilan handler yang hanya berbeda nama fungsi dan pesannya.
  - **Satu hook notifikasi** (`useNotifications`) untuk lonceng dan halaman
    "lihat semua" (dulu tipe, pemuatan, dan "tandai dibaca lalu buka" disalin
    di keduanya; lonceng juga mengambil 30 item untuk menampilkan 8). Satu
    `dateLocale` di i18n menggantikan sepuluh ternary locale tanggal, dan satu
    `canSeeEntry()` untuk aturan tampil menu di rail dan sidebar.
  - Rute mati dihapus: `PATCH /v1/tasks/:chatId/status` (pengganti lamanya
    sudah dipakai semua klien) dan `GET /v1/coach/runs` (tidak ada pemanggil).
    Komponen `ui/card.tsx` yang tidak dipakai ikut dihapus.

### Fixed

- **Menu Agnive Hub tampil untuk supervisor di semua tenant**, padahal inbox Hub
  hanya berisi untuk company penerima salinan Hub — tenant lain membuka halaman
  yang selalu kosong. Sesi sekarang membawa `hubInbox`, dan menu mengikutinya.
- Cabang "khusus supervisor" (403) di Lead List yang tidak pernah bisa jalan
  dihapus.

- **Migrasi berlomba saat beberapa proses menyala bersamaan.** Proses kedua
  gagal di `INSERT schema_migrations` dan `connect()` melempar — itu sumber
  kegagalan "acak" test DB setiap kali ada migrasi baru, dan bisa mematikan
  container saat dua deploy bertumpuk. Migrasi sekarang di bawah advisory lock.
- **Agnive Hub diperketat.** Listing hanya untuk company penerima Hub atau yang
  alat Hub-nya dinyalakan; slug divalidasi (`%2E%2E` tidak lagi sampai ke
  Insight); feed Insight dibaca dengan plafon 5 MB, JSON rusak tidak lagi jadi
  500, dan hasilnya di-cache 60 detik. `hub_list_threads` menyaring di database
  (dulu 100 terbaru lalu disaring, sehingga thread lama hilang);
  `hub_read_thread` tidak lagi mengirim email pendana; `hub_draft_reply`
  memakai kuota AI jadi hanya ditawarkan ke koneksi berizin tulis.
- **Panggilan model AI tanpa batas waktu.** Sekarang 60 detik per model.
- **Nginx `agnee.agnive.co` memakai batas body bawaan 1 MB** sementara webhook
  Insight menerima 2 MB. Sekarang 4 MB.

- **Lead Mayar tidak tergabung ke chat `@lid`, jadi customer yang sama tampil
  dua kali di Lead List.** Penggabungan memakai digit id samaran `@lid`, bukan
  nomor HP-nya. Sekarang lewat `lid_phone_map`.
- **Nomor luar negeri dari Mayar dirusak** (`+65 9123 4567` jadi
  `626591234567`). Hanya nomor lokal Indonesia yang diberi 62.
- **Menghapus nomor Cloud API terakhir tidak mengembalikan provider ke WhatsApp
  Web**, jadi semua pengiriman berikutnya gagal. Penghapusan nomor juga
  sekarang tercatat di jejak audit.
- **Error 5xx membawa pesan mentah (termasuk Postgres) ke browser.** Ada error
  handler sekarang; detailnya hanya di log. Error integrasi yang berasal dari
  database tidak lagi diteruskan apa adanya.
- **Produksi bisa menyala tanpa `CREDENTIALS_ENCRYPTION_KEY`** (integrasi lalu
  gagal di tengah jalan), dan proses MCP bisa menyala dengan `API_KEY` bawaan
  pengembangan. Keduanya sekarang menolak menyala.
- **Webhook Insight dan Meta menampung body sebesar apa pun ke memori** sebelum
  batas Fastify berlaku. Sekarang dibatasi saat dibaca (413).
- **Upload 20–25 MB mendapat halaman 413 HTML dari Nginx**, bukan pesan app.
  Batas multipart diturunkan ke 19 MB, di bawah batas Nginx.

- **[KEAMANAN] Rate limit dan kunci login MCP bisa dilewati, sekaligus bisa
  dipakai mengunci semua orang.** `mcp-http` memakai entri X-Forwarded-For
  paling kiri — kiriman klien — jadi header palsu memberi ember baru tiap
  permintaan. Sebaliknya semua login MCP sampai di backend dari IP container
  yang sama: 10 password salah dari satu orang mengunci login MCP semua user
  15 menit. Sekarang X-Real-IP / entri paling kanan (yang ditambahkan Nginx),
  alamat itu diteruskan ke backend, dan 429 dari backend tampil sebagai "terlalu
  banyak percobaan", bukan "password salah".
- **[KEAMANAN] Pendaftaran OAuth client MCP tanpa batas.** Sekarang 10 per jam
  per alamat, plafon 1000 client, dan client yang tidak pernah dipakai login
  dibuang setelah sehari.
- **[KEAMANAN] Formula injection di ekspor CSV dan OneDrive.** Pesan customer
  berawalan `= + - @` bisa dieksekusi sebagai formula saat file dibuka. Sekarang
  diberi apostrof (`src/formula-guard.js`); nomor HP dan angka tidak disentuh.
  Google Sheets (RAW) dan XLSX (`inlineStr`) memang sudah aman.
- **Anonimisasi salinan Agnive Hub bisa terbalik.** Kiriman lama yang datang
  terlambat mengisi lagi data pribadi dan menghapus `anonymized_at`. Sekarang
  anonimisasi permanen, keadaan yang lebih lama tidak menimpa yang lebih baru,
  dan pesan yang hilang di sumber ikut dihapus.
- **Nomor Cloud API tidak dihitung ke plafon `maxWhatsapp`.** Satu pemeriksaan
  `whatsappCapacityError()` sekarang dipakai QR, tambah nomor, dan Cloud API
  (memperbarui token nomor yang sudah ada tidak dihitung).
- **Agent yang mengetik `/admin` atau `/knowledge` mendarat di halaman penuh
  error.** Kedua rute sekarang mengalihkan agent ke inbox.
- **Supervisor bisa mengganti password, peran, atau menonaktifkan supervisor
  lain.** Sekarang hanya owner; tombolnya di Settings → Tim ikut disembunyikan.
- **Jendela kirim follow-up dipaku ke Asia/Jakarta**, sementara SLA memakai
  `companies.timezone`. Follow-up sekarang memakai zona company juga.

- **[KEAMANAN] Akun siapa pun bisa diambil alih lewat "tambah anggota tim".**
  Baris `users` dipakai bersama semua company, dan `createTeamMember`
  meng-upsert email yang sudah terdaftar — termasuk menimpa password-nya.
  Siapa pun bisa mendaftar sendiri (paket `company` menjadikannya supervisor),
  menambah "anggota" dengan email orang lain, lalu login sebagai orang itu di
  company miliknya — atau ke `/superhuman` kalau korbannya platform admin.
  Sekarang email yang hidup di company lain atau milik staf platform ditolak
  (409); hanya anggota yang memang milik company ini sendiri (mis. agent yang
  dinonaktifkan lalu diaktifkan lagi) yang boleh di-reset. `PATCH
  /v1/team/members/:id` juga menolak mengubah nama/email/password akun yang
  dipakai di company lain, dan perubahan anggota sekarang tercatat di jejak
  audit (`team.member_updated`, nama kolomnya saja). Data produksi sudah
  diperiksa: tidak ada akun dengan keanggotaan di lebih dari satu company,
  jadi celah ini belum pernah terpakai.
- **Menonaktifkan anggota tim selalu gagal.** `deactivateTeamMember` menulis
  status `'inactive'`, padahal CHECK di migrasi 002 hanya mengenal
  `invited/active/suspended` — seluruh transaksi dibatalkan. Sekarang
  `'suspended'`.
- **Menutup/membekukan company dari konsol platform tidak berpengaruh apa pun.**
  `companies.status` ditulis `/superhuman` tapi tidak dibaca siapa pun. Sekarang
  login, sesi berjalan, gerbang AI, dan sweeper (follow-up, SLA, OneDrive,
  Google Sheets, Mayar) melewati company yang statusnya bukan `active`.
- **Knowledge pack bisa jatuh ke milik customer lain.** Dua resolver kembar
  jatuh ke `KNOWLEDGE_CLIENT` (bawaan `'bzone'`) setiap kali pembacaan company
  gagal. Disatukan jadi `knowledgeClientOf()`; dengan database, jatuhnya ke pack
  netral `agnee`. `KNOWLEDGE_CLIENT` sekarang hanya untuk mode tanpa database.
- **Insight webhook punya company bawaan `'agnive'`.** Melanggar aturan tanpa
  tenant bawaan: di server lain, pendaftar pertama bernama "Agnive" menerima
  data funder. `INSIGHT_WEBHOOK_COMPANY` sekarang wajib — kosong berarti pintu
  tertutup (404). `resolveCompanyId` juga mendahulukan kecocokan id atas slug.
- **Pesan penutup saat chat dikembalikan ke AI tidak terkirim untuk company
  Cloud API.** Route routing memanggil WhatsApp Web langsung; sekarang lewat
  `sendOutbound` seperti semua pengiriman lain.
- **Tombol Tugas dan Pipeline di rail inbox tidak melakukan apa-apa** (juga di
  bar bawah ponsel). Rail sekarang pindah ke rute mana pun dari daftar nav
  bersama, bukan dari daftar `case` yang ditulis ulang.
- **Dialog pairing nomor kedua menampilkan keadaan nomor utama — dan "Ganti
  nomor" di sana memutus nomor utama.** `GET /v1/whatsapp/status` menerima
  `?connectionId=` dan mengembalikan `connectionId`-nya; dialog memakai keadaan
  nomornya sendiri, logout mengirim `connectionId`, dan event SSE dari nomor
  lain tidak lagi menimpa status header inbox.

- **Halaman login/signup tidak punya mata tampil/sembunyi di field password**
  (semua form lain yang punya secret — API key, client secret, dll — sudah
  punya ini). Ditambahkan `PasswordField` di `LoginView.tsx`, pola yang sama
  dengan `SecretField` di settings.
- **Panel notifikasi (lonceng) meluncur keluar layar, kepotong jadi bentuk
  aneh di pojok.** Panelnya dianchor `absolute right-0` ke wrapper bell-nya
  sendiri, dan wrapper itu hidup di dalam rail navigasi sempit yang menempel
  di tepi layar (sidebar kiri maupun bottom bar mobile). Panel selebar
  320px yang dianchor ke wrapper sesempit itu terdorong sampai `x: -259px`
  — jauh di luar viewport, cuma sisa sudut membulatnya yang kelihatan. Rail
  versi mobile juga punya `overflow-hidden` yang ikut memotongnya. Posisi
  sekarang dihitung dari rect tombol bell dan dirender `position: fixed`
  (pola yang sama dengan tooltip sidebar di `AppSidebar.tsx`), jadi lolos
  dari clipping ancestor dan selalu di dalam viewport — termasuk membuka ke
  atas otomatis kalau bell-nya dekat tepi bawah layar.
- **Panel notifikasi tidak memakai token desain app.** `rounded-xl`/`bg-white`/
  `shadow-lg` yang lepas dari sistem, beda dengan Card/Dialog/halaman lain yang
  semuanya `rounded-panel`/`bg-card`/`shadow-panel`. Disamakan.
- **Rotasi nomor bisa menempelkan percakapan baru ke nomor yang tidak bisa
  mengirim — permanen.** Pemilihan nomor menyaring `is_active` saja, sementara
  kembaran Cloud API-nya sudah menuntut `status = 'connected'`. Karena
  percakapan yang sudah menempel **tidak pernah dipindah** (balasan dari nomor
  lain terbaca sebagai chat dari orang asing di sisi customer dan riwayatnya
  pecah), satu pilihan yang salah berarti percakapan itu tidak bisa dibalas
  selamanya. Di produksi hari ini tiga dari empat company nomornya persis dalam
  keadaan itu — `waiting_for_qr` atau `disconnected` tapi tetap `is_active`.
  Kesiapan sekarang dibaca dari keadaan hidup di manager, bukan dari kolom
  `status` di database yang bisa tertinggal. Kalau tidak ada satu pun nomor
  siap, percakapan itu **sengaja tidak ditempelkan ke mana pun**: menempel ke
  nomor mati sekarang berarti tidak akan pernah bisa dibalas walau nanti ada
  nomor sehat.
- **Gagal kirim tidak lagi diam.** Kalau nomor yang memegang percakapan sedang
  tidak tersambung, pengiriman dulu jatuh ke `sendTextForUi(undefined, …)` dan
  pesannya tidak menyebut apa pun tentang penyebabnya. Sekarang gagal dengan
  menyebut nomor mana yang perlu disambungkan lagi, plus alasan kenapa
  percakapannya tidak dipindahkan ke nomor lain.

### Added

- **Integrasi Mayar sebagai sumber lead ke-5 di Lead List** (Pengaturan →
  Ekspor Data → Tarik lead dari Mayar). Customer dan transaksi Mayar
  (webinar, ebook, payment link) sekarang muncul di Lead List, per company —
  satu supervisor tempel API key sekali, seluruh tim company itu kebagian
  datanya, terisolasi penuh dari company lain (pola yang sama dengan
  OneDrive/Google Sheets sync). Kalau nomor HP-nya cocok dengan chat
  WhatsApp yang sudah ada, digabung jadi satu baris ("Sumber: WhatsApp +
  Mayar") alih-alih duplikat; kalau tidak, tetap tampil sendiri ("Sumber:
  Mayar") — tanpa "Buka di Inbox"/"Edit" (belum ada percakapan WhatsApp),
  tapi tetap bisa "Buka di WhatsApp" karena nomornya sudah diketahui.
  Migrasi `036_mayar_leads.sql`, service sinkron di `src/mayar-sync.js`.
  API key divalidasi ke Mayar dulu sebelum disimpan (ditolak dengan pesan
  jelas kalau salah), dan terenkripsi di database sama seperti kredensial
  integrasi lain. Memutuskan integrasinya TIDAK menghapus lead yang sudah
  masuk. Sinkron manual lewat tombol "Sync now"; belum ada jadwal otomatis
  berkala (dianggap nice-to-have, bisa ditambah nanti kalau perlu).
- **Halaman "Lihat semua notifikasi"** (`/notifications`). Dropdown lonceng
  cuma menampilkan 8 notifikasi terbaru, sekarang dengan tautan ke halaman
  penuh yang menarik sampai 100 (batas server). Data dan aksi (tandai semua
  terbaca, buka percakapan) sama persis dengan dropdown, cuma tempatnya beda.
- **Saklar rotasi nomor** (Pengaturan → Nomor WhatsApp). Sebelumnya rotasi
  selalu hidup begitu sebuah company punya lebih dari satu nomor aktif, tanpa
  cara mematikannya — padahal ada saat orang ingin semua percakapan baru keluar
  dari satu nomor: nomor kedua baru dipasang dan belum mau dipakai, atau satu
  nomor sedang bermasalah di sisi WhatsApp dan ingin diistirahatkan tanpa
  dicabut dari rotasi. Default menyala, jadi perilaku company yang sudah ada
  tidak berubah diam-diam. Migrasi `035_rotation_toggle.sql`.
  Logika pemilihannya dipindah ke `src/rotator.js` sebagai fungsi murni
  (kesiapan nomor dioper, bukan dibaca sendiri dari manager) dengan delapan tes
  — termasuk kasus yang jadi akar bug ini: nomor paling ringan yang belum siap
  harus dilewati, bukan dipakai.

### Added

- **Jejak audit tidak lagi merekam satu tindakan saja.** Sejak migrasi 031
  tabelnya dipakai, tapi hanya oleh `lead.open_in_whatsapp` — mengunduh seluruh
  daftar customer, mengubah rekening tujuan pembayaran, memutus nomor
  perusahaan, dan mengubah siapa yang punya akses tidak meninggalkan baris apa
  pun. Sekarang sembilan jenis tindakan tercatat: `contacts.exported`,
  `payment.changed`, `whatsapp.disconnected`, `team.member_added`,
  `team.role_changed`, `team.member_removed`, `integration.connected`,
  `integration.disconnected`, dan yang sudah ada sebelumnya.
  Kriterianya sama seperti baris pertama tabel itu: yang dicatat adalah
  tindakan yang **akibatnya tidak bisa ditelusuri dari dalam Agnee sendiri** —
  data yang pindah keluar, uang yang bisa diarahkan, akses yang berubah,
  layanan yang dihentikan. Pekerjaan sehari-hari sengaja tidak dicatat, dan
  satu contoh konkretnya: rute JSON `/v1/export/contacts` TIDAK dicatat karena
  itu yang dipanggil halaman Lead List setiap kali dibuka — jejak yang memuat
  segalanya sama tidak bergunanya dengan jejak yang kosong. Yang dicatat hanya
  unduhan XLSX dan CSV, yaitu saat file benar-benar keluar.
  **`payment.changed` mencatat NAMA kolom yang berubah, bukan isinya.** Jejak
  audit dibaca lewat API oleh setiap supervisor, jadi menaruh nomor rekening di
  sana menambah tempat kebocoran baru — padahal yang perlu ditelusuri cuma
  "siapa mengubah rekening, kapan". Ada tes yang memastikan nomor rekening
  tidak muncul di baris auditnya, dan itu diverifikasi juga terhadap data
  sungguhan.
  **Kartu audit di Admin dulu memaku `?action=lead.open_in_whatsapp`**, jadi
  tindakan baru tidak akan pernah terlihat di sana walau barisnya ada di
  database. Sekarang semuanya ditampilkan dengan label yang bisa dibaca orang
  (ID dan EN), plus penyaring per jenis tindakan — karena pertanyaan supervisor
  biasanya spesifik: "siapa yang mengunduh daftar customer bulan ini".
  Enam tes baru, empat di antaranya terbukti gagal terhadap kode sebelum ini.
  Diverifikasi di peramban dengan akun sungguhan: kartunya menampilkan
  ketiga tindakan uji, penyaringnya menyempitkan ke satu jenis, dan nomor
  rekening yang dipakai saat menguji tidak muncul di mana pun.

### Added

- **SLA tugas: pemberitahuan saat customer menunggu terlalu lama.** Notifikasi
  penugasan (migrasi 031) hanya berbunyi saat tugas BERPINDAH; tugas yang sudah
  dipegang lalu dibiarkan tidak pernah membunyikan apa pun, dan satu-satunya
  cara mengetahuinya adalah membuka daftar tugas — yang justru tidak dilakukan
  orang yang sedang sibuk.
  Yang dihitung adalah **waktu sejak pesan customer terakhir yang belum dibalas
  manusia**, bukan sejak tugas ditugaskan: tugas yang sudah dibalas dan tinggal
  menunggu jawaban customer tidak menahan siapa pun, jadi tidak pantas dihitung
  telat. Balasan AI tidak menghentikan hitungan — chat yang sudah diserahkan ke
  manusia tapi masih dijawab AI bukan berarti orangnya sudah menangani.
  Waktunya dihitung dalam **jam kerja** (09:00–18:00, Senin–Sabtu, zona waktu
  masing-masing company yang memang sudah tersimpan sejak migrasi 002), bukan
  waktu dinding. Tanpa itu, chat yang masuk jam 22:00 sudah telat 11 jam saat
  tim datang pagi, seluruh papan merah setiap hari, dan papan yang selalu merah
  berhenti dibaca.
  Ambangnya per prioritas — urgent 15 menit, high 30 menit, normal 2 jam, low 8
  jam — memakai kolom `priority` yang sudah ada. Lewat ambang: pemegang tugas
  diberi tahu. Lewat dua kali ambang: supervisor ikut diberi tahu, karena
  tugas yang benar-benar terlantar harus sampai ke orang yang bisa
  memindahkannya. Masing-masing hanya sekali per penantian.
  Migrasi `034_task_sla.sql` menambahkan jenis notifikasi `sla` dan dua stempel
  di `conversation_routing`. Stempelnya menyimpan **waktu pesan yang sedang
  ditunggu**, bukan bendera benar/salah: dengan begitu penantian baru (customer
  mengirim lagi setelah dibalas) memasang ulang SLA-nya sendiri tanpa ada yang
  perlu membersihkan kolomnya, dan tidak ada balapan antara penjadwal yang
  menulis dan agent yang membalas.
  Hitungan jam kerjanya murni dan diuji sendiri (`src/sla.js`, 13 tes): lintas
  akhir pekan, sebelum jam buka, setelah jam tutup, dan zona waktu selain
  Jakarta. Perilaku penjadwalnya diuji terpisah (8 tes) — termasuk bahwa satu
  tugas dengan data rusak tidak menghentikan pemeriksaan tugas lain.
  Diverifikasi juga terhadap PostgreSQL sungguhan, bukan hanya tiruan: satu
  percakapan uji dibuat, ditemukan query, menghasilkan satu notifikasi, stempel
  tersimpan, putaran kedua diam, lalu datanya dihapus lagi.
  Putaran pertama di produksi memeriksa 4 tugas, memperingatkan 3, dan
  mengeskalasi 3 — ketiganya sudah menunggu 18–29 **jam kerja**, yaitu dua
  sampai tiga hari kerja, dan semuanya dipegang satu orang yang sama. Tidak ada
  yang mengetahuinya sampai fitur ini hidup.
  Satu pengerasan yang muncul dari pemeriksaan produksi itu: stempel yang
  ditulis balik selalu beberapa ratus mikrodetik lebih tua dari pesan yang
  ditandainya, karena PostgreSQL menyimpan mikrodetik sementara `Date`
  JavaScript hanya milidetik (terukur 814 dan 384 mikrodetik). Hari ini
  perbandingannya tetap imbang karena kedua nilai terpotong oleh driver yang
  sama — tapi kalau itu bergeser sedikit saja, notifikasi yang sama dikirim
  ulang setiap lima menit, dan lonceng yang berbunyi terus adalah lonceng yang
  dimatikan orang. Perbandingannya sekarang memakai toleransi satu detik yang
  ditulis eksplisit, bukan bergantung pada kebetulan.

### Added

- **Halaman Kebijakan Privasi (`/privasi`) dan Syarat & Ketentuan
  (`/ketentuan`).** Keduanya publik tanpa sesi — orang memutuskan mau mendaftar
  atau tidak justru sebelum punya akun — dan tautannya sekarang ada di footer
  halaman depan, menggantikan catatan "belum ada halamannya".
  Isinya diturunkan dari apa yang sistem ini benar-benar lakukan, bukan dari
  template: daftar data mengikuti tabel yang ada di `db/migrations`, daftar
  pihak ketiga mengikuti endpoint yang benar-benar dipanggil `src/`, dan lokasi
  penyimpanan mengikuti tempat produksi berjalan. Yang muncul dari penelusuran
  itu dan sebelumnya tidak pernah tertulis di mana pun: **server produksi ada
  di UpCloud Singapura, jadi data pelanggan disimpan di luar Indonesia** —
  keterangan yang wajib ada dan sekarang disebut terus terang. Begitu juga
  Google Fonts, yang membuat alamat IP pengunjung sampai ke server Google.
  Dua hal yang sengaja TIDAK dijanjikan berlebihan: kami tidak mengaku bisa
  bicara atas nama penyedia model soal pelatihan data (yang kami janjikan hanya
  bahwa kami sendiri tidak memakainya untuk melatih model kami), dan Syarat &
  Ketentuan menyebut apa adanya bahwa jalur QR memakai WhatsApp Web yang tidak
  resmi, bisa berhenti bekerja, dan nomor bisa diblokir Meta — risiko yang
  harus diketahui orang sebelum membayar, bukan sesudah.
  Keputusan yang diambil Hanny: entitas ditulis "Agnive"; kanal permintaan data
  `privasi@agnive.co`; data dihapus 90 hari setelah akun ditutup; pengembalian
  dana penuh dalam 7 hari sejak pembayaran pertama.

### Outstanding

- **`privasi@agnive.co` belum dibuat.** Halaman privasi menyebutnya sebagai
  kanal resmi dan menjanjikan jawaban dalam 7 hari kerja. Alamat itu harus ada
  dan dipantau (atau diteruskan ke kotak yang dibaca) **sebelum** halaman ini
  dipromosikan — halaman privasi yang menyebut alamat mati lebih buruk daripada
  yang menyebut alamat biasa.
- **Penghapusan 90 hari belum punya mekanismenya.** Tidak ada satu pun rutin
  penghapusan otomatis di kode hari ini, dan belum ada alur "menutup akun" sama
  sekali; janji 90 hari itu baru bisa ditagih saat ada akun pertama yang
  ditutup. Bangun jalurnya sebelum itu terjadi, bukan sesudah.

### Security

- **Pairing WhatsApp sekarang urusan supervisor.** Tiga rute terbuka untuk
  agent mana pun di company: `GET /v1/whatsapp/qr`,
  `POST /v1/whatsapp/qr-refresh`, dan `POST /v1/whatsapp/logout`. Yang paling
  berat justru bukan QR-nya — **`logout` membuat satu agent bisa memutus nomor
  WhatsApp perusahaan dan menghentikan seluruh percakapan masuk maupun keluar
  untuk semua orang**, dan itu baru terlihat saat memasang pagar untuk QR-nya.
  QR sendiri cukup berbahaya: siapa pun yang memegangnya bisa memindainya
  dengan WhatsApp pribadinya, dan sejak itu nomor pribadi itulah yang terpasang
  di Agnee — chat pribadinya masuk ke inbox perusahaan, percakapan perusahaan
  berhenti. `GET /v1/whatsapp/status` sengaja TETAP terbuka: header inbox
  menampilkan status koneksi, dan itu memang perlu dilihat agent.
  Tombolnya di header memang sudah disembunyikan untuk agent, tapi dialognya
  masih bisa dibuka lewat URL `?connect=<id>`, dan rutenya terbuka untuk
  siapa pun yang memanggilnya langsung. UI-nya disamakan dengan server:
  agent yang membuka dialog itu sekarang melihat keterangan bahwa pairing
  dilakukan supervisor, bukan QR yang gagal dimuat atau tombol yang mati.
  Diverifikasi di peramban dengan dua akun: agent melihat keterangan itu dan
  tidak memanggil satu pun rute yang digerbang; supervisor tetap mendapat QR
  seperti biasa.

### Changed

- **Deploy tidak lagi bisa "berhasil separuh" tanpa ketahuan.** Run
  21 Sep untuk `abe470f` gagal dengan `Broken pipe` (exit 255) setelah
  13 menit. Penyebabnya berlapis: `node:22-bookworm-slim` dipakai lewat tag
  mengambang, upstream me-retag-nya, digest berubah, dan itu membatalkan layer
  `apt-get install chromium` yang biasanya dari cache — jadi Chromium diunduh
  ulang dari `deb.debian.org` yang sedang merangkak (paket `systemd` 3 MB
  butuh ~206 detik), sampai koneksi SSH-nya putus di tengah build.
  Yang paling berbahaya bukan gagalnya, tapi **bagaimana** ia gagal:
  `git pull` sudah berhasil di detik ke-7, rantai `&&`-nya baru putus di
  `docker compose build`, jadi `up -d` tidak pernah jalan. Selama 19 menit
  berikutnya `git rev-parse HEAD` di server menjawab commit baru sementara
  container masih melayani yang lama — dan yang memperbaikinya cuma kebetulan
  ada push berikutnya. Ini pola yang sama dengan `a2239f1` pada 18 Sep.
  Tiga perbaikan: (1) base image **dipaku ke digest**, jadi retag upstream
  tidak lagi membatalkan layer Chromium yang mahal dan naik versi jadi
  keputusan sadar; (2) `ServerAliveInterval=30` / `ServerAliveCountMax=20` di
  perintah ssh, memberi 10 menit tanpa balasan sebelum menyerah; (3) langkah
  **verifikasi**: commit yang membangun image ditanam sebagai `/app/.git-sha`,
  dan setelah `up -d` setiap container ditanya langsung apakah isinya memang
  commit itu — "perintahnya tidak error" bukan bukti kode baru sudah dilayani.
  Langkah di server pindah dari satu baris di dalam workflow ke
  `deploy/remote-deploy.sh`, supaya bisa dibaca dan diubah lewat review biasa.
  Mekanisme barunya diuji di server: `ARG` sebelum `FROM` dengan digest pin
  membangun dan menanam SHA yang benar (terbaca sebagai user `node`), dan
  jalur gagalnya diuji terhadap container produksi yang belum punya sidik jari
  itu — keduanya dilaporkan mismatch dan keluar dengan kode 1.

- **Plafon aliran SSE dihitung per company, bukan satu angka untuk seluruh
  server.** `SSE_MAX_CLIENTS = 50` berlaku global, jadi company yang ramai
  menghabiskan jatah company lain: pelanggan yang tidak melakukan apa pun
  kehilangan pembaruan realtime karena tetangganya membuka banyak tab. Sekarang
  25 aliran per company (satu aliran per tab peramban) yang menggigit lebih
  dulu — yang kena batas adalah yang menyebabkannya — dengan plafon global 200
  di atasnya untuk melindungi proses, sengaja jauh di atas plafon per company
  supaya satu tenant tidak bisa mencapainya sendiri. Pesan penolakannya juga
  dibedakan: "terlalu banyak tab terbuka untuk perusahaan ini" dan "server
  sedang penuh" adalah dua keadaan berbeda dengan tindakan berbeda.

### Changed

- **Agent yang mengintip chat yang belum diambil tidak mengirim centang
  biru.** Membuka chat di inbox memanggil `mark-read`, dan di produksi itu
  berarti `sendSeen()` — centang biru ke customer. Untuk agent yang membuka
  percakapan yang belum dipegang siapa pun, itu janji yang tidak ditepati:
  customer melihat pesannya "sudah dibaca" lalu menunggu jawaban, padahal yang
  terjadi cuma seseorang mengintip sebentar dan menutupnya lagi — dia belum
  memutuskan mau menanganinya atau tidak. Rutenya sekarang menjawab
  `200 {"seen": false, "reason": "unclaimed"}` tanpa memanggil `sendSeen`, dan
  badge unread-nya tetap menyala walau chatnya terbuka di layar: percakapannya
  memang masih menunggu seseorang.
  **Supervisor tidak berubah** — inbox itu memang miliknya, dia yang menyisir
  percakapan masuk dan membagikannya, jadi "supervisor sudah membacanya" sama
  saja dengan "perusahaan sudah membacanya". Kalau dia pun tidak menandai,
  badge inbox tidak akan pernah bisa dibersihkan oleh siapa pun yang berhak
  membersihkannya. Chat yang **sudah** diambil juga tidak berubah, dan
  membalas tetap ikut menandai sudah dibaca (`sendTextForUi` memanggil
  `sendSeen` sendiri) untuk semua — di situ memang ada orang atau AI yang
  menjawab, jadi centangnya jujur.
  UI ikut disamakan: badge baru diturunkan setelah server memastikan
  `seen: true`. Dulu ia diturunkan optimistis sebelum jawaban datang, yang
  untuk kasus agent di atas berarti badge melompat balik begitu daftarnya
  dimuat ulang.

### Fixed

- **Agent membuka chat yang belum diambil siapa pun dan dapat tiga 403.**
  Membuka percakapan yang belum dipegang siapa pun memicu tiga
  `403 Forbidden` untuk `POST /v1/chats/:chatId/mark-read` di console peramban,
  sementara semua GET-nya (messages, notes, lead, summary, routing) 200.
  Penyebabnya gerbang "ambil alih dulu": aturannya sengaja *membaca boleh,
  menulis harus mengambil alih*, dan `mark-read` kebetulan sebuah POST jadi ia
  ikut tertolak. Menandai-sudah-dibaca sekarang mengikuti aturan MEMBACA,
  bukan MENULIS: ia pembukuan dari membaca, bukan aksi baru, dan membaca chat
  itu memang sudah diizinkan. Rutenya yang memutuskan apa yang pantas
  dilakukan (lihat catatan centang biru di atas), bukan UI yang menebak-nebak
  kapan boleh memanggilnya.
  Pengecualiannya sempit dan tidak melonggarkan apa pun yang lain — **membalas
  tetap harus mengambil alih dulu**, dan percakapan yang dipegang agent lain
  tetap tertutup rapat, termasuk untuk mark-read.
  Diverifikasi di localhost (demo mode, port 4100), lewat API dan di peramban:
  agent membuka chat yang belum diambil → mark-read 200 `seen: false`, badge
  tetap 2, tidak ada baris merah di console; chat sudah diambil → `seen: true`,
  badge 2 → 0; supervisor di chat yang belum diambil → `seen: true`, badge
  2 → 0; `POST notes` dan `POST /v1/messages/send` tetap 403; mark-read ke chat
  milik agent lain tetap 403.

- **Healthcheck melaporkan sehat selama database mati.** Rute `/health` selalu
  menjawab 200, dan `docker compose` hanya melihat status HTTP-nya — itulah
  sebabnya container dilaporkan `healthy` selama 16 jam pada 21 Sep sementara
  app melayani tanpa database sama sekali, dan yang pertama tahu adalah orang
  yang tidak bisa login. Sekarang database yang seharusnya hidup tapi tidak
  menjawab membuat rute ini 503. Kondisinya juga **diukur**, bukan dibaca dari
  bendera: `database.connected` dulu dipasang sekali di `connect()` dan tidak
  pernah ditinjau lagi, jadi Postgres yang mati setelah app menyala tetap
  dilaporkan tersambung selamanya. `ping()` menjalankan `SELECT 1` (hasilnya
  di-cache 5 detik supaya pemantau tidak jadi beban sendiri) dan mengoreksi
  benderanya dua arah — termasuk kembali hidup saat databasenya pulih. Pesan
  error pg hanya masuk log, tidak ikut ke jawaban: `/health` terbuka tanpa
  autentikasi dan error pg kadang memuat host, user, dan nama database.
  Database yang memang sengaja tidak dipakai (demo/lokal) tetap 200 — di sana
  ketiadaan DB bukan kerusakan.
- **Login menjawab "Email atau password salah" untuk kerusakan kita sendiri.**
  Kalau database yang seharusnya ada sedang putus, login jatuh ke fallback
  admin dan menolak setiap pengguna asli dengan pesan yang menyalahkan
  orangnya — persis yang dilihat semua orang selama outage 21 Sep. Sekarang
  kondisi itu menjawab 503 "Layanan sedang bermasalah, bukan password", dan
  fallback admin pun tidak membuka pintu selama database aktif tapi putus.
  Fallback tetap sah kalau memang tidak ada database sama sekali (demo/lokal).

### Changed

- **Paket yang berhenti sekarang mematikan SEMUA jalur AI, bukan cuma balasan
  otomatis.** Sebelumnya hanya `generateAutoReply()` yang memeriksa
  `planStatus === 'suspended'`; ringkasan percakapan, coach, simulate,
  playground, dan playbook chat/compile tetap memanggil model, jadi perusahaan
  yang sudah tidak membayar tetap menghasilkan tagihan OpenRouter untuk kita.
  Pemeriksaannya pindah ke `getCompanyAi()` yang sudah dipanggil kedua belas
  jalur itu, jadi tertutup sekaligus, bukan satu per satu. Rutenya juga
  berhenti menyalahkan hal yang salah: "paketnya berhenti" dan
  "OPENROUTER_API_KEY belum diisi" dua masalah berbeda dengan dua tindakan
  berbeda, dan sebelumnya keduanya dijawab dengan kalimat yang sama.
- **Playground dapat rem yang sama dengan coach dan playbook** (per company,
  per jam). Itu satu-satunya rute AI yang sebelumnya tanpa batas apa pun.
- **Kuota "Pesan AI bulan ini" tetap berarti pesan ke customer** — keputusan
  Hanny, 21 Sep. Ringkasan percakapan (di produksi 199 panggilan berbanding 62
  balasan otomatis — tiga kali lebih sering) dan alat internal sengaja TIDAK
  menagih kuota, supaya angka yang dilihat pelanggan tetap berarti pekerjaan
  yang sampai ke customer-nya. Biayanya tidak hilang dari pandangan: semua
  panggilan LLM tercatat di `ai_usage_logs` lengkap dengan company dan purpose,
  dan terlihat per purpose di konsol `/superhuman`. Yang menahan jalur-jalur
  itu sekarang status paket dan rate limit, bukan kuota.

### Security

- **Rate limit login berlaku untuk seluruh platform, bukan per IP.** Di
  produksi app berada di belakang Nginx, tapi `TRUST_PROXY` tidak pernah diisi,
  jadi `request.ip` adalah IP gateway Docker untuk SETIAP permintaan — satu
  ember rate limit untuk semua tenant. Sepuluh login gagal dari siapa pun,
  termasuk pemindai otomatis yang tiap hari mengetuk server, mengunci login
  semua pelanggan selama 15 menit tanpa perlu satu akun pun.
  `.env.example` sudah memperingatkan hal ini sejak lama; yang tidak ada adalah
  apa pun yang menegakkannya. Sekarang defaultnya di kode
  (`127.0.0.1,::1,172.16.0.0/12` — loopback dan bridge Docker), bukan "mati",
  jadi deployment baru tidak bisa lagi salah diam-diam. Header
  `X-Forwarded-For` tetap diabaikan kalau permintaannya datang langsung, bukan
  dari alamat proxy di daftar itu.
  Bentuk nilainya ternyata menentukan dan tidak bisa ditebak dari dokumentasi
  — diukur pada Fastify 5.12.1: `TRUST_PROXY=1` (hitungan hop) **tidak
  memperbaiki apa pun**, `request.ip` tetap IP proxy; `TRUST_PROXY=true`
  malah lebih buruk karena memakai entri paling kiri yang dikirim klien, jadi
  satu header palsu per permintaan sudah cukup melewati rate limit. Keduanya
  sekarang menulis peringatan di log saat start.
- **Pack knowledge pelanggan lain bisa dibaca lewat Playground.**
  `/v1/admin/config` menyodorkan daftar SELURUH pack (bZone, Trader's
  Mastermind, Agnee) ke dropdown Admin setiap supervisor, dan
  `/v1/admin/playground/auto-reply` menerima pack mana pun dari daftar itu.
  Supervisor satu pelanggan tinggal memilih pack pelanggan lain lalu membaca
  FAQ, harga, funnel, dan reply policy-nya lewat jawaban AI. Kode sendiri
  sudah menyebut pack ini proprietary per pelanggan (`ENTITLEMENT_FIELDS`),
  hanya saja tidak ada yang memeriksanya. Sekarang pelanggan hanya melihat dan
  hanya boleh memakai pack miliknya; staf platform (`is_platform_admin`) tetap
  bisa memilih semuanya untuk menguji. Gerbangnya sengaja berjalan **sebelum**
  cek "OpenRouter aktif": kalau sesudahnya, jawaban untuk pack orang lain
  berubah-ubah mengikuti status LLM, dan itu sendiri sudah membocorkan bahwa
  pack itu ada. Pemilih pack hilang dari UI untuk pelanggan, karena tidak ada
  lagi yang bisa dipilih.
  Keduanya ditemukan lewat audit ulang 21 Sep — audit 20 Sep tidak
  meninggalkan laporan, jadi tidak ada yang tahu apa yang sudah dan belum
  diperiksa.

### Fixed

- **Produksi melayani 16 jam tanpa database — semua login pengguna asli
  ditolak "Email atau password salah".** Perbaikan sebelumnya menjadikan
  `connectionString: ''` berarti "matikan DB", supaya satu test demo-mode
  tidak diam-diam menyentuh Postgres CI. Tapi `''` persis yang dikirim
  produksi: Compose mengoper `PGHOST`/`PGUSER`/`PGPASSWORD` dan membiarkan
  `DATABASE_URL` kosong, jadi `config.databaseUrl` di sana memang string
  kosong. Sejak deploy 21 Sep 00:34 WIB `database.enabled` false, dan login
  jatuh ke fallback admin yang tidak mengenal satu pun pengguna asli; pesan
  masuk tidak tercatat dan follow-up tidak jalan. Sekarang hanya `null` yang
  mematikan DB — string kosong berarti "pakai env ambient", sama seperti tidak
  diberikan. Dua pagar tambahan: **di produksi app menolak start kalau database
  tidak menyala** (lebih baik deploy merah daripada melayani tanpa data tanpa
  satu pun alarm), dan `test/database-enabled.test.js` mengunci keempat
  kombinasi termasuk kondisi produksi yang kemarin tidak terwakili tes mana pun.
  Asalnya commit `eab0a51` (perbaikan CI 21 Sep 00:34 WIB, sesi audit):
  perubahannya diverifikasi lewat test dan CI, tapi tidak sampai cara produksi
  mengoper konfigurasi DB (`PG*` tanpa `DATABASE_URL`). Perbaikannya `c3372a8`.

### Security

- **Signature webhook Meta yang kosong sekarang ditolak.** Sebelumnya, kalau
  header `x-hub-signature-256` tidak ada sama sekali, verifikasi dilewati
  diam-diam — siapa pun yang tahu URL-nya bisa menyuntikkan pesan masuk.
  Perbandingannya juga pindah ke `safeEqual`, bukan `!==`.
- **Setelan AI (enabled/model) bocor lintas tenant.** Nilainya hidup di objek
  proses global, jadi supervisor company mana pun bisa mematikan AI atau
  mengganti model untuk SELURUH tenant lain lewat `/v1/admin/ai-settings`.
  Sekarang kolom per company (migrasi `033_per_company_ai_settings.sql`),
  dengan tes regresi yang membuktikan isolasinya.
- **Password plaintext dihapus dari komentar migrasi 008** (kredensialnya
  sudah dirotasi).
- **Test tenant-isolation dan billing sebelumnya tidak benar-benar jalan di
  CI** — tidak ada Postgres di sana, jadi keduanya lewat tanpa menguji apa pun.
  Workflow deploy sekarang menyalakan service Postgres.

### Added

- **Konsol platform `/superhuman`** — satu-satunya tempat yang sengaja
  melintasi isolasi tenant, untuk staf Agnive. Perannya di
  `users.is_platform_admin` (migrasi `032_platform_admin.sql`), diberikan hanya
  lewat `scripts/grant-platform-admin.js`; tidak ada halaman yang bisa
  mengangkat superadmin, jadi bug otorisasi di halaman mana pun tidak bisa jadi
  eskalasi ke peran ini. Tiga gerbang, semuanya perlu — dan cabang kunci API
  keluar dari hook lebih dulu sehingga harus ditolak terpisah di dalam cabang
  itu (ditemukan oleh tes, bukan oleh review): tanpa itu satu kunci API bocor =
  akses seluruh pelanggan. Berandanya menampilkan tenant kumulatif, biaya AI
  harian, tenant paling boros, sebaran paket, dan trial yang segera berakhir,
  dengan grafik SVG tulisan sendiri (bundel ini ikut diunduh pelanggan).
  Sengaja belum ada: isi percakapan pelanggan dan tombol "masuk sebagai tenant".

### Changed

- **Copy landing page dan login dikasualkan** — "ga/udah/ngetik" menggantikan
  bahasa formal, plus audit menyeluruh yang membuang sisa "tidak"/"Anda"/
  "ditangguhkan" di seluruh UI.

### Added

- **Seed playbook tidak bisa lagi memundurkan produksi.** Berkas seed dan
  berkas hasil ekspor sekarang membawa stempel `seed_written_at` dan melewati
  setiap dokumen yang di database lebih baru dari stempel itu, dengan
  `RAISE NOTICE` yang menyebutkan dokumen mana dan selisih waktunya. Sebelum
  ini pengamannya hanya ingatan orang: siapa pun yang menyunting playbook di
  DB produksi harus ingat menjalankan `scripts/export-playbooks.js`, dan yang
  lupa akan memundurkan tulisannya sendiri begitu seed dijalankan ulang.
  `scripts/check-playbook-stamps.js` (dipasang di `npm run check`, jadi ikut
  jalan di CI) menggagalkan build kalau isi berkas seed berubah tapi
  stempelnya tertinggal — tanpa itu, stempelnya sendiri jadi celah baru.
  Diverifikasi terhadap PostgreSQL sungguhan, bukan hanya dibaca: suntingan
  yang lebih baru bertahan, dan dokumen yang lebih tua tetap diperbarui.
- **Mengelola tugas dari halaman `/tasks`, bukan hanya melihatnya.** Supervisor
  bisa memindahkan pemegang tugas, mengubah prioritas, dan menugaskan
  percakapan yang belum jadi tugas lewat pencarian chat — semuanya dari
  halaman itu. Rute barunya (`PATCH /v1/tasks/:chatId`) sengaja tidak
  menyentuh WhatsApp sama sekali, berbeda dari `POST /v1/chats/:chatId/routing`
  yang juga bisa mengirim pesan penutup: memindahkan penugasan tidak boleh
  gagal hanya karena nomornya sedang tidak tersambung. Aturan aksesnya sama
  seperti di panel chat — agent tidak bisa mengambil atau menutup tugas
  rekannya.
- **Notifikasi saat percakapan ditugaskan ke seseorang** (jenis `task`).
  Dipasang di `saveRouting`, bukan di rutenya, supaya semua jalur penugasan
  ikut: panel chat, daftar tugas, dan penugasan otomatis. Penugasan ke diri
  sendiri tidak menghasilkan notifikasi.
- **Notifikasi didorong lewat SSE, tidak lagi ditarik tiap 60 detik.** Frame
  yang dikirim tidak membawa isi apa pun dan hanya masuk ke aliran milik
  penerimanya (`broadcastToUser`) — isi catatan tetap ditarik lewat rute yang
  sudah memeriksa siapa pemanggilnya. Satu `EventSource` dipakai bersama
  seluruh tab (`web/src/lib/live-events.ts`); tanpa itu lonceng notifikasi
  akan membuka koneksi kedua dan memakan jatah `SSE_MAX_CLIENTS` company lain.
  Penarikan berkala tetap ada sebagai jaring pengaman, tapi 5 menit sekali.
  Jawaban `@AI` di catatan ikut memberi notifikasi ke yang bertanya — AI butuh
  beberapa detik, dan sampai sekarang jawabannya datang tanpa memberi tahu
  siapa pun.
- **Jejak audit untuk lead yang dibuka lewat `wa.me`.** Tabel `audit_logs` ada
  sejak migration 002 tapi tidak pernah dipakai; baris pertamanya adalah agent
  yang membuka percakapan dari WhatsApp pribadinya. Dicatat sebelum tabnya
  dibuka, dengan alasan yang sama seperti follow-up — tercatat tapi batal
  dibuka hanya menyisakan satu baris berlebih, sedangkan terbuka tanpa
  tercatat menghapus satu-satunya jejak yang ada. Kalau pencatatannya gagal,
  tabnya tetap dibuka: menghalangi pekerjaan karena audit gagal lebih mahal
  daripada satu baris yang hilang. Daftarnya muncul di Admin, hanya untuk
  supervisor.

- **Nama customer + fix nomor grup di Lead List/Inbox.** Lead List dibangun
  dari database dan tidak punya sumber nama sama sekali (kolom `picName`
  adalah nama agent, bukan customer); Inbox dapat nama langsung dari WhatsApp
  tapi tidak menampilkan nomor. Nama sekarang direkam saat pesan masuk, dari
  `notifyName` (whatsapp-web.js) dan `contacts[].profile.name` (Cloud API).
  Baris lama tidak bisa diisi surut — namanya memang tidak pernah tersimpan.
  Grup dilewati saat merekam (`notifyName` di pesan grup adalah nama
  pengirim, bukan nama grup) dan `phone` untuk grup sekarang `NULL`, bukan
  id grup yang terlihat seperti nomor tak bisa dihubungi
  (`120363369733804176`). Header percakapan menampilkan nomor customer
  menggantikan label "lead aktif" yang tidak memberi informasi.
- **Mention dan notifikasi antar pengguna Agnee di catatan percakapan.**
  Catatan bisa dibalas (satu tingkat) dan menyebut `@rekan`, `@AI`, atau
  `@percakapan-lain`. Mention pengguna memicu notifikasi (lonceng di
  sidebar); mention percakapan HANYA tautan navigasi — tidak pernah jadi
  penerima, karena kalau ikut, catatan internal bisa bocor ke customer.
  Id mention divalidasi dua lapis terhadap keanggotaan company sebelum
  disimpan dan sebelum notifikasi dibuat.
- **`@AI` menjawab di dalam catatan** — tidak pernah ke customer. Tiga
  pagar: tidak ada jalur ke `sendOutbound`; isi catatan diperlakukan sebagai
  pertanyaan/data, bukan instruksi sistem (diuji dengan prompt injection
  sungguhan — model menolak permintaan diskon 90% "melanggar kebijakan
  perusahaan", nol baris masuk `outbound_replies`); kuota AI paket tetap
  dihitung supaya utas catatan bukan celah melewati batas.
- **Ekspor playbook dari database ke repo** (`scripts/export-playbooks.js`).
  Playbook yang disunting langsung di DB produksi sebelumnya tidak punya
  jalur balik ke git — berkas seed diam-diam berubah dari alat pemulihan
  jadi alat pemundur. Nyaris terjadi: instruksi menjalankan ulang seed lama
  akan memundurkan tiga playbook Trader's Mastermind lima hari (lihat
  Outstanding). Mode `--check` mendeteksi drift tanpa menulis apa pun.
- **Daftar tugas** (`/tasks`) dari `conversation_routing` yang sudah ada
  sejak awal (assignee/status/priority) tapi tak pernah tampil sebagai satu
  daftar — bukan tabel baru. Agent hanya melihat tugasnya sendiri (dipaksa
  dari session, bukan dari klien); supervisor melihat semua. Endpoint status
  terpisah (`PATCH /v1/tasks/:chatId/status`) menjaga mode/assignee tetap
  sama, hanya status yang berubah.
- **Opsi buka di aplikasi WhatsApp** dari Lead List, di samping "Buka di
  Inbox". Diberi peringatan dulu: chat terkirim dari WhatsApp pribadi agent
  di perangkat itu, bukan nomor perusahaan — customer melihat nomor pribadi
  agent dan balasannya tidak pernah kembali ke Agnee. Tidak ditawarkan untuk
  grup (tidak punya nomor).

- **Isi asli pesan yang dihapus, dicoret** — bukan cuma "Pesan ini dihapus".
  WhatsApp membuang isi asli begitu pesan direvoke, tapi Agnee sudah mencatat
  isi pesan KELUAR di `outbound_replies` sejak sebelum dihapus (dan pesan
  MASUK di `inbound_messages`, kalau `wa_message_id`-nya kebetulan terisi —
  kolom itu diketahui sering kosong untuk chat `@lid`). Kalau isinya ketemu,
  ditampilkan dicoret; kalau tidak, tetap jatuh ke placeholder biasa.

- **Prompt ganti ke mode Manusia saat ketik manual sementara chat masih AI.**
  Sebelumnya, mengetik balasan sendiri padahal chat masih mode AI langsung
  terkirim diam-diam tanpa memindah mode — AI bisa ikut membalas di atasnya,
  atau "kembalikan ke AI" berikutnya mengirim pesan penutup yang nyambung
  aneh (ditemukan di produksi: pertanyaan AI yang belum dijawab customer
  diikuti "terima kasih ya" semenit kemudian). Sekarang Composer bertanya
  dulu sebelum kirim: "Ganti ke mode Manusia dan serahkan ke <nama>?" —
  ya baru mode pindah ke Manusia (diserahkan ke diri sendiri) dan pesan
  terkirim; batal tidak mengirim apa pun.

### Outstanding

- ~~**Audit baru merekam satu jenis tindakan**~~ **SELESAI 2026-09-22** —
  sembilan jenis tindakan sekarang tercatat, lihat bagian Added.
- **Layar baru di `/tasks` dan kartu audit di Admin belum dilihat di
  peramban.** Dibangun tanpa error dan rutenya diuji lewat `app.inject` serta
  dipanggil langsung ke server lokal, tapi memeriksanya di layar butuh
  masuk akun, dan kredensialnya milik Hanny.

### Fixed

- **Semua dialog (konfirmasi, hapus pesan, edit lead, dsb) nempel di pojok
  kiri atas, bukan di tengah layar.** Browser sendiri menaruh `margin: auto`
  pada `<dialog>` modal untuk menengahkannya, tapi Tailwind preflight
  menimpanya jadi `margin: 0` untuk SEMUA elemen. Satu komponen `Dialog`
  dipakai semua modal di app, jadi satu baris `m-auto` membetulkan semuanya
  sekaligus.

- **Percakapan hilang total dari Inbox kalau pesan terakhirnya dihapus.**
  Ditemukan lewat laporan Hanny: dua lead nyata menghilang dari Agnee setelah
  pesan terakhirnya dihapus langsung dari WhatsApp. Akar masalahnya beda dari
  perbaikan "pesan dihapus dicoret" sebelumnya — itu memperbaiki tampilan
  DALAM satu percakapan yang sudah terbuka; bug ini ada di filter TERPISAH
  yang menentukan chat mana yang muncul di daftar Inbox sama sekali
  (`isConversationMessageForUi`), dan filter itu belum menganggap pesan
  `revoked` sebagai "pesan terakhir yang sah" — chat dengan HANYA satu pesan
  yang sudah dihapus dianggap tidak punya pesan sama sekali, jadi tersaring
  keluar seolah percakapan itu tidak pernah ada. Sekarang `revoked` diakui,
  dan pratinjaunya di daftar Inbox menampilkan "Pesan dihapus".
  **Ada DUA jalur kode independen yang membangun daftar Inbox** (jalur
  standar `wa.getChats()`, dan snapshot cadangan lewat `pupPage.evaluate`
  yang dipakai kalau jalur standar gagal serialisasi) — keduanya punya
  logic visibilitas pesan sendiri-sendiri, jadi keduanya harus diperbaiki
  terpisah. Baru ketahuan lolos di jalur cadangan setelah perbaikan pertama
  ternyata belum menyelesaikan laporan Hanny.

### Added

- **Board Kanban CRM** (`/pipeline`) — pindahkan lead antar kolom Cold/Warm/
  Hot/Closing/Lost/On Hold secara visual, di atas fondasi stage CRM yang
  sudah dibangun sebelumnya. Endpoint baru `GET /v1/leads/pipeline` (`agnee-df`).
- **Klik baris di Lead List** sekarang memunculkan pilihan: buka percakapannya
  langsung di Inbox, atau lihat & edit detailnya lewat modal (ringkasan,
  ditangani/PIC, prioritas, tahap CRM — sisanya read-only).
- **Link http(s) di bubble chat sekarang biru dan bisa diklik** — sebelumnya
  tampil sebagai teks polos tak bisa disentuh. Tanda baca di akhir kalimat
  tidak ikut ke dalam link.
- **Pesan yang dihapus tetap tampil di riwayat, dicoret** — sebelumnya
  "hapus untuk semua orang" membuat pesan hilang total dari tampilan begitu
  riwayat dimuat ulang (WhatsApp menandai pesan sebagai `revoked` dengan isi
  dikosongkan, dan filter riwayat membuang semua pesan berisi kosong). Sekarang
  pesan `revoked` tetap muncul di posisinya dengan teks "Pesan ini telah
  dihapus" (atau "Pesan ini kamu hapus" kalau kita sendiri yang menghapusnya),
  dicoret dan miring — tanpa tombol aksi, karena tidak ada lagi yang bisa
  dilakukan ke pesan yang sudah dihapus.
- **Nomor WhatsApp asli untuk chat `@lid`** — chat dengan fitur privasi nomor
  WhatsApp Business mengirim id internal buram (mis. "248627670863983"),
  bukan nomor telepon, dan Lead List sebelumnya menampilkan id itu apa
  adanya di kolom "Nomor WhatsApp". Sekarang di-resolve lewat API internal
  WhatsApp (`WAWebApiContact.getPhoneNumber`, butuh koneksi yang hidup) dan
  di-cache di tabel baru `lid_phone_map` supaya tidak ditanyakan ulang tiap
  kali tabel dibuka. Gagal diam-diam per baris — kalau WhatsApp sedang tidak
  siap atau resolusinya gagal, id `@lid` tetap tampil seperti sebelumnya.
- **Menu sidebar disatukan dan bisa diciutkan.** Rail ikon di inbox dan
  sidebar lebar di Lead List/Settings/Admin/Knowledge dulu punya daftar menu
  BERBEDA — sidebar lebar hilang Contacts, Funnel, Train AI, Admin, dan
  Logout sama sekali. Sekarang keduanya membaca dari satu daftar
  (`nav-entries.ts`), jadi menunya identik di semua halaman. Sidebar lebar
  juga bisa diciutkan jadi ikon saja (tersimpan per-browser), dengan tooltip
  hover yang menampilkan labelnya. Sekalian: Train AI/Admin/Settings dari
  rail pindah dari reload halaman penuh (`window.location.href`) ke navigasi
  SPA (`navigate()`), konsisten dengan Lead List yang sudah begitu.

### Fixed

- **AI menanyakan balik maksud customer, persis pola yang sudah lama dilarang
  di prompt tapi tidak pernah ditegakkan di kode.** Ditemukan di produksi
  2026-09-16: customer membalas "Gimana kak" (pertanyaan lanjutan yang sah)
  dibalas "Maksudnya gimana apanya kak?" — membuat customer merasa disalahkan.
  Aturan larangan ini sudah ada di `AGNEE_CONVERSATION_RULES` butir 11 sejak
  lama (dengan contoh persis "maksudnya yang mana ya kak"), tapi larangan
  prompt saja terbukti tidak cukup dua kali di dua company berbeda. Sekarang
  ditegakkan di kode seperti klaim hasil/risiko dan placeholder `{jam}`:
  balasan yang menanyakan balik maksud customer ditulis ulang sekali oleh
  model, dan kalau masih melanggar, kalimatnya dibuang.

### Added

- **Stage CRM (pipeline) terpisah dari flag kualifikasi AI**: field baru
  `pipeline_stage` di `lead_states` (cold/warm/hot/closing/lost/on_hold),
  sengaja terpisah dari `stage` lama (inbox/qualified/assigned) yang murni
  penanda kualifikasi otomatis. AI HANYA boleh mengusulkan — setiap kali
  `summarizeConversation()` jalan, prompt LLM yang sama (tidak ada panggilan
  tambahan) diminta juga menaksir `pipelineStage` + alasan singkat; hasilnya
  disimpan sebagai *usulan* (`pipeline_stage_suggested`), bukan langsung
  menimpa stage aktif. Panel lead menampilkan pita usulan dengan alasannya
  dan tombol Terima/Abaikan; klik Terima baru memindahkan `pipeline_stage`
  yang aktif. Selain itu tersedia 6 tombol pill untuk pindah stage manual
  kapan saja. Endpoint baru: `PATCH /v1/chats/:chatId/pipeline-stage` (manual
  atau terima usulan) dan `DELETE /v1/chats/:chatId/pipeline-stage/suggestion`
  (abaikan usulan). Board kanban drag-drop terpisah menyusul — ini baru
  fondasi data model + alur usul/konfirmasi dari panel lead.
  Migrasi: `db/migrations/028_crm_pipeline_stage.sql`.

- **Edit dan hapus pesan langsung dari inbox** (icon di samping bubble saat
  hover, bukan klik kanan): pensil untuk edit (hanya pesan teks milik kita
  sendiri), tempat sampah untuk hapus untuk saya (semua pesan), dan tempat
  sampah merah untuk hapus untuk semua orang (hanya pesan milik kita).
  WhatsApp sendiri yang menentukan jendela waktu dan siapa yang boleh — kita
  hanya meneruskan aksinya dan menampilkan pesan yang jelas kalau ditolak.
  Implementasinya SENGAJA tidak lewat `wa.getMessageById()` bawaan
  whatsapp-web.js: method itu memakai `getMessageModel()`, fungsi yang sama
  yang membuang getter `_serialized` untuk chat `@lid` (akar dua bug riwayat
  percakapan yang sudah diperbaiki hari ini). Edit/delete di sini menyalin
  logic `Message.prototype.edit()`/`.delete()` persis, tapi dijalankan dalam
  satu `pupPage.evaluate` yang menerima id pesan sebagai string dari luar dan
  mengembalikan status sederhana — tidak pernah mencoba serialize objek
  Message kembali ke Node.

### Fixed

- **Balasan otomatis kehilangan riwayat percakapan lewat jalur yang berbeda
  dari UI — regresi dari perbaikan `Object.assign` sebelumnya.**
  `generateAutoReply()` punya implementasi sendiri (`message.getChat()` +
  `chat.fetchMessages()` langsung) tanpa fallback apa pun; kalau serialisasi
  standar whatsapp-web.js melempar (error "r" yang sama yang sudah lama
  muncul di jalur baca UI), catch kosong menelannya diam-diam dan riwayat
  jatuh ke `[]` tanpa jejak. Ditemukan lewat log produksi 2026-09-16: satu
  chat membalas dengan `riwayat:0` di giliran ke-8, dan transkripnya
  menunjukkan akibatnya persis — pertanyaan discovery dan tawaran call yang
  sama diulang tiga kali karena setiap balasan digenerate seolah kontak
  pertama.
  Sekarang `generateAutoReply()` memakai `getMessagesForUi()` yang sama
  dengan jalur UI dan ringkasan percakapan — fungsi itu sudah punya fallback
  snapshot lewat `pupPage.evaluate` langsung untuk persis kegagalan ini. Satu
  jalur robust dipakai UI, ringkasan, dan balasan otomatis, bukan tiga
  implementasi yang bisa gagal dengan cara berbeda-beda. Kegagalan yang
  tersisa sekarang dicatat di log, bukan ditelan diam-diam.

### Planned

- **Tanggal webinar belum ditentukan.** Materinya sudah ada, tapi jadwalnya
  belum — halaman sengaja tidak menyebut tanggal apa pun, jadi tidak ada janji
  yang dilanggar. Tentukan tanggalnya sebelum mengiklankan halaman ini.
- **Produk Mayar Rp0 untuk kedua umpan belum dibuat.** Konstanta `MAYAR_EBOOK`
  dan `MAYAR_WEBINAR` di `LandingPage.tsx` sengaja dikosongkan: selama kosong,
  tombolnya jatuh ke jalur WhatsApp yang memang sudah hidup. Perhatikan bahwa
  akun Mayar yang terhubung ke repo ini milik Traders Mastermind, bukan Agnive.
- ~~**Halaman Kebijakan Privasi dan Syarat & Ketentuan belum ada.**~~
  **SELESAI 2026-09-21** — keduanya ada di `/privasi` dan `/ketentuan`, dan
  tautannya sudah dipasang di footer.

### Fixed

- **Placeholder template `{jam}` bocor mentah ke customer.** Instruksi call
  Anya/Rizki di `knowledge/clients/tradersmastermind/funnel/sales-funnel.md`
  memakai notasi `{jam}` sebagai contoh yang harus diisi model dengan jam
  sungguhan — tapi tidak selalu diganti. Ditemukan di produksi 2026-09-16: 15
  balasan menjanjikan jadwal call ke delapan chat berbeda, satu di antaranya
  mengirim "...jam {jam} WIB..." apa adanya. `enforceReplyContract` sekarang
  mendeteksi pola `{kata}` sebagai pelanggaran keras — sejajar dengan klaim
  hasil/risiko — dan membuang kalimat yang memuatnya sebelum terkirim.
- **Follow-up bisa menawarkan checkout ke orang yang sudah setuju dijadwalkan
  telepon.** `checkoutAlreadySent` sudah membaca konteks, tapi tidak tahu soal
  janji call — follow-up untuk chat yang sedang menunggu telepon Anya/Rizki
  bisa saja menanyakan "sudah checkout?" alih-alih soal panggilannya.
  `callPromisePending()` membaca balasan kita yang terakhir dengan pola yang
  sama (`COMMITMENT_MARKERS`) yang sudah dipakai untuk mengenali giliran CS
  yang menutup sesuatu — satu sumber kebenaran untuk "ini janji call", dipakai
  di balasan customer maupun balasan kita sendiri. Kalau menggantung, follow-up
  dilarang menawarkan apa pun yang baru dan hanya boleh menanyakan status
  panggilannya. Ini mengalahkan `checkoutSent` kalau keduanya sama-sama benar.

### Added

- **Ikon nyata (lucide-react) di seluruh navigasi**, menggantikan karakter
  unicode (◇ ▤ ◈ dst) yang terlihat seperti teks biasa di layar kecil. Dipakai
  di `AppSidebar` (Inbox/Lead List/Settings), `Rail` inbox (delapan aksi), tab
  Settings (Paket, WhatsApp, AI & Follow-up, Data, Tim), dan tiap kartu dokumen
  di halaman Knowledge — satu ikon per jenis dokumen (persona, larangan,
  qna, discovery, objection, closing, follow-up, handoff).
- **Daftar dokumen Knowledge sekarang sticky + scroll sendiri** di layar lebar
  (`lg:sticky lg:top-7 lg:max-h-[calc(100dvh-3.5rem)] lg:overflow-y-auto`).
  Delapan dokumen muat hari ini, tapi daftar yang bertambah tidak lagi
  mendorong panel isi dokumen ke bawah — ia bergulir di dalam kontainernya
  sendiri sementara halaman tetap diam.

- **Ebook CS "Balas Chat Tanpa Kehabisan Diri Sendiri"** — 38 halaman A5, delapan
  bab, untuk orang yang membalas chat setiap hari dan bukan untuk pemilik bisnis:
  beban keputusan, dua belas template, menghadapi orang marah, membaca sinyal
  siap beli, follow-up yang tidak menagih, serah terima antar shift, menutup
  hari, dan checklist siap cetak. Tiap bab ditutup kotak yang menunjukkan bagian
  mana yang sudah dikerjakan Agnee. Sumbernya `marketing/ebook/ebook.html`,
  dirender ke PDF dengan headless Chrome.
- **Materi training "Closing di Bawah 15 Menit"** — 23 slide 16:9 untuk melatih
  agent CS: kerangka lima tahap (buka, gali, cocokkan, tangani keberatan, tutup)
  dengan alokasi menit, transkrip percakapan utuh yang dibedah per tahap, kartu
  role-play, dan checklist saku. Sumbernya `marketing/webinar/deck.html`.

- **Landing page depan jadi halaman jualan per fitur.** `/landing` ditulis ulang
  dari satu pitch umum menjadi empat band fitur yang masing-masing dijual dua
  sisi: apa yang perusahaan dapat, dan apa yang CS-nya dapat. Sudut pandang itu
  yang membedakannya dari copy SaaS biasa — yang dimudahkan bukan cuma
  perusahaannya, tapi orang yang membalas chat setiap hari. Ditutup promo tiga
  paket (Personal Rp99.000/bln, Company Rp3.900.000/bln, Lifetime Rp29.900.000
  sekali bayar) dengan batas 100 perusahaan pertama, plus strip white label.
- **Dua umpan di halaman depan.** Ebook untuk CS diletakkan di tengah, tepat
  setelah dua band yang paling menyentuh pekerjaan harian mereka; webinar
  diletakkan tepat sebelum harga, karena niat pembacanya sudah lebih tinggi di
  sana. Keduanya punya dua jalur pendaftaran: Mayar kalau produknya sudah ada,
  dan WhatsApp yang selalu hidup — dilayani Agnee sendiri, jadi calon pelanggan
  mengalami produknya sebelum membelinya.

### Removed

- **Empat testimoni karangan dan empat angka hasil tanpa sumber** dibuang dari
  landing page. Testimoninya memakai nama, jabatan, perusahaan, dan bintang lima
  dari orang yang tidak pernah mengatakannya; angkanya ("500+ chat dihandle hari
  ini", "<3 dtk rata-rata response AI", "10+ tim CS onboard beta") tidak punya
  sumber di mana pun di repo. Ruang yang ditinggalkan diisi grid "15 hal kecil
  yang berhenti mengganggu" — pernyataan tentang apa yang dilakukan produk,
  tanpa nama, foto, atau bintang. Blok testimoni boleh dipasang lagi hanya
  dengan kutipan asli yang orangnya sudah menyetujui namanya ditampilkan.
- **Dua klaim fitur yang tidak ada di kode.** "Distribusi traffic cerdas — chat
  dibagi otomatis ke agen yang available" (yang ada adalah pengambilalihan saat
  agent mengetik, bukan pembagian chat) dan "response time rata-rata" di laporan
  (yang dicatat `ai_usage_logs` adalah token dan biaya, bukan waktu balas).

### Changed

- **Plafon di kartu harga disamakan dengan yang diberlakukan server.** Personal
  1 pengguna / 1 nomor / 1 playbook / 500 pesan AI per bulan, Company 5 pengguna
  dan sisanya tanpa plafon angka — sesuai batas paket di `src/database.js`.
  "Unlimited pesan AI" diganti "tanpa plafon angka" dengan catatan pemakaian
  wajar yang menyebutkan apa yang benar-benar terjadi kalau pemakaian melonjak:
  dihubungi dulu, tidak diputus tiba-tiba.
- **Angka di pita bukti diganti angka yang bisa ditunjuk barisnya** — 30 menit
  (`AUTO_ASSIGN_IDLE_MINUTES`), 8 dokumen (`Database.PLAYBOOK_KINDS`), 2 penulis
  1 tanda (kolom `author` di migrasi 014), 3 pengaman follow-up (`src/follow-up.js`).


### Fixed

- **"Oke" dibalas "Maksudnya yang mana ya kak?".** CS menutup dengan jadwal
  call, lead membalas "Oke", dan CS menanyakan maksudnya — lead lalu menulis
  "Saya krng paham". Penjaga balasan pendek menggolongkan semua "ya"/"oke"
  sesudah pesan tanpa tanda tanya sebagai ambigu; pembedanya ternyata bukan
  tanda tanya, melainkan apakah giliran CS terakhir menutup sesuatu yang sudah
  disepakati. Balasan pendek kini digolongkan tiga (`classifyShortReply`):
  bukan balasan pendek, ambigu, atau pengakuan. Pengakuan **selalu dibalas** —
  yang berganti isinya: ronde pertama ucapan terima kasih, ronde berikutnya satu
  keterangan baru tentang apa yang sudah disepakati, dengan larangan mengulang
  kalimat sebelumnya. Pertanyaan sungguhan di antaranya mengembalikan hitungan
  ke nol.
- **Pertanyaan "maksudnya yang mana ya kak?" dihapus seluruhnya.** Menanyakan
  maksud customer menaruh beban pada orang yang sudah menjawab dan terbaca
  seperti diajak berdebat. Penjaga balasan ambigu tetap ada — menebak "setuju
  beli" lalu mengirim link pembayaran masih dihindari — tapi isinya berubah:
  akui balasannya, lalu tawarkan satu langkah lanjutan yang konkret, sehingga
  customer tinggal memilih alih-alih menjelaskan dirinya.
- **Label hanya bisa disunting sebagai teks dipisah koma.** Membuang satu dari
  lima berarti mencari koma yang tepat; salah satu karakter menggabung dua
  label. Sekarang tiap label adalah chip dengan tombol buangnya sendiri, dengan
  penolakan duplikat tanpa memandang besar-kecil huruf.
- **Hasil pencarian kontak lama menimpa yang baru** di kolom tujuan percakapan
  baru: membersihkan timer debounce tidak membatalkan permintaan yang sudah
  terbang.
- **Penawaran Rp99.000 terkirim tanpa cara mengambilnya.** Dua percakapan
  produksi 2026-09-16 berakhir identik: AI menyebut paketnya, customer membalas
  "Caranya kak?", agent manusia yang menutup. Batas satu link per balasan
  membuang link paket dari balasan pembuka yang memang menawarkan dua jalan
  bernomor, sambil membiarkan kalimat penawarannya tetap tinggal. Batasnya
  dinaikkan menjadi dua (`MAX_LINKS_PER_REPLY`); link ketiga dan seterusnya
  tetap dibuang, sekarang bersama kalimat yang memperkenalkannya.
- **Link Rp99.000 salah sasaran.** Sebagian besar lead datang dari iklan
  WhatsApp Meta yang membuka percakapan langsung dan belum pernah melewati
  halaman penawaran, sehingga yang mereka terima adalah formulir bayar untuk
  sesuatu yang belum pernah mereka baca. `/lp/trading-recovery-plan` kini
  bawaan setiap kali paket diperkenalkan; `/pl/...-checkout` hanya untuk lead
  yang sudah menyatakan siap. Keduanya diperiksa masih melayani 200.
- **Template balasan pertama dipakai di tengah percakapan.** Lead menjawab
  "Recovery", tidak ada blok playbook yang cocok dengan jawaban kondisi, dan
  model jatuh kembali ke varian pembuka — menyapa ulang dan menanyakan yang
  baru saja dijawab. Bagian itu sekarang ditandai khusus pesan pertama,
  ditambahi blok untuk jawaban kondisi, dan kalimat "kirim apa adanya" dicabut
  karena terbaca sebagai perintah menyalin template mentah-mentah.

### Added

- **Kolom tujuan percakapan baru bisa memilih percakapan yang sudah ada**, bukan
  hanya menerima nomor yang diketik ulang. Bukan buku kontak ponsel: nomor
  telepon tidak tersimpan di sisi kita — id chat WhatsApp berbentuk `@lid` —
  jadi yang bisa ditawarkan hanya orang yang pernah chat.
- **Panjang riwayat percakapan dicatat per balasan otomatis** (`riwayat` di log
  `Riwayat percakapan untuk balasan otomatis`). Gejala menyapa ulang bisa
  berarti riwayat kosong atau template disalin mentah, dan dua kali sudah salah
  tebak dari teks balasannya saja.

### Verified

- **Simulasi ulang percakapan yang rusak, 2026-09-16.** Sepuluh giliran yang
  sama diputar lewat `/v1/coach/simulate` di produksi setelah perbaikan riwayat.
  Perkenalan diri sekali saja, bukan lima kali. "100%" dibaca benar sebagai loss
  100% dan dijawab soal margin call, bukan soal garansi. "Mt5" dan "Valetax"
  dicatat lalu percakapan maju, tidak ditanyakan ulang. "Setelah ada dana saya
  akan ikuti" tidak lagi dibalas link checkout.
  **Yang masih meleset:** call dengan Anya atau Rizki tidak pernah ditawarkan
  walau playbook penutupnya sudah memuatnya, dan satu giliran mengirim dua link
  sekaligus — melanggar aturan satu pesan satu ajakan.

### Added

- **Aturan percakapan bawaan Agnee**, berlaku untuk semua tenant, di
  `src/reply-style.js` dan disisipkan ke setiap prompt: dokumen adalah sumber
  fakta bukan naskah; jangan mengulang tawaran yang sama dua kali; jangan
  memperkenalkan diri lagi di tengah percakapan; setiap percakapan harus menuju
  satu ujung; tiga giliran tanpa kemajuan berarti serahkan ke manusia.
  Bentuk percakapan milik Agnee dan seragam lintas company; APA ujungnya tetap
  milik playbook tiap company. Ditaruh di akhir prompt karena instruksi di ujung
  lebih konsisten dipatuhi daripada yang terkubur di tengah.
- **Penutup Trader's Mastermind diubah jadi menjadwalkan call**, bukan mengirim
  link. Tiga ujung yang sah: checkout Rp99.000, janji call dengan Anya atau
  Rizki dengan dua pilihan jam konkret, atau minimal join free signal Telegram.
  Call tetap terbuka untuk lead yang bilang belum punya dana — call tidak
  memerlukan uang. Berlaku di `knowledge/` dan di playbook `closing` produksi.

### Fixed

- **AI tidak pernah melihat riwayat percakapan. Sama sekali, sejak awal.**
  Penyaring riwayat membandingkan `m.id._serialized !== message.id._serialized`.
  `chat.fetchMessages()` memetakan tiap pesan lewat `getMessageModel`, yang
  membuang getter itu untuk chat `@lid` — semua percakapan produksi. Dengan
  kedua sisi `undefined`, perbandingannya bernilai false dan SETIAP pesan
  tersaring keluar: `conversationHistory` selalu array kosong.
  Akibatnya tiap balasan disusun seolah kontak pertama. Di produksi terlihat
  sebagai AI yang memperkenalkan diri berulang kali di tengah percakapan,
  menanyakan nama broker yang baru saja dijawab, dan salah membaca "100%"
  sebagai rujukan ke garansi. Bukan masalah prompt — konteksnya memang tidak
  pernah ada.
- **Perkenalan diri dihapus dari template balasan** Trader's Mastermind, di
  `knowledge/` dan di playbook `discovery` pada produksi.

- **Akar id pesan masuk yang hilang: `getMessageModel` milik whatsapp-web.js
  yang membuangnya.** Selama ini dicatat sebagai "bug serialisasi"; ternyata
  lebih sempit dan bisa ditunjuk barisnya. `_serialized` adalah getter di
  prototype MsgKey, dan library menjalankan
  `Object.assign({}, msg.id, { remote: ... })` setiap kali `msg.id.remote`
  bertipe object. `Object.assign` hanya menyalin own property, jadi getter-nya
  hilang di baris itu. Syaratnya berlaku untuk chat `@lid` — yaitu SEMUA
  percakapan di produksi, yang menjelaskan 80 dari 80 baris kosong.
  Id-nya sekarang dirakit ulang dari bagian yang selamat, dengan format yang
  sama seperti aslinya: `fromMe_remote_id[_participant]`.
- **Log jalur kirim tidak membedakan dua kegagalan yang sangat berbeda.**
  `WWebJS.sendMessage` diakhiri `Msg.get(newMsgKey._serialized)` SETELAH
  `addAndSendMsgToChat` menembak, dan `Msg.get` yang tidak menemukan
  mengembalikan undefined, bukan melempar. Jadi "pesan terkirim tapi pemanggil
  menganggap gagal" kemungkinan besar bukan lemparan sama sekali, melainkan
  pencarian model balik yang meleset — balapan, bukan serialisasi. Log sekarang
  mencatat `failureKind` (`threw` atau `empty`) supaya dugaan itu bisa
  dibuktikan pada kiriman berikutnya.

- **Penjaga pesan masuk ganda tidak pernah bekerja.** `UNIQUE (company_id,
  wa_message_id)` hanya menahan kalau kolomnya terisi — Postgres menganggap tiap
  NULL berbeda. Di produksi id WhatsApp tidak pernah sampai ke sana: 80 dari 80
  baris kosong, padahal `connection_id` di baris yang sama terisi setelah
  perbaikan kemarin. Baris ganda memang sudah muncul, lima pasang. Sekarang
  kalau id aslinya tidak ada, kunci diturunkan dari percakapan, detik, tipe, dan
  isi pesan — cukup untuk menahan tembakan ulang setelah reconnect, yang memang
  satu-satunya tugas penjaga ini.

- **Agent membuka percakapan, isinya kosong.** Hook cakupan agent menolak SEMUA
  permintaan ke percakapan yang belum dipegang siapa pun, termasuk membaca
  pesannya — jadi percakapan itu muncul di daftar inbox tapi kolom kanannya
  kosong, dengan alasan yang salah pula: "Chat ini ditangani oleh agent lain"
  padahal tidak ada yang memegangnya. Sekarang membaca boleh untuk percakapan
  yang tidak dipegang orang lain (aturan yang sama dengan daftar inbox), dan
  menulis tetap menuntut ambil alih dulu. Percakapan yang dipegang agent lain
  tetap tertutup, termasuk untuk dibaca.

### Added

- **Lead List terbuka untuk agent**, dengan baris yang tersaring memakai aturan
  yang sama dengan inbox: percakapannya sendiri dan yang belum dipegang siapa
  pun. Tanpa penyaringan itu halaman ini jadi pintu belakang — daftar lengkap
  nomor dan isi pesan seluruh customer, termasuk yang dipegang agent lain.
  Unduhan XLSX dan CSV tetap supervisor saja: satu berkas berisi seluruh daftar
  customer adalah hal yang berbeda dari melihat percakapan sendiri.

### Changed

- **Mode demo memakai id WhatsApp yang sah** (`6281200000001@c.us` dan
  seterusnya), bukan `demo-raka`. Id lama bukan alamat WhatsApp, jadi
  `normalizeChatId` menolaknya 400 sebelum permintaan sampai ke fitur yang
  sedang diuji. Tiga verifikasi terhalang karenanya dalam satu hari.
- **Penjagaan kepemilikan di rute kirim dipindah ke atas cabang mode demo.**
  Selama pengecekannya di bawah, mode demo memintasnya dan aturan "ambil alih
  dulu sebelum membalas" tidak pernah bisa diuji tanpa WhatsApp sungguhan.

### Fixed

- **Inbox agent selalu kosong, dan tidak ada jalan keluar.** Daftar percakapan
  menyaring agent dengan syarat `mode === 'human' && assignee === saya`, padahal
  tiap percakapan bermula di mode `ai` tanpa assignee. Tidak satu pun lolos,
  dan agent tidak bisa mengambil alih apa pun karena tidak ada yang terlihat
  untuk diambil. Syaratnya bertentangan dengan aturan klaim di hook preHandler,
  yang justru mengizinkan agent mengambil percakapan yang belum dipegang.
  Sekarang agent melihat percakapannya sendiri dan yang belum dipegang siapa
  pun; yang dipegang agent lain tetap tersembunyi. Satu aturan, dua tempat.
- **Menonaktifkan anggota tidak melepas percakapan yang dia pegang.** Percakapan
  itu tersangkut di mode `human` dengan pemilik yang tidak bisa login lagi:
  agent lain tidak melihatnya karena dianggap milik orang lain, dan AI juga
  tidak membalas. Customer-nya diam tanpa ada yang tahu. Sekarang percakapannya
  kembali ke AI dalam transaksi yang sama.

### Added

- **Kursor langsung siap di kolom balasan saat percakapan dibuka.** Tidak
  berlaku di layar sentuh: memfokuskan di sana menaikkan keyboard layar menutupi
  pesan yang justru baru saja dibuka orangnya.

### Fixed

- **Draf balasan terbawa antar percakapan.** Composer tidak pernah di-reset saat
  chat berganti, jadi teks yang diketik untuk satu orang duduk di composer orang
  berikutnya — satu Enter dari terkirim ke alamat yang salah. Kutipan "balas
  pesan ini" ikut terbawa dengan cara yang sama. Ditemukan saat menguji fokus
  otomatis, yang memperburuknya: kursor mendarat di kolom yang sudah berisi
  pesan untuk orang lain.

### Changed

- **Bundel dipecah per route.** Settings, Admin, Lead List, dan landing dimuat
  saat dibuka, bukan di muat pertama; inbox sengaja tetap di bundel awal karena
  itu halaman yang dituju semua orang setelah masuk.
  Dependency dipisah ke chunk `vendor` sendiri **berdasarkan path node_modules,
  bukan nama paket**: aplikasi mengimpor `react-dom/client`, dan entri
  `manualChunks` bernama `'react-dom'` tidak menangkapnya — react-dom ikut
  masuk ke chunk aplikasi, dan itu sebagian besar bobotnya.
  Hasilnya: satu berkas 518 kB (gzip 156 kB) jadi aplikasi 146 kB (gzip 46 kB)
  + vendor 289 kB (gzip 92 kB) + enam chunk sesuai kebutuhan. Peringatan ukuran
  dari Vite hilang.
  **Yang benar-benar membaik adalah kunjungan setelah deploy**, bukan muat
  pertama: total gzip muat dingin 150 kB, hampir sama dengan sebelumnya karena
  vendor tetap ikut. Tapi deploy berikutnya hanya mengubah chunk aplikasi 46 kB;
  vendor tetap di cache.

- **Mulai rangkaian tindak lanjut baru** untuk percakapan yang rangkaiannya
  sudah habis. Sebelum ini, sekali sebuah percakapan memakai seluruh plafonnya,
  tidak ada jalan kembali kecuali customer bicara duluan.
  Tiga penjaga: hanya rangkaian yang berhenti karena `exhausted` yang boleh
  (bukan `opted_out`, `replied`, `undeliverable`, atau `human_takeover`), harus
  lewat jeda hari yang disetel supervisor (`restartAfterDays`, 0 = tidak boleh
  sama sekali), dan tombolnya minta konfirmasi. Pita kuning muncul di percakapan
  yang sudah dimulai ulang dua kali atau lebih — memperingatkan, tidak
  menghalangi.
  Membuatnya menyingkap bahwa **dua pengaman lama menolak rangkaian baru
  sebelum satu pesan pun keluar**: plafon absolut menghitung semua baris
  `follow_up_sends` sepanjang masa, dan `UNIQUE (company_id, chat_id,
  day_index, attempt_in_day)` bertabrakan karena rangkaian baru memakai hari
  ke-0 percobaan ke-1 lagi. Migration 024 menambah `sequence_no`; hitungan dan
  kunci unik sekarang per rangkaian, riwayat lama tetap tersimpan.

- **Konfirmasi saat menyalakan tindak lanjut otomatis**, menyebut angka yang
  benar-benar akan berlaku (plafon per hari dan jam kirim). Menyalakan berarti
  AI mulai mengirim ke customer sungguhan; satu klik yang tidak disengaja
  pernah berujung insiden. Mematikan tidak ditanya — berhenti mengirim selalu
  aman.

### Fixed

- **`inbound_messages.connection_id` selalu kosong.** `whatsapp-manager`
  memanggil `onMessage(companyId, message, connectionId)` dengan string,
  sementara `handleInboundMessage` membaca `meta.connectionId` dari sebuah
  objek. Nol dari 61 baris di produksi punya nomor penerima, jadi tidak ada
  yang tahu nomor mana yang menerima pesan mana. Jalur Cloud API sudah benar.
- **Media dari nomor kedua tidak bisa diambil.** `/v1/messages/:messageId/media`
  selalu dilayani nomor utama karena route-nya tidak tahu percakapan mana yang
  dimaksud, padahal media hidup di dalam browser nomor yang menerimanya.
  Sekarang route menerima `?chatId=` dan memetakannya ke nomor lewat
  `whatsapp_chat_numbers`, jalur yang sama dengan operasi per-chat lain. Tanpa
  parameter itu tetap nomor utama, jadi pemanggil lama tidak berubah.
- **Sebelas teks penjelas di Settings tidak pernah tampil.** Rewrite React
  memakai keluarga kunci i18n yang pendek dan meninggalkan yang panjang, jadi
  `fu.intro`, `fu.enableHint`, `fu.gapHint`, dan `fu.windowHint` yatim.
  Yang paling merugikan `fu.windowHint`: kolom jam kirim tidak pernah menyebut
  zona waktunya, padahal servernya memakai WIB.
- **Kotak centang tindak lanjut berlabel status, bukan aksi** — terbaca
  "Nonaktif" di sebelah kotak kosong, sehingga mencentangnya seolah berarti
  mematikan. Sekarang labelnya menyebut apa yang terjadi kalau dicentang;
  statusnya tetap di badge kartu.

### Changed

- CI: `actions/checkout` dan `actions/setup-node` naik ke `v5`. Keduanya masih
  memakai runtime Node 20 yang sudah usang dan memicu peringatan tiap jalan.

- **Kirim tindak lanjut manual dari inbox**: section baru di panel lead, hanya
  untuk supervisor dan bukan untuk grup. Dua langkah — server menyusun,
  supervisor membaca teks persisnya di dialog dan boleh menyuntingnya, baru
  dikirim. Route `/v1/follow-up/draft` dan `/v1/follow-up/send` sudah ada sejak
  lama tapi tidak punya satu pun pemanggil di frontend.
  `ApiError` sekarang membawa badan respons, supaya penolakan yang bernama
  (`reasonKey` + `vars`) bisa diterjemahkan alih-alih menampilkan pesan mentah.

### Fixed

- **`normalizeChatId` menulis ulang alamat `@lid` menjadi `@c.us`** — alamat
  yang sama sekali berbeda. LID adalah id buram, bukan nomor telepon, jadi
  `5197682204772@lid` menjadi `5197682204772@c.us` dan tindak lanjut akan
  menyasar orang lain. Semua percakapan di produksi berformat `@lid`, jadi
  jalur kirim manual akan salah sasaran untuk setiap percakapan asli. Sekarang
  apa pun yang memuat `@` dikembalikan apa adanya; normalisasi digit hanya
  untuk nomor telepon yang diketik orang.
- **Kegagalan kirim di jalur manual tidak menghentikan rangkaian.** Aturan
  "kegagalan kirim = berhenti" hanya ada di `processOne`, yang dipakai jalur
  otomatis. Rute manual memanggil `send()` langsung sehingga percobaan tercatat,
  pengiriman gagal, dan rangkaian tetap terpasang — scheduler lalu mengirimnya
  lagi, mekanisme yang persis menyebabkan insiden spam 2026-09-14. Aturannya
  dipindah ke `send()` supaya kedua jalur tidak bisa menyimpang.
- **Id percakapan tidak sah menjawab 500, bukan 400**, dan kegagalan kirim
  membocorkan pesan error internal WhatsApp (`pupPage`) ke layar supervisor.
  Sekarang 400 untuk id tidak sah dan 502 dengan `fu.sendFailed` untuk kirim
  yang gagal.

### Changed

- **`chart-campaign.md` (TM)**: isi placeholder link akses dengan
  `https://t.me/bzonesyndicate` — ditambahkan di template balasan otomatis dan
  FAQ komunitas.

### Fixed

- **Role `hannyfx20@gmail.com` di prod**: diubah dari `agent` ke `supervisor`
  di company `tradersmastermind` langsung via DB prod.
- **Email `tony_rahardjo@gmail.com` di prod**: diubah ke `tony.rahardjo@gmail.com`
  (underscore ke titik) langsung via DB prod.

### Added

- **Frontend dibangun ulang dengan React + Tailwind** (Vite + TypeScript) —
  stack yang sama dengan shadcn/ui dan 21st.dev. Sumbernya pindah dari `public/`
  ke `web/`, dibangun ke `dist/`, dan disajikan Fastify.
  Dikerjakan bertahap: satu halaman pindah, sisanya tetap dilayani frontend lama
  sampai gantian, supaya produk yang sedang melayani customer tidak pernah
  setengah jalan. Inbox, Lead List, Settings, Admin, dan landing sudah pindah;
  10.500 baris HTML/CSS/JS vanilla dihapus.
  - Token desain dipindah apa adanya dari `public/styles.css`, dan kamus i18n
    (kini 693 kunci × 2 bahasa) **diekstrak mekanis**, bukan diketik ulang —
    salinan yang diketik ulang pasti menyimpang.
  - Bundel disajikan di bawah **`/app/`**, bukan `/assets/`. `public/assets/`
    sudah memuat gambar landing, dan sempat tertutup sampai keduanya 404.
  - `dist/` wajib ada. Tanpa build, setiap halaman menjawab 503 beserta
    instruksinya — bukan 404 kosong. Dockerfile jadi dua tahap supaya Vite dan
    React tidak ikut ke image runtime.
  - Warna nama pengirim di grup jadi kelas Tailwind, bukan inline style: CSP
    aplikasi melarang atribut `style`, dan halaman lama melanggarnya diam-diam.
    Halaman React terverifikasi **nol** elemen ber-inline-style.
  - `landing-b/c/d` dihapus — sisa eksperimen A/B yang sudah tidak dipakai.
- **Pintu masuk Lead List di inbox**: halaman `/leads` sudah ada sejak commit
  `3b9baef`, tapi satu-satunya tautannya ada di sidebar Settings sehingga
  praktis tidak terlihat.
- **Settings dibagi jadi lima tab**: Paket & Pembayaran, Nomor WhatsApp,
  AI & Tindak Lanjut, Ekspor Data, Tim & Akun. Sembilan section dalam satu
  gulungan panjang susah dipindai.
  Tiap tab memuat section-nya sendiri, jadi tab yang tidak dibuka tidak memakai
  satu request pun; sebelumnya sembilan section memuat data serentak.
  Id section lama dipertahankan karena halaman lain menautinya langsung
  (`/settings#coachSection` dari Admin) — hash yang menyebut section membuka tab
  pemiliknya lalu menggulir ke sana, setelah menunggu elemennya benar-benar ada.
  Tab disimpan di hash lewat `replaceState`, bukan penetapan hash: entri riwayat
  per klik tab akan membuat tombol Back menyusuri tab, bukan meninggalkan
  halaman.

- **Tiga pengaman tindak lanjut yang tidak saling bergantung**, setelah insiden
  2026-09-14. Perbaikan urutan catat-lalu-kirim menutup penyebab yang diketahui;
  ketiganya menutup penyebab yang belum diketahui.
  1. **Batasan di database** (migration 022): `UNIQUE (company_id, chat_id,
     day_index, attempt_in_day)` pada `follow_up_sends`. Kalau logika penjadwal
     salah lagi, percobaan kedua untuk slot yang sama ditolak Postgres, bukan
     diteruskan ke customer.
  2. **Plafon absolut dari baris terkirim**, bukan dari penghitung di
     `follow_up_state`. Penghitung itulah yang kemarin rusak; jumlah baris di
     `follow_up_sends` tetap benar walau penghitungnya nol.
  3. **Pengiriman gagal menghentikan rangkaian**, bukan menjadwalkannya ulang.
     Insiden kemarin terjadi persis karena kegagalan diperlakukan sebagai
     "coba lagi nanti", padahal pesannya sudah terkirim dan yang gagal langkah
     sesudahnya. Tindak lanjut yang hilang tidak merugikan siapa pun; tindak
     lanjut berulang merugikan customer dan reputasi nomor WhatsApp-nya.

- **Dua pengaman tingkat nomor untuk tindak lanjut.** Pengaman sebelumnya
  semuanya melindungi satu percakapan. Keduanya di bawah melindungi nomor
  WhatsApp-nya, yang bisa ditandai walau tiap customer hanya menerima satu
  pesan.
  1. **Rem per company per putaran** (bawaan 3) dan **jeda antar pesan**
     (bawaan 1,5 detik). `minGapMinutes` hanya menjaga jarak ke satu customer;
     tanpa rem ini, 25 chat yang jatuh tempo bersamaan keluar beruntun dalam
     hitungan detik dari satu nomor. Chat yang kena rem tidak hilang — putaran
     berikutnya mengambilnya lagi, dan tidak ada yang dihentikan atau memakan
     plafon.
  2. **Menyalakan kembali menutup rangkaian lama** (migration 023, alasan
     berhenti baru `feature_reenabled`). Rangkaian hanya terpasang saat kita
     membalas customer, jadi yang masih terpasang dari periode menyala
     sebelumnya mewakili kesenyapan basi yang tidak ditinjau siapa pun sejak
     fitur dimatikan. Tanpa ini, satu klik "aktifkan" melepaskan seluruh
     antrean itu sekaligus ke customer yang mungkin sudah lama beralih.
     Hanya transisi mati→menyala yang membersihkan; menyimpan pengaturan lain
     saat fitur sudah menyala tidak menyentuh rangkaian hidup.

- **Halaman Lead List** (`/leads`): tabel semua percakapan beserta statusnya —
  cari di semua kolom, saring tahap lead dan penanganan (AI atau manusia),
  urutkan dengan mengeklik judul kolom, dan unduh **XLSX** atau **CSV**.
  Kolomnya diambil dari metadata API yang sama dengan file ekspor, bukan daftar
  terpisah, jadi tabel dan file tidak bisa saling menyimpang.
  Kolom nomor dan baris header menempel saat tabel digulir ke samping; tanpa
  nomornya, baris di sebelah kanan tidak bisa dikenali lagi.
- **Penulis .xlsx sendiri** (`src/xlsx-writer.js`) — ZIP + XML lewat `zlib`
  bawaan, tanpa dependency baru. Menarik pustaka spreadsheet utuh hanya untuk
  mengekspor satu tabel datar tidak sebanding.
  Baris header dibekukan dan diberi filter otomatis. Skor dan jumlah pesan
  ditulis sebagai angka supaya bisa dijumlah dan diurutkan; nomor telepon
  sengaja tetap teks, karena sebagai angka nol di depannya hilang.
  Karakter kontrol yang dilarang XML 1.0 dibuang — isi pesan WhatsApp bisa
  membawanya, dan Excel menolak membuka file yang memuatnya.

- **Sinkronisasi kontak ke Google Sheets** (migration 021), sejajar dengan
  OneDrive. Sebuah company boleh memakai salah satu atau keduanya — barisnya
  sama, dan sebagian tim memang hidup di dua ekosistem.
  Google Sheets API v4 langsung, tanpa layanan perantara dan tanpa dependency
  baru: JWT service account ditandatangani `node:crypto` lalu ditukar jadi
  access token. Bedanya dengan Microsoft, Google **tidak menuntut persetujuan
  admin** — pemilik sheet cukup membagikan sheet ke alamat email service
  account sebagai Editor.
  Supervisor menempel isi file JSON service account apa adanya; memecahnya jadi
  beberapa field hanya menambah cara untuk salah. Kredensial diverifikasi ke
  Google sebelum disimpan, dan tab dibuat otomatis kalau belum ada.
  Sisa baris lama dihapus pakai endpoint `:clear`, bukan ditimpa string kosong
  seperti di Excel — selnya benar-benar kosong, jadi `COUNTA` dan filter di
  sheet tetap benar.
  Kegagalan yang paling sering (sheet belum dibagikan) dijawab dengan
  instruksinya, bukan kode HTTP.

- **Route pengelolaan nomor**: `GET/POST /v1/whatsapp/numbers`,
  `PATCH/DELETE /v1/whatsapp/numbers/:id`. Nomor utama tidak dapat dihapus —
  menghapusnya membuat company kehilangan identitas WhatsApp sekaligus profil
  Chromium-nya. Plafon `max_whatsapp` dihitung dari gabungan nomor WhatsApp Web
  dan Cloud API. Nomor baru tidak langsung dinyalakan: Chromium yang belum
  tentu dipakai hanya memakan ~400 MB.
- `/v1/whatsapp/qr`, `/v1/whatsapp/qr-refresh`, dan `/v1/whatsapp/logout`
  menerima `connectionId` untuk memilih nomor; tanpa itu, nomor utama.

- **Tindak lanjut lead yang diam.** Kalau customer berhenti membalas, AI
  menyapa kembali dengan **plafon per hari** (default 5 di hari pertama, 3 di
  hari kedua, 2 di hari ketiga, lalu berhenti permanen). Angka itu batas atas,
  bukan kuota: mesin hanya mengirim kalau ada yang layak disampaikan, dan
  generatornya boleh menjawab `SKIP` tanpa memakai kuota hari itu.
  Pengamanannya: jarak minimum antar pesan (default 120 menit), jam kirim
  8–21 WIB, berhenti begitu customer membalas atau agent mengambil alih chat,
  dan kuota AI paket tetap dihitung supaya tindak lanjut bukan celah untuk
  melewatinya. Plafon disimpan **per company**, jadi tenant yang funnel-nya
  hanya mengizinkan 3 kali bisa diset `[1,1,1]`.
  Fitur ini **mati secara default** — deploy tidak akan mengirim apa pun
  sampai supervisor menyalakannya, karena menyalakan tindak lanjut otomatis ke
  seluruh basis chat lama adalah cara tercepat kena laporan spam.
- **Kirim tindak lanjut manual** lewat dua langkah: `POST /v1/follow-up/draft`
  menyusun pesannya, supervisor membaca teks persisnya di dialog konfirmasi,
  lalu `POST /v1/follow-up/send` mengirimnya. Plafon diperiksa **ulang** saat
  kirim, supaya draft yang sempat menganggur di layar tidak lolos melewati
  batas yang sudah dipenuhi scheduler. Jarak minimum sengaja tidak berlaku di
  jalur manual — supervisor yang memutuskan waktunya.
- **Playbook per company sebagai dokumen Markdown**, disusun lewat percakapan
  dengan asisten admin (bukan mengisi formulir): supervisor menjelaskan cara
  kerja CS-nya, asisten menanyakan yang masih kurang, lalu percakapan itu
  dijadikan satu dokumen `.md` yang dibaca AI saat membalas customer.
  Delapan jenis: persona, compliance, qna, discovery, objection, closing,
  followup, handoff. Ada riwayat versi, dan dokumen bisa juga disunting
  langsung. Disimpan di DB, bukan di `knowledge/clients/` — file repo sama
  untuk semua tenant dan tidak bisa ditulis dari UI.
  Urutan bacanya tetap: persona dan compliance lebih dulu, supaya aturan yang
  melarang sesuatu terbaca sebelum materi jualan yang bisa menggodanya.
- **Komponen dialog aplikasi** (`public/ui-dialog.js`) untuk konfirmasi,
  pemberitahuan, dan input.

- **Knowledge base TM lengkap**: `funnel/sales-funnel.md` untuk Trader's Mastermind
  — produk Recovery Plan (Rp99k) dan Bundle Mentorship (Rp188k), Copy Trade
  Master vs Copy Trade EA, alur funnel 6 stage, FAQ, objection handling, link
  checkout, dan panduan onboarding. AI kini punya sumber fakta yang jelas
  dan tidak perlu mengarang detail produk.

- FAQ Trader's Mastermind dipecah jadi 25 entri terindeks di `faq/`
  (produk, harga, EA & copy trade, akun & broker) sehingga hanya jawaban yang
  relevan disuntik ke konteks AI per pesan, bukan seluruh dokumen funnel.

- Panel pengaturan **Pembayaran & Closing** (link pembayaran atau transfer
  bank) — instruksi ini otomatis disisipkan ke konteks AI saat pelanggan
  siap closing, sehingga AI tahu cara menutup transaksi tanpa mengarang.
- Header `x-agnee-company` untuk pemanggil berbasis API key (termasuk MCP
  server, lewat env `AGNEE_COMPANY`) — wajib diisi karena tidak ada lagi
  tenant default yang bisa dijadikan fallback diam-diam.

- Endpoint `POST /v1/chats/:chatId/mark-read` yang menandai chat sebagai
  terbaca (mengirim `sendSeen` ke WhatsApp) begitu chat tersebut dibuka;
  badge unread langsung hilang di UI tanpa menunggu refresh.
- Tab Inbox dan Archived terpisah di daftar percakapan, dengan filter
  `inbox`/`archived` di endpoint `GET /v1/chats` dan properti `archived`
  pada setiap chat.

### Changed

- Penjadwal ekspor kini satu putaran untuk dua tujuan sekaligus. Satu company
  atau satu tujuan yang gagal tidak menghentikan sisanya.

- **Sinkronisasi kontak ke Excel di OneDrive** (migration 020). Kredensial
  Microsoft disimpan per company dan client secret dienkripsi pgcrypto, sama
  seperti kredensial Cloud API — tenant Microsoft dan workbook tiap company
  berbeda, jadi ini tidak pernah boleh jadi konfigurasi global.
  Memakai alur client credentials (app-only), bukan OAuth delegasi: sinkronisasi
  berjalan di server tanpa ada orang yang login, dan token delegasi akan
  kedaluwarsa lalu menuntut seseorang masuk kembali. Konsekuensinya, app-nya
  butuh persetujuan admin tenant.
  Kredensial diverifikasi ke Microsoft **sebelum** disimpan, dan tautan berbagi
  diterjemahkan jadi `driveId`/`itemId` — tautan bisa dicabut, id tetap.
  Sinkronisasi menulis header, baris, lalu **mengosongkan sisa baris lama**:
  Excel tidak menghapus baris hanya karena kita menulis lebih sedikit, jadi
  tanpa itu kontak yang sudah hilang tetap terlihat ada.
  Berjalan tiap 10 menit, satu interval sederhana — menulis tiap ada pesan
  masuk akan menembus batas laju Graph dan mengunci file bagi orang yang sedang
  membukanya. Satu company yang gagal tidak menghentikan yang lain, dan
  alasannya ditampilkan di halaman pengaturan.
- Tombol **Unduh CSV** di Settings untuk ekspor langsung tanpa setup apa pun.

- **Export kontak**: `GET /v1/export/contacts` (JSON) dan
  `/v1/export/contacts.csv` (unduhan). Satu baris per percakapan, 23 kolom —
  nomor, nomor kita yang melayani, pesan masuk dan balasan terakhir beserta
  waktunya, ringkasan percakapan, ditangani AI atau manusia, PIC beserta
  emailnya, status, tahap lead, prioritas, skor, status tindak lanjut, dan
  jumlah pesan.
  Daftar percakapannya digabung dari empat sumber (`inbound_messages`,
  `outbound_replies`, `lead_states`, `conversation_routing`), bukan satu: lead
  bisa punya baris routing tanpa pesan tercatat, dan pesan bisa masuk sebelum
  ada lead state. Mengambil dari satu tabel akan menghilangkan sebagian kontak.
  Semuanya satu query; versi per-kontak akan menjadi ratusan query tiap
  sinkronisasi.
  CSV diawali BOM supaya Excel membaca UTF-8 dengan benar — tanpa itu nama
  dengan aksen dan emoji tampil rusak saat dibuka langsung di Excel.

- **Halaman pengelolaan nomor WhatsApp** di Settings: daftar nomor, tambah
  nomor, keluarkan/masukkan rotasi, hapus, dan tombol "Scan QR" yang membawa
  supervisor ke dialog pairing di inbox untuk nomor itu (`/?connect=<id>`).
  Tanpa ini rotator tidak bisa dipakai sama sekali — API-nya ada tapi tidak
  ada cara menambah nomor dari aplikasi.
  Halamannya menyebut batas kapasitas apa adanya: tiap nomor menjalankan
  browser sendiri dan memakai sekitar 400 MB memori server.
- Dialog pairing di inbox menerima `connectionId`, dan mengabaikan event fase
  dari nomor lain selagi memasang satu nomor — kalau tidak, QR nomor kedua bisa
  tertimpa perubahan fase nomor pertama.

- **`WhatsappManager` kini di-key `connectionId`, bukan `companyId`.** Ini
  syarat agar satu company boleh punya beberapa nomor WhatsApp Web, masing-masing
  dengan profil Chromium sendiri. Menyentuh 48 titik panggil di `server.js`.
  Pendengar SSE dipindah ke map terpisah yang tetap **per company** —
  antarmukanya memang company-scoped, supervisor melihat satu inbox, bukan satu
  inbox per nomor. `activeCompanyCount()` menghitung company, bukan koneksi.
  Fase `ready` sekarang hanya ditetapkan lewat `_markReady()`, dan setiap
  siaran `whatsapp_phase` membawa `connectionId`.
- **Inbox menggabungkan percakapan dari semua nomor yang hidup.** Kalau hanya
  nomor utama yang dibaca, percakapan yang masuk lewat nomor kedua tidak
  terlihat sama sekali — itu menghapus gunanya punya beberapa nomor. Percakapan
  yang sama tidak dimunculkan dua kali; pemetaan sticky yang menentukan siapa
  yang membalas.
- **Operasi per-percakapan memakai nomor pemilik percakapan itu** (riwayat,
  pinned, arsip, tandai dibaca, avatar, ringkasan, kirim). Pengiriman ke
  percakapan baru memilih nomor aktif dengan beban paling ringan lalu
  menempelkannya.

- `npm run check` kini ikut memeriksa `whatsapp-manager.js`, `follow-up.js`,
  dan `knowledge-loader.js` — tiga file inti yang selama ini lolos dari syntax
  check di CI.

- **Semua dialog bawaan browser diganti.** 14 pemakaian `confirm()`/`alert()`
  di `admin.js` dan `settings.js` dihapus: dialog OS tidak bisa digaya, tidak
  ikut bahasa yang dipilih user, dan memblokir thread. Penggantinya memakai
  `<dialog>` dengan gaya yang sama seperti `.workspace-dialog` di inbox.
  Konfirmasi yang menghapus sesuatu kini menjelaskan akibatnya, bukan hanya
  menanyakan "yakin?".
- `settings.js` sebelumnya **tidak memakai i18n sama sekali** — seluruh
  teksnya Indonesia dan tidak berubah walau user memilih English. Sekarang
  helper `tr()` tersedia di sana, dan seluruh string baru punya pasangan
  ID/EN (389 kunci, seimbang di kedua bahasa).

- **Model AI default: `qwen-2.5-72b-instruct` → `google/gemini-2.5-flash`.**
  Alasannya bukan harga (biayanya setara karena balasan WhatsApp pendek,
  sehingga biaya didominasi token masuk), tapi kecepatan: 0,9–1,3 detik
  dibanding 3–7 detik. Funnel sendiri menargetkan balasan di bawah 5 menit.
  Gemini juga lebih patuh pada kontrak keluaran (8/8 vs 2/3 pada uji yang sama)
  dan mengikuti tahap discovery playbook, bukan langsung menawarkan harga.
- Daftar model di panel admin dirapikan: 4 dari 7 pilihan sebelumnya sudah
  tidak ada di OpenRouter (`mistralai/mistral-7b-instruct`,
  `google/gemini-2.0-flash-exp`, `anthropic/claude-3.5-haiku`,
  `anthropic/claude-opus-4-1`) — memilihnya membuat balasan gagal tanpa
  pesan yang jelas. Semua ID sekarang sudah diverifikasi aktif, dan labelnya
  menampilkan harga masuk dan keluar terpisah karena keduanya bisa berbeda
  jauh (Gemini Flash: masuk $0,30 tapi keluar $2,50).
- Harga acuan Trader's Mastermind dibakukan jadi **normal Rp1.900.000 → promo
  Rp99.000**. Sebelumnya dokumen memuat tiga angka (Rp4.900.000, Rp1.900.000,
  Rp99.000) tanpa aturan pemakaian, sehingga AI kadang menyebut harga normal
  Rp1,9jt dan kadang Rp4,9jt ke customer. Angka Rp4.900.000 sekarang hanya
  dipakai saat customer mempertanyakan kenapa harganya murah.

- Semua istilah teknis data-science di UI (`token`, `MODEL`, `STORAGE`,
  `training`, dsb.) diganti dengan bahasa bisnis/marketing (`kredit`,
  `MESIN AI`, `DATA`, `Latih AI`, dsb.) di kedua locale (ID/EN).
- Inbox membedakan "WhatsApp sedang tersambung..." dari "Belum ada
  percakapan" — sebelumnya keduanya tampil sebagai kotak masuk kosong yang
  sama meski API sudah mengembalikan `phase` untuk kasus WhatsApp belum
  siap.
- Setiap perusahaan sekarang punya identitas WhatsApp sendiri
  (`agnee-<companyId>`) alih-alih fallback ke client ID bersama — 4 dari 5
  tenant sebelumnya berbagi satu profil Chromium dan saling merusak sesi
  satu sama lain (kunci Singleton saling terhapus, QR tidak pernah muncul).
- Perusahaan "default" bootstrap dihapus konsepnya sepenuhnya: 41 titik
  fallback `database.companyId` di server.js dan ~30 default implisit di
  database.js dihapus. Setiap sesi dan pemanggil API key sekarang wajib
  menyebutkan company secara eksplisit. Perusahaan default lama di-rename
  menjadi Agnive (identitas aslinya) alih-alih dihapus.
- Notifikasi status WhatsApp (`whatsapp_phase`) kini didorong secara
  real-time lewat SSE ke UI alih-alih menunggu polling; polling hanya
  dipakai sebagai fallback setiap 30 detik.
- Workflow deploy GitHub Actions sekarang benar-benar menjalankan
  `docker-compose build` + `up -d` di server, bukan sekadar `git pull` dan
  me-restart systemd service lama yang sudah tidak dipakai.

- Tombol rail, menu percakapan, attachment, connection status, dan handoff kini
  menjalankan aksi nyata; kontrol yang sebelumnya placeholder sudah diaktifkan.
- Composer dapat menampilkan konteks reply/lampiran tanpa menggeser area chat.
- Dialog connection menampilkan status sesi aktif dan tidak meminta QR ulang
  saat WhatsApp sudah connected.

### Fixed

- **Halaman Settings menawarkan yang tidak bisa dipakai agent.** Tab
  Paket & Pembayaran tampil untuk agent padahal `/v1/admin/company` menjawab
  403 — kartunya kosong dan tombol simpannya pasti gagal. Sekarang
  supervisor-only. Agent hanya punya satu tab, jadi bar tab-nya disembunyikan.
- **Nav menyembunyikan Settings dari agent** padahal agent boleh membukanya dan
  memang perlu: akun sendiri dan daftar tim ada di sana. Agent berakhir di
  halaman yang navigasinya sendiri menyangkal.
- **Kirim tindak lanjut manual bisa menghabiskan plafon harian beruntun.**
  Jalur manual mengosongkan `lastSentAt` supaya supervisor tidak perlu menunggu
  jadwal otomatis. Efek sampingnya jarak minimum hilang sepenuhnya: dengan
  plafon bawaan 5 di hari pertama, lima pesan bisa keluar ke satu orang dalam
  hitungan detik. Itu spam, dan tidak berhenti jadi spam karena manusia yang
  mengekliknya. Jaraknya sekarang diperpendek, bukan dihapus — yang berlaku
  adalah yang lebih kecil antara setelan company dan 15 menit. Plafon harian,
  jam kirim, dan batas hari tidak berubah. Aturannya pindah ke `follow-up.js`
  supaya jalur otomatis dan manual memakai sumber yang sama.
- **Paket personal bisa berakhir dengan lebih dari satu pemilik.** Plafon
  anggota diperiksa di route, sebelum transaksi penambahan. Dua permintaan yang
  datang bersamaan sama-sama melihat kuota masih sisa dan sama-sama lolos —
  pada paket personal yang plafonnya 1, hasilnya dua pemilik pada ruang yang
  seharusnya milik satu orang. Plafon kini ditegakkan lagi di dalam transaksi
  dengan baris company dikunci (`FOR UPDATE`), jadi permintaan kedua menunggu
  lalu melihat hitungan yang sudah benar. Terverifikasi: lima permintaan
  serentak pada plafon 2 menghasilkan tepat satu keberhasilan.
- **Nav inbox masih menyembunyikan Settings dari agent.** Perbaikan sebelumnya
  hanya menyentuh sidebar halaman; rail inbox tetap menandainya supervisor-only.
  Karena agent praktis hidup di inbox, tidak ada satu pun rute ke halaman yang
  server dengan senang hati melayani untuknya. Kelas cacat yang sama, nav yang
  berbeda — periksa **setiap** nav, bukan yang pertama ketemu.
- **Tombol "Percakapan baru" tertutup pil ID/EN di ponsel.** Pil itu `fixed`
  16px dari tepi layar dan selebar 80px, sedangkan header inbox hanya menyisakan
  64px, jadi 15×14px pojok tombol tertelan: `elementFromPoint` di sana
  mengembalikan tombol bahasa. Mengetuk pojok itu mengganti bahasa, bukan
  membuka percakapan. Clearance jadi 96px, dan dilepas dari `md` ke atas —
  di sana rail sudah jadi sidebar dan header tidak lagi menempel tepi layar.
- **Dua tombol nav mengumumkan nama yang sama.** `nav.admin` dan `nav.settings`
  sama-sama berbunyi "Pengaturan", sisa kamus lama dari sebelum halaman Admin
  ada. Di ponsel label visualnya disembunyikan, jadi tombol Admin dan Setting
  sama sekali tak terbedakan oleh pembaca layar. `nav.admin` kini "Panel admin".
- **Sidebar halaman (Lead List, Settings, Admin) meremas isi di ponsel.** Kolom
  248px tetap terpasang di layar 390px, jadi isi halaman tersisa ~130px dan
  judulnya terpotong. Di bawah `md` sidebar jadi bar horizontal yang membungkus,
  bukan menggulir ke samping: bar yang menggulir menyembunyikan justru item
  halaman yang sedang dibuka.
- **Halaman masuk kehilangan branding di ponsel.** Panel kiri (logo + headline)
  tersembunyi di bawah `lg`, jadi yang tersisa hanya form di latar kosong.
  Halaman lama tetap menampilkannya versi pendek; sekarang sama.
- **Build image mengunduh Chromium yang tidak dipakai.** Stage build frontend
  memasang devDependencies, jadi puppeteer ikut terpasang dan mengunduh
  Chromium yang tahap itu tidak pernah menjalankannya.

- **Lingkaran skor lead gepeng** (terukur 41,8 × 52 px, seharusnya 52 × 52).
  `.lead-score` adalah flex item, dan flex item menyusut kalau teks di
  sebelahnya panjang — terlihat jelas di percakapan grup, yang keterangannya
  paling panjang. Diperbaiki dengan `flex: none`, lalu ikut terbawa ke
  panel lead versi React.

- **Pesan yang sudah terkirim bisa terlihat seperti gagal kirim.**
  `window.WWebJS.sendMessage` menserialisasi model hasilnya sendiri, dan
  membaca model WhatsApp bisa melempar — di produksi ia melempar berulang
  dengan error `r` yang sama seperti yang sudah lama muncul di jalur baca.
  `sendTextForUi` membiarkan lemparan itu naik ke pemanggil, sehingga pesan
  yang sudah sampai ke customer dilaporkan gagal. Itu akar dari insiden tindak
  lanjut yang mengirim pesan sama 20 kali.
  Sekarang setiap langkah setelah pengiriman tidak bisa lagi menggagalkan
  pengiriman itu sendiri: receipt diambil secara defensif (id atau waktu yang
  tidak terbaca cukup dikosongkan, bukan melempar), `sendSeen` yang gagal
  diabaikan, dan kalau pengiriman melempar kita periksa dulu riwayat chat —
  kalau pesan dengan isi persis sama dari kita muncul dalam lima detik
  terakhir, itu dianggap terkirim dan receipt-nya dipulihkan dari sana.
  Pemulihan ini dicatat di log; kalau sering terpakai, penyebabnya ada di
  serialisasi model WhatsApp dan pantas dikejar ke sana.
  Lampiran sengaja dikecualikan dari pemulihan: isinya tidak dapat dibandingkan
  dengan teks, jadi kemiripan body bukan bukti yang sah.

- **Follow-up mengirim pesan yang sama berulang setiap lima menit.** Satu
  customer menerima pesan identik 20 kali dalam 13 jam sebelum ini ketahuan.
  Penyebabnya urutan operasi di `FollowUpScheduler.send()`: pesan dikirim
  dulu, percobaannya dicatat kemudian. `sendTextForUi` mengirim ke WhatsApp
  lalu menserialisasi hasilnya di dalam `pupPage.evaluate`, dan ketika
  serialisasi itu gagal — di produksi ia gagal berulang kali dengan error `r`
  yang sama seperti pada jalur baca — pesannya SUDAH terkirim tetapi
  pemanggilnya melempar sebelum sempat mencatat. Tick berikutnya melihat
  plafon harian masih kosong dan mengirim lagi.
  Plafon `[1,1,1]` dan jarak minimum 180 menit sama sekali tidak menahannya,
  karena keduanya dihitung dari catatan yang tidak pernah ditulis.
  Sekarang percobaannya dicatat **sebelum** dikirim. Asimetrinya besar:
  percobaan yang tercatat tapi gagal terkirim merugikan satu pesan yang
  hilang, sedangkan percobaan yang terkirim tapi tidak tercatat merugikan
  pesan berulang tanpa batas ke customer sungguhan — dan reputasi nomor
  WhatsApp-nya. Kalau harus salah, salah ke arah diam.

- **Kolom "Pesan customer terakhir" menampilkan epoch mentah.** Driver Postgres
  mengembalikan BIGINT sebagai string, jadi pemeriksaan `typeof value ===
  'number'` tidak pernah terpenuhi dan angka detik bocor ke tabel dan ke file
  ekspor.

- **Dropdown "Metode pembayaran" jauh lebih tinggi daripada seharusnya**
  (terukur 104px, seharusnya 42px). `.plan-config` adalah grid dua kolom, dan
  sel grid meregang setinggi barisnya. Karena `<label>` di dalamnya juga sebuah
  grid, baris otomatisnya ikut meregang — jadi sebuah `<select>` yang sendirian
  di kolom kiri menjadi setinggi tiga field di kolom kanan.
  Diperbaiki dengan `align-items: start` pada `.plan-config` dan
  `align-content: start` pada labelnya. Hanya muncul di layar lebar; di bawah
  700px grid-nya sudah satu kolom, sehingga tidak pernah terlihat saat
  pengujian di pane sempit.
  Diperiksa ulang ke seluruh halaman pengaturan: dari 44 kontrol form, tidak
  ada lagi yang tingginya di atas 50px.

- **Pemanggilan database baru dijaga `canCall()`.** `.catch()` tidak menangkap
  TypeError dari method yang tidak ada, dan driver pengganti (test, demo) tidak
  memiliki semuanya — itu sempat membuat route ringkasan percakapan menjawab
  500 tanpa jejak begitu ia mulai memanggil `getConnConfig()`.

- **Catatan pesan masuk (`inbound_messages`, migration 019).** Untuk jalur
  whatsapp-web.js, database sebelumnya hanya menyimpan balasan KITA
  (`outbound_replies`) — isi chat customer hanya hidup di dalam browser
  Chromium. Akibatnya kolom "pesan terakhir" ikut mati setiap kali client
  WhatsApp bermasalah. Tabel ini menyimpannya untuk kedua provider.
  Idempotent lewat `UNIQUE (company_id, wa_message_id)`: whatsapp-web.js
  menembakkan ulang event setelah reconnect dan Meta mengirim ulang webhook
  yang belum di-ACK, jadi pesan yang sama bisa sampai dua kali.
  `listLastInboundPerChat()` memberi satu baris per percakapan lewat satu
  query `DISTINCT ON` — export Sheets butuh itu, dan memanggil per kontak akan
  menjadi ratusan query tiap sinkronisasi.
- **Dasar rotator nomor lewat QR** (migration 019): `whatsapp_connections`
  mendapat `is_active`, dan `whatsapp_chat_numbers` menempelkan percakapan ke
  satu nomor — cerminan `cloud_chat_numbers` di jalur Cloud API, dengan alasan
  yang sama. Kolom `connection_id` di `inbound_messages` mencatat nomor mana
  yang menerima tiap pesan.

- **Rotator nomor WhatsApp lewat Cloud API** (migration 018). Satu company kini
  boleh punya banyak nomor: `UNIQUE (company_id)` dilepas dan diganti
  `UNIQUE (company_id, phone_number_id)`. `phone_number_id` tetap unik global
  karena webhook Meta memetakan pesan masuk ke company lewat kolom itu.
  Jalur Cloud API dipilih karena tidak memakai Chromium: satu nomor lewat
  whatsapp-web.js terukur ~400 MB dan ~118 pid di produksi, Cloud API mendekati
  nol.
  **Rotasi hanya berlaku untuk percakapan baru.** Tabel `cloud_chat_numbers`
  menempelkan tiap percakapan ke satu nomor selamanya — termasuk kalau nomor itu
  kemudian dinonaktifkan. Di sisi customer, balasan dari nomor lain bukan
  kelanjutan percakapan melainkan chat baru dari nomor asing, dan riwayatnya
  pecah. Pesan masuk menempelkan percakapan ke nomor yang menerimanya; itu
  sumber kebenaran terkuat karena customer memang sedang bicara ke nomor itu.
  Percakapan baru jatuh ke nomor aktif dengan beban paling ringan, bukan
  round-robin berbasis urutan, supaya nomor yang ditambah belakangan langsung
  ikut menyerap beban.
  Settings mendapat daftar nomor: tambah nomor (dengan nama opsional),
  keluarkan/masukkan ke rotasi, dan hapus. Token dan app secret tidak pernah
  dikirim balik ke browser.

- **Halaman pengaturan tindak lanjut** di Settings. Mesinnya, API-nya, dan
  kunci terjemahannya sudah ada sejak rilis follow-up, tapi tidak pernah ada
  antarmukanya — supervisor tidak punya cara menyalakan atau mengatur plafon
  selain memanggil API langsung. Sekarang ada: sakelar aktif/nonaktif, batas
  kirim per hari, jarak minimum antar pesan, jam kirim, dan ringkasan berapa
  yang terkirim/dibalas/sedang berjalan.
  Salinan di halaman itu menegaskan hal yang paling sering disalahpahami:
  angkanya batas atas, bukan target, dan menyalakannya TIDAK menyasar
  percakapan lama — rangkaian hanya dimulai untuk chat baru sesudahnya.

- **Memilih "Link pembayaran + transfer bank" justru menyimpan dua-duanya
  kosong.** `savePaymentConfig()` membandingkan metode persis ke `'link'` /
  `'bank_transfer'`, jadi nilai `'both'` yang baru tidak cocok dengan keduanya
  dan semua field dikirim sebagai string kosong. Ditemukan saat menelusuri
  jalur simpan setelah menambahkan opsinya.

- **Pembayaran boleh link DAN transfer bank sekaligus** (`payment_method = 'both'`,
  migration 017). Sebelumnya metodenya eksklusif, jadi company yang menerima
  keduanya — pola lumrah di Indonesia — harus memilih satu dan yang satunya
  tidak pernah sampai ke konteks AI. Saat keduanya aktif, AI diminta menawarkan
  dua-duanya dan membiarkan customer memilih.
- **Follow-up tahu konteks percakapan.** Sebelumnya `buildFollowUpPrompt()`
  hanya menerima nomor hari, follow-up sebelumnya, dan playbook — tidak tahu
  apa pun tentang percakapannya, jadi satu-satunya yang bisa dilakukan adalah
  mengulang penawaran umum. Sekarang lima balasan terakhir kita ikut dibawa,
  dan kalau link checkout sudah dikirim tapi belum dibalas, follow-up pertama
  diminta menanyakan langsung dan singkat ("sudah sempat checkout?", "ada yang
  masih mengganjal?") alih-alih mengirim ulang penawaran. Aturan anti-nagging
  tetap berlaku saat tidak ada langkah yang menggantung.

- **Kontrak keluaran ditegakkan di kode, bukan cuma di prompt.** Sebelum balasan
  AI dikirim ke customer, `enforceReplyContract()` memeriksanya: kalau melanggar,
  model diminta menulis ulang SEKALI dengan pelanggarannya disebut eksplisit
  (prompt pendek, jadi aturannya tidak tenggelam); kalau klaim hasil/risiko masih
  ada, kalimat yang melanggar dibuang; kalau tidak ada isi aman yang tersisa,
  balasan otomatis dibatalkan dan percakapan jatuh ke manusia.
  Alasannya terukur: dengan system prompt 52.000 karakter, Gemini Flash tetap
  menulis "risiko kakak nyaris nggak ada" dan mengarang "rata-rata perbaikan
  signifikan di 60 hari pertama". Larangan yang terkubur di prompt panjang tidak
  dipatuhi konsisten.
- **Deteksi klaim hasil dan klaim risiko** (`CLAIM_PATTERNS`). Sebelumnya tidak
  ada cek apa pun untuk ini — `styleWarnings()` hanya menjaga panjang, emoji,
  markdown, dan kalimat template. Pola sengaja sempit: "jaminan uang kembali",
  "trading tetap berisiko", dan "link pembayarannya aman" harus lolos bersih,
  sementara "dijamin balik modal", "bebas risiko", "lebih aman buat modal",
  "meminimalisir risiko", dan "teruji" ditandai.
- **Klarifikasi untuk balasan pendek yang ambigu.** Kalau customer membalas "ya",
  "oke", atau "1" sementara giliran CS terakhir bukan pertanyaan dan tidak memuat
  daftar bernomor, AI menanyakan maksudnya alih-alih menebak. Pembedanya
  deterministik (`isAmbiguousCustomerReply()`), tidak bergantung kepatuhan model,
  dan link dibuang paksa dari kalimat klarifikasi.

- **WhatsApp macet selamanya di "Syncing messages 100%".** Watchdog pemulihan
  sesi hanya berjalan selama fase `starting` dan `authenticated`. Begitu
  WhatsApp menembakkan `loading_screen`, fase berubah jadi `syncing` dan tick
  berikutnya langsung keluar sambil menghapus timernya — jadi kalau `ready`
  tidak pernah datang setelah itu, tidak ada lagi yang memulihkan. Fase
  bertahan di `syncing` 100% sampai container di-restart, dan UI berputar tanpa
  ujung. Ini menjelaskan sifat kambuhannya: saat tidak ada backlog, watchdog
  sempat menang balapan dan menandai `ready`; saat ada pesan yang harus
  disinkronkan, `loading_screen` menang dan pemulihan mati.
  Watchdog sekarang ikut mengawasi `syncing`, punya batas waktu nyata (5 menit),
  membedakan "sedang sibuk" dari "macet" lewat pergerakan persen, dan kalau
  menyerah ia melaporkan fase `error` — bukan diam. Fase `error` bisa
  ditindaklanjuti `/v1/whatsapp/qr-refresh` (quarantine profil + start ulang),
  sedangkan `syncing` tidak.
- **Renderer Chromium yang mati tidak terdeteksi sama sekali.** Event
  `disconnected` milik whatsapp-web.js hanya menyala untuk logout di sisi
  WhatsApp, jadi browser yang kena OOM-kill menggantung tanpa jejak. Sekarang
  `pupPage` (`close`, `error`) dan `pupBrowser` (`disconnected`) diawasi, dengan
  penjaga agar `destroy()` yang disengaja tidak ikut tertangkap.
- **`mem_limit` app dikembalikan ke 1536m dan `pids_limit` ke 1024.** Chromium +
  Node sudah memakai ~635 MB hanya dengan satu company tersambung, jadi pada
  768m sinkronisasi akun ber-backlog menembus plafon dan renderer kena
  OOM-kill. Nilai ini pernah dinaikkan manual di VPS tapi tidak pernah masuk
  repo, sehingga `git reset --hard` saat memperbaiki CI membuangnya dan deploy
  berikutnya mengunci balik ke 768m.
- **Fase `ready` ditetapkan di dua tempat dengan hasil berbeda.** Jalur watchdog
  lupa membersihkan `qrDataUrl`/`syncPercent`, sehingga status publik masih
  melaporkan `hasQr: true` padahal sudah tersambung. Sekarang keduanya lewat
  satu `_markReady()`.
- **Fase `ready` disiarkan dua kali.** Watchdog dan event `ready` bawaan
  whatsapp-web.js bisa sampai duluan bergantian, sehingga setiap browser yang
  terhubung memuat ulang workspace dua kali di setiap koneksi.
- **Frontend menghapus field status yang tidak dikirim event.** Handler SSE
  menyalin `payload.account` mentah-mentah, jadi setiap event `syncing`
  (yang tidak membawa akun) menghapus akun yang sudah diketahui; `percent` juga
  tidak pernah masuk state sehingga `openConnection()` membaca `syncPercent`
  basi.
- **Dialog koneksi membuang alasan kegagalan dari server** — semua error
  terlihat sama ("koneksi lambat"), dan tombol ⟳ yang menjawab 404 saat fase
  `syncing` hanya menulis ke console sehingga terasa mati total. Keduanya kini
  menampilkan alasan sebenarnya.

- **Hapus dokumen playbook tidak punya konfirmasi apa pun** — sekali klik
  langsung terhapus, padahal isinya dipakai AI sebagai sumber jawaban.

- **Playground auto-reply balas HTTP 500** kalau driver database tidak
  menyediakan `getPlaybookContext` — `.catch()` hanya menangkap promise yang
  reject, bukan `TypeError` sinkron dari memanggil sesuatu yang bukan fungsi.
  Ditambahkan guard `typeof` yang sama seperti yang sudah dipakai jalur
  balasan live.
- **AI re-introduce diri di setiap pesan** — `generateAutoReply()` kini mengambil
  10 pesan terakhir dari chat WhatsApp dan meneruskannya sebagai conversation
  history ke LLM. AI tahu konteks percakapan sebelumnya dan tidak memulai
  ulang dengan "Halo kak, aku Anya…" setiap kali customer membalas.
- **Nama persona TM salah** — `tenant.json` sebelumnya menyebutkan
  `assistantName: "Admin"` padahal persona customer-facing-nya adalah
  **Anya**. Dikoreksi, juga di `reply-policy.md`.

- Tombol koneksi WhatsApp, panel admin, dan playground kini disembunyikan
  untuk agent non-supervisor; agent yang login sebelum WhatsApp perusahaan
  tersambung melihat pesan "hubungi supervisor" alih-alih dialog QR yang
  gagal.
- QR code sekarang muncul untuk supervisor dari perusahaan yang WhatsApp-nya
  belum pernah dijalankan sama sekali (`qr-refresh` sebelumnya hanya
  me-restart client yang error, tidak menyalakan client yang belum pernah
  ada).
- `qr-refresh` tidak lagi terkunci permanen oleh limit `max_whatsapp` pada
  perusahaan yang sudah punya koneksi — limit sekarang hanya menghalangi
  pembuatan koneksi baru, bukan penyegaran QR pada koneksi yang sudah ada.
- Supervisor pemilik akun (`owner`) tidak lagi mendapat 403 acak di halaman
  admin — sesi yang di-refresh dari DB menulis ulang role mentah `owner`
  alih-alih `supervisor` yang dipahami otorisasi, menyebabkan kegagalan
  intermiten setiap 60 detik.
- Agent yang mengklaim chat kosong (belum ada yang menangani) tidak lagi
  diblokir 403 — pengetatan otorisasi chat sebelumnya membuat agent tidak
  bisa mengambil percakapan apa pun.
- Assignment chat ke agent sekarang benar-benar terikat perusahaan
  (isolasi ganda WhatsApp + routing), mencegah agent satu tenant melihat
  atau mengambil alih chat milik tenant lain.
- `PATCH /v1/admin/company` memvalidasi `paymentLink` sebagai URL
  http(s); sebelumnya bisa diisi skema apa pun (mis. `javascript:`).
- Isi `knowledge_client` yang salah pasang diperbaiki: akun platform
  Agnive sempat menampilkan playbook/FAQ proprietary milik tenant lain
  (`bzone`) alih-alih konten internalnya sendiri.
- Server tidak lagi crash total ketika whatsapp-web.js melempar error
  internal (mis. `TargetCloseError` saat `Client.inject`); ditambahkan
  handler `unhandledRejection`/`uncaughtException` di level proses.
- Sesi WhatsApp yang di-restore dari disk tidak lagi macet selamanya di
  fase `authenticated`; pengecekan pemulihan sesi sekarang diulang setiap
  5 detik (maks. 12 kali) alih-alih hanya sekali di detik ke-5.
- Event `authenticated` yang kadang ditembak ulang oleh whatsapp-web.js
  setelah `ready` tidak lagi memundurkan status koneksi di UI.
- Form login tidak lagi terisi otomatis dengan kredensial default lama
  (`admin@agnee.local` / `agnee-demo`) yang sudah tidak berlaku di server.
- Grid layout panel inbox diperbaiki setelah penambahan tab Inbox/Archived
  (baris grid yang hilang menyebabkan filter row tumpang tindih).
- Status `ready` tidak lagi dilaporkan palsu saat sesi WhatsApp yang
  di-restore terhubung secara socket (`getState() === 'CONNECTED'`) tapi
  helper halaman whatsapp-web.js (`window.WWebJS`) belum selesai ter-inject
  — endpoint yang bergantung padanya (mark-read, kirim pesan, pinned) gagal
  diam-diam sebelumnya. Sekarang di-restart penuh (destroy + reinit, sesi
  LocalAuth tetap dipakai) sekali begitu ketidaksesuaian ini terdeteksi.
- QR pairing kini diperbarui via dua mekanisme: SSE push segera saat
  WhatsApp merotasi QR (~setiap 20 detik), didukung polling fallback 15
  detik yang tetap jalan meski SSE terputus sejenak — sehingga QR di
  layar tidak expired sebelum sempat di-scan.

- MCP smoke test sekarang gagal dengan jelas ketika API key backend salah,
  alih-alih mencetak respons `Unauthorized` sebagai status yang terlihat sukses.
- Volume state OAuth sekarang dimiliki user non-root container sehingga dynamic
  client registration dapat dipersist tanpa gagal sebagai metadata invalid.
- Stale Chromium `Singleton*` lock dari hostname container lama dibersihkan
  sebelum session restore, sehingga redeploy tidak mengunci profil WhatsApp.

- Payload thumbnail JPEG Base64 pada pesan WhatsApp `interactive` tidak lagi
  bocor sebagai teks ke bubble, preview inbox, atau ringkasan lead; thumbnail
  kini dirender sebagai gambar dan tetap dapat dibuka di image viewer.
- Recovery sesi tersimpan kini melanjutkan sinkronisasi baik dari fase
  `starting` maupun `authenticated`, sehingga restart tidak berhenti di tengah.
- Preview thumbnail Base64 kini mempertahankan tipe asli (`Video`, `Foto`, atau
  `Dokumen`) dan caption, bukan menyamaratakan semuanya sebagai pesan interaktif.
- Video WhatsApp sekarang memiliki preview dengan tombol play dan terbuka dalam
  player modal berukuran nyaman, lengkap dengan controls dan download.

### Known issues — 2026-09-14

- **`WWebJS.sendMessage` melempar di hampir setiap pengiriman, bukan sesekali.**
  Uji kirim ke nomor sendiri memicu log `receipt dipulihkan dari riwayat chat`
  padahal pesannya sampai dengan `ack: 3`. Jalur pemulihan di `sendTextForUi`
  menahannya, tetapi akarnya ada di serialisasi model whatsapp-web.js dan belum
  dikejar. Selama belum, tidak ada lapis lain di bawah jalur pemulihan itu.
- **Tindak lanjut otomatis MATI di keempat company** dan belum dinyalakan lagi.
  Kalau dinyalakan, mulai dari satu percakapan uji, bukan seluruh basis.
- Kredensial OneDrive dan Google Sheets belum diisi di produksi, jadi kedua
  sinkronisasi belum pernah berjalan terhadap akun sungguhan.
- `/v1/messages/:messageId/media` masih dilayani nomor utama; route itu hanya
  membawa `messageId` tanpa `chatId` untuk dipetakan ke nomor.

### Investigated — bukan bug

- **"Pesan grup semua di kiri."** Seluruh 27 id pesan di grup yang dilaporkan
  berawalan `false_` — penanda milik WhatsApp sendiri, bukan tafsiran Agnee.
  Akun yang tersambung belum pernah mengirim apa pun di grup itu; nama yang
  dikira "kita" ternyata akun pribadi yang berbeda, dan dari sudut pandang
  akun yang tersambung ia memang peserta lain. Perataan kiri/kanan sudah benar.
  Jalan keluarnya menyambungkan nomor itu sebagai nomor kedua lewat rotator —
  bukan memindahkan pesan peserta lain ke kanan, yang akan memalsukan siapa
  pengirimnya.

### Belum dikerjakan — antrean per 2026-09-14

Poin 1–3 antrean sebelumnya (rotator, export, tabel pesan masuk) sudah selesai
dan pindah ke bagian Added di atas. Sisanya:

1. **Follow-up mati di semua company** setelah insiden spam 2026-09-14, dan
   sengaja dibiarkan mati sampai ada keputusan. Kalau dinyalakan lagi: bertahap,
   satu chat uji dulu, bukan seluruh basis.
2. **Kredensial ekspor cloud belum diisi** — `onedrive_connections` dan
   `gsheets_connections` keduanya nol baris di produksi, jadi sinkronisasi belum
   pernah berjalan terhadap akun asli. Unduhan XLSX/CSV tidak terpengaruh.
3. **UI kirim tindak lanjut manual** — route `/v1/follow-up/draft` dan `/send`
   plus kunci i18n `fu.manual*` sudah ada, tapi belum punya antarmuka di mana
   pun. Tempatnya di inbox, per percakapan.
4. **Media dari nomor kedua belum bisa diambil** —
   `/v1/messages/:messageId/media` hanya membawa `messageId`, tanpa `chatId`
   untuk dipetakan ke nomor, jadi selalu dilayani nomor utama.
5. **Konfigurasi produksi yang belum diisi** — pembayaran keempat company masih
   `none`; `[LINK_AKSES]` masih placeholder di `chart-campaign.md`.
6. **Kecil** — balasan "yakinin aku" masih ~163 kata setelah satu kali tulis
   ulang (batas 150; panjang sengaja diperlakukan sebagai pelanggaran lunak).
   `/v1/admin/playground/auto-reply` masih satu pesan tanpa history, jadi kasus
   multi-turn tidak bisa diuji dari sana.

### Known issues — status per 2026-09-12

Poin 1 dan 3 sudah diperbaiki (lihat Added di atas). Poin 2 **sengaja tidak
dikerjakan**: gerbang "tahan harga sampai nama + broker tercatat" dibatalkan
oleh funnel Recovery Package, yang memang menyebut harga sejak balasan pertama.
Mengembalikannya akan merusak funnel yang berlaku.

Catatan lama, ditemukan lewat test 8-turn di production (2026-09-10) terhadap Anya/tradersmastermind,
setelah fix conversation history dan model swap ke Gemini. Cek otomatis (kontrak
output, klaim hasil trading) lulus 0 pelanggaran, tapi transkrip menunjukkan
tiga masalah funnel yang cek otomatis tidak tangkap:

1. **Balasan singkat ambigu ("1", "ya", "oke") ditebak, bukan diklarifikasi.**
   Kalau history tidak memuat opsi bernomor eksplisit, AI tetap mencoba
   menjawab seolah tahu maksudnya — dalam satu kasus uji, dia malah membahas
   onboarding pasca-bayar padahal customer belum memutuskan beli.
2. **Gerbang capture nama + broker (Stage WL di sales-funnel.md) bisa
   terlewat.** Kalau customer tidak menjawab saat ditanya nama/broker dan
   melanjutkan topik lain, AI tidak menanyakan ulang dan tetap lanjut memberi
   harga di stage berikutnya — lead masuk ke harga tanpa data untuk follow-up.
3. **Bahasa hasil yang menjurus ke janji tanpa angka** ("modalmu bisa tumbuh
   lagi dengan aman") lolos filter kata terlarang (yang berbasis
   pola/angka) karena tidak menyebut figur, tapi mengarah ke arah yang sama.

Perbaikan yang diusulkan: tambah aturan eksplisit di system prompt/funnel —
(a) pesan ambigu tanpa rujukan jelas → klarifikasi dulu, jangan menebak;
(b) jangan bahas onboarding/pasca-bayar sebelum keputusan beli; (c) block
harga sampai nama+broker tercatat. Belum dikerjakan — menunggu keputusan user.

### Security

- **Eskalasi privilese ditutup**: supervisor perusahaan sebelumnya bisa
  mengubah `planStatus`, `plan`, dan seluruh kuota (`aiMessageLimit`,
  `maxUsers`, `maxPlaybooks`, `maxWhatsapp`) miliknya sendiri lewat
  `PATCH /v1/admin/company` — termasuk mengaktifkan diri sendiri dari
  trial ke `active` dan menghapus batas pesan AI. Field-field ini kini
  hanya bisa diubah oleh pemanggil API key (tim Agnee).
- **Kebocoran knowledge base lintas tenant ditutup**: `knowledgeClient`
  bisa diisi bebas oleh supervisor mana pun, sehingga satu tenant bisa
  mengarahkan AI-nya membaca playbook/FAQ/harga milik tenant lain yang
  bersifat proprietary. Field ini sekarang termasuk entitlement
  platform-only di atas.
- **Sesi tanpa company tidak lagi tembus ke tenant default**: sesi yang
  kehilangan `companyId` (token cacat, atau jalur API key tanpa header)
  sebelumnya diam-diam jatuh ke data perusahaan "default" bawaan sistem.
  Sekarang ditolak eksplisit (`401`) — tidak ada lagi tenant default yang
  bisa dijadikan tempat jatuh.
- Payload webhook inbound sekarang menyertakan `companyId`, karena satu
  URL webhook melayani seluruh tenant dan penerima sebelumnya tidak
  punya cara membedakan pesan milik perusahaan mana.

- Setup dan operations runbook lengkap, knowledge FAQ per kategori, sales
  funneling playbook, qualification schema, lead scoring, serta reply policy.
- Work history untuk mencatat keputusan arsitektur, UX WhatsApp, MCP, deployment,
  dan konsolidasi ke repository canonical Agnee.
- OAuth 2.1 Authorization Code + PKCE untuk koneksi ChatGPT, termasuk protected
  resource metadata, authorization-server discovery, dynamic client
  registration, rotating refresh token, dan login admin Agnee.
- Konfigurasi Nginx exact-host untuk tiga subdomain, TLS bootstrap, helper deploy
  Radmond, health checks Compose, volume state OAuth, dan remote MCP smoke test.
- Parameter `limit` pada `read_conversation` serta idempotency key otomatis pada
  setiap pemanggilan `send_whatsapp_message`.

- Reply pesan dari seluruh area baris melalui double-click, lengkap dengan
  quoted-message preview dan tombol reply yang muncul saat hover/focus.
- Pengiriman lampiran gambar, video, audio, dan PDF hingga 6 MB.
- Dialog percakapan baru, Contacts, Funnel, menu aksi percakapan, serta copy
  reference dengan fallback yang tetap bekerja tanpa izin clipboard.
- Lead assignment in-memory dan endpoint lead context untuk alur handoff MVP.
- Test API untuk quoted reply, attachment, idempotency, dan lead assignment.
- Status pesan lengkap: error, pending, sent, delivered, read, dan played,
  dengan tooltip yang menjelaskan arti setiap ikon.
- Fullscreen image viewer dengan download, tombol zoom, wheel/trackpad zoom,
  pinch gesture, drag/pan, double-click zoom, reset/fit, dan keyboard controls.
- Pembacaan pinned messages langsung dari WhatsApp, banner tetap di bawah header,
  daftar seluruh pesan pinned, serta navigasi dan highlight ke pesan aslinya.
- Pinned chat disinkronkan dari WhatsApp, diprioritaskan di bagian atas inbox,
  dan ditandai dengan ikon pin seperti WhatsApp Desktop.
- Quoted-message embed dapat diklik untuk memuat histori, scroll halus, dan
  menyorot pesan asli yang sedang dibalas.

### Planned

- Preview inline video, audio, dan dokumen.
- Knowledge base FAQ, klasifikasi intent, lead scoring, dan funnel persistence.
- Handoff serta assignment sales yang persisten di database.
- Persistence database untuk OAuth grants dan autentikasi multi-tenant.
- Adapter resmi WhatsApp Business Platform untuk penggunaan production ber-SLA.

## [0.2.0] - 2026-08-30

### Added

- Responsive customer inbox dengan layout desktop fixed dan mobile single-panel.
- Pairing WhatsApp real melalui QR serta penyimpanan sesi lokal.
- Daftar percakapan, riwayat pesan, avatar, foto, stiker, quoted reply, dan nama
  pengirim pada group chat.
- Call log terstruktur: arah panggilan, jenis suara/video, waktu, dan durasi jika
  tersedia.
- Delivery indicator untuk pesan keluar.
- Server-Sent Events (`GET /v1/events`) untuk refresh pesan dan acknowledgement
  tanpa reload halaman.
- Server-side search serta filter `all`, `unread`, dan placeholder `qualified`.
- Lazy loading daftar chat dan riwayat hingga 600 pesan per percakapan.
- Lead context panel yang dapat ditutup dan berubah menjadi drawer pada layar
  sempit.
- Proxy terautentikasi untuk avatar serta media gambar/stiker WhatsApp.
- Idempotency key `clientRequestId` pada pengiriman pesan untuk mencegah pesan
  ganda ketika request diulang.
- Rekonsiliasi pesan setelah error jaringan agar UI tidak menawarkan retry jika
  WhatsApp sebenarnya sudah menerima pesan.
- MCP Streamable HTTP dan stdio dengan empat tools WhatsApp yang dibatasi.
- Demo mode, Docker Compose, server helper script, unit test, dan MCP smoke test.

### Changed

- UI diubah dari mock glassmorphism menjadi business workspace khas Agnee.
- Inbox dipadatkan agar lebih banyak kontak terlihat dalam satu viewport.
- Hanya area daftar kontak dan percakapan yang scroll; rail, header, composer,
  dan lead context tetap.
- Date separator tidak lagi sticky agar tidak menutupi media.
- Kontrol yang belum memiliki backend dinonaktifkan secara jujur.
- Fallback internal WhatsApp Web memuat riwayat lama secara eksplisit ketika
  serializer upstream gagal.
- Jalur send tidak lagi bergantung pada serializer `whatsapp-web.js` yang dapat
  error setelah pesan sebenarnya terkirim.

### Fixed

- Inbox kosong walaupun WhatsApp sudah berstatus connected.
- Session restore berhenti pada status `starting`.
- Event mentah `[call_log]` tampil sebagai bubble teks.
- Preview chat memakai event teknis alih-alih pesan bermakna terakhir.
- Lead score demo tampil pada percakapan real.
- Foto profil tidak muncul pada chat berbasis LID dan group tertentu.
- Riwayat hanya membaca pesan yang kebetulan sudah ada di memori WhatsApp Web.
- Search race condition ketika query diubah cepat.
- Draft dihapus sebelum pengiriman dipastikan berhasil.
- UI menampilkan status gagal setelah pesan sebenarnya sudah terkirim, yang
  berisiko membuat pengguna mengirim duplikat.

### Security

- Signed HttpOnly session cookie untuk UI dan API key untuk server-to-server.
- Bearer token terpisah untuk MCP HTTP.
- Port container hanya di-bind ke loopback pada Compose.
- Media serta avatar diproxy melalui endpoint terautentikasi.
- Production menolak credential default yang tidak aman.

### Known limitations

- `whatsapp-web.js` bersifat unofficial dan dapat rusak ketika WhatsApp Web
  berubah; risiko logout atau account restriction tetap ada.
- Filter `qualified`, lead scoring, dan assignment sales belum memiliki database
  atau engine AI.
- Preview video, audio, dan dokumen penuh belum tersedia.
- UI saat ini ditujukan untuk satu workspace dan satu sesi WhatsApp.

## [0.1.0] - 2026-08-29

### Added

- Prototype awal login, inbox, composer, Fastify backend, WhatsApp Web adapter,
  serta MCP minimal.
- Brand assets Agnee dan demo conversation dataset.
