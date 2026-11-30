"""Read verified reference inputs from an APK or the installed native corpus."""
import hashlib
import json
from pathlib import Path
import zipfile


class NativeInputArchive:
    def __init__(self, directory, manifest, expected_apk_sha256, identity):
        self.directory = Path(directory).resolve()
        origin = json.loads(Path(identity).read_bytes())
        if origin["apkSha256"] != expected_apk_sha256:
            raise ValueError("Native corpus belongs to a different reference APK")
        self.files = json.loads(Path(manifest).read_bytes())["files"]
        self.NameToInfo = {name: None for name in self.files}

    def read(self, name):
        if name not in self.files:
            raise KeyError(name)
        path = (self.directory / name).resolve()
        if not path.is_relative_to(self.directory) or not path.is_file():
            raise ValueError(f"Native input leaves its corpus: {name}")
        data = path.read_bytes()
        expected = self.files[name]
        if len(data) != expected["bytes"] or hashlib.sha256(data).hexdigest() != expected["sha256"]:
            raise ValueError(f"Native input identity changed: {name}")
        return data

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


def reference_archive(apk, source_directory, expected_apk_sha256, root):
    root = Path(root)
    if source_directory is not None:
        return NativeInputArchive(source_directory, root / "web/assets/native.json", expected_apk_sha256, root / "binaries/manifest.json")
    with Path(apk).open("rb") as stream:
        actual = hashlib.file_digest(stream, "sha256").hexdigest()
    if actual != expected_apk_sha256:
        raise ValueError("APK identity mismatch")
    return zipfile.ZipFile(apk)
