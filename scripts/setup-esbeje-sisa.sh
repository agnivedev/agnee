#!/usr/bin/env bash
# Menyelesaikan sisa setup ESBEJE: Venny (cs1) + 3 akun superhuman.
# Jalankan dari Mac, di folder repo:  bash scripts/setup-esbeje-sisa.sh
# Password dicetak sekali ke terminal ini. Catat, lalu minta pemiliknya menggantinya.
set -euo pipefail

HOST=root@94.237.73.190
RUN='cd /opt/agnee && docker compose run --rm --no-deps -T -v /opt/agnee/scripts:/app/scripts:ro -v /opt/agnee/src:/app/src:ro app node'

echo "== Salin skrip terbaru ke server =="
scp scripts/create-company-user.js scripts/add-team-member.js scripts/grant-platform-admin.js "$HOST":/opt/agnee/scripts/

echo; echo "== 1. Venny (cs1) masuk ke ESBEJE =="
ssh "$HOST" "$RUN scripts/add-team-member.js --company esbeje --email cs1@esbeje.com --name Venny --role agent"

echo; echo "== 2. Akun superhuman (paket personal, 1 kursi masing-masing) =="
ssh "$HOST" "$RUN scripts/create-company-user.js --company 'Agnive Hanny' --plan personal --owner hnnystwn@gmail.com --owner-name Hanny"
ssh "$HOST" "$RUN scripts/create-company-user.js --company 'Agnive Fera' --plan personal --owner ferasogmedia@gmail.com --owner-name Fera"
ssh "$HOST" "$RUN scripts/create-company-user.js --company 'Agnive ESBEJE Media' --plan personal --owner esbeje.media@gmail.com --owner-name 'ESBEJE Media'"

echo; echo "== 3. Beri peran superhuman =="
for e in hnnystwn@gmail.com ferasogmedia@gmail.com esbeje.media@gmail.com; do
  ssh "$HOST" "$RUN scripts/grant-platform-admin.js --grant $e"
done

echo; echo "== 4. Daftar superhuman sekarang =="
ssh "$HOST" "$RUN scripts/grant-platform-admin.js --list"
