#!/bin/bash
# Nasadenie záložného servera na e540, z ktoréhokoľvek stroja: ./nasad.sh. Dá sa spustiť znova.
set -euo pipefail
cd "$(dirname "$0")"
box=${1:-e540}
t=$(ssh "$box" mktemp -d)
rsync -a --exclude node_modules ./ "$box:$t/"
ssh "$box" "set -e; trap 'rm -rf $t' EXIT; sudo bash $t/instaluj.sh $t"
