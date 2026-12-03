# Agnee — Setup dan Operations Runbook

Dokumen ini adalah sumber utama untuk setup lokal, deployment Radmond,
WhatsApp Web, MCP, OAuth, reverse proxy, pengujian, dan operasi harian Agnee.
Dokumen ini tidak menyimpan password, API key, bearer token, QR, atau session
WhatsApp.

## 1. Ruang lingkup

Agnee saat ini merupakan MVP single-workspace untuk:

- inbox WhatsApp internal;
- membaca dan membalas percakapan;
- menangani FAQ serta kualifikasi lead;
- handoff lead ke sales;
- membuka kemampuan backend sebagai MCP tools;
- menerima workflow tambahan melalui webhook atau n8n secara opsional.

Adapter WhatsApp menggunakan `whatsapp-web.js` yang bersifat unofficial. Gunakan
nomor uji yang diizinkan, hindari bulk messaging, dan gunakan WhatsApp Business
Platform resmi ketika produk membutuhkan SLA.

## 2. Domain dan tanggung jawab

| Hostname | Fungsi | Kondisi sekarang |
| --- | --- | --- |
| `agnee.agnive.co` | Landing page produk | Sementara redirect ke app |
| `app.agnee.agnive.co` | UI, login, inbox, dan API | Aktif |
| `mcp.agnee.agnive.co` | MCP Streamable HTTP dan OAuth | Aktif |

Semua DNS mengarah ke Radmond `94.237.73.190`. Port aplikasi tidak dibuka
langsung ke internet; Nginx menerima trafik HTTPS lalu meneruskannya ke port
loopback.

## 3. Arsitektur

```mermaid
flowchart LR
    Agent[Customer service / sales] --> UI[Agnee web app]
    UI --> API[Fastify backend]
    ChatGPT[ChatGPT / MCP client] --> OAuth[OAuth 2.1 + PKCE]
    OAuth --> MCP[MCP gateway]
    MCP --> API
    API <--> WA[WhatsApp Web adapter]
    WA <--> Phone[WhatsApp account]
    API -. optional .-> Hook[n8n / webhook]
    API -. future .-> LLM[OpenRouter / on-prem LLM]
    LLM -. retrieval .-> KB[Markdown knowledge]
```

Prinsip utamanya:

- UI dan MCP adalah dua pintu menuju backend yang sama.
- MCP tidak memiliki LLM di dalamnya; MCP hanya mengekspos tools.
- ChatGPT membawa LLM sendiri ketika memakai MCP.
- Untuk auto-reply dari app, backend perlu memanggil OpenRouter atau LLM on-prem.
- n8n tidak wajib. Gunakan hanya untuk orkestrasi lintas aplikasi.

## 4. Struktur repository

```text
.
├── assets/brand/            Aset brand Agnee
├── deploy/nginx/            Bootstrap HTTP dan virtual host TLS
├── docs/                    Runbook teknis
├── knowledge/               FAQ, funnel, dan kebijakan jawaban
├── public/                  Frontend browser
├── scripts/                 Helper lokal, server, deploy, dan smoke test
├── src/
│   ├── server.js            UI/API, auth, SSE, dan WhatsApp adapter
│   ├── mcp-auth.mjs         OAuth 2.1, PKCE, DCR, dan token validation
│   ├── mcp-http.mjs         Remote MCP Streamable HTTP
│   ├── mcp-server.mjs       Definisi MCP tools
│   └── mcp-stdio.mjs        Local stdio MCP
├── test/                    Node test suite
├── compose.yml
├── Dockerfile
└── .env.example
```

## 5. Persyaratan

### Lokal

- macOS atau Linux;
- Node.js 22+;
- npm;
- Chrome/Chromium untuk WhatsApp real;
- nomor WhatsApp uji untuk pairing.

### Radmond

- SSH root dengan key `~/.ssh/id_ed25519_agnive_vps_new`;
- Docker dan Docker Compose;
- Nginx;
- Certbot;
- DNS ketiga hostname mengarah ke server.

## 6. Environment variables

Salin `.env.example` menjadi `.env`. Jangan commit `.env`.

| Variable | Kegunaan | Rahasia |
| --- | --- | --- |
| `PORT`, `HOST` | Listener app, default `4100` | Tidak |
| `API_KEY` | Kunci layanan gateway MCP → backend. Hanya dari jaringan internal, hanya 4 rute MCP, selalu atas nama anggota (`x-agnee-user`) | Ya |
| `SESSION_SECRET` | Penandatangan session UI | Ya |
| `ADMIN_EMAIL` | Akun admin single-workspace | Internal |
| `ADMIN_PASSWORD` | Login UI fallback tanpa database (consent OAuth MCP memakai akun Agnee masing-masing) | Ya |
| `POSTGRES_PASSWORD` | Password PostgreSQL untuk Docker Compose | Ya |
| `DATABASE_URL` | Koneksi PostgreSQL saat menjalankan Node langsung | Ya |
| `DATABASE_POOL_MAX` | Batas koneksi pool aplikasi | Tidak |
| `DATABASE_SSL` | Wajibkan TLS PostgreSQL remote | Tidak |
| `WA_SESSION_PATH` | Lokasi persisted WhatsApp profile | Sensitif |
| `WA_CLIENT_ID` | Nama profile WhatsApp | Tidak |
| `WA_DEFAULT_COUNTRY_CODE` | Normalisasi nomor, default `62` | Tidak |
| `WA_STARTUP_ENABLED` | Menyalakan adapter real | Tidak |
| `WA_DEMO_MODE` | Dataset aman tanpa send real | Tidak |
| `MCP_PORT`, `MCP_HOST` | Listener MCP, default `4200` | Tidak |
| `MCP_BEARER_TOKEN` | Token statis smoke test — baca saja, aktif hanya bila `MCP_LEGACY_USER_ID` diisi | Ya |
| `MCP_LEGACY_USER_ID` | Id anggota (di `AGNEE_COMPANY`) yang diwakili token statis | Internal |
| `MCP_PUBLIC_URL` | URL canonical MCP publik | Tidak |
| `MCP_OAUTH_SIGNING_SECRET` | Menandatangani access token | Ya |
| `MCP_OAUTH_STATE_PATH` | Persisted OAuth client state | Sensitif |
| `MCP_RATE_LIMIT_PER_MINUTE` | Batas request per IP | Tidak |
| `INBOUND_WEBHOOK_URL` | Endpoint n8n/service internal | Internal |
| `INBOUND_WEBHOOK_SECRET` | Auth webhook | Ya |
| `WA_ACK_ENABLED`, `WA_ACK_TEXT` | Acknowledgement prototype | Tidak |
| `NERVA_API_URL`, `NERVA_API_TOKEN` | API NERVA dan token bearer-nya (lihat 18a) | Token: Ya |
| `NERVA_COMPANY_SLUGS` | Company yang boleh memakai alat NERVA | Tidak |
| `NERVA_ALLOWED_CHATS` | Nomor owner uji untuk alat toko NERVA | Internal |
| `NERVA_CHAT_SCOPES` | Peran jaringan retail per nomor: `store:<id>`, `region:<id>`, `national` | Internal |
| `NERVA_AGENT_TOOLS` | Alat NervAgent (briefing, saran, tugas, analisis) di chat berperan; bawaan mati (18a) | Tidak |
| `NERVA_BRIEFING_MORNING_AT`, `NERVA_BRIEFING_CLOSING_AT` | Jam briefing otomatis WIB (`HH:MM`); kosong = mati | Tidak |
| `NERVA_ALERTS_ENABLED`, `NERVA_ALERTS_MIN_SEVERITY`, `NERVA_ALERTS_POLL_SECONDS`, `NERVA_ALERTS_MAX_PER_HOUR`, `NERVA_ALERTS_QUIET`, `NERVA_PROACTIVE_COMPANY` | Alert proaktif NERVA; bawaan mati (18a) | Tidak |

