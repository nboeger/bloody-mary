#!/usr/bin/env bash
# Build the Blood UI to WebAssembly and stage the browser host files.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cd "$here"
if ! command -v wasm-ld >/dev/null 2>&1; then
  echo "wasm-ld not found: install LLVM/lld (see Blood docs/targets.md)" >&2
  exit 1
fi
"${BLOOD:-blood}" build blood_ui --emit cdylib --target wasm32-unknown-unknown -o blood-ui/dist/ui.wasm
cp blood-ui/web/index.html blood-ui/web/host.js blood-ui/dist/
cp ../../mary.client/js/fetch_bridge.js blood-ui/dist/
echo "staged blood-ui/dist"
