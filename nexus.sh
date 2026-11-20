#!/usr/bin/env bash
# NEXUS launcher: Embodied (particle head) → World (cards) → Assistant (dashboard),
# driven by PersonaPlex full-duplex voice + MediaPipe head/hand tracking.
#
#   ./nexus.sh build                       build the web client (personaplex/client → dist)
#   ./nexus.sh local [-q 8]                run the PersonaPlex model on this Mac (MLX) + speaker id
#   ./nexus.sh remote <URL> [API_KEY]      relay to a remote PersonaPlex server + speaker id
#   ./nexus.sh ui                          serve the built UI only (no voice; for layout work)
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
  *)
    sed -n '2,12p' "$0"
    ;;
esac