Gunakan secret acak berbeda minimal 32 byte. `scripts/server.sh init` membuat
secret secara otomatis dan memberi permission `600` pada `.env`.

## 7. Setup lokal

### 7.1 Install

```bash
npm install
npm run check
npm test
```

### 7.2 Demo aman

```bash
cp .env.example .env
# Isi POSTGRES_PASSWORD, lalu set WA_STARTUP_ENABLED=false dan WA_DEMO_MODE=true.
docker compose up --build
```

Buka `http://127.0.0.1:4100`. Demo tidak mengirim WhatsApp real.

PostgreSQL tersedia hanya di loopback `127.0.0.1:5432`. Migration dijalankan
otomatis ketika app start. Untuk menjalankan Node tanpa Compose, isi
`DATABASE_URL`, misalnya `postgresql://agnee:password@127.0.0.1:5432/agnee`.

Jika memakai PostgreSQL Homebrew lokal:

```bash
createdb agnee
echo 'DATABASE_URL=postgresql://USER_MAC@127.0.0.1:5432/agnee' >> .env
node --env-file=.env src/server.js
```

### 7.3 WhatsApp real

```bash
cp .env.example .env
# Isi seluruh secret dan credential.
npm start
```

Setelah login ke UI:

1. Klik status koneksi atau **Hubungkan WhatsApp**.
2. Di ponsel buka WhatsApp → Linked Devices.
3. Scan QR yang tampil.
4. Tunggu status `Connected` atau phase backend `ready`.

Session disimpan di `WA_SESSION_PATH`. Jangan menjalankan dua Chromium headless
dengan profile yang sama secara bersamaan.

## 8. Backend dan UI

### Autentikasi

- Browser menggunakan signed HttpOnly cookie `agnee_session`.
- Gateway MCP memanggil backend dengan `x-api-key` + `x-agnee-company` +
  `x-agnee-user`. Kunci ini ditolak bila datang lewat nginx (membawa
  `X-Forwarded-For`/`X-Real-IP`), ditolak di luar 4 rute MCP, dan bertindak
  dengan peran anggota itu sendiri — bukan supervisor.
- Klien MCP (ChatGPT dsb.) login dengan akun Agnee masing-masing; tokennya
  terikat ke anggota dan perusahaannya. Izin `whatsapp:write` wajib untuk alat
  kirim; koneksi baca-saja tidak melihat alat itu.
- Production menolak default credential yang tidak aman.

### Endpoint utama

```text
GET  /health
POST /v1/auth/login
POST /v1/auth/logout
GET  /v1/auth/session
GET  /v1/whatsapp/status
GET  /v1/whatsapp/qr
POST /v1/whatsapp/pairing-code   (tautkan lewat nomor HP, tanpa QR; supervisor)
GET  /v1/whatsapp/pairing-code
GET  /v1/events
GET  /v1/chats?limit=20&offset=0&q=&filter=all
GET  /v1/chats/:chatId/messages?limit=30
GET  /v1/chats/:chatId/pinned
GET  /v1/chats/:chatId/lead
POST /v1/chats/:chatId/routing
GET  /v1/chats/:chatId/avatar
GET  /v1/messages/:messageId/media
POST /v1/messages/send
GET  /v1/broadcasts
GET  /v1/broadcasts/audience
POST /v1/broadcasts
GET  /v1/contacts/import
POST /v1/contacts/import
```

Setiap send harus membawa `clientRequestId` stabil ketika request di-retry.
Backend menyimpan receipt untuk mencegah pesan ganda.

### Webhook lead dari website (`POST /webhook/lead`)

Dipakai landing page Bull Babe: setiap lead baru dari Fluent Forms dicatat di
pipeline dan disambut satu pesan WhatsApp. Tertutup (404) sampai dua variabel
ini diisi di `.env` server:

| Variabel | Isi |
| --- | --- |
| `LEAD_WEBHOOK_SECRET` | Rahasia panjang dan acak (mis. `openssl rand -hex 32`), berbeda dari `API_KEY`. Nilai yang sama dipasang di WordPress. |
| `LEAD_WEBHOOK_COMPANY` | Slug (atau id) company penerima, bukan nama tampilan. Nomor WhatsApp company ini yang mengirim sambutan. |

Format permintaan: `Content-Type: application/json`, header
`x-agnive-timestamp` (milidetik) dan `x-agnive-signature` =
`sha256=` + HMAC-SHA256(secret, `${timestamp}.${bodyMentah}`).

```json
{ "version": 1, "source": "bullbabe-landing",
  "lead": { "submissionId": "17", "name": "Rina Wijaya", "whatsapp": "08123456789",
            "email": "rina@example.com", "broker": "Exness",
            "accountStatus": "new", "accountNumber": "", "language": "id" } }
```

