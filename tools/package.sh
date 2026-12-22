#!/usr/bin/env bash
set -euo pipefail
destination="$(cd "$1" && pwd)"
asset="$(npm pack --pack-destination "$destination" --ignore-scripts --json | node -e 'process.stdin.on("data", chunk => chunks.push(chunk)); const chunks = []; process.stdin.on("end", () => console.log(JSON.parse(Buffer.concat(chunks))[0].filename))')"
printf '%s\n' "$destination/$asset"
