# Kontrak integrasi Agnee (v1.0)

Status per 7 Des 2026: dokumen + fondasi kode di cabang `claude/kontrak-integrasi-5ab8bb`, **belum di `main`, belum
live**. Semua perilaku baru di balik saklar yang mati bawaan (`INTEGRATION_CONTRACT=off`). Tidak ada klien yang berubah
perilakunya: DealPOS (ESBEJE), Lalamove (sandbox), Mayar, dan WP member Bull Babe berjalan persis seperti sebelumnya.

Arah dari Hanny (7 Des 2026): playbook adalah sumber kebenaran (bagian Umum + Topik per produk/jasa/tujuan dengan centang
"Sumber data"), dan setiap integrasi pihak ketiga wajib punya aturan baku yang sama. Pihak ketiga seperti DealPOS yang
mau berintegrasi cukup memasang **satu paket zip**. Dokumen ini menetapkan isi paket itu, aturan coding-nya, dan batas
keamanan yang ditegakkan runtime Agnee.

Kode: `src/integration-contract.js` (parser + validator), `src/integration-runtime.js` (pemanggil HTTP deklaratif),
`src/integration-guard.js` (penjaga generik), `src/integration-registry.js` (registri), `guardContract` dan
`integrationContext` di `src/server.js`. Paket rujukan: `integrations/dealpos/`. Paket uji: `test/fixtures/integrations/member-demo/`.

## 1. Empat aturan wajib (semua integrasi)

1. **Angka dan status hanya dari integrasi.** Harga, stok, ongkir, jam, status order/member, saldo, rebate: diambil dari
   keluaran alat integrasi, tidak dari teks playbook. Urutan kebenaran: **data integrasi > Topik playbook > Umum**.
2. **Alat hanya ditawarkan bila integrasi tersambung** untuk company itu (status `connected`, aktif, kredensial lengkap,
   manifest sah). Kelak juga hanya bila topik playbook mencentangnya (lihat bagian 9).
3. **Penjaga kode menahan angka/status tanpa sumber.** Kalimat balasan yang menyebut nilai berjenis data milik integrasi
   (uang dalam mata uang apa pun, persen, jam, status, angka berkata kunci) dibuang bila nilainya tidak ada di keluaran
   alat giliran ini atau di balasan toko sebelumnya.
4. **Integrasi mati/galat/timeout: kabar tunggu lalu tanya departemen.** Tidak menebak, tidak diam. Galat dicatat (kode
   pendek, tanpa rahasia) dan tampil ke supervisor di jejak "AI tidak menebak" (topik `integrasi`).

## 2. Dua jenis integrasi

| Jenis | Siapa | Cara jalan | Contoh |
|---|---|---|---|
| `native` | hanya integrasi bawaan repo Agnee | kode di `src/`; manifest hanya mendaftarkan data, nama alat bawaan, dan fixture padanan | DealPOS (`integrations/dealpos/`) |
| `declarative` | tim Agnive atau vendor (lihat "Menunggu Hanny") | paket zip tanpa kode; runtime Agnee menjalankan panggilan HTTP yang dinyatakan | paket baru, `member-demo` (uji) |

Integrasi `native` tidak diubah registri: alatnya tetap, prompt tetap, penjaganya tetap `price-guard`/`stock-guard`.
Tes `test/integration-contract-simulate.test.js` membuktikan alat, prompt, jumlah panggilan model, dan balasan DealPOS
identik dengan saklar mati maupun hidup. Paket zip unggahan dengan `binding.type: "native"` ditolak.

## 3. Isi paket zip

```
dealpos-1.0.0.zip
├── manifest.json        wajib   identitas, izin, jaringan, kredensial, data, alat, teks
├── guide.id.md          wajib   panduan prompt Bahasa Indonesia (maks 6.000 karakter)
├── guide.en.md          opsional panduan prompt Inggris
├── icon.png             opsional ikon UI, PNG asli, maks 64 KB
├── README.md            opsional catatan vendor (tidak dibaca AI)
└── fixtures/*.json      wajib   contoh respons vendor; tiap alat >= 1 sukses + >= 1 galat, plus uji koneksi sukses
```

Hanya `.json`, `.md`, `.png`. Berkas lain (`.js`, `.sh`, `.html`, `.svg`, zip bersarang) membuat paket ditolak: **tidak
ada kode dari paket yang dijalankan**. Satu folder induk di dalam zip boleh (dilepas otomatis).

## 4. `manifest.json`

Contoh lengkap: `integrations/dealpos/manifest.json`. Ringkasan field:

| Field | Wajib | Aturan |
|---|---|---|
| `contractVersion` | ya | `"1.0"`. Mayor lain ditolak; minor lebih baru = peringatan, field baru diabaikan |
| `id` | ya | `[a-z][a-z0-9-]{2,39}`, unik, juga awalan nama alat (`-` jadi `_`) |
| `name`, `version` | ya | nama tampilan; semver `1.0.0` |
| `category` | ya | `pos`, `delivery`, `payment`, `membership`, `crm`, `marketplace`, `booking`, `other` |
| `owner` | ya | `{ name, email, url? }` pemilik paket (dihubungi bila galat berulang) |
| `signature` | tidak | `{ alg: "ed25519", keyId, value }` tanda tangan vendor (base64, 64 byte). v1 hanya memeriksa bentuknya dan memberi peringatan; keaslian = digest sha256. Diverifikasi mulai fase vendor-pasang-sendiri (bagian 15) |
| `binding` | tidak | `{ type: "declarative" }` bawaan; `native` hanya paket bawaan repo |
| `ui` | ya | `label {id,en}`, `description {id,en}`, `icon?` |
| `scopes` | ya | v1 hanya membaca: `read:price`, `read:stock`, `read:catalog`, `read:shipping`, `read:order_status`, `read:payment_status`, `read:member`, `read:balance`, `read:hours`, `read:location`, `read:other` |
| `network` | ya | `allowedHosts` (1-5 domain, wildcard hanya `*.` di depan dan tidak seluas `*.co.id`), `timeoutMs` 1.000-15.000, `maxResponseBytes` <= 1 MB |
| `credentials` | ya | `fields`, `auth`, `test` (bagian 5) |
| `data` | ya | jenis data yang disediakan (bagian 6) |
| `tools` | ya | 1-10 alat AI (bagian 7) |
| `guide` | ya | `{ id: "guide.id.md", en? }` |
| `messages.waiting` | ya | `{ id, en }` kabar tunggu untuk customer, maks 240 karakter, **tanpa link, angka, atau kontak** |
| `fallback.department` | tidak | departemen yang ditanya saat galat (mis. `Management`, `Finance`); bila tak ada di company, dipilih Management/Admin lalu yang pertama |

