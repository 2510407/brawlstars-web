import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("native_inputs", Path(__file__).resolve().parents[2] / "tools/native_inputs.py")
inputs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(inputs)


class NativeInputsTests(unittest.TestCase):
    def test_game_sources_include_scene_dependencies_and_original_audio(self):
        for name in (
            "lib/arm64-v8a/libg.so", "assets/sc/ui.sc",
            "assets/sc3d/model.glb", "assets/sc3d/texture.sctx",
            "assets/sc3d/shaders/uber.frag.shader", "assets/fx/explosion._bin",
            "assets/csv_client/particle_emitters.json.flex", "assets/csv_client/effects_map.json",
            "assets/json/brawler_physics.json", "assets/sfx/slider_tick_01.ogg",
            "assets/music/menu.ogg", "assets/fmodstudio/mobile/gameplay_common.bank",
            "assets/localization/texts.csv", "assets/toml/home.ui",
            "assets/font/LilitaOne-Regular.ttf", "assets/titan/fonts/won_type.ttf",
            "assets/image/brawl_icon.png", "assets/shader/badge.fsh",
            "assets/badge/default.edges", "assets/movie/intro.mp4", "assets/fingerprint.json",
        ):
            with self.subTest(name=name):
                self.assertTrue(inputs.analysis_input(name))

    def test_android_and_service_dependencies_are_excluded(self):
        for name in (
            "classes.dex", "AndroidManifest.xml", "resources.arsc", "res/icon.png",
            "META-INF/CERT.RSA", "lib/arm64-v8a/libQuagoTool.so",
            "lib/arm64-v8a/libapp.so", "assets/flutter_assets/AssetManifest.json",
            "assets/helpshift/Webchat.js", "assets/com/appsflyer/config",
            "assets/supercell_id_config.json", "assets/sentry-debug-meta.properties",
            "assets/arm64-v8a/libg.so.text.ecc", "assets/sc3d-unrelated/file",
        ):
            with self.subTest(name=name):
                self.assertFalse(inputs.analysis_input(name))
