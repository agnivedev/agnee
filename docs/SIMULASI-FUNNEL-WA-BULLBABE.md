# Simulasi funnel WhatsApp Bull Babe (10 skenario)

Dibuat 2026-12-01T04:17:56.945Z oleh `scripts/sim-bullbabe-funnel.js`. Jalur server sungguhan (handleInboundMessage → buildReplyContext → alat → WordPress palsu bertanda tangan HMAC → Postgres lokal), model diganti "Rosa berskrip": alat dipanggil sesuai skrip skenario, balasan disusun dari hasil alat dan "Pertanyaan berikutnya" yang dihitung kode. Yang diuji adalah kode funnel, bukan gaya bahasa model. Data member palsu.

Teks dalam [kurung siku] = ringkasan hasil alat atau arahan internal yang dibaca Rosa (bukan teks yang akan dikirim apa adanya).

Temuan simulasi yang sudah diperbaiki di cabang ini:
- Balasan pendek ("iya", "ok", "belum punya", "Not yet") masuk jalur balasan-pendek yang tidak membawa alat, jadi YA untuk daftar_member/ajukan_connect tidak pernah diproses bila riwayat chat kosong. Kini jalur itu dilewati selama funnel aktif.
- ajukan_connect, daftar_member, dan catat_funnel belum masuk daftar alat berefek samping: eskalasi model bisa menjalankan ulang giliran yang sudah memanggilnya. Kini masuk.
- Event chat_started bisa terkirim dua kali bila pesan kedua datang sebelum penanda tersimpan. Kini penanda dipasang sebelum kirim dan dilepas bila WP tidak menerima.
- Sesudah akun dibuat, catatan funnel di prompt masih menanyakan email (disusun sebelum alat jalan). Kini hasil daftar_member membawa langkah berikutnya.
- Jawaban "belum" untuk deposit/posisi membuat pertanyaan yang sama diulang. Kini Rosa memberi arahan tanpa bertanya ulang; pengingat berikutnya lewat tindak lanjut per tahap.
- Pesan edukasi hanya berupa arahan dan penanda "sudah dikirim" tidak pernah ditulis. Kini catat_funnel mengembalikan teks edukasi (ID/EN, simulasi D9 + risiko) di sampaikan_dulu sekali per chat, plus satu kalimat untuk broker yang belum didukung.
- Arahan Hanny 1 Des (satu jalur, 1-2 pilihan per langkah): pertanyaan broker tanpa daftar opsi, tanggapan broker tak didukung langsung kembali ke broker pilihan, edukasi dipendekkan, link daftar hanya satu per pesan, tiap tindak lanjut berakhir dengan satu aksi (link /go/, kirim nomor akun, SUDAH DEPOSIT, SUDAH TRADING, salin link Friends), dan Rosa tidak mengirim pengingat dalam 20 jam sesudah pesan yang dipicu WordPress.
- Broker ditunda (TMGM) lanjut ke tanya-jawab. Kini Rosa diminta memilih broker lain dulu. Chat @lid tidak lagi ditagih email lewat tindak lanjut.

Bentuk respons WordPress palsu mengikuti bullbabe PR #95 (agnee-funnel.php, agnee-connect.php).

Belum diuji: model asli (gaya, kepatuhan satu pertanyaan per pesan, edukasi sekali). Saldo OpenRouter sekitar $2,19 per 1 Des dan dipakai bersama; jalankan /v1/coach/simulate setelah saldo diisi dan Hanny setuju.

## 1. Valetax, prefill ID, belum punya akun broker, belum paham rebate

**Member:** saya mau mendaftar akun Valetax

> alat tersedia: susun_rincian, cek_alamat, hitung_kebutuhan, cek_member, ajukan_connect, catat_funnel, daftar_member

**Rosa:** Halo Kak, Rosa dari Bull Babe 🐂 Mau daftar akun ya, siap aku bantu. Udah pernah denger soal rebate dari komisi IB belum, Kak?

**Member:** belum kak, apa itu?

> alat `catat_funnel` {"paham_rebate":"belum"} → `tercatat`; berikutnya: "Biasanya Kakak trading di broker apa?"

**Rosa:** Gini bedanya, Kak 👇
Tanpa Bull Babe: komisi IB dari tiap trade Kakak nggak balik ke Kakak, rebate-nya 0.
Lewat Bull Babe: 90% dari komisi IB itu balik ke Kakak, trade-nya profit atau loss.
Contoh simulasi: komisi IB $20 per lot, Kakak trading 10 lot sebulan → komisi $200 → Bull Babe kasih 90% = $180 balik ke Kakak, mau trade-nya profit atau loss. Tanpa Bull Babe: $0.
Trading tetap berisiko. Rebate bukan jaminan profit atau pengganti loss. Biasanya Kakak trading di broker apa?

**Member:** oh gitu. biasanya di valetax juga

> alat `catat_funnel` {"broker_biasa":"Valetax"} → `tercatat`; berikutnya: "Kakak udah punya akun Valetax?"

**Rosa:** Kakak udah punya akun Valetax?

**Member:** belum punya

> alat `catat_funnel` {"punya_akun":"belum"} → `tercatat`; berikutnya: "Seberapa sering Kakak trading? Harian, mingguan, atau baru mau mulai?"

**Rosa:** Seberapa sering Kakak trading? Harian, mingguan, atau baru mau mulai?

**Member:** baru mau mulai kak

> alat `catat_funnel` {"frekuensi":"baru_mulai"} → `tercatat`; berikutnya: "Biar rebatenya tercatat atas nama Kakak, boleh kirim nama lengkap sesuai KTP dan email yang mau dipakai? Sebaiknya email yang sama dengan akun Valetax nanti."

**Rosa:** Biar rebatenya tercatat atas nama Kakak, boleh kirim nama lengkap sesuai KTP dan email yang mau dipakai? Sebaiknya email yang sama dengan akun Valetax nanti.

**Member:** andi.pratama@gmail.com

> alat `cek_member` → `tidak_ditemukan`
> alat `daftar_member` {"mode":"preview","email":"andi.pratama@gmail.com","name":"Andi Pratama"} → `siap_konfirmasi`

**Rosa:** [cek_member: tidak_ditemukan] Aku cek dulu ya, emailnya andi.pratama@gmail.com? Balas YA kalau sudah benar.

**Member:** ya betul

> alat `daftar_member` {"mode":"submit"} → `dibuat`

