#!/usr/bin/env bash
# NEXUS launcher: Embodied (particle head) → World (cards) → Assistant (dashboard),
# driven by PersonaPlex full-duplex voice + MediaPipe head/hand tracking.
#
#   ./nexus.sh build                       build the web client (personaplex/client → dist)
#   ./nexus.sh local [-q 8]                run the PersonaPlex model on this Mac (MLX) + speaker id
#   ./nexus.sh remote <URL> [API_KEY]      relay to a remote PersonaPlex server + speaker id
#   ./nexus.sh ui                          serve the built UI only (no voice; for layout work)
#   ./nexus.sh e2e [playwright args]       build the current source and run the browser tests
#
# Options after the mode are passed through to the python server
# (e.g. --no-speaker-id, --speaker-threshold 0.4, --port 8998).
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CLIENT="$HERE/personaplex/client"
MLX="$HERE/personaplex/personaplex_mlx"
PY="$HERE/personaplex/.venv-mlx/bin/python"
PORT="${PORT:-8998}"

need_dist() {
  if [ ! -f "$CLIENT/dist/index.html" ]; then
    echo "client not built yet, building…"; build
  fi
}
build() {
  cd "$CLIENT"
  [ -d node_modules ] || npm install
  npm run build
}

# Size and modification time only: the checks must never read the real voice profiles.
profile_stamp() {
  node -e 'try { const s = require("fs").statSync(process.argv[1]); console.log(s.size, s.mtimeMs) } catch { console.log("absent") }' "$MLX/speakers.json"
}
missing() { echo "missing $1 — $2"; exit 1; }

# Always builds from the current source into its own folder, so client/dist is never touched
# and an old build is never tested. Nothing is installed here.
e2e() {
  cd "$CLIENT"
  local bin="$CLIENT/node_modules/.bin" cache="$CLIENT/node_modules/.cache/nexus-e2e"
  command -v node >/dev/null || missing node "install Node.js"
  command -v python3 >/dev/null || missing python3 "it serves the built pages"
  [ -x "$bin/vite" ] || missing vite "run npm ci in personaplex/client"
  [ -x "$bin/playwright" ] || missing Playwright "run npm ci in personaplex/client"
  node --input-type=module -e 'import { existsSync } from "node:fs"; import { chromium } from "@playwright/test"; process.exit(existsSync(chromium.executablePath()) ? 0 : 1)' \
    || missing Chromium "run ./node_modules/.bin/playwright install chromium in personaplex/client"

  local before after status=0
  before="$(profile_stamp)"
  VITE_QUEUE_API_PATH=/api "$bin/vite" build --outDir "$cache/app" --emptyOutDir --logLevel warn
  "$bin/playwright" test "$@" || status=$?
  after="$(profile_stamp)"
  if [ "$before" != "$after" ]; then
    echo "speakers.json changed during the tests ($before → $after)"; status=1
  fi
  if [ "$status" -eq 0 ]; then echo "e2e: passed"; else echo "e2e: FAILED"; fi
  return "$status"
}

cmd="${1:-help}"; shift || true
case "$cmd" in
  build) build ;;
  local)
    need_dist
    [ -x "$PY" ] || { echo "missing $PY — create the MLX venv first (see HOW_TO_RUN.md)"; exit 1; }
    q=8; if [ "${1:-}" = "-q" ]; then q="$2"; shift 2; fi
    echo "NEXUS local · model q$q · open http://localhost:$PORT"
    cd "$MLX" && exec "$PY" server.py -q "$q" --port "$PORT" "$@"
    ;;
  remote)
    need_dist
    [ -x "$PY" ] || { echo "missing $PY — create the MLX venv first (see HOW_TO_RUN.md)"; exit 1; }
    url="${1:?usage: ./nexus.sh remote <URL> [API_KEY]}"; shift
    key="${1:-${PERSONAPLEX_API_KEY:-}}"; [ $# -gt 0 ] && shift
    echo "NEXUS remote · $url · open http://localhost:$PORT"
    cd "$MLX" && exec "$PY" remote_proxy.py --remote "$url" ${key:+--api-key "$key"} --port "$PORT" "$@"
    ;;
  ui)
    need_dist
    echo "NEXUS ui only · http://localhost:$PORT (voice disabled: no /api/chat)"
    cd "$CLIENT/dist" && exec python3 -m http.server "$PORT" --bind localhost
    ;;
  e2e) e2e "$@" ;;
  *)
    sed -n '2,12p' "$0"
    ;;
esac