Balasan 200: `{ ok: true, welcomed: true }`, atau `welcomed: false` dengan
`reason` (`already_welcomed_today`, `opted_out`, `send_failed`) — lead tetap
tercatat. Pengirim tidak perlu mengulang. Kirim ulang `submissionId` yang sama
dijawab `duplicate: true` tanpa mengirim lagi.

Catatan Cloud API: pesan pertama ke kontak baru di luar jendela 24 jam butuh
template yang disetujui Meta; rute ini mengirim teks bebas, jadi pada Cloud API
sambutan bisa berstatus `send_failed` sampai template dipasang. WhatsApp Web
(tidak resmi) tidak punya batas itu tetapi nomornya bisa diblokir; pakai nomor
khusus dan jangan menaikkan batas 60 sambutan per jam.

### Verifikasi lead oleh robot Anduman (`POST /webhook/lead-verify`)

Setelah lead mendaftar lewat link IB, robot Anduman membaca daftar klien di
portal IB broker (playbook `read_rows`, pengguna login sendiri) dan mengirim
email atau nomor account yang ditemukan. Agnee mencocokkannya dengan lead dari
website (tabel `website_leads`, diisi `/webhook/lead`), menandai terverifikasi,
memindahkan pipeline ke `closing`, dan mengirim satu WhatsApp konfirmasi.

| Variabel | Isi |
| --- | --- |
| `LEAD_VERIFY_SECRET` | Rahasia panjang dan acak, berbeda dari `LEAD_WEBHOOK_SECRET` dan `API_KEY`. Kosong = 404. |
| `LEAD_WEBHOOK_COMPANY` | Dipakai bersama webhook lead: company penerima. |

Permintaan: sama seperti webhook lead (header `x-agnive-timestamp`,
`x-agnive-signature` = `sha256=` + HMAC-SHA256(`LEAD_VERIFY_SECRET`,
`${timestamp}.${bodyMentah}`)).

```json
{ "version": 1, "source": "anduman", "broker": "Exness",
  "registrations": [ { "email": "rina@example.com", "accountNumber": "55512345", "registeredAt": "2026-10-14" } ] }
```

- `broker`: `tmgm`, `valetax`, `hfm`, `exness`, `blueberry` (atau "Blueberry Markets"), `dupoin`. Lead hanya dicocokkan dalam broker yang sama.
- Cocok lewat email (huruf besar/kecil bebas) **atau** nomor account yang diisi lead. Maksimal 500 baris per permintaan.
- Respons hanya angka: `{ ok, received, matched, confirmed, alreadyConfirmed, failed }`. Tanpa data lead.
- Idempoten: lead yang sudah dikonfirmasi tidak dikirimi lagi. Bila WhatsApp gagal, lead tetap terverifikasi dan konfirmasinya dicoba lagi pada kiriman robot berikutnya.
- Dikirim dari baris perintah: `scripts/lead-verify-push.mjs --broker exness --file result.json` (env `LEAD_VERIFY_URL`, `LEAD_VERIFY_SECRET`; `--dry-run` hanya menghitung baris).

## 9. MCP

### Tools

| Tool | Mode | Fungsi |
| --- | --- | --- |
| `whatsapp_status` | Read | Melihat status adapter |
| `list_conversations` | Read | Daftar chat dan preview |
| `read_conversation` | Read | Membaca pesan terbaru |
| `send_whatsapp_message` | Write | Mengirim pesan teks |

Aturan client:

1. Baca percakapan sebelum membalas.
2. Pastikan penerima dan isi final benar.
3. Minta konfirmasi sebelum pesan promosi atau konsekuensial.
4. Gunakan `clientRequestId` yang sama saat mengulang send.

### Menjalankan MCP lokal

```bash
MCP_BEARER_TOKEN=dev-mcp-token npm run mcp:http
```

Endpoint: `http://127.0.0.1:4200/mcp`.

### Smoke test

```bash
MCP_BEARER_TOKEN=dev-mcp-token npm run test:mcp
```

Smoke test memeriksa OAuth challenge, metadata, tool discovery, status, daftar
chat, dan sampel pesan secara read-only. Test tidak memanggil send tool.

## 10. OAuth MCP

MCP customer data tidak dibuat anonymous. Implementasi saat ini menyediakan:

- OAuth protected-resource metadata;
- authorization-server discovery;
- Dynamic Client Registration;
- Authorization Code + PKCE `S256`;
- access token bertanda tangan;
- rotating refresh token;
- admin login dan consent screen;
- scope `whatsapp:read` dan `whatsapp:write`.

Endpoint discovery:

```text
GET  /.well-known/oauth-protected-resource
GET  /.well-known/oauth-authorization-server
POST /oauth/register
GET  /oauth/authorize
POST /oauth/authorize
POST /oauth/token
```

OAuth client registration persisten di volume `mcp-state`. Refresh grant masih
in-memory; restart MCP dapat meminta user login ulang.

## 11. Menghubungkan ChatGPT

1. ChatGPT Settings → Security and login → Developer mode.
2. Buka Plugins lalu tekan `+`.
3. Nama: `Agnee WhatsApp`.
4. Connection URL: `https://mcp.agnee.agnive.co/mcp`.
5. Selesaikan login admin Agnee pada halaman OAuth.
6. Periksa empat tools yang ditemukan.
7. Jalankan prompt read-only sebelum mencoba send.

Contoh prompt uji:

```text
Cek status WhatsApp Agnee. Jangan kirim pesan apa pun.
```

```text
Tampilkan tiga percakapan terbaru dan ringkas pesan terakhir. Read-only.
```

## 12. Docker Compose

```bash
chmod +x scripts/server.sh
./scripts/server.sh check
./scripts/server.sh init
./scripts/server.sh up
./scripts/server.sh status
```

Port binding:

- `127.0.0.1:4100` → app/API;
- `127.0.0.1:4200` → MCP.
- `127.0.0.1:5432` → PostgreSQL lokal.

Compose memiliki health check, restart policy, resource limit, non-root user,
persisted WhatsApp session, volume PostgreSQL, dan persisted OAuth client state.

## 13. Deployment Radmond

Deployment standar dari Mac:

```bash
./scripts/deploy-radmond.sh
```

Script tersebut:

1. rsync source ke `/opt/agnee` tanpa `.env`, data, atau session lokal;
2. membuat `.env` hanya jika belum ada;
3. build dan menjalankan Compose;
4. memasang exact Nginx virtual hosts;
5. melakukan bootstrap ACME;
6. menerbitkan TLS ketiga domain bila sertifikat belum ada;
7. memvalidasi dan reload Nginx.

