#!/usr/bin/env bash
set -euo pipefail

SQLITE_REPO="${SQLITE_REPO:-https://github.com/sqlite/sqlite.git}"
SQLITE_REF="${SQLITE_REF:-b9aa7cd007d1f14f3fd398f0ca4ac33522e27caa}"
SRC_DIR=/build/sqlite-src
HOST_UID="${HOST_UID:-}"
HOST_GID="${HOST_GID:-}"
EXTRACT_DIR=""

log() { printf '\033[1;34m[build]\033[0m %s\n' "$*"; }

if [ "${1:-}" = "shell" ]; then
  exec /bin/bash
fi
if [ "${1:-}" != "build" ]; then
  echo "Usage: <image> build (or 'shell' for debugging)"
  exit 2
fi

mkdir -p /src/bin
cleanup() {
  local status=$?
  trap - EXIT
  if [ -n "$EXTRACT_DIR" ]; then rm -rf "$EXTRACT_DIR"; fi
  if [ -n "$HOST_UID" ] && [ -n "$HOST_GID" ]; then
    log "Fixing ownership for /src/bin to $HOST_UID:$HOST_GID"
    chown -R "$HOST_UID:$HOST_GID" /src/bin || status=1
  fi
  exit "$status"
}
trap cleanup EXIT

if ! mountpoint -q /src/bin; then
  log "WARNING: /src/bin is not a volume mount. Output will be lost when the container exits."
fi
log "Building $SQLITE_REPO at $SQLITE_REF"

git init "$SRC_DIR"
cd "$SRC_DIR"
git fetch --depth 1 "$SQLITE_REPO" "$SQLITE_REF"
git checkout --detach FETCH_HEAD

log "Configuring SQLite with WASI SDK Clang"
./configure --with-wasm-clang=/opt/wasi-sdk/bin/clang
make sqlite3.c

log "Building the Clang npm bundle"
make -C ext/wasm -j4 npm

# Extract to staging and verify before replacing the mounted output.
log "Extracting npm-bundle.zip"
EXTRACT_DIR="$(mktemp -d /tmp/sqlite-wasm-bundle.XXXXXX)"
unzip -q ext/wasm/npm-bundle.zip -d "$EXTRACT_DIR"
test -s "$EXTRACT_DIR/jswasm/sqlite3.wasm"

log "Publishing verified artifacts to /src/bin"
find /src/bin -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +
cp -a "$EXTRACT_DIR/jswasm/." /src/bin/
log "Build complete. Extracted contents are in /src/bin"
ls -la /src/bin
