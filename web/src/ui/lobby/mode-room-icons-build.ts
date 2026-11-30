export const MODE_ROOM_ICONS_BUILD = {
  "sourceSha256": "5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812",
  "graph": {
    "path": "/assets/native/mode_room_icons/ui.json",
    "sha256": "e5b7a627fdd72e3b45095d1630fcd9af73f7c1eddba86c6f21ea9bf7123103e1"
  },
  "roots": {
    "event_gameroom_gemgrab": {
      "id": 12245,
      "sourceColumn": "GameModeRoomIconName"
    },
    "event_gameroom_wanted": {
      "id": 12239,
      "sourceColumn": "GameModeRoomIconName"
    },
    "event_gameroom_brawlball": {
      "id": 11024,
      "sourceColumn": "GameModeRoomIconName"
    },
    "event_gameroom_survival": {
      "id": 12250,
      "sourceColumn": "GameModeRoomIconName"
    }
  },
  "modes": {
    "GemGrab": {
      "GameModeRoomIconName": "event_gameroom_gemgrab",
      "GameModeIconName": "event_icon_gemgrab",
      "Variation": "0"
    },
    "Bounty": {
      "GameModeRoomIconName": "event_gameroom_wanted",
      "GameModeIconName": "event_icon_wanted",
      "Variation": "3"
    },
    "BrawlBall": {
      "GameModeRoomIconName": "event_gameroom_brawlball",
      "GameModeIconName": "event_icon_brawlball",
      "Variation": "5"
    },
    "Showdown": {
      "GameModeRoomIconName": "event_gameroom_survival",
      "GameModeIconName": "event_icon_survival",
      "Variation": "6"
    }
  }
} as const;