Nilai default:

```text
SSH host: root@94.237.73.190
SSH key:  ~/.ssh/id_ed25519_agnive_vps_new
Remote:   /opt/agnee
```

Mengambil credential admin secara lokal:

```bash
ssh -i ~/.ssh/id_ed25519_agnive_vps_new root@94.237.73.190 \
  "grep '^ADMIN_' /opt/agnee/.env"
```

Jangan menempelkan output tersebut ke issue, commit, screenshot publik, atau
knowledge base.

## 14. Nginx dan TLS

File source:

- `deploy/nginx/agnee-bootstrap.conf` untuk ACME HTTP challenge;
- `deploy/nginx/agnee.conf` untuk HTTPS app dan MCP.

Routing:

```text
agnee.agnive.co      -> redirect sementara ke app
app.agnee.agnive.co  -> http://127.0.0.1:4100
mcp.agnee.agnive.co  -> http://127.0.0.1:4200
```

MCP proxy menonaktifkan buffering agar Streamable HTTP/SSE bekerja. Sertifikat
Certbot diperbarui melalui scheduled renewal server.

## 15. Verifikasi deployment

```bash
curl -fsSI https://app.agnee.agnive.co
curl -fsS https://mcp.agnee.agnive.co/health
curl -fsS https://mcp.agnee.agnive.co/.well-known/oauth-protected-resource
```

Remote MCP read-only smoke:

```bash
REMOTE_TOKEN="$(ssh -i ~/.ssh/id_ed25519_agnive_vps_new root@94.237.73.190 \
  "sed -n 's/^MCP_BEARER_TOKEN=//p' /opt/agnee/.env")"

MCP_URL=https://mcp.agnee.agnive.co/mcp \
MCP_BEARER_TOKEN="$REMOTE_TOKEN" \
npm run test:mcp
```

## 16. Operasi harian

```bash
# Status
ssh -i ~/.ssh/id_ed25519_agnive_vps_new root@94.237.73.190 \
  'cd /opt/agnee && ./scripts/server.sh status'

# Log
ssh -i ~/.ssh/id_ed25519_agnive_vps_new root@94.237.73.190 \
  'cd /opt/agnee && ./scripts/server.sh logs'

# Restart
ssh -i ~/.ssh/id_ed25519_agnive_vps_new root@94.237.73.190 \
  'cd /opt/agnee && ./scripts/server.sh restart'
```

Sebelum restart saat ada agent aktif, beri tahu pengguna internal karena inbox
dan session SSE akan terputus sebentar.

## 17. Backup dan recovery

Yang perlu dilindungi:

- `/opt/agnee/.env`;
- Docker volume WhatsApp session;
- Docker volume `mcp-state`;
- database ketika persistence funnel ditambahkan.

Backup harus terenkripsi dan aksesnya dibatasi. Jangan meng-copy WhatsApp
profile ke dua container aktif. Setelah restore, pastikan tidak ada Chromium
lama yang masih memakai profile yang sama.

## 18. Troubleshooting

### UI terbuka tetapi chat kosong

- cek `GET /v1/whatsapp/status`;
- pastikan phase `ready`, bukan `waiting_for_qr`;
- bila QR tersedia, lakukan pairing;
- cek log container `app`.

### QR tidak muncul

- tunggu beberapa detik untuk Chromium startup;
- cek `WA_STARTUP_ENABLED=true` dan `WA_DEMO_MODE=false`;
- cek endpoint `/v1/whatsapp/qr` setelah login;
- cek log browser process.

### Chromium profile locked

Versi sekarang membersihkan stale `SingletonLock`, `SingletonCookie`, dan
`SingletonSocket` sebelum session restore. Jangan menghapus seluruh session
volume karena itu memaksa pairing ulang.

### MCP 401

- ChatGPT: periksa OAuth discovery dan lakukan login ulang;
- Inspector: periksa `MCP_BEARER_TOKEN`;
- jangan memakai backend `API_KEY` sebagai bearer MCP.

### MCP hidup tetapi backend Unauthorized

- pastikan app dan MCP memakai `.env` yang sama;
- pastikan `MCP_API_BASE_URL=http://app:4100` di Compose;
- jalankan smoke test karena test akan gagal eksplisit pada API key mismatch.

### Aplikasi hidup tetapi semua login ditolak, atau Postgres tidak terjangkau

Dua kejadian nyata, keduanya terlihat sama dari luar.

- `DATABASE_URL` kosong membuat produksi jalan tanpa database. Sejak 21 September
  produksi menolak start tanpa database (fail fast); produksi memakai variabel
  `PG*`, jadi `DATABASE_URL` memang kosong di sana. Cek `GET /health`: bagian
  `database.connected` harus `true`.
- Container `postgres` hilang atau tidak bisa dijangkau dari `app`. Pada
  7 Oktober 2026 container Postgres produksi hilang sekitar 4,5 jam (pesan
  masuk 11:47 sampai 16:32 UTC tidak tercatat). Penyebabnya endpoint jaringan
  `agnee_default` yang yatim di Docker: `up`, `--force-recreate`, `down`, dan
  `network rm` semuanya gagal. Pemulihannya memindahkan stack ke jaringan
  baru `agnee_net2` lewat `/root/agnee-net-override.yml`
  (`networks: default: name: agnee_net2`), dan baris
  `COMPOSE_FILE=compose.yml:/root/agnee-net-override.yml` di `/opt/agnee/.env`.
  Jangan hapus keduanya. Endpoint yatim masih tertinggal; membersihkannya
  butuh restart daemon Docker, yang juga menghentikan stack Insight di server
  yang sama, jadi lakukan di jam sepi dan setelah memberi tahu pemilik Insight.
- Terulang 8 Oktober 2026 (~12 menit, 06:48 sampai 07:00 UTC) setelah disk
  penuh: `EHOSTUNREACH` ke Postgres, endpoint hantu `agnee-postgres-1` di
  `agnee_net2` ("endpoint ... already exists" saat `start`/`network connect`).
  Stack dipindah ke `agnee_net3` yang dibuat manual; override sekarang
  `networks: default: {name: agnee_net3, external: true}`. Langkahnya:
  `docker network create agnee_net3`, lalu `docker network connect --alias
  postgres agnee_net3 agnee-postgres-1` (begitu juga `app` dan `mcp`), lalu
  lepaskan app/mcp dari jaringan lama. Uji dari container segar dengan
  `pg_isready -h postgres` sebelum menganggap beres.
