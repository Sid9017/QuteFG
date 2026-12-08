#!/bin/sh
# Build on an ARM64 Linux userspace, even on a Mac. No host toolchain changes.
set -eu
root=$(CDPATH='' cd -- "$(dirname "$0")/.." && pwd)
work=${QUTEFG_BUILD_DIR:-"$root/target/gizlet"}
out=${QUTEFG_DIST_DIR:-"$root/dist"}
cargo_home=${QUTEFG_CARGO_HOME:-"$work/cargo"}
image=qutefg-local-builder:1.91
mkdir -p "$work" "$out" "$cargo_home"
work=$(cd "$work" && pwd); out=$(cd "$out" && pwd); cargo_home=$(cd "$cargo_home" && pwd)
if [ -n "${GIZLET_RUNTIME_SQFS:-}" ]; then
    sqfs=$(cd "$(dirname "$GIZLET_RUNTIME_SQFS")" && pwd)/$(basename "$GIZLET_RUNTIME_SQFS")
else
    # Keep a partially downloaded image out of later builds. The container verifies
    # the digest even when an existing image path was supplied.
    dl=$(mktemp -d "$work/download.XXXXXX")
    sqfs=$dl/runtime.sqfs
    curl -fL --retry 2 "${GIZLET_ASSET_ORIGIN:-https://gizlet.io}/assets/releases/v0.5.7/runtime/gizlet-runtime-1.sqfs" -o "$sqfs"
fi
[ -f "$sqfs" ] || { printf 'Missing runtime image: %s\n' "$sqfs" >&2; exit 1; }
docker build --platform linux/arm64 --build-arg "DEBIAN_MIRROR=${DEBIAN_MIRROR:-https://deb.debian.org}" -t "$image" - < "$root/scripts/gizlet.Dockerfile"
# The build may fetch locked source crates; the game never uses the network.
# A prepared source cache allows build AND execution with no network interface.
set --
[ "${CARGO_NET_OFFLINE:-false}" != true ] || set -- --network none
docker run --rm --platform linux/arm64 "$@" \
    --user "$(id -u):$(id -g)" \
    -v "$root:/src:ro" -v "$work:/build" -v "$out:/output" \
    -v "$cargo_home:/cargo" -v "$sqfs:/runtime.sqfs:ro" \
    -e CARGO_HOME=/cargo -e CARGO_TARGET_DIR=/build/target -e HOME=/build \
    -e "CARGO_NET_OFFLINE=${CARGO_NET_OFFLINE:-false}" \
    -w /src "$image" sh /src/scripts/build-linux.sh
