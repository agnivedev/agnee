# Agnee MVP

Mulai sesi kerja: [CLAUDE.md](./CLAUDE.md) → [HANDOVER.md](./HANDOVER.md) →
[OUTSTANDING.md](./OUTSTANDING.md).

Dokumentasi lengkap tersedia di:

- [PROJECT.md](./PROJECT.md) — tujuan produk, arsitektur, alur data, AI, deployment,
  keamanan, dan roadmap.
- [CHANGELOG.md](./CHANGELOG.md) — histori perubahan per versi.
- [docs/SETUP.md](./docs/SETUP.md) — runbook setup lokal, Radmond, WhatsApp,
  MCP, OAuth, Nginx, testing, dan troubleshooting.
- [docs/knowledge-source.md](./docs/knowledge-source.md) — Knowledge Source (KS):
  paket template percakapan, format, simulasi, dan pembagian tugas dengan Expertz.
- [_arsip/WORK_HISTORY.md](./_arsip/WORK_HISTORY.md) — riwayat proyek sampai
  11 Okt 2026 (arsip; status terkini di HANDOVER.md).
- [knowledge/README.md](./knowledge/README.md) — indeks FAQ, funneling sales, dan
  kebijakan jawaban yang siap dipakai sebagai knowledge chatbot.

One small deployment containing:

- responsive login and WhatsApp inbox UI;
- Fastify backend with signed-cookie login and API-key access;
- PostgreSQL persistence for lead state and Auto Reply Playground history;
- unofficial headless WhatsApp Web adapter;
- remote Streamable HTTP MCP and local stdio MCP;
- demo mode for safe local testing without scanning a real WhatsApp account.

> `whatsapp-web.js` is unofficial and can break when WhatsApp Web changes. Use
> an opt-in test number, never bulk-send, and move production traffic to the
> official WhatsApp Business Platform when the product needs an SLA.

## Local demo

```bash
npm install
cp .env.example .env
# Set POSTGRES_PASSWORD and the other required secrets.
docker compose up --build
```

Open <http://127.0.0.1:4100> and use:

```text
admin@agnee.local
agnee-demo
```

The demo inbox can list, read, and send in-memory messages. No real WhatsApp
message is sent.

## Real WhatsApp pairing

```bash
cp .env.example .env
# Set every required secret shown in .env.example.
npm start
```

Open the UI, sign in, click the connection status in the chat header, and scan
the QR from WhatsApp → Linked Devices. The session is persisted under
`WA_SESSION_PATH`.

## Backend API

Browser requests use the signed `agnee_session` cookie. The MCP gateway calls
the backend with `x-api-key` plus `x-agnee-company` and `x-agnee-user`; that key
works only from inside the network, only on the four MCP routes, and always as
that member with that member's role.

```text
POST /v1/auth/login
POST /v1/auth/logout
GET  /v1/auth/session
GET  /v1/whatsapp/status
GET  /v1/whatsapp/qr
POST /v1/whatsapp/pairing-code   (tautkan lewat nomor HP, tanpa QR; supervisor)
GET  /v1/whatsapp/pairing-code
GET  /v1/events
GET  /v1/admin/ai-settings   (modelChain/defaultModel = kunci tingkatan, bukan id model)
POST /v1/coach/simulate
GET  /v1/chats?limit=20&offset=0&q=&filter=all
GET  /v1/chats/:chatId/messages?limit=30
GET  /v1/chats/:chatId/avatar
GET  /v1/messages/:messageId/media
POST /v1/messages/send
GET  /v1/ks/catalog                         Knowledge Source: paket yang tersedia
GET  /v1/ks/installs                        paket terpasang di company ini
POST /v1/ks/installs                        pasang paket
PUT  /v1/ks/installs/:id/specific           isi Specific Knowledge
POST /v1/train/chat                         asisten Latih AI: mengusulkan perubahan, tidak menyimpan
POST /v1/playbooks/:kind/revise             usulan dokumen playbook baru dari satu perintah (tidak menyimpan)
POST /v1/ks/installs/:id/simulate           jalankan simulasi (latar belakang)
GET  /v1/ks/installs/:id/simulation         kemajuan dan hasil simulasi
POST /v1/ks/installs/:id/activate           aktifkan atau matikan (butuh simulasi lulus)
```

Knowledge Source (paket template percakapan) dijelaskan di
[docs/knowledge-source.md](./docs/knowledge-source.md).

Send a direct message:

