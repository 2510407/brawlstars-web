import copy
import importlib.util
import json
from pathlib import Path
import struct
import unittest

spec = importlib.util.spec_from_file_location("skin_model_data", Path(__file__).resolve().parents[2] / "tools/skin-model-data.py")
models = importlib.util.module_from_spec(spec); spec.loader.exec_module(models)
spec = importlib.util.spec_from_file_location("optimize_skin_models", Path(__file__).resolve().parents[2] / "tools/optimize-skin-models.py")
optimizer = importlib.util.module_from_spec(spec); spec.loader.exec_module(optimizer)


def fixture():
    values = struct.pack("<ffff", 0.0, 1.0, -2.5, 3.125)
    data = b"PNG COPY" + values + values
    graph = {"asset": {"version": "2.0"}, "buffers": [{"byteLength": len(data)}],
        "bufferViews": [{"buffer": 0, "byteOffset": 0, "byteLength": 8},
            {"buffer": 0, "byteOffset": 8, "byteLength": 16, "byteStride": 16},
            {"buffer": 0, "byteOffset": 24, "byteLength": 16, "byteStride": 16}],
        "accessors": [{"bufferView": 1, "componentType": 5126, "count": 1, "type": "VEC4"},
            {"bufferView": 2, "componentType": 5126, "count": 1, "type": "VEC4"}],
        "materials": [{"name": "native", "doubleSided": True, "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}}}],
        "images": [{"bufferView": 0, "mimeType": "image/png"}], "textures": [{"source": 0}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "NORMAL": 0, "TEXCOORD_0": 1}, "material": 0}]}],
        "nodes": [{"mesh": 0, "translation": [1.25, -2.0, 3.0]}], "scenes": [{"nodes": [0]}], "scene": 0}
    return graph, data


def encode(graph, data):
    text = json.dumps(graph).encode(); text += b" " * (-len(text) % 4)
    return struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(data)) + struct.pack("<I4s", len(text), b"JSON") + text + struct.pack("<I4s", len(data), b"BIN\0") + data


class SkinModelDataTests(unittest.TestCase):
    def test_thumbnail_index_changes_only_its_portrait_dependency(self):
        index = {"sourceIndexSha256": "old", "portraits": {"Skin": {"path": "/original.png", "sha256": "image"}}, "actorBounds": [0, 0, 1, 1]}
        after = optimizer.thumbnail_index(index, "new")
        self.assertEqual(after, {**index, "sourceIndexSha256": "new"})
        self.assertEqual(index["sourceIndexSha256"], "old")

    def test_portrait_index_follows_current_packages_without_changing_source_camera_data(self):
        index = {"installedSkins": {"Skin": {"packagePath": "/old", "packageSha256": "old", "profileAnim": "authored"}}, "cameras": {"source": "unchanged"}}
        after = optimizer.portrait_index(index, {"Skin": {"path": "/new", "sha256": "new"}})
        self.assertEqual(index["installedSkins"]["Skin"]["packagePath"], "/old")
        self.assertEqual(after["installedSkins"]["Skin"], {"packagePath": "/new", "packageSha256": "new", "profileAnim": "authored"})
        self.assertEqual(after["cameras"], index["cameras"])
    def test_preview_images_are_removed_without_changing_exact_model_data(self):
        graph, data = fixture()
        compact, stats = models.compact_model(encode(graph, data), {"native"})
        after, binary = models.read_glb(compact)
        self.assertNotIn("images", after); self.assertNotIn("textures", after)
        self.assertEqual(stats["removedImageBytes"], 8)
        self.assertEqual(after["bufferViews"][0]["byteOffset"], after["bufferViews"][1]["byteOffset"])
        self.assertEqual(models.payload_signature(graph, data), models.payload_signature(after, binary))
        self.assertEqual(models.compact_model(compact, {"native"})[0], compact)

    def test_shared_image_and_accessor_bytes_cannot_be_discarded(self):
        graph, data = fixture(); graph["accessors"][0]["bufferView"] = 0
        compact, stats = models.compact_model(encode(graph, data), {"native"})
        after, binary = models.read_glb(compact)
        self.assertEqual(stats["removedImageBytes"], 0)
        self.assertEqual(models.payload_signature(graph, data), models.payload_signature(after, binary))

    def test_unknown_materials_extensions_and_non_triangle_meshes_are_rejected(self):
        graph, data = fixture()
        for change in [lambda g: g["meshes"][0]["primitives"][0].update(mode=1),
                lambda g: g.update(extensionsRequired=["unknown"]),
                lambda g: g["buffers"][0].update(uri="external.bin")]:
            candidate = copy.deepcopy(graph); change(candidate)
            with self.assertRaises(ValueError): models.compact_model(encode(candidate, data), {"native"})
        with self.assertRaisesRegex(ValueError, "native replacement"):
            models.compact_model(encode(graph, data), {"other"})
