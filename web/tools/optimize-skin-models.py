"""Stage lossless browser skin model compaction; repack before publishing."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import importlib.util
import json
from pathlib import Path
import threading

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / "web/public/assets"
REGISTRY = ROOT / "web/src/render/actors/skin-actor-packages.ts"
PORTRAITS = ROOT / "web/src/render/actors/skin-selector-portrait-packages.ts"
THUMBNAILS = ROOT / "web/src/render/actors/skin-selector-thumbnail-packages.ts"
spec = importlib.util.spec_from_file_location("skin_model_data", Path(__file__).with_name("skin-model-data.py"))
models = importlib.util.module_from_spec(spec); spec.loader.exec_module(models)
spec = importlib.util.spec_from_file_location("asset_packages", Path(__file__).with_name("asset-packages.py"))
packages = importlib.util.module_from_spec(spec); spec.loader.exec_module(packages)


def canonical(value):
    return (json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False) + "\n").encode()


def portrait_index(index, registry):
    result = json.loads(json.dumps(index))
    for actor_id, row in result.get("installedSkins", {}).items():
        if actor_id in registry:
            row["packagePath"] = registry[actor_id]["path"]
            row["packageSha256"] = registry[actor_id]["sha256"]
    return result


def thumbnail_index(index, portrait_sha):
    result = json.loads(json.dumps(index))
    result["sourceIndexSha256"] = portrait_sha
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--backup", type=Path, default=ROOT / ".work/skin-model-inputs.json")
    parser.add_argument("--report", type=Path, default=ROOT / ".work/skin-model-compaction.json")
    args = parser.parse_args()
    text = REGISTRY.read_text(encoding="utf-8")
    registry = json.loads(text[text.index("{"):text.rindex("}") + 1])
    manifests = {"runtime": json.loads((ROOT / "web/assets/runtime.json").read_bytes())}
    files = {name: entry for manifest in manifests.values() for name, entry in manifest["files"].items()}
    if args.apply:
        if args.backup.exists(): raise ValueError("Choose a new backup path; existing migration evidence is preserved")
        args.backup.parent.mkdir(parents=True, exist_ok=True)
        args.backup.write_bytes(canonical({"registry": registry, "registryText": text, "portraitPinText": PORTRAITS.read_text(encoding="utf-8"), "thumbnailPinText": THUMBNAILS.read_text(encoding="utf-8"), "manifests": manifests}))

    def read(pin):
        name = pin["path"].removeprefix("/assets/")
        if name not in files or files[name]["sha256"] != pin["sha256"]: raise ValueError(f"Undeclared source identity: {name}")
        data = (BASE / name).read_bytes()
        if hashlib.sha256(data).hexdigest() != pin["sha256"]: raise ValueError(f"Source identity changed: {name}")
        return data

    actors, sources, additions = {}, {}, {}
    write_lock = threading.Lock()
    def write(name, data):
        entry = {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}
        if args.apply:
            path = BASE / name
            if not packages.is_within(path, BASE): raise ValueError("Output leaves browser assets")
            with write_lock:
                path.parent.mkdir(parents=True, exist_ok=True)
                if path.exists():
                    if path.read_bytes() != data: raise ValueError(f"Immutable output collision: {name}")
                else:
                    temporary = path.with_suffix(".partial")
                    try: temporary.write_bytes(data); temporary.replace(path)
                    finally: temporary.unlink(missing_ok=True)
        additions[name] = entry
        return {"path": "/assets/" + name, "sha256": entry["sha256"]}

    for actor_id, pin in registry.items():
        descriptor = json.loads(read(pin))
        metadata = {name: json.loads(read(source)) for name, source in descriptor["manifests"].items()}
        material = metadata["native-material-manifest.json"]["actors"][actor_id]
        digest = material["modelSha256"]
        names = {recipe["name"] for recipe in material["materials"]}
        if digest not in sources: sources[digest] = {"pin": {"path": material["model"], "sha256": digest}, "names": names}
        sources[digest]["names"] &= names
        actors[actor_id] = (descriptor, metadata, digest)

    def compact(item):
        digest, source = item; data = read(source["pin"])
        result, stats = models.compact_model(data, source["names"])
        if len(result) >= len(data):
            result = data
        graph, binary = models.read_glb(result)
        stats["bytes"] = len(result)
        output_sha = hashlib.sha256(result).hexdigest()
        pin = source["pin"] if result == data else write(f"native/skin_actor_batches/optimized/{output_sha[:16]}/resources/{output_sha}", result)
        return digest, {"pin": pin, "payloadSha256": models.payload_signature(graph, binary), **stats}

    with ThreadPoolExecutor(max_workers=8) as pool:
        compacted = {}
        for index, (digest, result) in enumerate(pool.map(compact, sources.items())):
            compacted[digest] = result
            if index % 200 == 0: print(f"Verified {index}/{len(sources)} models", flush=True)
    updated = dict(registry)
    for actor_id, (descriptor, metadata, original) in actors.items():
        output = compacted[original]; pin = output["pin"]
        if pin["sha256"] == original: continue
        prefix = f"native/skin_actor_batches/optimized/{pin['sha256'][:16]}"
        for name, value in metadata.items():
            if name != "native-face-manifest.json":
                actor = value["actors"][actor_id]
                actor["model"] = pin["path"]
                if "modelSha256" in actor: actor["modelSha256"] = pin["sha256"]
            descriptor["manifests"][name] = write(f"{prefix}/manifests/{actor_id}/{name}", canonical(value))
        descriptor["modelOptimization"] = {"version": 1, "sourceModelSha256": original, "payloadSha256": output["payloadSha256"]}
        package = write(f"{prefix}/actors/{actor_id}/package.json", canonical(descriptor))
        updated[actor_id] = {**registry[actor_id], **package, "manifestPrefix": f"/assets/{prefix}/manifests/{actor_id}/"}
    portrait_text = PORTRAITS.read_text(encoding="utf-8")
    portrait_pin = json.loads(portrait_text[portrait_text.index("{"):portrait_text.rindex("}") + 1])
    original_index = json.loads(read(portrait_pin))
    index = portrait_index(original_index, updated)
    retired_indexes = []
    if index != original_index:
        index["modelOptimization"] = {"sourceIndexSha256": portrait_pin["sha256"], "version": 1}
        index["releaseId"] = hashlib.sha256(canonical(index)).hexdigest()
        new_pin = write(f"native/skin_selector_portraits/{index['releaseId']}/index.json", canonical(index))
        retired_indexes.append(portrait_pin["path"].removeprefix("/assets/"))
        portrait_pin = new_pin
        if args.apply:
            PORTRAITS.write_text("export const SKIN_SELECTOR_PORTRAIT_INDEX = " + json.dumps(new_pin, indent=2) + " as const;\n", encoding="utf-8")
    thumbnail_text = THUMBNAILS.read_text(encoding="utf-8")
    thumbnail_pin = json.loads(thumbnail_text[thumbnail_text.index("{"):thumbnail_text.rindex("}") + 1])
    original_thumbnails = json.loads(read(thumbnail_pin))
    thumbnails = thumbnail_index(original_thumbnails, portrait_pin["sha256"])
    if thumbnails != original_thumbnails:
        encoded = canonical(thumbnails)
        new_pin = write(f"native/skin_selector_thumbnails/{hashlib.sha256(encoded).hexdigest()}/index.json", encoded)
        retired_indexes.append(thumbnail_pin["path"].removeprefix("/assets/"))
        if args.apply:
            THUMBNAILS.write_text("export const SKIN_SELECTOR_THUMBNAILS = " + json.dumps(new_pin, indent=2) + " as const;\n", encoding="utf-8")
    report = {"actors": len(actors), "models": len(compacted), "beforeBytes": sum(files[source["pin"]["path"].removeprefix("/assets/")]["bytes"] for source in sources.values()),
        "modelsAfter": compacted, "addedFiles": len(additions), "applied": args.apply}
    args.report.parent.mkdir(parents=True, exist_ok=True); args.report.write_bytes(canonical(report))
    if args.apply:
        REGISTRY.write_text("export const SKIN_ACTOR_PACKAGES = " + json.dumps(dict(sorted(updated.items())), indent=2, ensure_ascii=False) + " as const;\nexport type SupportedSkinActor = keyof typeof SKIN_ACTOR_PACKAGES;\n", encoding="utf-8")
        manifest = {**manifests["runtime"], "files": {**files, **additions}, "parts": []}
        for name in retired_indexes:
            manifest["files"].pop(name, None)
        packages.write_manifest(ROOT / "web/assets/runtime.json", manifest)
    print(json.dumps({"actors": len(actors), "models": len(compacted), "addedFiles": len(additions), "applied": args.apply}))


if __name__ == "__main__": main()