### Contoh manifest DealPOS (ringkas)

```json
{
  "contractVersion": "1.0", "id": "dealpos", "name": "DealPOS", "version": "1.0.0", "category": "pos",
  "binding": { "type": "native", "tools": ["cek_harga", "susun_rincian", "buat_proforma", "buat_invoice"] },
  "scopes": ["read:price", "read:stock", "read:catalog"],
  "network": { "allowedHosts": ["*.dealpos.co.id", "*.dealpos.net", "*.dealpos.com", "*.dealpos.app"], "timeoutMs": 15000 },
  "credentials": {
    "fields": [
      { "key": "host", "type": "host", "label": { "id": "Alamat akun DealPOS", "en": "DealPOS account host" } },
      { "key": "clientId", "type": "string", "label": { "id": "Client ID", "en": "Client ID" } },
      { "key": "clientSecret", "type": "secret", "label": { "id": "Client secret", "en": "Client secret" } }
    ],
    "auth": { "type": "oauth2_client_credentials", "tokenPath": "access_token", "expiresInPath": "expires_in",
      "tokenRequest": { "method": "POST", "url": "https://{{credentials.host}}/api/v3/Token/OAuth2", "auth": false,
        "body": { "client_id": "{{credentials.clientId}}", "client_secret": "{{credentials.clientSecret}}" } } },
    "test": { "request": { "url": "https://{{credentials.host}}/api/v3/Customer/WithTotalCount", "query": { "PageNumber": "1", "PageSize": "1" } },
      "expect": { "path": "TotalCount", "type": "number" } }
  },
  "data": [
    { "key": "price", "type": "money", "currency": "IDR", "scope": "read:price", "freshnessSeconds": 21600, "label": { "id": "Harga jual", "en": "Selling price" } },
    { "key": "stock", "type": "number", "keywords": ["stok", "stock", "sisa", "tersedia"], "scope": "read:stock", "freshnessSeconds": 86400, "label": { "id": "Stok tersedia", "en": "Available stock" } }
  ],
  "tools": [ { "name": "dealpos_cari_varian", "effect": "read", "...": "lihat berkas" }, { "name": "dealpos_cek_stok", "...": "..." } ],
  "guide": { "id": "guide.id.md", "en": "guide.en.md" },
  "messages": { "waiting": { "id": "Baik kak, harga dan stoknya sedang saya pastikan dulu ke tim toko ...", "en": "..." } },
  "fallback": { "department": "Management" }
}
```

Parameter `Keyword` pada `/Variant` dan `VariantID` pada `/Inventory` di alat padanan DealPOS **belum diverifikasi** ke
DealPOS asli; alat itu tidak dipakai selama binding `native`. Fixture DealPOS memakai bentuk respons `/Variant` dan
`/Inventory` yang sudah terlihat di produksi (ESBEJE 27 Okt), dan tes memastikan harga hasil pemetaan kontrak sama dengan
`mapVariant` lama.

## 5. Kredensial

- `fields[]`: `{ key, type: "string" | "secret" | "host", label {id,en}, required? }`. `secret` disimpan terenkripsi
  (pgcrypto, `CREDENTIALS_ENCRYPTION_KEY`, pola yang sama dengan DealPOS/Lalamove/Mayar), tidak pernah dikirim balik ke
  browser, tidak pernah masuk prompt atau log. `host` = host akun per tenant (mis. `esbeje.dealpos.co.id`); tetap harus
  cocok `network.allowedHosts`.
- `auth.type`:
  - `none`
  - `bearer` `{ field }` → `Authorization: Bearer <field>`; `field` wajib `secret`
  - `header` `{ header, field, prefix? }` → mis. `X-Api-Key`; `field` wajib `secret`
  - `basic` `{ userField, passwordField }`; `passwordField` wajib `secret`
  - `oauth2_client_credentials` `{ tokenRequest (POST), tokenPath, expiresInPath }`; token disimpan di memori per
    company+integrasi sampai kedaluwarsa
- `test` `{ request, expect: { path, type } }`: dijalankan saat kredensial disimpan ("Uji koneksi"). Kunci salah harus
  gagal di sini, bukan di chat customer.

## 6. Data yang disediakan (`data[]`)

`{ key, label {id,en}, type, scope, freshnessSeconds, currency?, unit?, values?, keywords?, guard? }`

