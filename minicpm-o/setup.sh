#!/usr/bin/env bash
# Fetch the upstream repos this demo depends on (they are not vendored in git),
# pinned to the commits this setup was tested with, and re-apply local patches.
# Models are downloaded by oneclick.sh on first `bash start.sh`.
set -euo pipefail
cd "$(dirname "$0")"

clone_at() {  # <url> <dir> <commit>
  if [ ! -d "$2/.git" ]; then git clone "$1" "$2"; fi
  git -C "$2" fetch --quiet origin "$3" || true
  git -C "$2" checkout --quiet "$3"
}

clone_at https://github.com/OpenSQZ/MiniCPM-V-CookBook.git MiniCPM-V-CookBook 73b3ef502209d058cc65f785d96eed23db6c8d74
clone_at https://github.com/tc-mb/llama.cpp-omni.git       llama.cpp-omni      d30f00feadb7ebce95bacd55b0d104e3ef501481

# Restore the llama-server / llama-server-impl CMake targets.
if git -C llama.cpp-omni apply --check ../patches/llama.cpp-omni-server-target.patch 2>/dev/null; then
  git -C llama.cpp-omni apply ../patches/llama.cpp-omni-server-target.patch
  echo "patched llama.cpp-omni/tools/server/CMakeLists.txt"
else
  echo "llama.cpp-omni patch already applied (or not applicable) — skipping"
fi
echo "done. next: bash start.sh"
