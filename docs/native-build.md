# Native build and local install

**Target:** Gizlet OS Runtime 1 on an ARM64 R36S, `aarch64-unknown-linux-gnu`, `lite`. The game is offline: the player and local CPU use the same fixed 60 Hz combat simulation. No account, network connection, browser, sensor, or separate asset download is needed to play.

## Play the existing package

Copy `dist/io.github.sid9017.qutefg-0.1.1-aarch64-unknown-linux-gnu-lite.gzl` to the handheld. In its shell, run `gizlet install /path/to/io.github.sid9017.qutefg-0.1.1-aarch64-unknown-linux-gnu-lite.gzl`, then launch **QuteFG** from Games. Select returns to the launcher. This is a local sideload, not a Store release.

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
QUTEFG_RENDER=fast cargo run --locked --release -- --demo
cargo run --locked --release -- --smoke
cargo run --locked --release -- --capture opening.png 0
cargo run --locked --release -- --capture combat.png 87
cargo run --locked --release -- --benchmark 240
```

Default Cargo builds raylib 6.0's bundled desktop backend. On macOS, use the Command Line Tools and `LIBCLANG_PATH=/Library/Developer/CommandLineTools/usr/lib` if bindgen cannot locate libclang. On Linux, desktop raylib also needs the development packages for OpenGL and X11. The headless simulation does not open a display. Desktop frame capture uses the actual graphics window and writes a 640×480 PNG plus a sibling `.pose.json` for matching web-reference frames. On the device-target build, `--capture` and `--benchmark` use EGL surfaceless rendering so the packaged executable, shaders, animation and render targets can be tested without a KMS card. Interactive launches still use the DRM raylib window and actual inputs.

The 16:9 playfield occupies rows 60–419 of the 640×480 panel, with `#121220` margins and no HUD. Version 0.1.0 shaded a 1280×720 scene and reduced it by half. Version 0.1.1 requests a multisampled color/depth framebuffer at **640×360** instead: antialiasing uses coverage samples along geometry edges without shading the whole scene at 1280×720. The driver chooses the supported sample count; startup prints the renderer, playfield dimensions and actual AA mode. If MSAA is unavailable, the game uses a filtered 800×450 scene. Captures use the same scene and resolve path as play.

The handheld default keeps the original fighters' 3D pose meshes resident on the GPU. It draws the arena and fighters with vertex colors and projects small pose-specific cast-shadow textures onto the deck; the fighters are not sprites. Desktop builds default to the more expensive quality lighting path. `QUTEFG_RENDER=quality gizlet run io.github.sid9017.qutefg` selects that lighting on the handheld for comparison; it is not the recommended performance setting. `QUTEFG_RENDER=fast` explicitly selects the handheld path on either build.

The [official input reader](https://github.com/gizlet/device-input/tree/v1.2.0) uses `r36s_Gamepad` evdev events, applies `GIZLET_INPUT_CONFIG`/`GIZLET_SWAP_AB`, and also supports desktop keyboard/controllers. D-pad or left stick moves; A light, B heavy, X jump, Y hold guard, L1 kick, R1 skill, Start reset, Select exit. A/B in the air trigger air attacks. Default keys: arrows or A/D move; K/J/I/U map to A/B/X/Y; Q/E are L1/R1 and P/O are Start/Select. Unit tests check logical pad positions, held guard, single-use edges, and taps between simulation ticks.

In `--demo`, the native window loops two exchanges: Pikachu's jump and 90-tick 2D discharge, then a step on the opponent followed by a side switch and a rear hit. Any gameplay input hands control back to the player. `--capture-demo FILE.png TICK` captures the same sequence without changing the standard `--capture` trace.

Press jump again while landing on a grounded opponent's upper body to kick off once per flight. Move toward the other side during that jump to cross over. A neutral fighter turns to face the opponent; a committed attack or held guard retains its direction. A strike from behind bypasses that guard and briefly shows `BACK HIT`. Release and press guard again to guard the new side.

## Verification and timing

The official v0.5.7 ARM64 Gizlet CLI installed and listed 0.1.1 in a disposable offline Linux profile. `gizlet run io.github.sid9017.qutefg --smoke` passed 3,600 ticks, combat damage, four rounds and reset. The installed app used the default fast renderer to capture opening (tick 0) and combat (tick 87) PNGs at 640×480. Both poses matched 0.1.0's pose JSON. Runtime 1's llvmpipe reported 4× coverage MSAA; the quality override also rendered, and all 10 release-mode ARM64 tests passed. These checks verify the package, not handheld speed.

**Physical R36S LCD results.** Both runs used the same handheld (Mali-G31/Panfrost, GLES 3.1, Mesa 25.0.7) and its real 640×480 KMS display. Both replayed the same fixed 60 Hz simulation input sequence after launch and excluded 45 warm-up swaps. These are displayed-frame intervals, including presentation and pacing, not offscreen throughput.

| Build | Measured frames | Mean interval | Displayed FPS | p95 interval | Frames over 25 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| 0.1.0 (`dbcb0c9` + benchmark loop; original renderer) | 360 | 231.23 ms | 4.3 | 245.57 ms | 360/360 |
| 0.1.1 (packaged executable, default settings) | 900 | 19.85 ms | 50.4 | 20.82 ms | 14/900 |

The final executable rendered the full 640×360 playfield with **4× coverage MSAA**, without a renderer or resolution override. It was run through a separate temporary probe on the device rather than replacing the installed 0.1.0 game. Its SHA-256 was `2c4007771d63308bc2acef8f122aa355e32902633ee7d2d20f5fb6dcda783770`, matching `bin/qutefg` from the release archive (archive SHA-256: `e7dcda2b1ac3990d54d824532d7add79a1d6979af6d6afab3722993fde7a9fa3`). The different sample counts are shown explicitly: this was a replay on one device, not a guarantee for every fight or unit.

**Repeat the measurement.** `--screen-benchmark` opens the normal display, replays deterministic game inputs and includes the real DRM swap and frame pacing. It discards the first 45 displayed frames and reports the next requested number. `--benchmark` instead renders offscreen and waits for GL completion each frame; its result is not an LCD frame rate. A 60 Hz simulation is not a claim of 60 displayed frames per second.

```sh
gizlet run io.github.sid9017.qutefg --screen-benchmark 900
QUTEFG_PERF=1 gizlet run io.github.sid9017.qutefg
```

The second command starts normal play with a frame-time report every 240 frames (`interactive (includes display wait)`). Record the startup GL renderer/AA line and the mean, p95 and number of frames over 25 ms; exit with Select. Neither an offscreen ARM64 render nor a desktop run substitutes for this test.