| `type` | Wajib tambahan | Yang dijaga penjaga generik |
|---|---|---|
| `money` | `currency` ISO 4217 (`IDR`, `USD`, `PHP`, ...) | nominal bermata uang itu: `Rp 116.400`, `$12.50`, `12 dolar`, `₱500`, `Rp 1,5 jt` |
| `percent` | | `10%`, `5 persen` |
| `time` | | `08.30`, `8:30`, `jam 9` |
| `status` | `values` (huruf kecil), `keywords` disarankan | kata status di kalimat yang memuat kata kunci (mis. "status akun ... aktif") |
| `number` | `keywords` | angka di kalimat yang memuat kata kunci (mis. "stok 28") |
| `text`, `date`, `boolean` | | tidak dijaga |

`freshnessSeconds` menyatakan umur data yang masih boleh dipakai (0 = selalu langsung). Runtime v1 selalu memanggil
langsung dan mencap `diambil_pada`; cache/sinkron berkala memakai nilai ini (bagian 12). `guard: false` mematikan
penjaga untuk jenis data itu (perlu alasan di README paket).

## 7. Alat AI (`tools[]`) dan panggilan HTTP deklaratif

```json
{
  "name": "member_demo_cek_member",
  "effect": "read",
  "description": "Baca status akun dan rebate member untuk nomor chat ini.",
  "input": { "type": "object", "additionalProperties": false, "properties": {} },
  "request": { "method": "GET", "url": "https://api.member-demo.example/v1/member", "query": { "phone": "{{context.phone}}" } },
  "output": {
    "fields": {
      "status": { "from": "status", "type": "status", "values": ["aktif", "nonaktif", "pending"], "data": "member_status" },
      "rebate": { "from": "rebate_usd", "type": "money", "currency": "USD", "data": "rebate" },
      "kantor_buka": { "from": "office.open", "type": "time", "data": "office_open" }
    },
    "require": ["status"]
  }
}
```

- `name`: wajib diawali `<id>_` dan tidak boleh menyerupai alat bawaan (`ask_`, `cek_`, `buat_`, `susun_`, `ajukan_`,
  `daftar_`, `catat_`, `handoff`, `serah`).
- `effect`: v1 hanya `"read"`. Alat yang menulis (buat pesanan, pesan kurir) menunggu kontrak v2 dengan persetujuan
  customer dua langkah seperti `ajukan_connect`.
- `input`: JSON Schema subset (objek, `additionalProperties: false`, properti `string` (wajib `maxLength` <= 300),
  `number`, `integer`, `boolean`, `enum`, `required`, tiap properti wajib `description`). Argumen model divalidasi
  sebelum memanggil vendor.
- `request`: `method` GET/POST; `url` https tanpa query (query lewat `query`); `headers`; `body` (JSON) atau `form`
  (POST); `auth: false` untuk lewati autentikasi. Placeholder:
  - `{{input.x}}` argumen model (di path di-encode otomatis)
  - `{{credentials.x}}` kredensial company; `secret` **dilarang di URL/query** (URL tercatat di log), hanya header/body
  - `{{context.phone}}`, `{{context.timezone}}` disediakan Agnee per chat: nomor HP chat itu sendiri (chat `@lid` lewat
    peta milik company), bukan dari model, supaya AI tidak bisa membaca data orang lain. Kosong = alat galat `no_context`.
  - Host hanya literal yang ada di `allowedHosts` atau dari field kredensial bertipe `host`.
- `output`: `list` (path atau daftar path, `""` = akar) untuk daftar, tanpa `list` untuk satu objek; `fields` dengan
  `from` (path bertitik, mis. `I.Available`, atau daftar path alternatif), `type`, dan `data` (wajib untuk
  angka/status, menunjuk `data[].key`); `require`; `maxItems` <= 20.

Hasil yang dibaca AI selalu berbentuk:

```json
{ "status": "ok", "integrasi": "dealpos", "sumber": "DealPOS", "alat": "dealpos_cari_varian", "diambil_pada": "2026-12-07T03:00:00.000Z",
  "data": [ { "nama": "MU 480 Base Plester 40KG", "harga": "Rp 116.400", "harga_angka": 116400, "harga_mata_uang": "IDR" } ] }
```

`status` lain: `tidak_ditemukan` (AI menanyakan detail ke customer), `input_tidak_sah`, dan `integration_error` dengan
`kode`: `timeout`, `network`, `dns`, `host_blocked`, `redirect`, `too_large`, `bad_response`, `rate_limited`, `auth_failed`,
`no_context`, `http_<status>`. Galat tidak pernah membawa pesan mentah vendor, URL, atau kredensial.

## 8. Fixture (wajib lulus sebelum dipasang)

```json
{ "tool": "dealpos_cari_varian", "title": "Barang ditemukan",
  "credentials": { "host": "contoh.dealpos.co.id", "clientId": "client-uji", "clientSecret": "rahasia-uji-123" },
  "context": { "phone": "628111222333" },
  "input": { "barang": "MU 480" },
  "responses": [ { "match": "/Token/OAuth2", "status": 200, "body": { "access_token": "token-uji" } },
                 { "match": "/Variant", "status": 200, "body": [ { "ID": "v-480", "Name": "MU 480 Base Plester 40KG", "UnitPrice": 116400 } ] } ],
  "expect": { "status": "ok", "data": [ { "harga_angka": 116400, "harga": "Rp 116.400" } ] } }
```

- Dijalankan lewat runtime sungguhan dengan jaringan tiruan (`responses` dicocokkan dengan potongan URL; `response`
  tunggal boleh). `tool: "$connection"` menguji `credentials.test` (`expect: { ok, kode? }`).
- Tiap alat wajib minimal satu `expect.status: "ok"` dan satu `"integration_error"`; wajib satu uji koneksi sukses.
- `expect` dicocokkan sebagian (field yang disebut saja). Runner juga memastikan nilai `secret` tidak muncul di hasil
  (vendor yang memantulkan kunci ikut disensor jadi `[disembunyikan]`).
