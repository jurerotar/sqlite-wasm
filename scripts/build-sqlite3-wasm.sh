#!/usr/bin/env bash
set -euo pipefail

SQLITE_REPO="${SQLITE_REPO:-https://github.com/sqlite/sqlite.git}"
SQLITE_REF="${SQLITE_REF:-dbda4be29b29cdf6c09394b386232424a142b157}"
SRC_DIR="${WORKDIR:-/build/sqlite-src}"
HOST_UID="${HOST_UID:-}"
HOST_GID="${HOST_GID:-}"
WASM_CLANG="${WASM_CLANG:-/opt/wasi-sdk/bin/clang}"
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

# Fail on fetch errors rather than falling back to a stale checkout.
mkdir -p "$SRC_DIR"
if [ ! -d "$SRC_DIR/.git" ]; then
  git -C "$SRC_DIR" init
fi
if git -C "$SRC_DIR" remote get-url origin >/dev/null 2>&1; then
  git -C "$SRC_DIR" remote set-url origin "$SQLITE_REPO"
else
  git -C "$SRC_DIR" remote add origin "$SQLITE_REPO"
fi
git -C "$SRC_DIR" fetch --depth 1 origin "$SQLITE_REF"
git -C "$SRC_DIR" checkout --detach FETCH_HEAD

cd "$SRC_DIR"
log "Configuring SQLite with $WASM_CLANG"
./configure --with-wasm-clang="$WASM_CLANG"
make sqlite3.c

log "Building the Clang npm bundle"
make -C ext/wasm -j4 npm toolchain=clang

# Extract to staging and verify before replacing the mounted output.
log "Extracting npm-bundle.zip"
EXTRACT_DIR="$(mktemp -d /tmp/sqlite-wasm-bundle.XXXXXX)"
unzip -q ext/wasm/npm-bundle.zip -d "$EXTRACT_DIR"

# Keep the bundle byte-for-byte identical to SQLite's npm archive.
test -s "$EXTRACT_DIR/jswasm/sqlite3.wasm"

log "Publishing verified artifacts to /src/bin"
find /src/bin -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +
cp -a "$EXTRACT_DIR/jswasm/." /src/bin/
log "Build complete. Extracted contents are in /src/bin"
ls -la /src/bin
