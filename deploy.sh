#!/bin/sh
# Nasadenie na hp: build klienta, rsync kódu a reštart služby dvoriste-web (dáta v ~/dvoriste/data ostávajú).
set -eu
cd "$(dirname "$0")"
bun run build
rsync -a --delete --exclude node_modules --exclude data --exclude .git --exclude "zber/*.test.ts" --exclude overenie --exclude zastup ./ hp:dvoriste/
ssh hp 'systemctl --user restart dvoriste-web && sleep 2 && systemctl --user is-active dvoriste-web && curl -sf -o /dev/null http://127.0.0.1:8096/'
echo "nasadené: https://dvoriste.xyz"