- Kredensial di fixture HARUS nilai uji, bukan kunci asli.

## 9. Batas keamanan (ditegakkan kode, bukan janji)

| Ancaman | Penegakan |
|---|---|
| Kode jahat di paket | hanya `.json`/`.md`/`.png`; tidak ada `eval`/`require` atas isi paket; ikon dicek tanda tangan PNG |
| Bom zip | zip <= 2 MB, <= 64 berkas, per berkas <= 1 MB, total <= 4 MB, rasio kompresi <= 100, dicek sebelum dekompresi; ukuran nyata dicek ulang |
| Path traversal / symlink | nama dengan `..`, `/` di depan, `\`, `:`, karakter kontrol, kedalaman > 3, atau mode symlink ditolak (nama asli arsip, bukan yang dirapikan JSZip) |
| Prototype pollution | kunci `__proto__`/`constructor`/`prototype` di JSON paket ditolak |
| SSRF | https saja, host di allow-list, bukan IP/`localhost`/`.local`/`.internal`; DNS di-resolve dan alamat privat (10/8, 127/8, 169.254/16, 172.16/12, 192.168/16, 100.64/10, ::1, fc00::/7, fe80::/10, IPv4-mapped) ditolak sebelum tiap panggilan; redirect tidak diikuti |
| Respons raksasa / menggantung | `maxResponseBytes` <= 1 MB dibaca bertahap; `timeoutMs` <= 15 dtk |
| Kebocoran kredensial | `secret` dilarang di URL/query; disensor dari hasil alat; galat hanya kode pendek; log hanya `{ companyId, integration, tool, kode }` |
| Lintas tenant | pemasangan dibaca per `companyId`; token di-cache per company+pemasangan; `{{context.phone}}` = nomor chat itu saja |
| Prompt injection dari vendor | panduan dan deskripsi alat masuk prompt, jadi paket wajib ditinjau tim Agnive sebelum dipasang (lihat Menunggu Hanny); pesan kabar tunggu tanpa link/angka/kontak |
| Tulis ke sistem vendor | v1 hanya `effect: "read"` dan scope `read:*` |
| Integritas paket | sha256 per berkas + digest paket dihitung saat validasi dan disimpan bersama pemasangan; tanda tangan Ed25519 per vendor dibangun bersama fitur vendor-pasang-sendiri (field `signature` sudah disediakan) |

## 10. Penjaga generik dan jalur galat (runtime)

Urutan di `generateAutoReply` dan `/v1/coach/simulate` (sejalur, penilaian sama):
`enforceReplyContract` → `searchBeforeGuard` → `guardUncertainty` → **`guardContract`** → `finalizeForCustomer`.

`guardContract` hanya bekerja bila ada integrasi `declarative` aktif untuk company itu:
- Kalimat dengan nilai tanpa sumber (bagian 6) dibuang (`on`) atau hanya dicatat (`shadow`).
- Bila alat integrasi galat giliran ini, atau tak ada kalimat aman tersisa: pesan `messages.waiting` (bahasa mengikuti
  customer) ditambahkan bila balasan belum memuat kabar tunggu, lalu departemen ditanya lewat `ask_department` dengan
  pertanyaan baku (nama integrasi + kode galat + pertanyaan customer). Tanpa departemen: staf diberi tahu
  (`notifyHandoff`). Simulator hanya mencatat pertanyaannya (`departmentQuestions`).
- Jejak: `recordUncertaintyEvent` topik `integrasi`, alasan `integration_error` ("Integrasi X galat (kode)") atau
  `integration_unbacked`. Respons simulator punya field baru `integration` (`errors`, `violations`, `action`, `department`).
- Prompt: blok "DATA INTEGRASI" (urutan kebenaran, data mana dari alat mana, perilaku saat galat) + panduan paket.

## 11. Aturan coding untuk developer integrasi

Berlaku untuk integrasi bawaan baru di `src/` maupun paket vendor.

1. Satu integrasi = satu manifest. Integrasi bawaan baru menaruh manifest + fixture di `integrations/<id>/`; tes
   `integration-contract.test.js` memvalidasinya.
2. Alat dikembalikan hanya bila koneksi company siap (`isUsable(conn)`) dan, kelak, topik mencentangnya; tidak ada
   company default.
3. Hasil alat berbentuk `{ status, ... }` dengan status baku (`ok`, `tidak_ditemukan`, `integration_error` + `kode`).
   Angka diberi pasangan mesin (`harga_angka`, `*_mata_uang`) supaya penjaga bisa membandingkan.
4. Jangan pernah melempar galat vendor mentah ke model atau log. Kode pendek saja.
5. Kredensial lewat kolom terenkripsi pgcrypto; tidak dikirim ke browser; tidak di URL.
6. Tiap panggilan keluar: timeout, batas ukuran, host allow-list, tanpa redirect. Batas laju vendor dihormati
   (contoh: antrean DealPOS 48/181 dtk di `src/dealpos-sync.js`).
7. Data yang punya kesegaran (stok, harga sinkron) menyatakan `freshnessSeconds`; data basi = "tidak diketahui", bukan nol.
8. Tes wajib: unit (pemetaan, galat), fixture sukses + galat, dan tes alur customer lewat `/v1/coach/simulate` yang
   sejalur dengan `generateAutoReply` (lihat `test/integration-contract-simulate.test.js`). Tes Postgres butuh
   `DATABASE_URL` + `CREDENTIALS_ENCRYPTION_KEY`.
9. Saklar baru mati bawaan; nama model/vendor LLM/harga token tidak tampil ke pelanggan.
10. Catat di `CHANGELOG.md` dan dokumen ini (tabel bagian 13).

## 12. Saklar dan cara menyalakan

Keputusan Hanny 7 Des: **langsung berlaku**. Company yang diikutkan bawaannya `on`; `shadow` hanya opsi manual untuk debug.

| Env | Nilai | Efek |
|---|---|---|
| `INTEGRATION_CONTRACT_COMPANIES` | kosong (bawaan) | kontrak mati untuk semua company, tidak ada yang berubah |
| | `id,slug,...` atau `*` | company yang ikut, langsung `on`: penjaga membuang kalimat tanpa sumber, jalur galat aktif, harga dari bagian Umum playbook ditolak; harga hanya dari Topik atau data integrasi (bagian 12b) |
| | `slug:shadow` | mode uji manual untuk satu company: alat ditawarkan, blok prompt ikut, penjaga menilai dan mencatat tanpa mengubah balasan |
| `INTEGRATION_CONTRACT` | kosong (bawaan) | mode mengikuti daftar di atas |
| | `off` | saklar darurat: kontrak mati untuk semua company walau daftar terisi |
| | `shadow` / `on` | mode untuk semua company di daftar; entri `slug:mode` tetap menang |

Saklar ini terpisah dari saklar per pemasangan (bagian 12a): AI memakai integrasi deklaratif hanya bila keduanya
menyala. Urutan nyala: (1) pastikan harga company itu ada di Topik playbook atau integrasi, bukan di bagian Umum (bagian 12b;
untuk semua company sekaligus lihat bagian 12c), (2) tambahkan slug company (atau `*`) ke `INTEGRATION_CONTRACT_COMPANIES`,
(3) baca jejak topik `integrasi` di hari pertama.
`slug:shadow` dipakai hanya bila perlu menyelidiki tanpa mengubah balasan. Menyalakan hanya atas perintah Hanny.

## 12a. Pemasangan per company (tabel `integration_installs`, layar Pasang integrasi)

Migrasi `121_integration_installs.sql`. Satu baris = satu paket di satu company (`UNIQUE (company_id, integration_id)`).

| Kolom | Isi |
|---|---|
| `package` jsonb | manifest, panduan `{id,en}`, digest, checksums, jumlah fixture, versi kontrak; AI membaca dari sini, bukan dari disk |
| `package_sha256` | digest paket saat dipasang (tampil 12 karakter pertama di layar) |
| `icon_png` | ikon paket bila ada (PNG ≤ 64 KB, sudah dicek validator) |
| `credentials_enc` | JSON kredensial, `pgp_sym_encrypt` dengan `CREDENTIALS_ENCRYPTION_KEY`; tidak pernah dikirim ke browser |
| `status` | `pending` (belum diuji) / `connected` (uji koneksi lulus) / `error` (uji gagal, kode di `last_error_code`) |
| `enabled` | saklar supervisor; hanya bisa dinyalakan saat `connected` |
| `installed_by`, `installer_kind` | pengguna yang memasang + jenisnya: `agnive` (satu-satunya jalur v1) atau `vendor` (fase berikut) |
| `signature_key_id` | `manifest.signature.keyId` saat dipasang (NULL bila tanpa tanda tangan); dipakai saat verifikasi tanda tangan berjalan |
| `last_error_code`, `last_error_at` | galat terakhir: dari uji koneksi, atau dari alat saat dipakai AI (status tidak diubah, satu timeout tidak mematikan integrasi) |

Rute (semua butuh sesi supervisor company itu):

| Rute | Siapa | Efek |
|---|---|---|
| `GET /v1/integrations/installed` | supervisor | daftar pemasangan tanpa nilai rahasia + status saklar kontrak + `canInstall` |
| `POST /v1/integrations/installed` `{zipBase64, check?}` | platform admin (tim Agnive) | validasi `parsePackageZip` + fixture; `check:true` hanya memeriksa; pasang ulang = versi baru, kembali `pending` + mati, kredensial lama dipertahankan; id bawaan (`dealpos`) ditolak |
| `PUT /v1/integrations/installed/:id/credentials` `{credentials}` | supervisor | gabung dengan yang tersimpan (rahasia kosong = tetap), uji koneksi ke vendor, simpan `connected`/`error` |
| `PUT /v1/integrations/installed/:id/enabled` `{enabled}` | supervisor | nyala hanya bila `connected` (409 bila belum) |
| `DELETE /v1/integrations/installed/:id` | supervisor | cabut paket + kredensial |
| `GET /v1/integrations/installed/:id/icon` | supervisor | ikon PNG |

Jejak audit: `integration.installed`, `integration.connected` (uji lulus / dinyalakan), `integration.disconnected`
(dimatikan), `integration.removed`. Metadata hanya id, versi, digest; tidak ada kredensial.

Layar: Pengaturan > Integrasi, kartu "Pasang integrasi" di bawah daftar integrasi bawaan. Menampilkan status saklar
kontrak (mati / mode uji / menyala), unggah zip (hanya tim Agnive), lalu per integrasi: data yang disediakan, host yang
dihubungi, form kredensial dari `credentials.fields` (field `secret` hanya ditandai "tersimpan"), uji koneksi dengan
alasan galat dalam bahasa biasa, saklar nyala, lencana "Dipakai AI" (siap pakai dan saklar kontrak menyala), galat
terakhir, dan Cabut. Platform admin hanya memasang ke company yang sedang ia buka (ganti company lewat pemilih company).

## 12b. Aturan sumber harga: hanya Topik playbook atau integrasi

Aturan Hanny 7 Des 2026, kata per kata: "harga tidak boleh dari playbook general / harga harus dari buat playbook new
topic product atau service begitu >> bisa refere ke dealpos dll". Berlaku sama untuk semua company; tidak ada saklar
per company.

| Kontrak company | Sumber harga yang sah bagi penjaga harga (`price-guard`) |
|---|---|
| mati | seperti dulu: seluruh prompt (playbook Umum dan Topik, Fakta, katalog, daftar harga DealPOS), hasil alat, ingatan chat |
| `on` | (a) data integrasi/terstruktur: daftar harga DealPOS, katalog, promo, lokasi, hasil alat (`cek_harga`, `cek_ongkir`, paket integrasi), ingatan chat, balasan toko sebelumnya; (b) bagian `## PLAYBOOK TOPIK` yang aktif untuk percakapan itu. Bagian Umum playbook, Fakta, brief, dokumen unggahan, KS, panduan mode agent, dan knowledge pack TIDAK dihitung, jadi harga yang hanya ada di sana dibuang dari balasan |
| `shadow` | seperti dulu (shadow tidak mengubah balasan) |

