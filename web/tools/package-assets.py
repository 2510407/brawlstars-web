"""Repackage declared runtime resources; never publish unrelated workspace files."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import importlib.util
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("asset_packages", Path(__file__).with_name("asset-packages.py"))
packages = importlib.util.module_from_spec(spec)
spec.loader.exec_module(packages)
spec = importlib.util.spec_from_file_location("runtime_inputs", Path(__file__).with_name("runtime-inputs.py"))
runtime = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runtime)


def release_identity(group, files, parts):
    # Runtime format/compressor changes must not reuse a published asset tag.
    value = {"files": files, "parts": parts} if group == "runtime" else files
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "web/.asset-cache/release")
    parser.add_argument("--repository", default="sonREvenge/brawlstars-web")
    parser.add_argument("--release", help="Release tag for this publication.")
    parser.add_argument("--group", choices=("runtime", "fixtures"), default="runtime")
    parser.add_argument("--compression", choices=("gzip", "zstd"), help="Runtime defaults to Zstandard; fixtures retain gzip.")
    args = parser.parse_args()
    if args.release and not re.fullmatch(r"[a-zA-Z0-9][\w.-]*", args.release):
        raise ValueError("Invalid release tag")
    base = ROOT / ("web/public/assets" if args.group == "runtime" else "web/tests/fixtures/workspace/objects")
    output = args.output.resolve()
    if packages.is_within(output, base):
        raise ValueError("Package output must be outside the asset input directory")
    manifest = json.loads((ROOT / f"web/assets/{args.group}.json").read_text(encoding="utf-8"))
    files = manifest["files"]
    if args.group == "runtime":
        declared = len(files)
        files = runtime.browser_files(files, base, ROOT / "web/src")
        print(f"Selected {len(files):,} browser files; excluded {declared - len(files):,} skin provenance paths.", flush=True)
    sources = {}
    def validate(item):
        name, entry = item
        path = base / name
        if path.is_symlink() or not packages.is_within(path, base) or packages.inspect(path) != entry:
            raise ValueError(f"Asset differs from its declared identity: {name}")
        return entry["sha256"], path
    print(f"Validating {len(files):,} declared {args.group} files...", flush=True)
    with ThreadPoolExecutor(max_workers=8) as pool:
        for digest, path in pool.map(validate, sorted(files.items())):
            sources.setdefault(digest, path)
    parts = packages.write_packages(args.group, files, sources, output,
        codec=args.compression or ("zstd" if args.group == "runtime" else "gzip"),
        order=runtime.package_order(files, base) if args.group == "runtime" else None)
    identity = release_identity(args.group, files, parts)
    release = args.release or args.group + "-" + identity[:16]
    manifest = {"version": 1, "repository": args.repository, "release": release,
        "files": dict(sorted(files.items())), "parts": parts}
    packages.write_manifest(ROOT / f"web/assets/{args.group}.json", manifest)
    packages.write_manifest(output / "summary.json", {"release": release, "group": args.group,
        "files": len(files), "objects": len(sources), "logicalBytes": sum(e["bytes"] for e in files.values()),
        "uniqueBytes": sum(p.stat().st_size for p in sources.values()),
        "downloadBytes": sum(p["bytes"] for p in manifest["parts"]), "parts": manifest["parts"]})
    print(f"Release: {release}")


if __name__ == "__main__":
    main()