- **Jangan `docker network disconnect` container yang sedang mati lalu
  `docker start`:** jaringannya terhapus dari konfigurasi container dan Postgres
  menyala tanpa jaringan. Sambungkan jaringan saat container sudah berjalan.
- Sebelum `docker compose down` atau menghapus container apa pun, salin dulu
  lognya: `docker logs <container> > /root/log-<nama>-$(date +%F).txt`. Log
  app lama hilang pada kejadian di atas karena container dibuat ulang lebih
  dulu.

### Alert biaya AI tidak sampai

Kanal diatur di `.env` server: `COST_ALERT_EMAIL_TO` (butuh SMTP) dan
`COST_ALERT_WA_COMPANY` + `COST_ALERT_WA_TO`. Tanpa keduanya alert hanya jadi
lencana di `/superhuman`. Untuk WhatsApp, nomor company pengirim harus
`ready`; jangan pakai nomor pelanggan karena balasan masuk ke inboxnya. Nomor
tujuan yang sama dengan nomor pengirim masuk ke "Pesan ke diri sendiri" dan
jarang membunyikan notifikasi. Uji ujung ke ujung: tambahkan
`AI_COST_ALERT_IDR_COMPANY=1000` di `.env` (cadangkan dulu), recreate app,
cari `Alert biaya AI terkirim` di log (~90 detik), lalu pulihkan `.env` dan
recreate lagi. Setelah mengubah `.env`:
`docker compose up -d --no-deps app` (jangan saat ada deploy berjalan).

### Deploy macet atau gagal build

- cek `df -h /` lebih dulu. Disk VPS penuh dua kali pada 7 Oktober oleh build
  stack Insight yang berbagi server; cache build bisa mencapai 6 GB
  (`docker builder prune`).
- working tree `/opt/agnee` harus bersih; pipeline memakai `git pull`.
- `network agnee_net3 was found but has incorrect label` di langkah
  `compose up` (8 Oktober): jaringan dibuat manual setelah insiden Postgres dan
  dipasang lewat `COMPOSE_FILE=compose.yml:/root/agnee-net-override.yml`
  (`external: true`). Run CI bisa merah padahal container sudah di commit
  terbaru: cek `docker exec agnee-app-1 cat /app/.git-sha`. Jangan
  `docker network rm` atau `compose down` tanpa persetujuan; Postgres
  menyimpan data semua perusahaan. Kegagalan `Disk quota exceeded` pada hari
  yang sama (`df -h /`, 87% setelah pulih) berasal dari build Insight dan
  Agnee yang bersamaan. Label jaringan sudah beres dengan `external: true`.
- `Conflict. The container name "/<id>_agnee-app-1" is already in use`: sisa
  `compose up` yang gagal di tengah. Hapus HANYA container berstatus `Created`
  (`docker ps -a --filter name=agnee`), lalu jalankan ulang deploy.
- Sebelum menjalankan ulang deploy secara manual, cek
  `docker compose up -d --dry-run app mcp`: `agnee-postgres-1` harus tertulis
  `Running`, bukan `Recreate`.
- Pagar di `deploy/remote-deploy.sh` (8 Oktober): deploy menunggu build lain
  di server selesai (maksimal `DEPLOY_BUILD_WAIT_SECONDS`, bawaan 900 detik)
  dan batal sebelum build kalau sisa disk di bawah `DEPLOY_MIN_FREE_MB`
  (bawaan 2048). Pesan "GAGAL: sisa disk ..." di log CI berarti produksi tidak
  tersentuh; bebaskan ruang (`docker builder prune -af`, `docker image prune
  -f`; jangan volume) lalu jalankan ulang. Workflow juga punya concurrency
  group `deploy-production`, jadi dua push berdekatan mengantre. Membatalkan
  run di GitHub tidak menghentikan build yang sudah jalan di server.
- `docker image prune` dan `docker builder prune` bisa membebaskan 0 B kalau cache
  sedang dipakai build lain; disk melonjak ke 100% di tengah build lalu turun
  lagi setelah build gagal, jadi jangan mengulang deploy sebelum `df -h /` aman.
- Pemeriksaan disk 8 Oktober malam (tidak ada build jalan): 87%, sisa 2,7 GB.
  `docker builder prune -af` melapor `Total: 0B` tetapi cache turun dari 4,1 ke
  3,6 GB dan disk jadi 86% (sisa 3,0 GB): 38 entri cache yang tersisa dipakai
  image yang jalan dan tidak bisa dibuang. Rinciannya: `/var/lib/docker` 13 GB
  (image 3,9, volume 2,5, cache 3,6), `/opt/app` (Insight) 4,3 GB, `/opt/agnee`
  122 MB, `/var/log` 20 MB. Build Agnee butuh sekitar 1,5 GB, jadi ruangnya cuma
  cukup untuk satu build sekaligus. Jalan keluar yang sebenarnya struktural:
  image Insight yang tidak terpakai, disk yang lebih besar, atau Insight pindah
  server. Prune cache berulang tidak akan membantu lagi.
- `npm error code ECONNRESET` di langkah `npm ci` saat build Docker (8 Oktober,
  run `37734439672`) adalah jaringan putus sesaat, bukan kode: tahap test hijau
  dan produksi tetap di versi lama karena build gagal sebelum container diganti.
  Rerun aman, tetapi cek dulu apakah push lebih baru sudah membawa commitnya
  (concurrency group membatalkan rerun yang tertinggal).
- Beberapa sesi bisa push ke `main` bersamaan. Sebelum menyebut sebuah deploy
  "belum sampai", cek `git log -1` di `/opt/agnee` dan isi container: commit
  lain sering sudah membawa kodenya, jadi run yang merah tidak selalu perlu
  diulang.
- `mcp is missing dependency app` di akhir deploy: dua `docker compose up`
  berjalan bersamaan dan app produksi bisa hilang beberapa menit (8 Oktober,
  sekitar 2 menit). **Jangan `gh run rerun` saat ada run deploy lain berjalan**:
  cek `gh run list` dulu. Run lama yang dijalankan ulang memakai workflow versi
  commit-nya, yang bisa belum punya concurrency group.
- Mengerjakan sesuatu di working tree utama yang juga disunting sesi lain:
  `git add <file>` ikut membawa hunk mereka (7 Oktober, sebuah commit membawa
  fitur yang bergantung migrasi yang belum ada). Bandingkan
  `git diff --cached --stat` dengan ukuran perubahanmu sebelum commit, dan lebih
  aman bekerja di `git worktree add --detach <path> origin/main`.