Kode: `getPlaybookContextParts` (`src/database.js`) mengembalikan `{ text, topicText }`; `text` sama persis dengan
`getPlaybookContext`, `topicText` hanya bagian Topik. `src/price-source.js` menyusun `priceSourcePrompt` dari data
terstruktur + `topicText` + aturan percakapan. Simulator `/v1/coach/simulate` dan `generateAutoReply` memakai
`buildReplyContext` yang sama. Saat kontrak `on`, prompt mendapat satu blok `## SUMBER HARGA` (`PRICE_SOURCE_GUIDE`):
angka harga hanya dari Topik produk/service atau data integrasi; tanpa sumber, AI tidak menyebut angka (penjaga harga dan
penjaga "tidak menebak" yang sudah ada menegakkannya di kode). Saat kontrak mati blok itu tidak ikut, supaya company yang
harganya masih di bagian Umum tidak berubah perilakunya sebelum datanya dipindah.

Layar Latih AI > Playbook, bagian Umum: bila dokumen memuat angka harga (`Rp 150.000`, `150rb`, `1,5 juta`), muncul
peringatan non-blokir "Harga di bagian Umum tidak dipakai AI. Pindahkan ke Topik produk/service." (saat membaca dan saat
menyunting). Detektornya `web/src/features/knowledge/price-detect.ts`, polanya sama dengan `price-guard.extractAmounts`.

