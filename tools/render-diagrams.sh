#!/usr/bin/env bash
set -euo pipefail
for diagram in docs/diagrams/*.dot; do
    dot -Tsvg "$diagram" > "${diagram%.dot}.svg"
done
