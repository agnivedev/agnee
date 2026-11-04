#!/usr/bin/env bash
# Pindahkan owner ESBEJE dari superbjmedia@gmail.com ke esbeje.media@gmail.com.
# Jalankan dari Mac, di folder repo:  bash scripts/esbeje-owner.sh
set -euo pipefail
HOST=root@94.237.73.190
RUN='cd /opt/agnee && docker compose run --rm --no-deps -T -v /opt/agnee/scripts:/app/scripts:ro -v /opt/agnee/src:/app/src:ro app node'
ARGS='--company esbeje --from superbjmedia@gmail.com --to esbeje.media@gmail.com'

scp scripts/transfer-owner.js "$HOST":/opt/agnee/scripts/
echo "== Simulasi =="
ssh "$HOST" "$RUN scripts/transfer-owner.js $ARGS"
read -r -p "Simulasi OK? Ketik 'ya' untuk menerapkan: " jawab
[ "$jawab" = "ya" ] || { echo "Dibatalkan."; exit 0; }
echo "== Terapkan =="
ssh "$HOST" "$RUN scripts/transfer-owner.js $ARGS --apply"
