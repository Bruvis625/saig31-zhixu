#!/bin/sh
set -eu
cd "$(dirname "$0")"
: "${DOMAIN:?Set DOMAIN to the dedicated DNS hostname}"
case "$DOMAIN" in *[!A-Za-z0-9.-]*|.*|*..*|*.) echo "Invalid DOMAIN" >&2; exit 2;; esac
docker compose config -q
docker compose up -d --build --wait
curl --retry 8 --retry-all-errors --retry-delay 5 -fsS "https://$DOMAIN/api/health"
printf '\nhttps://%s/\n' "$DOMAIN"
