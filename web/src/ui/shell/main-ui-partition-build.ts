export const MAIN_UI_PARTITION_BUILD = {
  "schemaVersion": 1,
  "source": {
    "graphPath": "web/public/assets/native/ui.json",
    "graphSha256": "fc6d339d0e7fc9946b0adb40f735c3b1586f21728dfc0ea33076a320e1acfd94",
    "scenePathInApk": "assets/sc/ui.sc",
    "sceneSha256": "5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812",
    "planPath": "research/performance/current/main-ui-partition-next-plan.json",
    "planSha256": "6398c0614f0298e71bcf430a2789d144bb0e7aa88308ebcd879a9cd4c0e52484"
  },
  "packages": {
    "lobby-core": {
      "path": "/assets/native/main_ui_partition/lobby-core/ui.json",
      "sha256": "5abd434c818ebf3489d87be99aafcc83da65b867a794e9729848c5e7f67d12b0",
      "roots": [
        "mainscreen_center",
        "mainscreen_hud_top",
        "mainscreen_hud_bottom_left",
        "mainscreen_hud_bottom_right",
        "mainscreen_hud_left",
        "mainscreen_hud_right",
        "mainscreen_hud_top_left",
        "mainscreen_hud_top_right",
        "screen_header",
        "popup_generic"
      ],
      "rawBytes": 9047763
    },
    "brawler-detail-route-ui": {
      "path": "/assets/native/main_ui_partition/brawler-detail-route-ui/ui.json",
      "sha256": "a3b5fce1a719fefe03b2fbf3582d8806719692980971f691a5815f7112e36fe8",
      "roots": [
        "hero_screen_center",
        "hero_screen_hud_top_left",
        "hero_screen_hud_bottom_left",
        "hero_screen_hud_right",
        "hero_screen_hud_bottom_right"
      ],
      "rawBytes": 1888142
    },
    "settings-route-ui": {
      "path": "/assets/native/main_ui_partition/settings-route-ui/ui.json",
      "sha256": "67f778a1e13501f6e494a27c1dc2594db80c167f72880e251323ef2eabd18879",
      "roots": [
        "settings_popup"
      ],
      "rawBytes": 49944
    },
    "shop-route-ui": {
      "path": "/assets/native/main_ui_partition/shop-route-ui/ui.json",
      "sha256": "947400d51fbd97c1bd9383fba650f5cdb12977ea30fefd218c4d5297f3f66304",
      "roots": [
        "bg_anim_skulls"
      ],
      "rawBytes": 76193
    },
    "preserved-unclassified-ui": {
      "path": "/assets/native/main_ui_partition/preserved-unclassified-ui/ui.json",
      "sha256": "8d55e0c0d38bfdc814c6dd036f344f48bc80f08b6f55c9f50d2b646c008e1963",
      "roots": [
        "ingame_hud_top_left",
        "ingame_hud_top_right",
        "ingame_hud_top",
        "ingame_hud_bottom",
        "hero_select_popup",
        "equipment_hero_screen_center",
        "event_gameroom_gemgrab",
        "event_gameroom_survival",
        "shadowed_timer_ui"
      ],
      "rawBytes": 2347386
    }
  },
  "bootRawBytes": 9047763,
  "deferredRawBytes": 4361665
} as const;
