"""Write the local Gizlet app archive and verify its actual, re-extracted entry."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import tomllib
import zipfile


ROOT = Path(__file__).resolve().parents[1]
TARGET = "aarch64-unknown-linux-gnu"


def notices():
    # Follow only target/runtime dependencies; host-side bindgen/cmake don't ship.
    metadata = json.loads(subprocess.check_output([
        "cargo", "metadata", "--locked", "--format-version=1", "--features=gizlet-os",
        "--filter-platform", TARGET, "--manifest-path", str(ROOT / "Cargo.toml"),
    ]))
    packages = {p["id"]: p for p in metadata["packages"]}
    nodes = {n["id"]: n for n in metadata["resolve"]["nodes"]}
    root = metadata["resolve"]["root"]
    seen, todo = set(), [root]
    while todo:
        i = todo.pop()
        if i in seen:
            continue
        seen.add(i)
        todo.extend(d["pkg"] for d in nodes[i]["deps"] if any(k["kind"] is None for k in d["dep_kinds"]))
        if i == root:
            continue
        p = packages[i]
        directory = Path(p["manifest_path"]).parent
        prefix = f"licenses/{p['name']}-{p['version']}"
        for path in sorted(directory.glob("LICENSE*")):
            if path.is_file():
                yield f"{prefix}/{path.name}", path.read_bytes()
        if p["name"] == "raylib-sys":
            yield f"{prefix}/raylib-LICENSE", (directory / "raylib/LICENSE").read_bytes()


def verify(path, work, runtime, entry):
    with zipfile.ZipFile(path) as archive:
        files = archive.namelist()
        assert len(files) == len(set(files)) and archive.testzip() is None
        expected = {line[66:]: line[:64] for line in archive.read("CHECKSUMS").decode().splitlines()}
        assert expected.keys() == set(files) - {"CHECKSUMS"}
        for name, digest in expected.items():
            assert hashlib.sha256(archive.read(name)).hexdigest() == digest, name
        assert (archive.getinfo(entry).external_attr >> 16) & 0o111
        exe = work / "qutefg"
        exe.write_bytes(archive.read(entry))
        exe.chmod(0o755)
    header = subprocess.check_output(["readelf", "-h", exe], text=True)
    assert re.search(r"Class:\s+ELF64", header) and re.search(r"Machine:\s+AArch64", header)
    dynamic = subprocess.check_output(["readelf", "-d", exe], text=True)
    assert "[libraylib.so.600]" in dynamic and "(RUNPATH)" not in dynamic and "(RPATH)" not in dynamic
    lib = runtime / "lib"
    deps = subprocess.check_output([lib / "ld-linux-aarch64.so.1", "--library-path", lib, "--list", exe], text=True)
    for dep in deps.splitlines():
        if "=>" in dep:
            assert dep.split("=>", 1)[1].strip().startswith(str(lib) + "/"), dep
    print(deps, flush=True)
    subprocess.run([runtime / "bin/gizlet-run", exe, "--smoke"], env={**os.environ, "LD_BIND_NOW": "1"}, check=True)


def main():
    binary, runtime, out = map(Path, sys.argv[1:])
    spec = tomllib.loads((ROOT / "gizlet.toml").read_text())
    pkg, = [p for p in spec["packages"] if p["target"] == TARGET]
    manifest = {k: spec[k] for k in ("id", "version", "name", "category", "description", "color", "runtime")}
    manifest.update(schema=1, icon="icon.png", **pkg)
    files = dict(notices())
    files[pkg["entry"]] = binary.read_bytes()
    files["icon.png"] = (ROOT / spec["icon"]).read_bytes()
    files["manifest.json"] = (json.dumps(manifest, indent=2) + "\n").encode()
    files["CHECKSUMS"] = "".join(f"{hashlib.sha256(data).hexdigest()}  {name}\n" for name, data in sorted(files.items())).encode()
    name = "{id}-{version}-{target}-{tier}.gzl".format(**manifest)
    with tempfile.TemporaryDirectory(dir=out) as temp:
        work = Path(temp)
        path = work / name
        with zipfile.ZipFile(path, "w", allowZip64=False) as archive:
            for filename, data in sorted(files.items()):
                info = zipfile.ZipInfo(filename)  # fixed timestamp; preserve executable permission
                info.create_system = 3
                info.external_attr = (0o100755 if filename == pkg["entry"] else 0o100644) << 16
                archive.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED)
        verify(path, work, runtime, pkg["entry"])
        path.replace(out / name)
    print(f"{hashlib.sha256((out / name).read_bytes()).hexdigest()}  {name}")


if __name__ == "__main__":
    main()
