#!/usr/bin/env bash
# ESBEJE: tambah spv1 (Venny) + spv2 (Fera) sebagai supervisor, ganti nama cs1/cs2.
# Jalankan dari Mac, di folder repo:  bash scripts/esbeje-spv.sh
# Password dicetak sekali ke terminal ini.
set -euo pipefail

HOST=root@94.237.73.190
RUN='cd /opt/agnee && docker compose run --rm --no-deps -T -v /opt/agnee/scripts:/app/scripts:ro -v /opt/agnee/src:/app/src:ro app node'

echo "== Salin skrip ke server =="
scp scripts/add-team-member.js "$HOST":/opt/agnee/scripts/

echo; echo "== 1. Supervisor spv1 (Venny) dan spv2 (Fera) =="
ssh "$HOST" "$RUN scripts/add-team-member.js --company esbeje --email spv1@esbeje.com --name Venny --role supervisor"
ssh "$HOST" "$RUN scripts/add-team-member.js --company esbeje --email spv2@esbeje.com --name Fera --role supervisor"

echo; echo "== 2. Ganti nama tampilan cs1 dan cs2 =="
scp scripts/rename-user.js "$HOST":/opt/agnee/scripts/
ssh "$HOST" "$RUN scripts/rename-user.js cs1@esbeje.com cs1 cs2@esbeje.com cs2"
