# syntax=docker/dockerfile:1
FROM ubuntu:24.04

ARG TARGETARCH
ARG WASI_SDK_VERSION=35
RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,target=/var/lib/apt/lists,sharing=locked \
    rm -f /etc/apt/apt.conf.d/docker-clean \
 && apt-get update \
 && apt-get install -y --no-install-recommends \
    build-essential ca-certificates curl git tcl unzip zip

RUN set -eu; \
    case "$TARGETARCH" in \
      amd64) arch=x86_64; sha=92848e3c1e3ba924d88489232ab916af7e7ff143ae9dd5f0e437ee0ba4e88d72 ;; \
      arm64) arch=arm64; sha=9f80f1cf1a9fcbcd205a9ac1f0a73b3e979b1f21a91838969429a4fd6401c76d ;; \
      *) echo "Unsupported WASI SDK architecture: $TARGETARCH" >&2; exit 1 ;; \
    esac; \
    curl --fail --silent --show-error --location \
      "https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-${WASI_SDK_VERSION}/wasi-sdk-${WASI_SDK_VERSION}.0-${arch}-linux.tar.gz" \
      -o /tmp/wasi-sdk.tar.gz; \
    echo "$sha  /tmp/wasi-sdk.tar.gz" | sha256sum --check; \
    mkdir -p /opt/wasi-sdk; \
    tar -xzf /tmp/wasi-sdk.tar.gz --strip-components=1 -C /opt/wasi-sdk; \
    rm /tmp/wasi-sdk.tar.gz

COPY --chmod=755 scripts/build-sqlite3-wasm.sh /usr/local/bin/build-sqlite3-wasm.sh

ENTRYPOINT ["/usr/local/bin/build-sqlite3-wasm.sh"]
CMD ["build"]
