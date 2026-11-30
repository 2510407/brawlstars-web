import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[3]
spec = importlib.util.spec_from_file_location("native_archive", ROOT / "web/tools/native_archive.py")
archive = importlib.util.module_from_spec(spec); spec.loader.exec_module(archive)


class NativeArchiveTests(unittest.TestCase):
    def test_native_inputs_are_verified_on_every_read_and_cannot_escape_the_corpus(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory); corpus = root / "source"; corpus.mkdir()
            (corpus / "model").write_bytes(b"original")
            entry = {"bytes": 8, "sha256": hashlib.sha256(b"original").hexdigest()}
            (root / "identity.json").write_text(json.dumps({"apkSha256": "reference"}))
            (root / "manifest.json").write_text(json.dumps({"files": {"model": entry, "../outside": entry}}))
            inputs = archive.NativeInputArchive(corpus, root / "manifest.json", "reference", root / "identity.json")
            self.assertEqual(inputs.read("model"), b"original")
            (corpus / "model").write_bytes(b"modified")
            with self.assertRaisesRegex(ValueError, "identity changed"):
                inputs.read("model")
            with self.assertRaisesRegex(ValueError, "leaves its corpus"):
                inputs.read("../outside")
            with self.assertRaisesRegex(ValueError, "different reference"):
                archive.NativeInputArchive(corpus, root / "manifest.json", "other", root / "identity.json")
