#!/usr/bin/env bash
# One-shot setup: install deps, then build assets into $PAPER_HTML
# (default: <the directory you invoke this from>/html — NOT this skill's own dir).
set -euo pipefail
PAPER_HTML="${PAPER_HTML:-$PWD/html}"
export PAPER_HTML
cd "$(dirname "$0")/.."
if command -v bun >/dev/null; then bun install; else npm install; fi
echo "building assets into $PAPER_HTML"
node scripts/build.mjs