### Pesan terlihat gagal tetapi sebenarnya terkirim

- jangan langsung retry dengan ID baru;
- gunakan `clientRequestId` yang sama;
- refresh chat dan lakukan reconciliation;
- cek acknowledgement WhatsApp.

## 18a. NERVA untuk owner toko dan manajer jaringan retail

Agent auto-reply bisa membaca data toko dari NERVA (repo `smartnet/nerva`, folder `mcp/`) lewat
alat `nerva_store_overview`, `nerva_list_cases`, `nerva_pending_approvals`, `nerva_device_health`, dan
`nerva_build_store_report`. Kode di `src/nerva-tools.js`, tes di `test/nerva-tools.test.js`.

Alat hanya muncul bila `NERVA_API_URL`, `NERVA_API_TOKEN`, `NERVA_COMPANY_SLUGS`, dan
`NERVA_ALLOWED_CHATS` terisi, slug company ada di daftar, dan chat ada di daftar nomor. Customer lain
di nomor yang sama tidak mendapat alat ini. Tidak ada alat yang mengubah data NERVA.

Container NERVA di Radmond menumpang di jaringan container `app` (cek dengan
`docker inspect agnee-app-1`; per 11 Nov 2026 `agnee_net3`), tanpa port publik:

```bash
cd /opt/nerva && docker build -f mcp/Dockerfile -t nerva-mcp .
docker run -d --name nerva --network agnee_net3 --restart unless-stopped \
  -e NERVA_MCP_TOKEN=<token> -e NERVA_PUBLIC_URL=https://app.agnee.agnive.co/nerva \
  -v nerva-reports:/data/reports nerva-mcp
```

Di `.env` Agnee: `NERVA_API_URL=http://nerva:4300` dan `NERVA_API_TOKEN=<token yang sama>`.
Tautan PDF laporan `https://app.agnee.agnive.co/nerva/reports/<nama>` diteruskan Agnee ke container
NERVA tanpa login. Nama file memuat 16 hex acak dan kedaluwarsa 24 jam di NERVA. Pola nama yang
diteruskan: `laporan-(toko|region|nasional)-<slug>-<tanggal>-<16 hex>.pdf` (`REPORT_NAME`).

### Jaringan retail per peran (manajer toko, region, nasional)

Alat kedua untuk jaringan toko kamera dummy di NERVA (6 toko di 3 region plus gudang pusat
`bekasi-dc`). AI mengerjakan analisis manajer lewat WhatsApp; LLM jalan di Agnee, NERVA hanya
memberi data. **Semua angka jaringan adalah data dummy**, dan panduan prompt mewajibkan AI
menyebutnya begitu.

| Alat | Endpoint NERVA |
| --- | --- |
| `nerva_network_scopes` | `GET /api/v1/network/scopes` |
| `nerva_network_overview` | `GET /api/v1/network/overview` |
| `nerva_sales_mapping` | `GET /api/v1/network/sales` |
| `nerva_traffic_by_hour` | `GET /api/v1/network/traffic` |
| `nerva_top_products` | `GET /api/v1/network/products` |
| `nerva_stock_status` | `GET /api/v1/network/stock` |
| `nerva_compare_stores` | `GET /api/v1/network/compare` |
| `nerva_suggest_stock_transfer` | `GET /api/v1/network/suggestions/transfers` |
| `nerva_suggest_promo` | `GET /api/v1/network/suggestions/promos` |
| `nerva_build_network_report` | `POST /api/v1/network/report` |

Parameter query: `level` (`store`, `region`, `national`, `warehouse` hanya untuk stok), `id`,
`period` (`today`, `7d`, `28d`), `by` (`category`, `brand`, `category_brand`), `filter`
(`problems`, `out`, `low`, `over`, `aged`, `all`), `limit` (1-20). Nilai di luar daftar dibuang
sebelum dikirim. Scope yang tidak dikenal dijawab NERVA dengan 400; pesannya diteruskan ke model.

Peran per chat diatur di `NERVA_CHAT_SCOPES` (butuh juga `NERVA_API_URL`, `NERVA_API_TOKEN`, dan
slug company di `NERVA_COMPANY_SLUGS`):

```
NERVA_CHAT_SCOPES=6281200000001=store:senayan;6281300000002=region:jabodetabek;6281100000003=national
```

Nomor dicocokkan seperti `NERVA_ALLOWED_CHATS` (awalan `0` sama dengan `62`, chat `@lid` lewat
peta @lid). Entri yang salah format dibuang. Chat tanpa peran tidak mendapat alat jaringan. Peran
jaringan tidak membuka alat toko; owner yang butuh keduanya didaftarkan di kedua variabel.

Token NERVA membuka semua scope, jadi `clampScope()` di `src/nerva-tools.js` satu-satunya batas
per peran. Setiap `run()` menyempitkan `level`/`id`:

| Peran | Boleh | Permintaan lain |
| --- | --- | --- |
| `store:<id>` | toko itu saja | dikunci ke toko itu; tanpa `nerva_network_scopes` dan `nerva_compare_stores` (perbandingan memuat toko lain) |
| `region:<id>` | region itu dan tokonya (daftar toko dari `/api/v1/network/scopes`) | dikunci ke region itu; nasional dan gudang juga |
| `national` | semua, termasuk gudang | tidak dibatasi |

Bila permintaan dikunci, hasil alat memuat `scopeNote` dan AI menjelaskannya ke lawan bicara.
Saran transfer dan promo adalah usulan; yang memutuskan adalah approver yang disebut di hasilnya.
Untuk laporan, AI mengirim `whatsappMessage` dari `nerva_build_network_report` apa adanya.

Catatan: usulan transfer untuk satu toko bisa menyebut stok toko sumber di region yang sama,
karena itu bagian dari usulan.

### Lampiran media (foto kasus, klip, grafik, PDF laporan)

Alat `nerva_case_media`, `nerva_network_chart`, `nerva_build_store_report`, dan
`nerva_build_network_report` bisa mengembalikan `attachments` (id, jenis, caption). Alur di
`src/nerva-tools.js` (`createOutbox`, `deliverOutbox`) dan `sendNervaMedia` di `src/server.js`:

