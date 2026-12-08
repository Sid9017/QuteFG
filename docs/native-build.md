# Native build and local install

**Target:** Gizlet OS Runtime 1 on an ARM64 R36S, `aarch64-unknown-linux-gnu`, `lite`. The game is offline: the player and local CPU use the same fixed 60 Hz combat simulation. No account, network connection, browser, sensor, or separate asset download is needed to play.

## Play the existing package

Copy `dist/io.github.sid9017.qutefg-0.1.0-aarch64-unknown-linux-gnu-lite.gzl` to the handheld. In its shell, run `gizlet install /path/to/io.github.sid9017.qutefg-0.1.0-aarch64-unknown-linux-gnu-lite.gzl`, then launch **QuteFG** from Games. Select returns to the launcher. This is a local sideload, not a Store release.

## Build the handheld package

From the repository root, run:

```sh
./scripts/package.sh
```

Needs Docker with a `linux/arm64` runner and `curl` on the host. The script uses ARM64 Debian Bookworm/Rust 1.91 in a disposable container (native Linux code generation, not a macOS binary renamed for the device). The container installs build tools, not software in the host OS. The first build downloads locked Cargo dependencies, the toolchain image and [Gizlet OS v0.5.7](https://github.com/gizlet/os/releases/tag/v0.5.7)'s Runtime 1 SquashFS. It verifies the runtime SHA-256 `167b8f23b5bfac583587050d64e4c854d79beebf063b196fbcd4c7b371e4c24d`, as recorded in the official release manifest. Only the build needs those downloads. With the image and source cache prepared, `CARGO_NET_OFFLINE=true` runs the compile, archive verification and target executable with Docker networking disabled.

Optional variables:

- `GIZLET_RUNTIME_SQFS`: existing copy of the exact image, to skip downloading it again. `GIZLET_ASSET_ORIGIN=https://gizlet.cc` selects Gizlet's official regional mirror when downloading instead.
- `QUTEFG_BUILD_DIR`: scratch/toolchain cache directory (default `target/gizlet`). `QUTEFG_CARGO_HOME` can select a separate Cargo source cache; `QUTEFG_DIST_DIR` can redirect the final package (default `dist`).
- `DEBIAN_MIRROR`: Debian mirror origin for the builder's apt packages, e.g. `https://mirrors.ustc.edu.cn`.

The `.gzl` is a ZIP with `manifest.json`, `bin/qutefg` (0755), an original square icon, third-party notices, and root `CHECKSUMS` covering every other entry. Game meshes and collision data are compiled into the executable. `gizlet.toml` supplies the package identity/entry/version. No character-IP or project-wide license is asserted. The device build enables `gizlet-os` (`raylib-sys/nobuild`, `gizlet-device-input/evdev`). It links against **the release's actual `libraylib.so.600`**, not a desktop raylib or a substitute shared object. Libraries are not copied into the package: the launcher uses the runtime's own aarch64 loader, raylib DRM/GLES3, Mesa, EGL, GBM, libdrm and glibc. See the [runtime contract](https://github.com/gizlet/os/blob/v0.5.7/runtime/README.md), [schema](https://github.com/gizlet/gizlet/blob/main/docs/gizlet-toml.md) and [Overeaten example](https://github.com/gizlet/overeaten).

The packer reopens the archive, verifies its hashes/mode, checks the extracted executable's ELF architecture, SONAME dependency and absence of baked-in runtime paths, lists dependencies with the runtime's own loader, then uses `gizlet-run` with immediate symbol resolution to exercise 3,600 offline ticks, real combat damage, and reset. A successful run prints the archive's SHA-256.

## Desktop and graphics checks

With Rust 1.91+, CMake, a C compiler and libclang installed:

```sh
cargo test --locked
cargo run --locked --release
cargo run --locked --release -- --smoke
cargo run --locked --release -- --capture opening.png 0
cargo run --locked --release -- --capture combat.png 87
```

Default Cargo builds raylib 6.0's bundled desktop backend. On macOS, use the Command Line Tools and `LIBCLANG_PATH=/Library/Developer/CommandLineTools/usr/lib` if bindgen cannot locate libclang. On Linux, desktop raylib also needs the development packages for OpenGL and X11. The headless simulation does not open a display. Desktop frame capture uses the actual graphics window and writes a 640×480 PNG plus a sibling `.pose.json` for matching web-reference frames. On the device-target build only, `--capture` uses an EGL surfaceless pbuffer so the same packaged executable, shaders, animation and render targets can also be tested in ARM64 Linux without a KMS card. Interactive launches still use the DRM raylib window and actual inputs.

The native arena is 16:9 with no HUD. It draws the scene into a **1280×720 color + depth target** and uses a single bilinear GPU sample per output pixel when resolving to 640×360. At this exact 2:1 ratio the four source pixel centers contribute equally. This smooths silhouettes in the scene itself; it does not assume window MSAA applies to offscreen textures. The R36S panel fits the scene at rows 60–419, with `#121220` margins. Captures use the same GPU resolve, not a CPU resize. Four times as many scene pixels cost fill rate and bandwidth: the scene's RGBA8 color allocation alone is ~3.52 MiB, plus ~1.76–3.52 MiB for depth, before shadows, geometry and driver overhead. No handheld frame-rate claim follows from a desktop benchmark.

The [official input reader](https://github.com/gizlet/device-input/tree/v1.2.0) uses `r36s_Gamepad` evdev events, applies `GIZLET_INPUT_CONFIG`/`GIZLET_SWAP_AB`, and also supports desktop keyboard/controllers. D-pad or left stick moves; A light, B heavy, X jump, Y hold guard, L1 kick, R1 skill, Start reset, Select exit. A/B in the air trigger air attacks. Default keys: arrows or A/D move; K/J/I/U map to A/B/X/Y; Q/E are L1/R1 and P/O are Start/Select. Unit tests check logical pad positions, held guard, single-use edges, and taps between simulation ticks.

**Local verification:** the official v0.5.7 ARM64 Gizlet CLI installed the archive, listed it and launched `gizlet run io.github.sid9017.qutefg --smoke` in a disposable Linux profile with networking disabled. The extracted runtime rendered opening/combat PNGs with Mesa 25.0.7 llvmpipe and OpenGL ES 3.2. The macOS desktop path rendered the same two poses; the ten Rust tests passed both on macOS and using the ARM64 runtime loader.

**Verification boundary:** desktop graphics and ARM64 Runtime 1 software-rendered GLES exercise real framebuffers and shaders, not the physical R36S panel or its Panfrost/KMS page flips. Validate handheld performance, controls, and return-to-launcher behavior on a real unit before claiming a hardware test.
