"""Package the complete original game-resource corpus."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import zipfile
from native_inputs import analysis_input

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("asset_packages", Path(__file__).with_name("asset-packages.py"))
packages = importlib.util.module_from_spec(spec)
spec.loader.exec_module(packages)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apk", type=Path, default=ROOT / "binaries/base.apk")
    parser.add_argument("--output", type=Path, default=ROOT / "web/.asset-cache/native-release")
    args = parser.parse_args()
    source = json.loads((ROOT / "binaries/manifest.json").read_text(encoding="utf-8"))
    if packages.inspect(args.apk) != {"bytes": source["bytes"], "sha256": source["apkSha256"]}:
        raise ValueError("APK identity differs from binaries/manifest.json")
    output = args.output.resolve()
    if output == args.apk.resolve() or output.is_relative_to(ROOT / "binaries/source"):
        raise ValueError("Package output must be outside native input directories")
    output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="native-objects-", dir=output) as staging:
        staging = Path(staging)
        files = {"native": {}}
        sources, inventory = {}, {}
        with zipfile.ZipFile(args.apk) as archive:
            for entry in archive.infolist():
                if entry.is_dir() or not analysis_input(entry.filename):
                    continue
                name = entry.filename
                if not name or name.startswith("/") or any(p in ("", ".", "..") for p in name.split("/")) or "\\" in name or ":" in name or "\0" in name:
                    raise ValueError(f"Unsafe APK path: {name}")
                if name in inventory or entry.file_size > packages.MAX_OBJECT_BYTES:
                    raise ValueError(f"Duplicate or oversized APK entry: {name}")
                temporary = staging / "object"
                checksum = hashlib.sha256()
                with archive.open(entry) as reader, temporary.open("wb") as writer:
                    while block := reader.read(1024 * 1024):
                        checksum.update(block)
                        writer.write(block)
                digest = checksum.hexdigest()
                identity = {"sha256": digest, "bytes": entry.file_size}
                group = "native"
                files[group][name] = identity
                inventory[name] = {**identity, "group": group}
                path = staging / digest
                if digest not in sources:
                    temporary.replace(path)
                    sources[digest] = path
                else:
                    temporary.unlink()
        identity = hashlib.sha256(json.dumps(files, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
        release = "native-" + identity[:16]
        manifests = {}
        for group, entries in files.items():
            manifests[group] = {"version": 1, "repository": source["repository"], "release": release,
                "sourceApkSha256": source["apkSha256"], "files": dict(sorted(entries.items())),
                "parts": packages.write_packages(group, entries, sources, output)}
        for group, manifest in manifests.items():
            packages.write_manifest(ROOT / f"web/assets/{group}.json", manifest)
        packages.write_manifest(output / "inventory.json", {"sourceApkSha256": source["apkSha256"], "files": inventory})
        packages.write_manifest(output / "summary.json", {"release": release, "groups": {group: {
            "files": len(manifest["files"]), "downloadBytes": sum(p["bytes"] for p in manifest["parts"]),
            "parts": [p["name"] for p in manifest["parts"]]} for group, manifest in manifests.items()}})
        print(f"Release: {release}")


if __name__ == "__main__":
    main()
