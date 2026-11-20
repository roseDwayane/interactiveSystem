#!/usr/bin/env bash
# MiniCPM-o 4.5 WebRTC demo on Apple Silicon (M4 Pro 48GB).
# Usage:  bash start.sh [start|stop|restart|status|logs]
# Notes:
#  - oneclick.sh treats empty env vars as "unset", so mirrors must be set to a
#    real value to override; hf-mirror was measured fastest from this machine anyway.
#  - llama.cpp-omni master no longer builds `llama-server`; build/bin/llama-server
#    is a symlink to llama-omni-server (same /v1/stream API, minus /v1/stream/break
#    which the Python wrapper tolerates).
#  - Ports can drift on restart (AUTO_PORT picks the next free one); the real
#    ports are printed in .logs/start.log. Frontend is always https://localhost:8088.
#  - Frontend only (after backend/livekit ports are known):
#      cd WebRTC_Demo/o45-frontend && node serve-prod.mjs --port 8088 --backend <BACKEND_PORT> --livekit <LIVEKIT_PORT>
#  - pnpm 11 blocks dependency build scripts; o45-frontend/pnpm-workspace.yaml allows them.
cd "$(dirname "$0")"
export PYTHON_CMD="$PWD/.venv/bin/python"
export CPP_MODE="${CPP_MODE:-duplex}"      # duplex | simplex
export VISION_BACKEND="${VISION_BACKEND:-metal}"
export TOKEN2WAV_DEVICE="${TOKEN2WAV_DEVICE:-gpu:0}"
export LLM_QUANT="${LLM_QUANT:-Q4_K_M}"
export FRONTEND_MODE=prod
export AUTO_PORT=0                          # keep 7880/8021/8088/9060 stable
export CTX_SIZE="${CTX_SIZE:-16384}"        # 8192 fills in ~2 min with camera on
export LLAMA_EXTRA_ARGS="${LLAMA_EXTRA_ARGS:--fa on}"   # extra llama-server flags
export GITHUB_PROXY="https://github.com"   # effectively "no proxy"
export HF_ENDPOINT="https://hf-mirror.com"
export NODE_MIRROR="https://nodejs.org/dist"
export NPM_REGISTRY="https://registry.npmjs.org"
exec bash oneclick.sh "${1:-start}"
