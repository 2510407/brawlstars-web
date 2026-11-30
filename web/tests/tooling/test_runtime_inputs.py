import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location("runtime_inputs", Path(__file__).resolve().parents[2] / "tools/runtime-inputs.py")
runtime = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runtime)


class RuntimeInputsTests(unittest.TestCase):
    def test_related_base_skin_pet_and_buddy_models_are_adjacent_without_repeating_hashes(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            prefix = runtime.SKINS + "batch/"
            rows = {
                "game-data.json": {"roster": [
                    {"id": "hero", "character": {"Name": "Hero", "BuddyCharacter": "HeroBuddy", "Pet": "HeroPet"}, "model": "/assets/models/hero.glb"},
                    {"id": "other", "character": {"Name": "Other"}, "model": "/assets/models/other.glb"}],
                    "pets": [{"id": "pet", "character": {"Name": "HeroPet"}, "model": "/assets/models/pet.glb"}]},
                "buffies/actors.json": {"actors": {"buddy": {"skinConf": {"Character": "HeroBuddy"}, "model": "/assets/buffies/buddy.glb"}}},
                prefix + "actors/Skin/package.json": {"id": "Skin", "sourceRows": {"character": {"Name": "Hero"}}, "manifests": {"standalone-manifest.json": {"path": "/assets/" + prefix + "standalone.json"}}},
                prefix + "standalone.json": {"actors": {"Skin": {"model": "/assets/models/skin.glb"}}},
                "models/hero.glb": b"base", "models/other.glb": b"other", "models/pet.glb": b"pet",
                "models/skin.glb": b"skin", "buffies/buddy.glb": b"buddy", "models/duplicate.glb": b"skin"}
            files = {}
            for name, value in rows.items():
                data = value if isinstance(value, bytes) else json.dumps(value).encode()
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(data)
                files[name] = {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}
            order = runtime.package_order(files, root)
            family = [files[name]["sha256"] for name in ["models/hero.glb", "models/pet.glb", "buffies/buddy.glb", "models/skin.glb"]]
            self.assertEqual(set(order[:4]), set(family))
            self.assertEqual(order[4], files["models/other.glb"]["sha256"])
            self.assertEqual(len(order), len({entry["sha256"] for entry in files.values()}))
            self.assertEqual(order, runtime.package_order(dict(reversed(list(files.items()))), root))
            del files["models/hero.glb"]
            with self.assertRaisesRegex(ValueError, "Browser model is missing"):
                runtime.package_order(files, root)

    def test_all_skin_dependencies_survive_but_source_only_copies_do_not(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            prefix = runtime.SKINS + "batch/"
            package = prefix + "actors/Skin/package.json"
            manifest = prefix + "manifests/Skin/standalone-manifest.json"
            model, source = prefix + "resources/" + "a" * 64, prefix + "resources/" + "b" * 64
            rows = {package: {"id": "Skin", "sourceRows": {"character": {"Name": "Hero"}},
                "manifests": {"standalone-manifest.json": {"path": "/assets/" + manifest}},
                "sourceResources": {"original.glb": "/assets/" + source}},
                manifest: {"actors": {"Skin": {"model": "/assets/" + model}}}, model: b"browser GLB", source: b"analysis source"}
            files = {}
            for name, value in rows.items():
                data = value if isinstance(value, bytes) else json.dumps(value).encode()
                path = root / name; path.parent.mkdir(parents=True, exist_ok=True); path.write_bytes(data)
                files[name] = {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}
            selected = runtime.browser_files(files, root)
            self.assertEqual(set(selected), {package, manifest, model})
            self.assertEqual(selected[model], files[model])
            order = runtime.package_order(selected, root)
            self.assertEqual(len(order), len(selected))
            self.assertEqual(order[0], files[model]["sha256"])
            # A direct browser reference overrides provenance-only classification.
            path = root / manifest
            value = json.loads(path.read_bytes()); value["runtimeTexture"] = "/assets/" + source
            path.write_text(json.dumps(value))
            self.assertEqual(set(runtime.browser_files(files, root)), set(files))
            descriptor = rows[package]
            descriptor["sourceRows"]["character"]["ShowPetInHeroScreen"] = "true"
            descriptor["sourceRows"]["skin"] = {"PetSkin": "MissingCompanion"}
            (root / package).write_text(json.dumps(descriptor))
            with self.assertRaisesRegex(ValueError, "companion is missing"):
                runtime.browser_files(files, root)

    def test_source_registry_does_not_retain_superseded_actor_packages(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory); source = root / "src"; source.mkdir()
            files = {}
            for name in ["current", "old"]:
                key = runtime.SKINS + name + "/actors/Skin/package.json"
                path = root / key; path.parent.mkdir(parents=True)
                path.write_text(json.dumps({"id": "Skin", "sourceRows": {"character": {}}, "manifests": {}}))
                files[key] = {}
            current = runtime.SKINS + "current/actors/Skin/package.json"
            (source / "registry.ts").write_text("export const path = '/assets/" + current + "';")
            self.assertEqual(set(runtime.browser_files(files, root, source)), {current})
            (source / "registry.ts").write_text("export const path = '/assets/" + current.replace("current", "missing") + "';")
            with self.assertRaisesRegex(ValueError, "package is missing"):
                runtime.browser_files(files, root, source)

    def test_missing_runtime_dependencies_fail_instead_of_publishing_a_partial_catalogue(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            name = "manifest.json"; (root / name).write_text(json.dumps({"model": "/assets/" + runtime.SKINS + "batch/resources/" + "a" * 64}))
            with self.assertRaisesRegex(ValueError, "dependency is missing"):
                runtime.browser_files({name: {}}, root)
