#!/usr/bin/env bash
set -euo pipefail
destination="$(cd "$1" && pwd)"
asset="$(npm pack --pack-destination "$destination" --ignore-scripts --json | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8"))[0].filename')"
printf '%s\n' "$destination/$asset"
