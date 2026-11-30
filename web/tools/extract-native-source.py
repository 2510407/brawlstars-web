from pathlib import Path
import argparse
import hashlib
import json
import zipfile
from native_inputs import analysis_input

root = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser(description="Extract verified native reference inputs.")
parser.add_argument("--all", action="store_true", help="Extract every APK file instead of the curated game inputs.")
parser.add_argument("--apk", type=Path, default=root / "binaries/base.apk", help="Local reference APK; never downloaded by this tool.")
args = parser.parse_args()
manifest = json.loads((root / "binaries/manifest.json").read_text(encoding="utf-8"))
archive = args.apk
with archive.open("rb") as stream:
    digest = hashlib.file_digest(stream, "sha256").hexdigest()
if digest != manifest["apkSha256"]:
    raise SystemExit("The local APK does not match binaries/manifest.json. Supply the exact reference APK, or run npm run native:setup without --apk to download extracted inputs.")
output = (root / "binaries/source").resolve()
count = 0
with zipfile.ZipFile(archive) as source:
    for entry in source.infolist():
        name = entry.filename
        selected = args.all or analysis_input(name)
        if entry.is_dir() or not selected:
            continue
        destination = (output / name).resolve()
        if not destination.is_relative_to(output):
            raise SystemExit(f"Unsafe native archive path: {name}")
        destination.parent.mkdir(parents=True, exist_ok=True)
        temporary = destination.with_name(destination.name + ".tmp")
        try:
            with source.open(entry) as reader, temporary.open("wb") as writer:
                while block := reader.read(1024 * 1024):
                    writer.write(block)
            temporary.replace(destination)
        finally:
            temporary.unlink(missing_ok=True)
        count += 1
print(f"Extracted {count} verified native inputs to {output}.")