**Saklar `allow_playbook_prices` dibuang.** Migrasi 122 menambah saklar per company (dan menyalakannya untuk ESBEJE);
kode tidak lagi membacanya. Migrasi `123_neutralize_allow_playbook_prices.sql` mengisi `false` untuk semua company dan
menandai kolomnya USANG; kolom belum di-drop karena kontainer lain (`agnee-mcp-1`) dan rollback ke versi lama masih
membacanya lewat `getCompanyConfig`. DROP COLUMN menyusul di migrasi terpisah.

Sebelum menyalakan kontrak untuk sebuah company, cek harga di bagian Umum-nya (`scripts/move-prices-to-topic.js --audit`).
Per 7 Des di produksi: TM dan Bull Babe memuat harga di Umum dan Fakta, ESBEJE satu contoh format (`Rp 104.000`), company
lain 0. Rencana pemindahannya dan cara menjalankan ada di bagian 12c.
Tes: `test/integration-playbook-prices.test.js`, `test/price-source-rule.test.js`, `test/price-detect.test.js`.

## 12c. Memindahkan harga ke Topik dan menyalakan kontrak untuk semua company

### Topik bawaan (migrasi 124)

`playbook_products.is_default`: paling banyak satu Topik per company (partial unique index). Dipakai bila percakapan
belum jelas membahas Topik lain: chat yang sudah menempel ke Topik tetap memakai Topik itu; penebak Topik (model) tetap
menang bila ia memilih Topik; bila tidak ada pilihan, AI tidak dinyalakan, atau pesan kosong, AI membaca Topik bawaan.
Company dengan satu Topik bawaan tidak memanggil penebak sama sekali. Cadangan ini tidak disimpan ke `chat_products`,
jadi chat bisa pindah Topik nanti. Tanpa Topik bawaan perilaku sama seperti sebelumnya. Diatur di Latih AI > Playbook
(bintang di chip, tombol "Jadikan bawaan"/"Lepas bawaan") atau `"default": true` di `produk.json` seed. Akibatnya Topik
bawaan selalu ikut di prompt chat company itu (tambahan prompt, sama seperti Topik yang terpilih).

Tanpa Topik bawaan, pertanyaan langsung "berapa harganya?" di company yang punya Topik tapi belum menempel ke chat bisa
tidak memilih Topik apa pun; saat kontrak `on` angka harganya dibuang (sesuai desain: tanpa sumber, tanpa angka).

### Rencana per company (`playbooks/harga-ke-topik/<slug>.json`)

Dibuat dari dump playbook produksi 7 Des (baca-saja). Data, bukan kode: skripnya sama untuk semua company.

| Company | Isi rencana | Dibiarkan di Umum (alasan di berkas) |
|---|---|---|
| tradersmastermind | Topik baru "Recovery Package" (bawaan); 6 dokumen Umum + 16 Fakta disunting (harga diganti rujukan tanpa angka); 6 dokumen Topik memuat Rp99.000, Bundle Rp188.000, nilai mentorship Rp14 juta, harga normal Rp1.900.000 | tidak ada |
| bull-babe-capital | Topik baru "Rebate Bull Babe" (bawaan); 3 dokumen Umum disunting; pesan edukasi ID+EN dengan contoh simulasi dolar, minimal Withdraw $1, Fee Rp0 pindah ke 3 dokumen Topik | `saldonya cuma $0,03` (kutipan ucapan member, bukan harga) |
| esbeje | tanpa Topik; contoh `Rp 104.000 per zak` di persona diganti `Rp <harga DealPOS> per zak` (`drop`: angka DealPOS asli yang bisa basi) | `di atas Rp 5 juta` ×2 (ambang internal VB, bukan harga jual) |
| company lain | tidak ada (audit 7 Des: 0 angka uang di Umum/Fakta) | |

