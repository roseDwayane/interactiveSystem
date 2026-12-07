#!/usr/bin/env bash
# NEXUS launcher: Embodied (particle head) → World (cards) → Assistant (dashboard),
# driven by PersonaPlex full-duplex voice + MediaPipe head/hand tracking.
#
#   ./nexus.sh build                       build the web client (personaplex/client → dist)
#   ./nexus.sh local [-q 8]                run the PersonaPlex model on this Mac (MLX) + speaker id
#   ./nexus.sh remote <URL> [API_KEY]      relay to a remote PersonaPlex server + speaker id
#   ./nexus.sh ui                          serve the built UI only (no voice; for layout work)
#   ./nexus.sh check                       type check, lint, unit tests and speaker service tests
#   ./nexus.sh e2e [test file names]       build the current source and run the browser tests
#
# Options after local or remote are passed through to the python server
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

typecheck() {
  local project result=0
  for project in . e2e/tsconfig.json e2e/harness/tsconfig.json; do
    "$CLIENT/node_modules/.bin/tsc" --noEmit -p "$project" || result=1
  done
  return "$result"
}
lint() {
  ESLINT_USE_FLAT_CONFIG=true "$CLIENT/node_modules/.bin/eslint" --max-warnings 0 \
    src/nexus src/world src/dashboard src/tracking src/speaker src/particles 'src/**/*.test.ts' \
    tests e2e playwright.config.ts vitest.config.ts eslint.config.js eslint-layers.js
}
# -E ignores Python settings from the shell; the rest could make pytest collect tests without
# running them. The exit code is not enough: conftest.py also reports that every test finished.
speaker_tests() {
  local dir result=0
  dir="$(mktemp -d)"
  ( cd "$MLX" && env -u PYTEST_ADDOPTS -u PYTEST_PLUGINS PYTEST_DISABLE_PLUGIN_AUTOLOAD=1 \
      NEXUS_TESTS_FINISHED="$dir/finished" "$PY" -E -B -m pytest -p no:cacheprovider tests -q ) || result=1
  if [ "$result" -eq 0 ] && [ ! -s "$dir/finished" ]; then
    echo "pytest stopped before every test had finished"; result=1
  fi
  rm -f "$dir/finished"; rmdir "$dir"
  return "$result"
}

# Runs all four checks even when one fails. Nothing is installed here. The last line is
# "check: 4/4 passed" only if all of them ran and passed.
check() {
  [ $# -eq 0 ] || { echo "check takes no arguments"; exit 1; }
  cd "$CLIENT"
  command -v node >/dev/null || missing node "install Node.js"
  local bin="$CLIENT/node_modules/.bin" passed=0 summary="" before after pytest="pytest"
  item() {  # item <name> <missing tool, or nothing> <command...>
    local name="$1" absent="$2" result; shift 2
    printf '\n== %s\n' "$name"
    if [ -n "$absent" ]; then result="NOT RUN (missing $absent)"
    elif "$@"; then result="passed"; passed=$((passed + 1))
    else result="FAILED"; fi
    summary="$summary$name: $result"$'\n'
  }
  absent() { [ -x "$bin/$1" ] || echo "$1"; }
  if [ -x "$PY" ] && "$PY" -E -B -c 'import importlib.util, sys; sys.exit(importlib.util.find_spec("pytest") is None)'; then pytest=""; fi

  before="$(profile_stamp)"
  item "type check" "$(absent tsc)" typecheck
  item "lint" "$(absent eslint)" lint
  item "vitest" "$(absent vitest)" "$bin/vitest" run
  item "pytest" "$pytest" speaker_tests
  after="$(profile_stamp)"

  printf '\n%s' "$summary"
  if [ "$before" != "$after" ]; then
    echo "check: FAILED, because speakers.json changed ($before → $after); $passed of 4 checks passed"
    return 1
  fi
  echo "check: $passed/4 passed"
  [ "$passed" -eq 4 ]
}

# Always builds from the current source into its own folder, so client/dist is never touched
# and an old build is never tested. Nothing is installed here. Arguments may only pick test
# files: Playwright options could write elsewhere, empty a folder or run no tests at all.
e2e() {
  local arg
  for arg in "$@"; do
    case "$arg" in
      ""|-*|*[!A-Za-z0-9_./]*) echo "e2e: not a test file name: '$arg' (no options are accepted)"; exit 1 ;;
    esac
  done
  cd "$CLIENT"
  local bin="$CLIENT/node_modules/.bin" cache="$CLIENT/node_modules/.cache/nexus-e2e"
  command -v node >/dev/null || missing node "install Node.js"
  command -v python3 >/dev/null || missing python3 "it serves the built pages"
  [ -x "$bin/vite" ] || missing vite "run npm ci in personaplex/client"
  [ -x "$bin/playwright" ] || missing Playwright "run npm ci in personaplex/client"
  node --input-type=module -e 'import { existsSync } from "node:fs"; import { chromium } from "@playwright/test"; process.exit(existsSync(chromium.executablePath()) ? 0 : 1)' \
    || missing Chromium "run ./node_modules/.bin/playwright install chromium in personaplex/client"

  local before after dir status=0
  before="$(profile_stamp)"
  NODE_ENV=production "$bin/vite" build --config e2e/vite.config.ts --outDir "$cache/app" --emptyOutDir --logLevel warn \
    && NODE_ENV=production "$bin/vite" build --config e2e/harness/vite.config.ts --outDir "$cache/harness" --emptyOutDir --logLevel warn \
    && NODE_ENV=production "$bin/vite" build --config e2e/harness/system/vite.config.ts --outDir "$cache/harness-system" --emptyOutDir --logLevel warn \
    || { echo "e2e: FAILED (the build failed)"; return 1; }
  # Real results that git ignores may lie in public/; the tests serve invented ones themselves.
  rm -f "$cache/app/data/hyperscan_details.json" "$cache/app/data/hyperscan_real.json" "$cache/app/data/hyperscan_real.bin"
  # The variables would start Playwright's watch mode or use a browser on another machine.
  dir="$(mktemp -d)"
  env -u PWTEST_WATCH -u PW_TEST_CONNECT_WS_ENDPOINT NEXUS_TESTS_FINISHED="$dir/finished" \
    "$bin/playwright" test "$@" || status=$?
  if [ "$status" -eq 0 ] && [ ! -s "$dir/finished" ]; then
    echo "Playwright stopped before every test had finished"; status=1
  fi
  rm -f "$dir/finished"; rmdir "$dir"
  after="$(profile_stamp)"
  if [ "$before" != "$after" ]; then
    echo "speakers.json changed during the tests ($before → $after)"; status=1
  fi
  if [ "$status" -ne 0 ]; then echo "e2e: FAILED"
  elif [ $# -gt 0 ]; then
    echo "e2e: only part of the tests ran ($*), so this is not a full pass"; status=2
  else echo "e2e: passed"; fi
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
  check) check "$@" ;;
  e2e) e2e "$@" ;;
  help|-h|--help)
    sed -n '2,13p' "$0"
    ;;
  *)
    echo "unknown command: $cmd"; sed -n '2,13p' "$0"; exit 1
    ;;
esac
