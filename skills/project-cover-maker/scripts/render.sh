#!/usr/bin/env bash
set -eu
ROOT="$(cd "$(dirname "$0")" && pwd)"
exec node "$ROOT/render.mjs" "${1:-cover.json}"
