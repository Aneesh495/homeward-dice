#!/usr/bin/env bash
set -euo pipefail
asset="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/homeward-install.XXXXXXXX")"
server_pid=''
cleanup() {
    if [[ -n "$server_pid" ]]; then
        kill "$server_pid" 2>/dev/null || true
        wait "$server_pid" 2>/dev/null || true
    fi
    rm -rf "$scratch"
}
trap cleanup EXIT
cd "$scratch"
npm install --offline --ignore-scripts --no-audit --no-fund --omit=dev --cache "$scratch/cache" --prefix "$scratch/install" "$asset"
entry="$scratch/install/node_modules/.bin/homeward-dice"
src="$scratch/install/node_modules/homeward-dice"
"$entry" demo > demo.json
node -e 'const e=require("./demo.json"); if (e.exact.equity[0].numerator !== "5" || e.exact.equity[0].denominator !== "9" || e.comparison.face !== 4 || e.result.pawns[0][2] !== 56) process.exit(1)'
for seats in 2 3 4; do
    "$entry" replay "$src/fixtures/$seats-seat.json" > replay.json
    node -e 'const e=require("./replay.json"); if(e.mode !== "revealed" || e.result.winner === null) process.exit(1)'
done
printf '{}\n' > bad.json
if "$entry" replay bad.json 2> bad-replay.log; then
    printf 'Malformed replay was accepted.\n' >&2
    exit 1
fi
node -e 'if (!require("fs").readFileSync("bad-replay.log", "utf8").startsWith("invalid_bundle:")) process.exit(1)'
"$entry" serve --port 0 --data "$scratch/rooms" > server.log 2>&1 &
server_pid=$!
for ((i=0; i<50; i++)); do
    if [[ -s server.log ]]; then break; fi
    sleep .1
done
address="$(awk '/^Homeward Dice http/ { print $3 }' server.log)"
test -n "$address"
curl --fail --silent "$address/" > index.html
node -e 'if (!require("fs").readFileSync("index.html", "utf8").includes("<title>Homeward Dice</title>")) process.exit(1)'
curl --fail --silent "$address/core/engine.mjs" > engine.mjs
node --check engine.mjs
printf 'Offline install, demo, three replays, malformed replay and loopback server passed on %s.\n' "$(uname -sm)"