Seed `playbooks/bull-babe-capital/` (umum.md, rebate-bull-babe.md, produk.json) dan `playbooks/esbeje/umum.md` sudah
disamakan dengan rencana. TM tidak punya seed.

Knowledge pack (`knowledge/clients/agnee`, `knowledge/clients/tradersmastermind`) masih memuat angka harga lama. Saat
kontrak `on` pack bukan sumber harga, jadi angkanya dibuang dari balasan; company yang ingin AI menyebut harga paket itu
perlu Topik.

### Urutan wajib

Menyalakan kontrak SEBELUM data dipindah membuat TM kehilangan harganya (di salinan: AI menjawab "belum bisa memastikan
angkanya"). Urutannya:

1. Deploy kode (migrasi 123 + 124). Kontrak masih mati, balasan tidak berubah.
2. Pindahkan data playbook (di bawah), lalu pastikan dry-run kedua tidak menemukan perubahan.
3. Tambahkan `INTEGRATION_CONTRACT_COMPANIES=*` ke `/opt/agnee/.env`, lalu recreate app dan mcp. Env dibaca saat
   kontainer dibuat, jadi tanpa recreate tidak berlaku. Recreate memutus WhatsApp sebentar. Hanya atas perintah Hanny.

### Perintah (di server, `cd /opt/agnee`)

Image tidak memuat `scripts/` dan `playbooks/`, jadi keduanya di-mount dari checkout (sudah ditarik deploy). Kontainer
berjalan sebagai uid 1000, jadi folder cadangan harus bisa ditulis uid itu.

```bash
mkdir -p /opt/agnee/backups/harga-ke-topik && chown 1000:1000 /opt/agnee/backups/harga-ke-topik
```

Dry-run (tidak menulis, menampilkan diff per dokumen dan Fakta):

```bash
docker compose run --rm --no-deps -T -v /opt/agnee/scripts:/app/scripts:ro -v /opt/agnee/playbooks:/app/playbooks:ro -v /opt/agnee/backups/harga-ke-topik:/backup app node scripts/move-prices-to-topic.js playbooks/harga-ke-topik/tradersmastermind.json playbooks/harga-ke-topik/bull-babe-capital.json playbooks/harga-ke-topik/esbeje.json
```

Apply: perintah yang sama ditambah `--apply --backup-dir /backup`. Tiap company ditulis dalam satu transaksi; sebelum
menulis, semua produk dan dokumen playbook company itu plus Fakta yang disentuh disimpan ke
`/opt/agnee/backups/harga-ke-topik/harga-ke-topik-<slug>-<waktu>.json`. Dokumen yang disunting mendapat versi baru di
`playbook_doc_versions` (riwayat Latih AI tetap ada). Rencana yang ditolak pemeriksaan tidak menulis dan tidak membuat
cadangan.

Verifikasi: jalankan ulang dry-run; tiap company harus `Ringkas: 0 dokumen Umum, 0 Fakta, 0 dokumen Topik baru` (Topik berstatus `sudah`). Lalu audit:

```bash
docker compose run --rm --no-deps -T -v /opt/agnee/scripts:/app/scripts:ro app node scripts/move-prices-to-topic.js --audit
```

Lalu nyalakan kontrak: tambahkan satu baris `INTEGRATION_CONTRACT_COMPANIES=*` di `/opt/agnee/.env`, kemudian
`docker compose up -d app mcp` (recreate; bila override jaringan dipakai, lewat `COMPOSE_FILE` di `.env` seperti deploy).

### Rollback

- **Kontrak** (cepat, tanpa menyentuh data): tambahkan `INTEGRATION_CONTRACT=off` (saklar darurat) atau hapus baris
  `INTEGRATION_CONTRACT_COMPANIES`, lalu `docker compose up -d app mcp`. Harga yang sudah pindah ke Topik tetap dipakai
  AI saat kontrak mati, karena saat mati seluruh prompt adalah sumber harga.
- **Data playbook** per company, dari file cadangan (simulasi dulu, lalu `--apply`):

```bash
docker compose run --rm --no-deps -T -v /opt/agnee/scripts:/app/scripts:ro -v /opt/agnee/backups/harga-ke-topik:/backup app node scripts/move-prices-to-topic.js --rollback /backup/harga-ke-topik-<slug>-<waktu>.json
```

  Rollback menghapus Topik yang dibuat sesudah cadangan, mengembalikan setelan Topik lama, memulihkan isi dokumen
  sebagai versi baru, dan mengembalikan Fakta. Diuji di salinan produksi: hasilnya sama persis dengan dump sebelum
  pemindahan, dan apply ulang sesudahnya tetap jalan.
- **Kode**: migrasi 124 hanya menambah kolom; versi lama mengabaikannya.

### Hasil uji di salinan produksi (Postgres lokal, model di-stub, 7 Des)

Tujuh company (TM, Bull Babe, ESBEJE, Beweix, AL Gold FX, agnive-hanny, Citilux), pertanyaan harga dan pertanyaan
biasa, lewat `/v1/coach/simulate` dan jalur chat (`generateAutoReply`), kontrak `on` dan mati, sesudah pemindahan:
balasan biasa sama persis on vs mati di ketujuh company; TM Rp99.000/Rp188.000 lolos lewat Topik bawaan tanpa penebak,
harga basi dari pack (Rp4.900.000) dibuang; Bull Babe simulasi dolar utuh; ESBEJE harga katalog DealPOS lolos; Beweix
harga lolos saat Topik terpilih, dibuang saat Topik tidak jelas; AL Gold FX dan Citilux harga karangan dibuang (on maupun
mati). Tes otomatis: `test/move-prices-to-topic.test.js`, `test/topik-bawaan.test.js`.

## 13. Integrasi yang ada vs kontrak (audit 7 Des 2026)

| Integrasi | Data | Penjaga kode hari ini | Jalur galat | Rencana |
|---|---|---|---|---|
| DealPOS (ESBEJE) | harga, stok, proforma/invoice | price-guard, stock-guard (hanya bila ada barang habis) | tanya departemen (uncertainty-guard) | terdaftar `native` (manifest + 7 fixture); migrasi ke penjaga generik bila playbook tak lagi memuat harga |
| Lalamove | ongkir | price-guard (kalimat ongkir) | tanya Management (vehicle mode) | manifest `native` berikutnya; kunci production menunggu |
| Mayar | lead/pembayaran | tidak ke AI | n/a | manifest `native` (read:payment_status) bila AI perlu status bayar |
| WP member Bull Babe (`cek_member`) | status akun, rebate USD, WD | **tidak ada** | tidak baku | paket `declarative` (bentuknya seperti `member-demo`); menutup celah dolar/status |
| Jam buka & alamat (Pengaturan > Lokasi) | jam, alamat | **tidak ada** | n/a | data internal; penjaga `time` bisa dipakai lewat manifest `native` "lokasi" |
| NERVA | data toko/jaringan retail | **tidak ada** | tidak baku | manifest `native`; angka omzet/stok dijaga `number`/`money` |
| Hub (Agnive Insight) | listing riset | **tidak ada** | tidak baku | manifest `native` (read:other) |

## 14. Sisa pekerjaan

1. ~~Penyimpanan pemasangan~~ dan ~~layar "Pasang integrasi"~~: selesai 7 Des 2026 (bagian 12a).
2. **Fase vendor-pasang-sendiri** (bagian 15 butir 1 dan 5): verifikasi Ed25519, registri kunci vendor, undangan
   per company, antrean tinjauan. Format paket dan tabel sudah siap.
3. **Centang "Sumber data" per Topik playbook**: kolom `integrations text[]` di produk/topik; registri sudah menyaring
   lewat `product.integrations`.
4. **Menutup celah**: bungkus `cek_member` (dolar/rebate/WD), jam buka & alamat, NERVA, Hub dengan manifest dan
   penjaga generik (bagian 13).
5. **Penjaga di jalur lain**: saran balasan untuk staf (`POST /v1/chats/:chatId/reply-suggestions`) dan relay departemen belum memanggil
   `guardContract`.
6. **Kesegaran**: cache hasil alat per `freshnessSeconds` dan sinkron berkala untuk vendor yang membatasi laju.
7. **Kontrak v2**: alat yang menulis (pesanan, kurir) dengan konfirmasi dua langkah dan jejak audit.

## 15. Keputusan Hanny 7 Des

1. **Siapa memasang paket**: SEKARANG hanya tim Agnive (platform admin) lewat `POST /v1/integrations/installed`,
   setelah meninjau panduan dan deskripsi alat (masuk prompt). Supervisor company mengisi kredensial, menguji,
   menyalakan, dan mencabut. Format sudah siap untuk pihak ketiga memasang sendiri per company nanti:
   `integration_installs.installed_by` + `installer_kind` (`agnive`|`vendor`) + `signature_key_id`, dan
   `manifest.signature` (opsional di v1). **Fase berikut (vendor-pasang-sendiri)**, tanpa mengubah format paket:
   - Tim Agnive mendaftarkan vendor dan kunci publik Ed25519-nya (`keyId` → kunci); kunci bisa dicabut.
   - Supervisor company mengundang vendor ke company-nya (izin per company, bukan global).
   - Vendor mengunggah zip ke company yang mengundangnya; `manifest.signature` WAJIB dan diverifikasi terhadap digest
     paket (sha256 seluruh berkas dengan `signature` dikeluarkan dari manifest sebelum dihitung).
   - Baris tersimpan dengan `installer_kind = 'vendor'`, status `pending`; supervisor meninjau (host, data, alat) lalu
     menguji dan menyalakan seperti sekarang. Validator, runtime, penjaga, dan jalur galat sama persis.
2. **Mode saat dinyalakan**: langsung berlaku. Company yang diikutkan di `INTEGRATION_CONTRACT_COMPANIES` bawaannya
   `on`; `slug:shadow` hanya opsi manual untuk debug (bagian 12).
3. **Pemilik paket DealPOS**: `owner.email` = `support@agnive.co`.
4. **Harga di playbook**: diganti keputusan berikutnya pada 7 Des: harga tidak boleh dari bagian Umum, hanya dari
   Topik produk/service atau integrasi, sama untuk semua company. Saklar `allow_playbook_prices` dibuang (migrasi 123,
   bagian 12b).
5. **Tanda tangan digital per vendor**: dibangun bersamaan dengan fitur vendor-pasang-sendiri, bukan sekarang. v1
   cukup digest sha256; `manifest.signature` sudah disediakan, opsional, hanya dicek bentuknya (bagian 4).

## 16. Versi kontrak

`contractVersion` mayor.minor. Minor menambah field opsional (paket lama tetap sah); mayor mengubah arti field
(runtime menolak mayor lain). Runtime ini: **1.0**. Perubahan dicatat di `CHANGELOG.md` dan di bagian ini.