1. Selama satu giliran auto-reply, alat mencatat attachment ke outbox per `<companyId>:<chatId>`.
   Model hanya melihat id, caption, dan `sent` (true bila masuk antrean); byte tidak lewat model.
2. Setelah teks balasan AI terkirim (`kind === 'ai'`), byte diambil dari NERVA
   (`GET /api/v1/media/<id>`, bearer `NERVA_API_TOKEN`, timeout 15 dtk) lalu dikirim sebagai
   lampiran WhatsApp dengan caption dari NERVA, lewat `sendOutbound`. Pesan media dicatat sebagai
   balasan AI.
3. Batas: maksimal 2 lampiran per balasan, hanya gambar, video, audio, atau PDF, maksimal 6 MB
   (sama dengan `POST /v1/messages/send`). Outbox yang tak diambil dalam 10 menit dibuang.
4. Sambungan Cloud API belum punya jalur media: lampiran dilewati dan hanya teks yang terkirim.
5. Gagal ambil, terlalu besar, atau gagal kirim hanya dicatat (`Media NERVA dilewati`); teks
   balasan sudah terkirim lebih dulu dan tidak pernah gagal karenanya.

Pratinjau Coach, follow-up, dan jalur selain auto-reply tidak punya outbox, jadi tidak mengirim
media dan model diberi tahu tidak ada lampiran. Belum diuji ke WhatsApp asli.

### Tautan app NERVA di jawaban

Setiap hasil alat dan respons REST NERVA tentang toko atau jaringan membawa `appUrl` dan `appLabel`:
tautan ke halaman NERVA Retail yang menampilkan hal yang sama dengan jawabannya (scope, periode,
filter sama), mis. `https://agnive.co/nerva/retail/?level=store&id=denpasar&period=7d#sales` dengan
label `Lihat di app NERVA: Penjualan Toko Denpasar`. Error, `nerva_network_scopes`, log audit, dan
byte media tidak punya tautan. Karena Agnee mengirim scope yang sudah dijepit, tautannya juga
mengikuti scope peran chat.

- `whatsappMessage` (laporan) dan `text` (briefing, penjelasan, prakiraan) sudah diakhiri baris
  `<appLabel>: <appUrl>`. Hasil yang hanya berisi `summary` belum; panduan `APP_LINK_GUIDE` di
  `src/nerva-tools.js` meminta model menutup jawaban dengan tepat satu `appUrl` dari hasil alat,
  di baris sendiri, disalin persis, tanpa menulis dua kali dan tanpa tautan lain.
- `limitLinks` (`src/reply-style.js`) membatasi 2 tautan per balasan: tautan app plus tautan PDF
  laporan masih muat; tautan ketiga dibuang beserta kalimat pengantarnya.
- Bahwa URL benar-benar berasal dari hasil alat hanya dijaga panduan, belum dicek di kode.

Basis tautan diatur dengan `NERVA_APP_URL` di **container nerva**, bukan di `.env` Agnee. Opsional;
default `https://agnive.co/nerva/retail/`:

```bash
docker run ... -e NERVA_APP_URL=https://agnive.co/nerva/retail/ ... nerva-mcp
```

### NervAgent: briefing, alert, dan persetujuan lewat WhatsApp

Tiga hal baru di atas jaringan retail per peran. **Semuanya BAWAAN MATI**; tanpa env di bawah, perilaku
Agnee sama persis seperti sebelumnya. Kode: `src/nerva-tools.js` (alat dan konfirmasi),
`src/nerva-proactive.js` (penjadwal dan poller), tabel `nerva_proactive_sent` dan `nerva_audit`
(migrasi `104_nerva_proactive.sql`). Tes: `test/nerva-proactive.test.js`, `test/nerva-proactive-db.test.js`.

> Kontrak REST NERVA (dari sesi NERVA, 12 Nov) ada di tabel `ENDPOINTS` di `src/nerva-tools.js`:
> `GET /api/v1/network/{briefing,alerts/feed,staffing,suggestions,tasks/list,explain,cases/:id/explain,forecast,comparison,weekly-plan}`,
> `POST /suggestions/:id/decision`, `POST /tasks`, `PATCH /tasks/:id`. Respons: `{text, data, attachments?}`;
> error berprefiks `[forbidden|invalid|not_found|conflict]` diteruskan ke AI apa adanya. Alat tulis mengirim
> `level`, `id`, `actor` (nomor chat), `channel=whatsapp`, dan `action_id` unik per konfirmasi (idempoten di NERVA).
> NERVA menolak manajer toko menyetujui saran (`forbidden`); AI menawarkan membuat tugas. NERVA belum di-deploy
> dengan alat ini saat dokumen ini ditulis: cek dulu versi NERVA di produksi sebelum menyalakan `NERVA_AGENT_TOOLS`.

| Variabel | Arti | Bawaan |
| --- | --- | --- |
| `NERVA_AGENT_TOOLS=1` | Chat di `NERVA_CHAT_SCOPES` mendapat alat `nerva_briefing`, `nerva_alerts_feed`, `nerva_staffing_plan`, `nerva_suggestions_list`, `nerva_tasks_list`, `nerva_explain_change`, `nerva_case_explain`, `nerva_stock_forecast`, `nerva_weekly_plan` dan `nerva_network_compare` (tidak untuk manajer toko), dan alat tulis `nerva_suggestion_decide`, `nerva_task_create`, `nerva_task_update` | mati |
| `NERVA_BRIEFING_MORNING_AT=09:30` | Kirim briefing pagi (WIB) ke tiap chat di `NERVA_CHAT_SCOPES` sesuai perannya | kosong = mati |
| `NERVA_BRIEFING_CLOSING_AT=22:15` | Briefing penutupan | kosong = mati |
| `NERVA_ALERTS_ENABLED=1` | Poller `nerva_alerts_feed` per chat terdaftar | mati |
| `NERVA_ALERTS_MIN_SEVERITY` | `advisory`, `warning`, `critical` | `warning` |
| `NERVA_ALERTS_POLL_SECONDS` | Jeda antar putaran (30-3600) | `120` |
| `NERVA_ALERTS_MAX_PER_HOUR` | Maksimal alert per chat per jam (1-60) | `6` |
| `NERVA_ALERTS_QUIET` | Jam senyap WIB `HH:MM-HH:MM`, boleh melewati tengah malam | `22:30-08:00` |
| `NERVA_PROACTIVE_COMPANY` | Slug company pengirim (harus ada di `NERVA_COMPANY_SLUGS`) | slug pertama |

