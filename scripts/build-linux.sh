#!/bin/sh
# Internal: runs in the ARM64 build container; see package.sh for mount points.
set -eu
target=aarch64-unknown-linux-gnu
[ "$(uname -m)" = aarch64 ]
printf '%s  /runtime.sqfs\n' 167b8f23b5bfac583587050d64e4c854d79beebf063b196fbcd4c7b371e4c24d | sha256sum -c -
scratch=$(mktemp -d /build/runtime.XXXXXX)
trap 'rm -rf "$scratch"' EXIT
runtime=$scratch/root
unsquashfs -no-progress -no-xattrs -d "$runtime" /runtime.sqfs
# The device has the SONAME, not the development symlink. A link-time-only
# directory keeps the device library off the host build tools' search path.
mkdir -p /build/link
ln -sf "$runtime/lib/libraylib.so.600" /build/link/libraylib.so
ln -sf "$runtime/lib/libEGL.so.1" /build/link/libEGL.so.1
ln -sf "$runtime/lib/libGLESv2.so.2" /build/link/libGLESv2.so.2
export RUSTFLAGS='-Lnative=/build/link -Clink-arg=-Wl,--allow-shlib-undefined'
# Newer EGL/DRM/glibc behind the runtime .so need not be installed on the
# bookworm compiler; pack.py checks the entire closure with the REAL loader.
cargo build --release --locked --target "$target" --features gizlet-os
python3 -I /src/scripts/pack.py "$CARGO_TARGET_DIR/$target/release/qutefg" "$runtime" /output
