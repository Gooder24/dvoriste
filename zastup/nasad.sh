#!/bin/bash
# Nasadenie záložného servera na e540, z ktoréhokoľvek stroja: ./nasad.sh. Dá sa spustiť znova.
set -euo pipefail
cd "$(dirname "$0")"
box=${1:-thinkpad-e540@e540}
t=$(ssh "$box" mktemp -d)
rsync -a --exclude node_modules ./ "$box:$t/"
ssh "$box" "sudo bash $t/instaluj.sh $t; rm -rf $t"