Perilaku:

- **Briefing**: pemeriksa jalan tiap 30 detik. Briefing dikirim sekali per chat per hari (klaim di
  Postgres, tahan restart) bila jamnya sudah lewat dan belum lewat 45 menit. Proses yang menyala siang
  hari tidak mengirim briefing pagi terlambat. Bila NERVA atau WhatsApp gagal, klaim dilepas dan dicoba
  lagi selama jendela itu. Jam senyap tidak berlaku untuk briefing (jamnya Anda yang pilih).
- **Alert**: hanya alert baru. Kunci dedupe `dedupe_key` per chat disimpan di `nerva_proactive_sent`.
  Di bawah ambang severity dibuang; yang parah dikirim dulu; maksimal 5 per putaran dan
  `NERVA_ALERTS_MAX_PER_HOUR` per chat per jam. Yang tertahan jam senyap atau batas laju tidak ditandai
  terkirim, jadi keluar di putaran berikutnya (mundur maksimal 12 jam). Foto kasus (alert dengan `case_id`, diambil dari `cases/:id/explain`) ikut
  lewat media outbox (maksimal 2); sambungan Cloud API tetap hanya teks.
- **Persetujuan**: manajer membalas "setuju S-12", "tolak", atau "buat task ...". AI memanggil alat
  tulis dua langkah. Langkah 1 hanya menyimpan niat dan menghasilkan pertanyaan konfirmasi. Langkah 2
  (`confirmed=true`) hanya jalan bila niat yang sama diminta dalam 10 menit terakhir **dan** pesan
  terakhir manajer berupa persetujuan (`ya`, `setuju`, `oke`, ...). Ini ditegakkan di kode, bukan hanya
  di prompt. Id saran/tugas dicek ke daftar scope peran chat itu sebelum menulis (token NERVA membuka
  semua scope); pembuatan tugas selalu dikunci ke toko/region peran. Alat tulis tidak ada di simulator
  dan pratinjau (tanpa `chatId`).
- **Audit**: tiap percobaan (ditolak, berhasil, gagal) masuk `nerva_audit`: company, nomor, peran,
  aksi, id sasaran, hasil, waktu. Tanpa token dan tanpa isi pesan.
  `SELECT at, chat, role, action, target, outcome FROM nerva_audit ORDER BY at DESC LIMIT 50;`

Contoh Q&A WhatsApp (manajer toko Senayan):

```
Manajer: briefing pagi dong
Agnee:   [teks briefing dari NERVA apa adanya]
Manajer: ada saran apa yang nunggu?
Agnee:   Ada 1 saran: S-12, transfer 6 unit iPhone dari Bekasi DC ke Senayan (data dummy)...
Manajer: setujui S-12
Agnee:   Setujui saran S-12? Balas ya.
Manajer: ya
Agnee:   Saran S-12 sudah disetujui. [hasil dari NERVA]
Manajer: buat task cek kamera pintu
Agnee:   Buat tugas "Cek kamera pintu"? Balas ya.
```

Alert proaktif tiba tanpa diminta, mis. `[alert dari NERVA]`, dan manajer bisa membalas "tolak" atau
"buat task ..." di percakapan yang sama; AI mencari id sarannya lewat `nerva_suggestions_list`.

Mengaktifkan (di `.env` server lalu `docker compose up -d app`; JANGAN saat ada deploy lain berjalan):

```
NERVA_AGENT_TOOLS=1
NERVA_BRIEFING_MORNING_AT=09:30
NERVA_BRIEFING_CLOSING_AT=22:15
NERVA_ALERTS_ENABLED=1
NERVA_ALERTS_MIN_SEVERITY=warning
```

Pengiriman proaktif memakai `NERVA_CHAT_SCOPES` sebagai daftar penerima (nomor + `@c.us`). Mulailah
dengan satu nomor uji. Log: `NervAgent proaktif menyala` saat boot, `nerva proaktif: ... gagal` saat
gagal.

**Rollback**: hapus `NERVA_BRIEFING_*_AT`, `NERVA_ALERTS_ENABLED`, dan `NERVA_AGENT_TOOLS` dari `.env`
lalu `up -d app` (tanpa migrasi balik; tabel baru tidak mengganggu). Mematikan salah satunya cukup
untuk menghentikan jenis itu. Peran per chat di `NERVA_CHAT_SCOPES` tidak berubah.

### Lampiran PDF laporan

Penyebab PDF laporan Senayan tidak sampai (log produksi 11-12 Nov): WhatsApp Web menolak persiapan
media dengan `Data passed to getter must include an id property (it's how we memoize) but got
undefined` (filehash kosong), jadi teks balasan sampai tetapi lampiran dilewati. Perbaikan: PDF kini
dikirim dengan `sendMediaAsDocument` (jalur dokumen eksplisit), dan bila lampiran tetap gagal, owner
menerima pesan pengganti yang menunjuk ke tautan laporan. Sambungan Cloud API tidak berubah (hanya
teks). Perbaikan jalur dokumen ini BELUM terbukti di WhatsApp asli; periksa log
`Media NERVA dilewati` setelah deploy dan minta satu laporan dari nomor uji.

## 19. Security checklist

- [ ] `.env` permission `600` dan tidak masuk Git.
- [ ] Port 4100/4200 hanya bind ke loopback.
- [ ] TLS valid untuk seluruh hostname.
- [ ] OAuth aktif untuk customer-specific MCP.
- [ ] Bearer smoke test tidak dibagikan ke ChatGPT.
- [ ] Send tool selalu memerlukan review penerima dan isi.
- [ ] Tidak ada bulk-send atau scraping tanpa consent.
- [ ] Session WhatsApp dan backup terenkripsi.
- [ ] Dependency audit diperiksa sebelum release.
- [ ] Migrasi ke API WhatsApp resmi sebelum SLA production.
- [ ] Tidak ada nama model, vendor AI, harga, atau nama variabel env di UI,
  pesan error, maupun respons API pelanggan (cek DevTools: Settings AI hanya
  berisi kunci tingkatan).

## 20. Release checklist

```bash
npm run check
npm test
npm run test:mcp
```

Kemudian:

1. perbarui `CHANGELOG.md`;
2. deploy;
3. cek health app dan MCP;
4. cek OAuth metadata;
5. cek status WhatsApp;
6. lakukan read-only smoke test;
7. baru lakukan send test ke nomor uji dengan persetujuan eksplisit.
