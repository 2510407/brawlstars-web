import gzip
import hashlib
import importlib.util
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location("asset_packages", Path(__file__).resolve().parents[2] / "tools/asset-packages.py")
packages = importlib.util.module_from_spec(spec)
spec.loader.exec_module(packages)


class PackageTests(unittest.TestCase):
    def test_asset_containment_accepts_windows_extended_paths_but_rejects_other_roots(self):
        import os
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory); file = root / "asset"; file.write_bytes(b"asset")
            self.assertTrue(packages.is_within(file, root))
            self.assertFalse(packages.is_within(root.parent / "outside", root))
            if os.name == "nt":
                extended = Path("\\\\?\\" + str(file.absolute()))
                self.assertTrue(packages.is_within(extended, root))
    def test_runtime_tags_change_when_the_encoded_package_changes(self):
        spec = importlib.util.spec_from_file_location("package_assets", Path(__file__).resolve().parents[2] / "tools/package-assets.py")
        publication = importlib.util.module_from_spec(spec); spec.loader.exec_module(publication)
        files = {"file": {"sha256": "a" * 64, "bytes": 1}}
        self.assertNotEqual(publication.release_identity("runtime", files, [{"sha256": "first"}]), publication.release_identity("runtime", files, [{"sha256": "second"}]))
        self.assertEqual(publication.release_identity("fixtures", files, []), publication.release_identity("fixtures", files, [{"sha256": "ignored"}]))
    def test_zstandard_publication_is_deterministic_and_keeps_original_bytes(self):
        import zstandard
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory); path = root / "source"; original = b"original shared model buffers" * 1000
            path.write_bytes(original); entry = packages.inspect(path)
            first = packages.write_packages("test", {"model": entry}, {entry["sha256"]: path}, root / "a", codec="zstd")
            second = packages.write_packages("test", {"model": entry}, {entry["sha256"]: path}, root / "b", codec="zstd")
            self.assertEqual(first, second)
            self.assertEqual(first[0]["compression"], "zstd")
            with (root / "a" / first[0]["name"]).open("rb") as source:
                with zstandard.ZstdDecompressor().stream_reader(source) as stream:
                    restored = stream.read()
            self.assertEqual(restored[40:], original)
            self.assertEqual(restored[:32].hex(), entry["sha256"])
    def test_deduplicated_deterministic_bounded_parts(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            files, sources = {}, {}
            for index, data in enumerate([b"first", b"second", b"first"]):
                path = root / str(index)
                path.write_bytes(data)
                entry = packages.inspect(path)
                files[str(index)] = entry
                sources[entry["sha256"]] = path
            first = packages.write_packages("test", files, sources, root / "a", target=1)
            second = packages.write_packages("test", files, sources, root / "b", target=1)
            self.assertEqual(first, second)
            self.assertEqual(len(first), 2)
            recovered = {}
            for part in first:
                self.assertLess(part["bytes"], packages.MAX_PART_BYTES)
                content = gzip.decompress((root / "a" / part["name"]).read_bytes())
                while content:
                    digest, size = content[:32].hex(), int.from_bytes(content[32:40], "big")
                    data, content = content[40:40 + size], content[40 + size:]
                    self.assertEqual(len(data), size)
                    self.assertEqual(hashlib.sha256(data).hexdigest(), digest)
                    self.assertNotIn(digest, recovered)
                    recovered[digest] = data
            self.assertEqual(set(recovered), set(sources))

    def test_changed_source_never_publishes_a_partial_package(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            path = root / "source"
            path.write_bytes(b"original")
            entry = packages.inspect(path)
            path.write_bytes(b"changed")
            with self.assertRaisesRegex(ValueError, "changed while packaging"):
                packages.write_packages("test", {"file": entry}, {entry["sha256"]: path}, root / "out")
            self.assertEqual(list((root / "out").iterdir()), [])


if __name__ == "__main__":
    unittest.main()
