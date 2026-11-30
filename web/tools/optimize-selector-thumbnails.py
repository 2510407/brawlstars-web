"""Stage smaller, pixel-identical selector images; repackage before publishing."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import threading

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / "web/public/assets"
REGISTRY = ROOT / "web/src/render/actors/skin-selector-thumbnail-packages.ts"
PREFIX = "native/skin_selector_thumbnails/"
spec = importlib.util.spec_from_file_location("asset_packages", Path(__file__).with_name("asset-packages.py"))
packages = importlib.util.module_from_spec(spec)
spec.loader.exec_module(packages)


def canonical(value):
    return (json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False) + "\n").encode()


def lossless_png(raw):
    with Image.open(io.BytesIO(raw)) as image:
        if image.format != "PNG" or getattr(image, "n_frames", 1) != 1:
            raise ValueError("Expected a single PNG thumbnail")
        if raw[24] != 8:
            raise ValueError("Expected an 8-bit PNG thumbnail")
        if any(key in image.info for key in ("icc_profile", "gamma", "chromaticity")):
            raise ValueError("Color-managed thumbnails require a separate conversion")
        original = image.convert("RGBA")
        pixels = original.tobytes()
        output = io.BytesIO()
        original.save(output, format="PNG", optimize=True, compress_level=9)
        encoded = min((raw, output.getvalue()), key=len)
        with Image.open(io.BytesIO(encoded)) as decoded:
            if decoded.size != original.size or decoded.convert("RGBA").tobytes() != pixels:
                raise ValueError("Decoded thumbnail pixels changed")
        return encoded, {"width": original.width, "height": original.height,
                         "rgbaSha256": hashlib.sha256(pixels).hexdigest()}


def unused_paths(files, candidates, read_source):
    """Keep retired images reachable through another retained JSON inventory."""
    pending = [name for name in files if name.endswith(".json") and name not in candidates]
    referenced = set()
    while pending:
        data = read_source(pending.pop())
        if PREFIX.encode() not in data:
            continue
        found = {name for name in candidates - referenced if ("/assets/" + name).encode() in data}
        referenced.update(found)
        pending.extend(name for name in found if name.endswith(".json"))
    return candidates - referenced


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--backup", type=Path, default=ROOT / ".work/selector-thumbnail-inputs.json")
    parser.add_argument("--report", type=Path, default=ROOT / ".work/selector-thumbnail-compaction.json")
    args = parser.parse_args()
    text = REGISTRY.read_text(encoding="utf-8")
    pin = json.loads(text[text.index("{"):text.rindex("}") + 1])
    manifests = {"runtime": json.loads((ROOT / "web/assets/runtime.json").read_bytes())}
    files = {name: entry for manifest in manifests.values() for name, entry in manifest["files"].items()}

    def read(source):
        name = source["path"].removeprefix("/assets/")
        if not name.startswith(PREFIX) or name not in files or files[name]["sha256"] != source["sha256"]:
            raise ValueError(f"Undeclared selector image: {name}")
        path = BASE / name
        if path.is_symlink() or not packages.is_within(path, BASE):
            raise ValueError("Selector source leaves browser assets")
        data = path.read_bytes()
        if len(data) != files[name]["bytes"] or hashlib.sha256(data).hexdigest() != source["sha256"]:
            raise ValueError(f"Selector source identity changed: {name}")
        return data

    index = json.loads(read(pin))
    if args.apply:
        if args.backup.exists():
            raise ValueError("Choose a new backup path; existing migration evidence is preserved")
        args.backup.parent.mkdir(parents=True, exist_ok=True)
        args.backup.write_bytes(canonical({"registryText": text, "pin": pin, "index": index, "manifests": manifests}))
    sources = {row["sha256"]: row for row in index["portraits"].values() if row["path"].endswith(".png")}
    additions = {}
    write_lock = threading.Lock()

    def write(name, data):
        entry = {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}
        path = BASE / name
        if not packages.is_within(path, BASE):
            raise ValueError("Selector output leaves browser assets")
        if args.apply:
            with write_lock:
                path.parent.mkdir(parents=True, exist_ok=True)
                if path.exists():
                    if path.read_bytes() != data:
                        raise ValueError(f"Immutable output collision: {name}")
                else:
                    temporary = path.with_suffix(".partial")
                    try:
                        temporary.write_bytes(data)
                        temporary.replace(path)
                    finally:
                        temporary.unlink(missing_ok=True)
        additions[name] = entry
        return {"path": "/assets/" + name, **entry}

    def convert(item):
        digest, row = item
        raw = read(row)
        encoded, pixels = lossless_png(raw)
        if (pixels["width"], pixels["height"]) != (row["width"], row["height"]) or len(raw) != row["bytes"]:
            raise ValueError("Thumbnail dimensions or source bytes changed")
        if len(encoded) >= len(raw):
            return digest, {"pin": row, "sourceBytes": len(raw), **pixels}
        sha = hashlib.sha256(encoded).hexdigest()
        return digest, {"pin": write(f"{PREFIX}optimized/{sha[:16]}/{sha}.png", encoded),
                        "sourceBytes": len(raw), **pixels}

    results = {}
    with ThreadPoolExecutor(max_workers=8) as pool:
        for digest, result in pool.map(convert, sources.items()):
            results[digest] = result
            if len(results) % 100 == 0:
                print(f"Verified {len(results)}/{len(sources)} image conversions", flush=True)
    retired = set()
    for row in index["portraits"].values():
        result = results.get(row["sha256"])
        if result and result["pin"]["sha256"] != row["sha256"]:
            retired.add(row["path"].removeprefix("/assets/"))
            row.update(result["pin"])
    if retired:
        encoded = canonical(index)
        sha = hashlib.sha256(encoded).hexdigest()
        new_pin = write(f"{PREFIX}{sha}/index.json", encoded)
        retired.add(pin["path"].removeprefix("/assets/"))
        if args.apply:
            REGISTRY.write_text("export const SKIN_SELECTOR_THUMBNAILS = " + json.dumps({"path": new_pin["path"], "sha256": sha}, indent=2) + " as const;\n", encoding="utf-8")
            # Retain any source image still explicitly referenced by another inventory JSON.
            remaining = unused_paths(files, retired, lambda name: (BASE / name).read_bytes())
            for manifest in manifests.values():
                for name in remaining:
                    manifest["files"].pop(name, None)
            manifests["runtime"]["files"].update(additions)
            manifests["runtime"]["parts"] = []
            for group, manifest in manifests.items():
                packages.write_manifest(ROOT / f"web/assets/{group}.json", manifest)
    report = {"portraits": len(index["portraits"]), "images": len(results), "results": results,
              "sourceBytes": sum(row["sourceBytes"] for row in results.values()),
              "encodedBytes": sum(row["pin"]["bytes"] for row in results.values()), "applied": args.apply}
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_bytes(canonical(report))
    print(json.dumps({key: value for key, value in report.items() if key != "results"}))


if __name__ == "__main__":
    main()