```bash
curl -X POST http://127.0.0.1:4100/v1/messages/send \
  -H "content-type: application/json" \
  -H "x-api-key: $API_KEY" -H "x-agnee-company: agnive" -H "x-agnee-user: $USER_ID" \
  -d '{"to":"081234567890","text":"Halo dari Agnee","clientRequestId":"unique-request-id-123"}'
```

Gunakan `clientRequestId` yang sama saat mengulang request yang statusnya tidak
jelas. Backend akan mengembalikan receipt sebelumnya agar pesan tidak terkirim
dua kali.

## MCP

The MCP started with four WhatsApp tools; per 28 Nov 2026 `src/mcp-server.mjs`
registers these (daftar pasti selalu di file itu):

```text
whatsapp_status
list_conversations
read_conversation
send_whatsapp_message
report_summary, agent_performance        (supervisor)
search_catalog, list_locations           (hanya baca)
hub_search_listings, hub_get_listing     (Agnive Hub, publik)
hub_list_threads, hub_read_thread, hub_draft_reply   (staf Agnive; hanya draf)
```

Run the remote Streamable HTTP endpoint:

```bash
MCP_BEARER_TOKEN=dev-mcp-token npm run mcp:http
# endpoint: http://127.0.0.1:4200/mcp
```

Smoke-test it while the app and MCP processes are running:

```bash
MCP_BEARER_TOKEN=dev-mcp-token npm run test:mcp
```

For a local MCP host that launches child processes:

```bash
API_KEY=dev-api-key npm run mcp
```

The remote endpoint supports OAuth 2.1 Authorization Code + PKCE for ChatGPT
and a separate static bearer token for MCP Inspector/smoke tests. Never paste
the smoke-test bearer into ChatGPT; ChatGPT discovers OAuth automatically from
the protected-resource metadata.

### Connect from ChatGPT

1. Open ChatGPT Settings → Security and login → Developer mode.
2. Open ChatGPT Plugins, press `+`, then add `Agnee WhatsApp`.
3. Use `https://mcp.agnee.agnive.co/mcp` as the connection URL.
4. Complete the Agnee admin login when ChatGPT opens the OAuth page.
5. Review the four discovered tools. Sending remains a write action and should
   only be approved after checking the recipient and final message.

## Docker / server

```bash
chmod +x scripts/server.sh
./scripts/server.sh check
./scripts/server.sh init
./scripts/server.sh up
./scripts/server.sh status
```

The Compose stack binds both services to loopback:

- `127.0.0.1:4100` → app and API;
- `127.0.0.1:4200` → MCP endpoint.

Reverse-proxy `app.agnee.agnive.co` to port `4100` and
`mcp.agnee.agnive.co` to port `4200`. Keep both container ports closed to the
public internet; TLS and hostname routing belong at the reverse proxy.

Jalur deploy produksi yang dipakai sekarang adalah push ke `main` di GitHub
(workflow "Test & Deploy to Production"); lihat PROJECT.md bagian Deployment
server. Skrip Radmond di bawah adalah jalur lama (rsync langsung dari folder
lokal, termasuk perubahan yang belum di-commit), jangan dipakai tanpa izin pemilik:

```bash
./scripts/deploy-radmond.sh
MCP_URL=https://mcp.agnee.agnive.co/mcp \
  MCP_BEARER_TOKEN="$(ssh -i ~/.ssh/id_ed25519_agnive_vps_new root@94.237.73.190 "sed -n 's/^MCP_BEARER_TOKEN=//p' /opt/agnee/.env")" \
  npm run test:mcp
```

## Tests

```bash
npm run check
npm test
npm run test:mcp
```

CI menjalankan Postgres asli (service di workflow deploy) dan menerapkan
migrasi sebelum `npm test`. Tanpa `DATABASE_URL` test yang menyentuh Postgres
dilewati, jadi hijau lokal belum berarti semuanya jalan. Untuk menjalankan
semuanya lokal, mis. dengan Homebrew `postgresql@16`:

```bash
LC_ALL=en_US.UTF-8 initdb -D /tmp/pg/data -U t --auth=trust --locale=C
pg_ctl -D /tmp/pg/data -o "-p 55444 -k /tmp/pg -h 127.0.0.1" start
createdb -h 127.0.0.1 -p 55444 -U t agnee_test
export DATABASE_URL=postgres://t@127.0.0.1:55444/agnee_test CREDENTIALS_ENCRYPTION_KEY=x
npm test
```

Pakai direktori pendek (soket Unix dibatasi sekitar 100 karakter). Test yang
sengaja tanpa database harus mematikannya dengan `databaseUrl: null`, bukan
`''`: string kosong berarti "pakai env ambient" (lihat CHANGELOG, insiden
produksi tanpa database).
