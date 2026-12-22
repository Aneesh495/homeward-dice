#!/usr/bin/env bash
set -euo pipefail
expected="$(cat .node-version)"
actual="$(node -p 'process.versions.node')"
if [[ "$expected" != "$actual" ]]; then
    printf 'Acceptance requires Node %s (found %s).\n' "$expected" "$actual" >&2
    exit 1
fi
npm ci