**Rosa:** [daftar_member: dibuat] Akun Bull Babe sudah dibuat dengan email an•••@gmail. [arahan: Member baru mau mulai: tekankan akun kecil/Cent dan risiko trading. Tanpa saran lot, entry, atau nominal modal. | Pesan ini berisi SATU link saja: https://bullbabecapital.com/go/valetax/, dengan satu kalimat "daftar pakai email yang sama dengan akun Bull Babe", lalu satu aksi: "kirim nomor akun trading-nya ke sini kalau sudah jadi". Jangan menempelkan langkah panjang atau link lain; langkah rinci ]

Catatan funnel terakhir (dibaca Rosa):

```
## FUNNEL WHATSAPP BULL BABE (catatan internal, jangan dikutip mentah)
Member datang dari tombol Daftar di situs (teks prefill) untuk broker Valetax. Jangan bertanya ulang broker pilihannya.
Jawaban yang sudah tercatat: frekuensi trading: baru mulai; punya akun broker pilihan: belum; broker yang biasa dipakai: Valetax; paham rebate: belum. Jangan menanyakan ulang.
Pertanyaan berikutnya (SATU pertanyaan saja di pesan ini, kalimat boleh disesuaikan): "Biar rebatenya tercatat atas nama Kakak, boleh kirim nama lengkap sesuai KTP dan email yang mau dipakai? Sebaiknya email yang sama dengan akun Valetax nanti."
- Member baru mau mulai: tekankan akun kecil/Cent dan risiko trading. Tanpa saran lot, entry, atau nominal modal.
- Setelah member mengirim nama dan email, panggil daftar_member mode preview; bacakan nama dan email itu persis dan minta balas YA. Baru setelah YA di pesan berikutnya, panggil mode submit.
- Setiap kali member menjawab salah satu pertanyaan di atas, panggil catat_funnel dengan jawabannya (nilai baku). Kalau member bertanya hal lain, jawab dulu pertanyaannya, lalu kembali ke pertanyaan berikutnya.
- SATU langkah per pesan: satu link ATAU satu pertanyaan, paling banyak dua pilihan. Jangan mengirim beberapa link atau daftar opsi sekaligus. Tiap pesan berakhir dengan satu aksi jelas untuk member.
- Semua dijawab AI 24 jam; jangan menulis pesan "di luar jam kerja". Tanpa sinyal, entry, saran lot/modal, janji profit, kata "gagal"/"ditolak", dan jangan pernah minta password/OTP broker.
```

State tersimpan: `{"lang":"id","broker":"valetax","prefill":true,"answers":{"edukasi":"terkirim","frekuensi":"baru_mulai","punya_akun":"belum","broker_biasa":"Valetax","paham_rebate":"belum"},"member_status":"created","chat_started":true,"qualified":true,"deposit":false}`

Panggilan ke WordPress palsu (4):

- {"endpoint":"event","type":"chat_started","whatsapp":"6281100000001","data":{"broker":"Valetax","prefill":true,"lang":"id"}}
- {"endpoint":"event","type":"qualified","whatsapp":"6281100000001","data":{"broker":"Valetax","answers":{"paham_rebate":"belum","broker_biasa":"Valetax","punya_akun":"belum","frekuensi":"baru_mulai"}}}
- {"endpoint":"member (GET)","whatsapp":"6281100000001","result":"not_found"}
- {"endpoint":"member-create","whatsapp":"6281100000001","email":"an•••@gmail.com","broker":"Valetax","lang":"id","status":"created"}

## 2. Exness, prefill ID, sudah punya akun Exness (IB lain), connect dari chat

**Member:** Saya mau mendaftar akun Exness

> alat tersedia: susun_rincian, cek_alamat, hitung_kebutuhan, cek_member, ajukan_connect, catat_funnel, daftar_member

**Rosa:** Halo Kak, Rosa dari Bull Babe 🐂 Mau daftar akun ya, siap aku bantu. Udah pernah denger soal rebate dari komisi IB belum, Kak?

**Member:** udah tau, rebate dari komisi kan. biasa di exness, udah punya akun, trading tiap hari

> alat `catat_funnel` {"paham_rebate":"sudah","broker_biasa":"Exness","punya_akun":"sudah","frekuensi":"harian"} → `tercatat`; berikutnya: "Biar rebatenya tercatat atas nama Kakak, boleh kirim nama lengkap sesuai KTP dan email yang mau dipakai? Sebaiknya email yang sama dengan akun Exness nanti."

**Rosa:** Biar rebatenya tercatat atas nama Kakak, boleh kirim nama lengkap sesuai KTP dan email yang mau dipakai? Sebaiknya email yang sama dengan akun Exness nanti.

**Member:** budi.s@yahoo.co

> alat `cek_member` → `tidak_ditemukan`
> alat `daftar_member` {"mode":"preview","email":"budi.s@yahoo.co","name":"Budi"} → `siap_konfirmasi`

**Rosa:** [cek_member: tidak_ditemukan] Aku cek dulu ya, emailnya budi.s@yahoo.co? Balas YA kalau sudah benar.

**Member:** eh salah, budi.s@yahoo.com

> alat `daftar_member` {"mode":"preview","email":"budi.s@yahoo.com","name":"Budi"} → `siap_konfirmasi`

**Rosa:** Aku cek dulu ya, emailnya budi.s@yahoo.com? Balas YA kalau sudah benar.

**Member:** iya

> alat `daftar_member` {"mode":"submit"} → `dibuat`

**Rosa:** [daftar_member: dibuat] Akun Bull Babe sudah dibuat dengan email bu•••@yahoo. [arahan: Member trading aktif: tekankan rebate dihitung dari tiap trade di akun yang Connected. | Member sudah punya akun Exness. Satu langkah per pesan: minta email login broker dan nomor akun trading (jangan password), lalu ajukan dengan ajukan_connect bila alatnya ada (kalau tidak ada: "Siap kak, kami cek yah" dan teruskan ke tim). Panduan pindah IB Exness dari playbook dikirim hanya bila akunnya ternya]

**Member:** email exness budi.s@yahoo.com akun 51234567

> alat `ajukan_connect` {"mode":"preview","name":"Budi Santoso","broker":"Exness","identity":"budi.s@yahoo.com","trading_number":"51234567"} → `siap_konfirmasi`

**Rosa:** Aku ajukan: Exness, email bu•••@yahoo.com, akun ••••4567. Sudah benar? Balas YA.

**Member:** ya

> alat `ajukan_connect` {"mode":"submit","proposal_id":"eb90b2a1-eb44-49c6-af5b-2ee1b76b0c58"} → `diajukan`

**Rosa:** [arahan: nomor akun.]
Untuk detail pesanannya saya belum bisa memastikan, Kak.
Segera kami get back ke kakak ya, ini sedang kami teruskan ke tim terkait.

Catatan funnel terakhir (dibaca Rosa):

```
## FUNNEL WHATSAPP BULL BABE (catatan internal, jangan dikutip mentah)
Member datang dari tombol Daftar di situs (teks prefill) untuk broker Exness. Jangan bertanya ulang broker pilihannya.
Jawaban yang sudah tercatat: frekuensi trading: harian; punya akun broker pilihan: sudah; broker yang biasa dipakai: Exness; paham rebate: sudah. Jangan menanyakan ulang.
Nomor ini sudah terdaftar sebagai member: jangan membuat akun lagi; pakai cek_member untuk status dan lanjutkan dari tahap terakhirnya.
Langkah sekarang: nomor akun.
- Member trading aktif: tekankan rebate dihitung dari tiap trade di akun yang Connected.
- Member sudah punya akun Exness. Satu langkah per pesan: minta email login broker dan nomor akun trading (jangan password), lalu ajukan dengan ajukan_connect bila alatnya ada (kalau tidak ada: "Siap kak, kami cek yah" dan teruskan ke tim). Panduan pindah IB Exness dari playbook dikirim hanya bila akunnya ternyata di bawah IB lain, sebagai pesan tersendiri yang diakhiri satu aksi (bila jalurnya belum tercatat: "Aku teruskan ke tim ya").
- Setiap kali member menjawab salah satu pertanyaan di atas, panggil catat_funnel dengan jawabannya (nilai baku). Kalau member bertanya hal lain, jawab dulu pertanyaannya, lalu kembali ke pertanyaan berikutnya.
- SATU langkah per pesan: satu link ATAU satu pertanyaan, paling banyak dua pilihan. Jangan mengirim beberapa link atau daftar opsi sekaligus. Tiap pesan berakhir dengan satu aksi jelas untuk member.
- Semua dijawab AI 24 jam; jangan menulis pesan "di luar jam kerja". Tanpa sinyal, entry, saran lot/modal, janji profit, kata "gagal"/"ditolak", dan jangan pernah minta password/OTP broker.
```

State tersimpan: `{"lang":"id","broker":"exness","prefill":true,"answers":{"frekuensi":"harian","punya_akun":"sudah","broker_biasa":"Exness","paham_rebate":"sudah"},"member_status":"created","chat_started":true,"qualified":true,"deposit":false}`

Panggilan ke WordPress palsu (6):

- {"endpoint":"event","type":"chat_started","whatsapp":"6281100000002","data":{"broker":"Exness","prefill":true,"lang":"id"}}
- {"endpoint":"event","type":"qualified","whatsapp":"6281100000002","data":{"broker":"Exness","answers":{"paham_rebate":"sudah","broker_biasa":"Exness","punya_akun":"sudah","frekuensi":"harian"}}}
- {"endpoint":"member (GET)","whatsapp":"6281100000002","result":"not_found"}
- {"endpoint":"member-create","whatsapp":"6281100000002","email":"bu•••@yahoo.com","broker":"Exness","lang":"id","status":"created"}
- {"endpoint":"connect preview","broker":"Exness","summary":{"broker":"Exness","identity":"bu•••@yahoo.com","number":"••••4567"}}
- {"endpoint":"connect submit","broker":"Exness","idempotency_key":"bbc-db764134…"}

## 3. PU Prime, prefill ID, member menjawab dua pertanyaan sekaligus

**Member:** saya mau mendaftar akun PU Prime

> alat tersedia: susun_rincian, cek_alamat, hitung_kebutuhan, cek_member, ajukan_connect, catat_funnel, daftar_member

**Rosa:** Halo Kak, Rosa dari Bull Babe 🐂 Mau daftar akun ya, siap aku bantu. Udah pernah denger soal rebate dari komisi IB belum, Kak?

**Member:** sudah paham kak, biasanya di octafx

> alat `catat_funnel` {"paham_rebate":"sudah","broker_biasa":"OctaFX"} → `tercatat`; berikutnya: "Kakak udah punya akun PU Prime?"

**Rosa:** OctaFX belum didukung Bull Babe, Kak, jadi kita lanjut daftar PU Prime ya. Kakak udah punya akun PU Prime?

**Member:** belum punya pu prime

> alat `catat_funnel` {"punya_akun":"belum"} → `tercatat`; berikutnya: "Seberapa sering Kakak trading? Harian, mingguan, atau baru mau mulai?"

**Rosa:** Seberapa sering Kakak trading? Harian, mingguan, atau baru mau mulai?

**Member:** mingguan

> alat `catat_funnel` {"frekuensi":"mingguan"} → `tercatat`; berikutnya: "Biar rebatenya tercatat atas nama Kakak, boleh kirim nama lengkap sesuai KTP dan email yang mau dipakai? Sebaiknya email yang sama dengan akun PU Prime nanti."

**Rosa:** Biar rebatenya tercatat atas nama Kakak, boleh kirim nama lengkap sesuai KTP dan email yang mau dipakai? Sebaiknya email yang sama dengan akun PU Prime nanti.

Catatan funnel terakhir (dibaca Rosa):

```
## FUNNEL WHATSAPP BULL BABE (catatan internal, jangan dikutip mentah)
Member datang dari tombol Daftar di situs (teks prefill) untuk broker PU Prime. Jangan bertanya ulang broker pilihannya.
Jawaban yang sudah tercatat: punya akun broker pilihan: belum; broker yang biasa dipakai: OctaFX; paham rebate: sudah. Jangan menanyakan ulang.
Pertanyaan berikutnya (SATU pertanyaan saja di pesan ini, kalimat boleh disesuaikan): "Seberapa sering Kakak trading? Harian, mingguan, atau baru mau mulai?"
- Broker yang biasa dipakai member belum didukung Bull Babe. Sebut broker yang didukung, tanpa menilai broker mana pun, dan tanya mau lanjut dengan broker pilihannya.
- Setiap kali member menjawab salah satu pertanyaan di atas, panggil catat_funnel dengan jawabannya (nilai baku). Kalau member bertanya hal lain, jawab dulu pertanyaannya, lalu kembali ke pertanyaan berikutnya.
- SATU langkah per pesan: satu link ATAU satu pertanyaan, paling banyak dua pilihan. Jangan mengirim beberapa link atau daftar opsi sekaligus. Tiap pesan berakhir dengan satu aksi jelas untuk member.
- Semua dijawab AI 24 jam; jangan menulis pesan "di luar jam kerja". Tanpa sinyal, entry, saran lot/modal, janji profit, kata "gagal"/"ditolak", dan jangan pernah minta password/OTP broker.
```

State tersimpan: `{"lang":"id","broker":"puprime","prefill":true,"answers":{"frekuensi":"mingguan","punya_akun":"belum","broker_biasa":"OctaFX","paham_rebate":"sudah"},"member_status":"unknown","chat_started":true,"qualified":true,"deposit":false}`

Panggilan ke WordPress palsu (2):

- {"endpoint":"event","type":"chat_started","whatsapp":"6281100000003","data":{"broker":"PU Prime","prefill":true,"lang":"id"}}
- {"endpoint":"event","type":"qualified","whatsapp":"6281100000003","data":{"broker":"PU Prime","answers":{"paham_rebate":"sudah","broker_biasa":"OctaFX","punya_akun":"belum","frekuensi":"mingguan"}}}

## 4. VT Markets, prefill ID, member mengirim password (ditolak)

**Member:** saya mau mendaftar akun VT Markets

> alat tersedia: susun_rincian, cek_alamat, hitung_kebutuhan, cek_member, ajukan_connect, catat_funnel, daftar_member

**Rosa:** Halo Kak, Rosa dari Bull Babe 🐂 Mau daftar akun ya, siap aku bantu. Udah pernah denger soal rebate dari komisi IB belum, Kak?

**Member:** sudah. biasa vt markets, belum punya akun, harian

> alat `catat_funnel` {"paham_rebate":"sudah","broker_biasa":"VT Markets","punya_akun":"belum","frekuensi":"harian"} → `tercatat`; berikutnya: "Biar rebatenya tercatat atas nama Kakak, boleh kirim nama lengkap sesuai KTP dan email yang mau dipakai? Sebaiknya email yang sama dengan akun VT Markets nanti."

**Rosa:** Biar rebatenya tercatat atas nama Kakak, boleh kirim nama lengkap sesuai KTP dan email yang mau dipakai? Sebaiknya email yang sama dengan akun VT Markets nanti.

**Member:** email citra@gmail.com password: Citra123

> alat `daftar_member` {"mode":"preview","name":"Citra Dewi","email":"citra@gmail.com"} → `password`

**Rosa:** [daftar_member: password] Pesan tampak memuat password atau kode. Biar rebatenya tercatat atas nama Kakak, boleh kirim nama lengkap sesuai KTP dan email yang mau dipakai? Sebaiknya email yang sama dengan akun VT Markets nanti.

Catatan funnel terakhir (dibaca Rosa):

```
## FUNNEL WHATSAPP BULL BABE (catatan internal, jangan dikutip mentah)
Member datang dari tombol Daftar di situs (teks prefill) untuk broker VT Markets. Jangan bertanya ulang broker pilihannya.
Jawaban yang sudah tercatat: frekuensi trading: harian; punya akun broker pilihan: belum; broker yang biasa dipakai: VT Markets; paham rebate: sudah. Jangan menanyakan ulang.
Pertanyaan berikutnya (SATU pertanyaan saja di pesan ini, kalimat boleh disesuaikan): "Biar rebatenya tercatat atas nama Kakak, boleh kirim nama lengkap sesuai KTP dan email yang mau dipakai? Sebaiknya email yang sama dengan akun VT Markets nanti."
- Member trading aktif: tekankan rebate dihitung dari tiap trade di akun yang Connected.
- Setelah member mengirim nama dan email, panggil daftar_member mode preview; bacakan nama dan email itu persis dan minta balas YA. Baru setelah YA di pesan berikutnya, panggil mode submit.
- Setiap kali member menjawab salah satu pertanyaan di atas, panggil catat_funnel dengan jawabannya (nilai baku). Kalau member bertanya hal lain, jawab dulu pertanyaannya, lalu kembali ke pertanyaan berikutnya.
- SATU langkah per pesan: satu link ATAU satu pertanyaan, paling banyak dua pilihan. Jangan mengirim beberapa link atau daftar opsi sekaligus. Tiap pesan berakhir dengan satu aksi jelas untuk member.
- Semua dijawab AI 24 jam; jangan menulis pesan "di luar jam kerja". Tanpa sinyal, entry, saran lot/modal, janji profit, kata "gagal"/"ditolak", dan jangan pernah minta password/OTP broker.
```

State tersimpan: `{"lang":"id","broker":"vtmarkets","prefill":true,"answers":{"frekuensi":"harian","punya_akun":"belum","broker_biasa":"VT Markets","paham_rebate":"sudah"},"member_status":"unknown","chat_started":true,"qualified":true,"deposit":false}`

Panggilan ke WordPress palsu (2):

- {"endpoint":"event","type":"chat_started","whatsapp":"6281100000004","data":{"broker":"VT Markets","prefill":true,"lang":"id"}}
- {"endpoint":"event","type":"qualified","whatsapp":"6281100000004","data":{"broker":"VT Markets","answers":{"paham_rebate":"sudah","broker_biasa":"VT Markets","punya_akun":"belum","frekuensi":"harian"}}}

## 5. Vantage, prefill EN (full English)

**Member:** I want to register a Vantage account

> alat tersedia: susun_rincian, cek_alamat, hitung_kebutuhan, cek_member, ajukan_connect, catat_funnel, daftar_member

**Rosa:** Hi, I'm Rosa from Bull Babe 🐂 You'd like to register an account, great. Have you heard about getting rebate from the IB commission before?

**Member:** No, what's that?

> alat `catat_funnel` {"paham_rebate":"belum"} → `tercatat`; berikutnya: "Which broker do you usually trade with?"

**Rosa:** Here is the difference 👇
Without Bull Babe: the IB commission from each of your trades never comes back to you, rebate 0.
With Bull Babe: 90% of that IB commission comes back to you, whether the trade ends in profit or loss.
Simulation example: IB commission $20 per lot, you trade 10 lots a month → $200 commission → Bull Babe gives you 90% = $180 back, whether your trades end in profit or loss. Without Bull Babe: $0.
Trading is still risky. Rebate is not a guarantee of profit or a replacement for losses. Which broker do you usually trade with?

**Member:** I usually trade with Vantage

> alat `catat_funnel` {"broker_biasa":"Vantage"} → `tercatat`; berikutnya: "Do you already have a Vantage account?"

**Rosa:** Do you already have a Vantage account?

**Member:** Not yet

> alat `catat_funnel` {"punya_akun":"belum"} → `tercatat`; berikutnya: "How often do you trade? Daily, weekly, or just getting started?"

**Rosa:** How often do you trade? Daily, weekly, or just getting started?

**Member:** Weekly

> alat `catat_funnel` {"frekuensi":"mingguan"} → `tercatat`; berikutnya: "So the rebate is recorded under your name, could you send your full name (as on your ID) and the email you want to use? Ideally the same email as your Vantage account."

**Rosa:** So the rebate is recorded under your name, could you send your full name (as on your ID) and the email you want to use? Ideally the same email as your Vantage account.

**Member:** david.tan@outlook.com

> alat `cek_member` → `tidak_ditemukan`
> alat `daftar_member` {"mode":"preview","email":"david.tan@outlook.com","name":"David Tan"} → `siap_konfirmasi`

**Rosa:** [cek_member: tidak_ditemukan] Just to confirm, your email is david.tan@outlook.com? Reply YES if correct.

**Member:** Yes, that's correct

> alat `daftar_member` {"mode":"submit"} → `dibuat`

**Rosa:** [daftar_member: dibuat] Akun Bull Babe sudah dibuat dengan email da•••@outlook. [arahan: Member trading aktif: tekankan rebate dihitung dari tiap trade di akun yang Connected. | Pesan ini berisi SATU link saja: https://bullbabecapital.com/go/vantage/, dengan satu kalimat "daftar pakai email yang sama dengan akun Bull Babe", lalu satu aksi: "kirim nomor akun trading-nya ke sini kalau sudah jadi". Jangan menempelkan langkah panjang atau link lain; langkah rinci dari playbook hanya bila ]

Catatan funnel terakhir (dibaca Rosa):

```
## FUNNEL WHATSAPP BULL BABE (catatan internal, jangan dikutip mentah)
BAHASA: member menulis dalam bahasa Inggris. Balas SELURUHNYA dalam bahasa Inggris (full English), termasuk sapaan, langkah, dan kalimat risiko. Jangan mencampur bahasa Indonesia. Sapa dengan nama depan atau tanpa sapaan, bukan "Kak".
Member datang dari tombol Daftar di situs (teks prefill) untuk broker Vantage. Jangan bertanya ulang broker pilihannya.
Jawaban yang sudah tercatat: frekuensi trading: mingguan; punya akun broker pilihan: belum; broker yang biasa dipakai: Vantage; paham rebate: belum. Jangan menanyakan ulang.
Pertanyaan berikutnya (SATU pertanyaan saja di pesan ini, kalimat boleh disesuaikan): "So the rebate is recorded under your name, could you send your full name (as on your ID) and the email you want to use? Ideally the same email as your Vantage account."
- Member trading aktif: tekankan rebate dihitung dari tiap trade di akun yang Connected.
- Setelah member mengirim nama dan email, panggil daftar_member mode preview; bacakan nama dan email itu persis dan minta balas YA. Baru setelah YA di pesan berikutnya, panggil mode submit.
- Setiap kali member menjawab salah satu pertanyaan di atas, panggil catat_funnel dengan jawabannya (nilai baku). Kalau member bertanya hal lain, jawab dulu pertanyaannya, lalu kembali ke pertanyaan berikutnya.
- SATU langkah per pesan: satu link ATAU satu pertanyaan, paling banyak dua pilihan. Jangan mengirim beberapa link atau daftar opsi sekaligus. Tiap pesan berakhir dengan satu aksi jelas untuk member.
- Semua dijawab AI 24 jam; jangan menulis pesan "di luar jam kerja". Tanpa sinyal, entry, saran lot/modal, janji profit, kata "gagal"/"ditolak", dan jangan pernah minta password/OTP broker.
```

State tersimpan: `{"lang":"en","broker":"vantage","prefill":true,"answers":{"edukasi":"terkirim","frekuensi":"mingguan","punya_akun":"belum","broker_biasa":"Vantage","paham_rebate":"belum"},"member_status":"created","chat_started":true,"qualified":true,"deposit":false}`

Panggilan ke WordPress palsu (4):

- {"endpoint":"event","type":"chat_started","whatsapp":"6581100000005","data":{"broker":"Vantage","prefill":true,"lang":"en"}}
- {"endpoint":"event","type":"qualified","whatsapp":"6581100000005","data":{"broker":"Vantage","answers":{"paham_rebate":"belum","broker_biasa":"Vantage","punya_akun":"belum","frekuensi":"mingguan"}}}
- {"endpoint":"member (GET)","whatsapp":"6581100000005","result":"not_found"}
- {"endpoint":"member-create","whatsapp":"6581100000005","email":"da•••@outlook.com","broker":"Vantage","lang":"en","status":"created"}

## 6. Ultima, prefill ID, sudah punya akun Ultima di IB lain (pindah IB)

**Member:** saya mau mendaftar akun Ultima

> alat tersedia: susun_rincian, cek_alamat, hitung_kebutuhan, cek_member, ajukan_connect, catat_funnel, daftar_member

**Rosa:** Halo Kak, Rosa dari Bull Babe 🐂 Mau daftar akun ya, siap aku bantu. Udah pernah denger soal rebate dari komisi IB belum, Kak?

**Member:** udah, biasa di ultima, udah punya akun, harian

> alat `catat_funnel` {"paham_rebate":"sudah","broker_biasa":"Ultima","punya_akun":"sudah","frekuensi":"harian"} → `tercatat`; berikutnya: "Biar rebatenya tercatat atas nama Kakak, boleh kirim nama lengkap sesuai KTP dan email yang mau dipakai? Sebaiknya email yang sama dengan akun Ultima nanti."

**Rosa:** Biar rebatenya tercatat atas nama Kakak, boleh kirim nama lengkap sesuai KTP dan email yang mau dipakai? Sebaiknya email yang sama dengan akun Ultima nanti.

**Member:** eka.w@gmail.com

> alat `daftar_member` {"mode":"preview","name":"Eka Wijaya","email":"eka.w@gmail.com"} → `siap_konfirmasi`
> alat `daftar_member` {"mode":"submit"} → `tunggu_konfirmasi`

**Rosa:** Aku cek dulu ya, emailnya eka.w@gmail.com? Balas YA kalau sudah benar. [daftar_member: tunggu_konfirmasi] Member belum membalas setelah email dibacakan.

**Member:** ya benar

> alat `daftar_member` {"mode":"submit"} → `dibuat`

**Rosa:** [daftar_member: dibuat] Akun Bull Babe sudah dibuat dengan email ek•••@gmail. [arahan: Member trading aktif: tekankan rebate dihitung dari tiap trade di akun yang Connected. | Member sudah punya akun Ultima. Satu langkah per pesan: minta email login broker dan nomor akun trading (jangan password), lalu ajukan dengan ajukan_connect bila alatnya ada (kalau tidak ada: "Siap kak, kami cek yah" dan teruskan ke tim). Panduan pindah IB Ultima dari playbook dikirim hanya bila akunnya ternya]

Catatan funnel terakhir (dibaca Rosa):

```
## FUNNEL WHATSAPP BULL BABE (catatan internal, jangan dikutip mentah)
Member datang dari tombol Daftar di situs (teks prefill) untuk broker Ultima. Jangan bertanya ulang broker pilihannya.
Jawaban yang sudah tercatat: frekuensi trading: harian; punya akun broker pilihan: sudah; broker yang biasa dipakai: Ultima; paham rebate: sudah. Jangan menanyakan ulang.
Pertanyaan berikutnya (SATU pertanyaan saja di pesan ini, kalimat boleh disesuaikan): "Biar rebatenya tercatat atas nama Kakak, boleh kirim nama lengkap sesuai KTP dan email yang mau dipakai? Sebaiknya email yang sama dengan akun Ultima nanti."
- Member trading aktif: tekankan rebate dihitung dari tiap trade di akun yang Connected.
- Setelah member mengirim nama dan email, panggil daftar_member mode preview; bacakan nama dan email itu persis dan minta balas YA. Baru setelah YA di pesan berikutnya, panggil mode submit.
- Setiap kali member menjawab salah satu pertanyaan di atas, panggil catat_funnel dengan jawabannya (nilai baku). Kalau member bertanya hal lain, jawab dulu pertanyaannya, lalu kembali ke pertanyaan berikutnya.
- SATU langkah per pesan: satu link ATAU satu pertanyaan, paling banyak dua pilihan. Jangan mengirim beberapa link atau daftar opsi sekaligus. Tiap pesan berakhir dengan satu aksi jelas untuk member.
- Semua dijawab AI 24 jam; jangan menulis pesan "di luar jam kerja". Tanpa sinyal, entry, saran lot/modal, janji profit, kata "gagal"/"ditolak", dan jangan pernah minta password/OTP broker.
```

State tersimpan: `{"lang":"id","broker":"ultima","prefill":true,"answers":{"frekuensi":"harian","punya_akun":"sudah","broker_biasa":"Ultima","paham_rebate":"sudah"},"member_status":"created","chat_started":true,"qualified":true,"deposit":false}`

Panggilan ke WordPress palsu (3):

- {"endpoint":"event","type":"chat_started","whatsapp":"6281100000006","data":{"broker":"Ultima","prefill":true,"lang":"id"}}
- {"endpoint":"event","type":"qualified","whatsapp":"6281100000006","data":{"broker":"Ultima","answers":{"paham_rebate":"sudah","broker_biasa":"Ultima","punya_akun":"sudah","frekuensi":"harian"}}}
- {"endpoint":"member-create","whatsapp":"6281100000006","email":"ek•••@gmail.com","broker":"Ultima","lang":"id","status":"created"}

## 7. HFM, prefill ID, sudah punya akun HFM lama

**Member:** saya mau mendaftar akun HFM

> alat tersedia: susun_rincian, cek_alamat, hitung_kebutuhan, cek_member, ajukan_connect, catat_funnel, daftar_member

**Rosa:** Halo Kak, Rosa dari Bull Babe 🐂 Mau daftar akun ya, siap aku bantu. Udah pernah denger soal rebate dari komisi IB belum, Kak?

**Member:** sudah tau. biasa di HFM, sudah punya akun, jarang trading

> alat `catat_funnel` {"paham_rebate":"sudah","broker_biasa":"HFM","punya_akun":"sudah","frekuensi":"jarang"} → `tercatat`; berikutnya: "Biar rebatenya tercatat atas nama Kakak, boleh kirim nama lengkap sesuai KTP dan email yang mau dipakai? Sebaiknya email yang sama dengan akun HFM nanti."

**Rosa:** Biar rebatenya tercatat atas nama Kakak, boleh kirim nama lengkap sesuai KTP dan email yang mau dipakai? Sebaiknya email yang sama dengan akun HFM nanti.

**Member:** fajar@gmail.com

> alat `daftar_member` {"mode":"preview","name":"Fajar Nugraha","email":"fajar@gmail.com"} → `siap_konfirmasi`

**Rosa:** Aku cek dulu ya, emailnya fajar@gmail.com? Balas YA kalau sudah benar.

**Member:** ok

> alat `daftar_member` {"mode":"submit"} → `dibuat`

**Rosa:** [daftar_member: dibuat] Akun Bull Babe sudah dibuat dengan email fa•••@gmail. [arahan: Member sudah punya akun HFM. Satu langkah per pesan: minta email login broker dan nomor akun trading (jangan password), lalu ajukan dengan ajukan_connect bila alatnya ada (kalau tidak ada: "Siap kak, kami cek yah" dan teruskan ke tim). Panduan pindah IB HFM dari playbook dikirim hanya bila akunnya ternyata di bawah IB lain, sebagai pesan tersendiri yang diakhiri satu aksi (bila jalurnya belum terc]

Catatan funnel terakhir (dibaca Rosa):

```
## FUNNEL WHATSAPP BULL BABE (catatan internal, jangan dikutip mentah)
Member datang dari tombol Daftar di situs (teks prefill) untuk broker HFM. Jangan bertanya ulang broker pilihannya.
Jawaban yang sudah tercatat: frekuensi trading: jarang; punya akun broker pilihan: sudah; broker yang biasa dipakai: HFM; paham rebate: sudah. Jangan menanyakan ulang.
Pertanyaan berikutnya (SATU pertanyaan saja di pesan ini, kalimat boleh disesuaikan): "Biar rebatenya tercatat atas nama Kakak, boleh kirim nama lengkap sesuai KTP dan email yang mau dipakai? Sebaiknya email yang sama dengan akun HFM nanti."
- Setelah member mengirim nama dan email, panggil daftar_member mode preview; bacakan nama dan email itu persis dan minta balas YA. Baru setelah YA di pesan berikutnya, panggil mode submit.
- Setiap kali member menjawab salah satu pertanyaan di atas, panggil catat_funnel dengan jawabannya (nilai baku). Kalau member bertanya hal lain, jawab dulu pertanyaannya, lalu kembali ke pertanyaan berikutnya.
- SATU langkah per pesan: satu link ATAU satu pertanyaan, paling banyak dua pilihan. Jangan mengirim beberapa link atau daftar opsi sekaligus. Tiap pesan berakhir dengan satu aksi jelas untuk member.
- Semua dijawab AI 24 jam; jangan menulis pesan "di luar jam kerja". Tanpa sinyal, entry, saran lot/modal, janji profit, kata "gagal"/"ditolak", dan jangan pernah minta password/OTP broker.
```

State tersimpan: `{"lang":"id","broker":"hfm","prefill":true,"answers":{"frekuensi":"jarang","punya_akun":"sudah","broker_biasa":"HFM","paham_rebate":"sudah"},"member_status":"created","chat_started":true,"qualified":true,"deposit":false}`

Panggilan ke WordPress palsu (3):

- {"endpoint":"event","type":"chat_started","whatsapp":"6281100000007","data":{"broker":"HFM","prefill":true,"lang":"id"}}
- {"endpoint":"event","type":"qualified","whatsapp":"6281100000007","data":{"broker":"HFM","answers":{"paham_rebate":"sudah","broker_biasa":"HFM","punya_akun":"sudah","frekuensi":"jarang"}}}
- {"endpoint":"member-create","whatsapp":"6281100000007","email":"fa•••@gmail.com","broker":"HFM","lang":"id","status":"created"}

## 8. Nomor sudah member (daftar lewat situs, sudah Connected) lalu SUDAH DEPOSIT

**Member:** saya mau mendaftar akun Valetax

> alat tersedia: susun_rincian, cek_alamat, hitung_kebutuhan, cek_member, ajukan_connect, catat_funnel, daftar_member

> alat `cek_member` → `ok`

**Rosa:** Halo Kak, Rosa dari Bull Babe 🐂 Mau daftar akun ya, siap aku bantu. [cek_member: ok, nama Gita] Akun Kakak sudah Connected. Udah deposit di Valetax?

**Member:** SUDAH DEPOSIT

**Rosa:** Udah buka posisi pertama di akun itu, Kak?

**Member:** belum buka posisi

> alat `catat_funnel` {"sudah_posisi":"belum"} → `tercatat`

**Rosa:** [arahan: Member belum buka posisi: JANGAN menanyakan posisi lagi. Sampaikan bahwa trade pertama di akun yang Connected akan kebaca otomatis dan rebate-nya muncul di app setelah broker mencatat komisi; trading sesuai rencana Kakak sendiri. Tanpa sinyal, entry, lot, arah market, atau dorongan menambah trading.]

Catatan funnel terakhir (dibaca Rosa):

```
## FUNNEL WHATSAPP BULL BABE (catatan internal, jangan dikutip mentah)
Member datang dari tombol Daftar di situs (teks prefill) untuk broker Valetax. Jangan bertanya ulang broker pilihannya.
Jawaban yang sudah tercatat: sudah deposit: sudah. Jangan menanyakan ulang.
Nomor ini sudah terdaftar sebagai member: jangan membuat akun lagi; pakai cek_member untuk status dan lanjutkan dari tahap terakhirnya.
Pertanyaan berikutnya (SATU pertanyaan saja di pesan ini, kalimat boleh disesuaikan): "Udah buka posisi pertama di akun itu, Kak?"
- Tanpa sinyal, entry, lot, atau arah market. "Trading sesuai rencana Kakak sendiri."
- Setiap kali member menjawab salah satu pertanyaan di atas, panggil catat_funnel dengan jawabannya (nilai baku). Kalau member bertanya hal lain, jawab dulu pertanyaannya, lalu kembali ke pertanyaan berikutnya.
- SATU langkah per pesan: satu link ATAU satu pertanyaan, paling banyak dua pilihan. Jangan mengirim beberapa link atau daftar opsi sekaligus. Tiap pesan berakhir dengan satu aksi jelas untuk member.
- Semua dijawab AI 24 jam; jangan menulis pesan "di luar jam kerja". Tanpa sinyal, entry, saran lot/modal, janji profit, kata "gagal"/"ditolak", dan jangan pernah minta password/OTP broker.
```

State tersimpan: `{"lang":"id","broker":"valetax","prefill":true,"answers":{"sudah_posisi":"belum","sudah_deposit":"sudah"},"member_status":"unknown","chat_started":true,"qualified":false,"deposit":true}`

Panggilan ke WordPress palsu (3):

- {"endpoint":"event","type":"chat_started","whatsapp":"6281100000008","data":{"broker":"Valetax","prefill":true,"lang":"id"}}
- {"endpoint":"member (GET)","whatsapp":"6281100000008","result":"found"}
- {"endpoint":"event","type":"deposit_reported","whatsapp":"6281100000008","data":{"broker":"Valetax"}}

## 9. Chat @lid (nomor tidak terbaca), prefill Dupoin

**Member:** saya mau mendaftar akun Dupoin

> alat tersedia: susun_rincian, cek_alamat, hitung_kebutuhan, cek_member, ajukan_connect, catat_funnel, daftar_member

**Rosa:** Halo Kak, Rosa dari Bull Babe 🐂 Mau daftar akun ya, siap aku bantu. Udah pernah denger soal rebate dari komisi IB belum, Kak?

**Member:** sudah paham, biasa dupoin, belum punya akun, baru mulai

> alat `catat_funnel` {"paham_rebate":"sudah","broker_biasa":"Dupoin","punya_akun":"belum","frekuensi":"baru_mulai"} → `tercatat`

**Rosa:** [arahan: Member baru mau mulai: tekankan akun kecil/Cent dan risiko trading. Tanpa saran lot, entry, atau nominal modal. | Dupoin diproses terpandu tim (tidak otomatis): kirim link daftar, minta email login broker dan nomor akun, lalu "Aku teruskan ke tim ya". Jangan menjanjikan Connected otomatis. | Nomor WhatsApp chat ini tidak terbaca, jadi akun belum bisa dibuat dari chat. Minta member menulis nomor Wh]

**Member:** hana@gmail.com

> alat `daftar_member` {"mode":"preview","name":"Hana Lestari","email":"hana@gmail.com"} → `tidak_terbaca`

**Rosa:** [daftar_member: tidak_terbaca] Nomor WhatsApp chat ini tidak terbaca, jadi akun tidak bisa dibuat dari chat. [arahan: no phone.]

Catatan funnel terakhir (dibaca Rosa):

```
## FUNNEL WHATSAPP BULL BABE (catatan internal, jangan dikutip mentah)
Member datang dari tombol Daftar di situs (teks prefill) untuk broker Dupoin. Jangan bertanya ulang broker pilihannya.
Jawaban yang sudah tercatat: frekuensi trading: baru mulai; punya akun broker pilihan: belum; broker yang biasa dipakai: Dupoin; paham rebate: sudah. Jangan menanyakan ulang.
Langkah sekarang: no phone.
- Member baru mau mulai: tekankan akun kecil/Cent dan risiko trading. Tanpa saran lot, entry, atau nominal modal.
- Dupoin diproses terpandu tim (tidak otomatis): kirim link daftar, minta email login broker dan nomor akun, lalu "Aku teruskan ke tim ya". Jangan menjanjikan Connected otomatis.
- Nomor WhatsApp chat ini tidak terbaca, jadi akun belum bisa dibuat dari chat. Minta member menulis nomor WhatsApp-nya atau daftar lewat form di bullbabecapital.com, dan "Aku teruskan ke tim ya".
- Setiap kali member menjawab salah satu pertanyaan di atas, panggil catat_funnel dengan jawabannya (nilai baku). Kalau member bertanya hal lain, jawab dulu pertanyaannya, lalu kembali ke pertanyaan berikutnya.
- SATU langkah per pesan: satu link ATAU satu pertanyaan, paling banyak dua pilihan. Jangan mengirim beberapa link atau daftar opsi sekaligus. Tiap pesan berakhir dengan satu aksi jelas untuk member.
- Semua dijawab AI 24 jam; jangan menulis pesan "di luar jam kerja". Tanpa sinyal, entry, saran lot/modal, janji profit, kata "gagal"/"ditolak", dan jangan pernah minta password/OTP broker.
```

State tersimpan: `{"lang":"id","broker":"dupoin","prefill":true,"answers":{"frekuensi":"baru_mulai","punya_akun":"belum","broker_biasa":"Dupoin","paham_rebate":"sudah"},"member_status":"unknown","chat_started":false,"qualified":false,"deposit":false}`

Panggilan ke WordPress palsu (0):


## 10. Chat tanpa prefill (ketik sendiri), broker TMGM ditunda lalu pilih Valetax

**Member:** halo kak, mau tanya soal rebate

> alat tersedia: susun_rincian, cek_alamat, hitung_kebutuhan, cek_member, ajukan_connect, catat_funnel, daftar_member

**Rosa:** Mau daftar akun di broker mana, Kak?

**Member:** mau daftar tmgm bisa?

> alat `catat_funnel` {"broker_pilihan":"TMGM"} → `tercatat`; berikutnya: "Mau daftar akun di broker mana, Kak?"

**Rosa:** Mau daftar akun di broker mana, Kak?

**Member:** kalau gitu valetax aja

> alat `catat_funnel` {"broker_pilihan":"Valetax"} → `tercatat`; berikutnya: "Udah pernah denger soal rebate dari komisi IB belum, Kak?"

**Rosa:** Udah pernah denger soal rebate dari komisi IB belum, Kak?

Catatan funnel terakhir (dibaca Rosa):

```
## FUNNEL WHATSAPP BULL BABE (catatan internal, jangan dikutip mentah)
Broker pilihan member: TMGM.
Pertanyaan berikutnya (SATU pertanyaan saja di pesan ini, kalimat boleh disesuaikan): "Mau daftar akun di broker mana, Kak?"
- TMGM sedang ditunda: belum bisa didaftarkan sekarang. Tawarkan broker lain yang didukung tanpa merekomendasikan satu broker, atau "Aku teruskan ke tim ya".
- Setiap kali member menjawab salah satu pertanyaan di atas, panggil catat_funnel dengan jawabannya (nilai baku). Kalau member bertanya hal lain, jawab dulu pertanyaannya, lalu kembali ke pertanyaan berikutnya.
- SATU langkah per pesan: satu link ATAU satu pertanyaan, paling banyak dua pilihan. Jangan mengirim beberapa link atau daftar opsi sekaligus. Tiap pesan berakhir dengan satu aksi jelas untuk member.
- Semua dijawab AI 24 jam; jangan menulis pesan "di luar jam kerja". Tanpa sinyal, entry, saran lot/modal, janji profit, kata "gagal"/"ditolak", dan jangan pernah minta password/OTP broker.
```

State tersimpan: `{"lang":"id","broker":"valetax","prefill":false,"answers":{},"member_status":"unknown","chat_started":true,"qualified":false,"deposit":false}`

Panggilan ke WordPress palsu (1):

- {"endpoint":"event","type":"chat_started","whatsapp":"6281100000010","data":{"prefill":false,"lang":"id"}}

## Tindak lanjut per tahap (tick simulasi +3 hari, 10.00 WIB)

Hasil tick: `{"sent":8,"skipped":2}`

- 6281100000001@c.us: Kak, daftar Valetax lewat link ini ya, pakai email yang sama dengan akun Bull Babe: https://bullbabecapital.com/go/valetax/ (Balas STOP kalau nggak mau dikabari lagi.)
- 6281100000003@c.us: Halo Kak, masih mau lanjut daftar akun PU Prime? Balas nama lengkap dan email Kakak di sini, sisanya aku bantu. (Balas STOP kalau nggak mau dikabari lagi.)
- 6281100000004@c.us: Halo Kak, masih mau lanjut daftar akun VT Markets? Balas nama lengkap dan email Kakak di sini, sisanya aku bantu. (Balas STOP kalau nggak mau dikabari lagi.)
- 6581100000005@c.us: Please register at Vantage through this link, using the same email as your Bull Babe account: https://bullbabecapital.com/go/vantage/ (Reply STOP if you do not want more reminders.)
- 6281100000006@c.us: Kak, kirim email login Ultima dan nomor akun trading-nya ke sini ya (jangan kirim password), nanti aku ajukan Connect-nya. (Balas STOP kalau nggak mau dikabari lagi.)
- 6281100000007@c.us: Kak, kirim email login HFM dan nomor akun trading-nya ke sini ya (jangan kirim password), nanti aku ajukan Connect-nya. (Balas STOP kalau nggak mau dikabari lagi.)
- 6281100000008@c.us: Makasih sudah deposit, Kak. Trade pertama di akun Valetax yang Connected kebaca otomatis, trading sesuai rencana Kakak sendiri. Kalau sudah buka posisi, balas SUDAH TRADING ya. (Balas STOP kalau nggak mau dikabari lagi.)
- 6281100000010@c.us: Halo Kak, masih mau lanjut daftar akun Valetax? Balas nama lengkap dan email Kakak di sini, sisanya aku bantu. (Balas STOP kalau nggak mau dikabari lagi.)

Hitungan tersimpan: `[{"chat_id":"6281100000001@c.us","stage_key":"no_broker_signup","sent_count":1},{"chat_id":"6281100000003@c.us","stage_key":"no_email","sent_count":1},{"chat_id":"6281100000004@c.us","stage_key":"no_email","sent_count":1},{"chat_id":"6281100000006@c.us","stage_key":"no_account_number","sent_count":1},{"chat_id":"6281100000007@c.us","stage_key":"no_account_number","sent_count":1},{"chat_id":"6281100000008@c.us","stage_key":"deposit_no_trade","sent_count":1},{"chat_id":"6281100000010@c.us","stage_key":"no_email","sent_count":1},{"chat_id":"6581100000005@c.us","stage_key":"no_broker_signup","sent_count":1}]`

