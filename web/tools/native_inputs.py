"""Original game inputs used to inspect and reproduce client behavior.

Keep Android packaging, account/support SDKs and telemetry out of this corpus.
Use directory boundaries: model textures and particle data do not share the
extensions of their parent scenes or CSV tables.
"""

GAME_DIRECTORIES = (
    "assets/csv_client/", "assets/csv_logic/", "assets/localization/",
    "assets/sc/", "assets/sc3d/", "assets/toml/", "assets/sfx/",
    "assets/music/", "assets/fmodstudio/", "assets/fx/", "assets/json/",
    "assets/font/", "assets/titan/fonts/", "assets/image/", "assets/shader/",
    "assets/badge/", "assets/movie/",
)


def analysis_input(name):
    return name in ("lib/arm64-v8a/libg.so", "assets/fingerprint.json") or name.startswith(GAME_DIRECTORIES)
