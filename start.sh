#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"

PORT="${1:-${PORT:-5173}}"

if [ ! -d node_modules ]; then
  echo "[grindworks] Installing dependencies..."
  npm install
fi

echo "[grindworks] Starting Vite dev server on http://localhost:${PORT}/ (0.0.0.0:${PORT})..."
exec npx vite --host 0.0.0.0 --port "$PORT" --strictPort
