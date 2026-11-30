export const MAPMAKER_MODIFIER_SOURCE = {
  "apkSha256": "6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88",
  "csvSha256": "cd8f0d6a4b10c473e8da4964f5ec132825e9977f1e40db0133f24735732109cc",
  "graphSha256": "7cf9d32ba241197791ef795bbefa8c50e8c542b68360f78f96cdc8a978df8adc",
  "catalogueSha256": "a7a041ec8ffc6bab133cd53bea9db7041c712fe5d30764dcaaffcd6772c991c1"
} as const;
export const MAPMAKER_MODIFIER_ROWS = [
  {
    "index": 1,
    "sourceName": "EnergyDrink",
    "sourceId": 1,
    "titleTid": "TID_EVENT_MODIFIER_1",
    "descriptionTid": "TID_EVENT_MODIFIER_DESC_1",
    "iconExport": "icon_modifier_1"
  },
  {
    "index": 11,
    "sourceName": "Waves",
    "sourceId": 11,
    "titleTid": "TID_EVENT_MODIFIER_11",
    "descriptionTid": "TID_EVENT_MODIFIER_DESC_11",
    "iconExport": "icon_modifier_11"
  },
  {
    "index": 13,
    "sourceName": "FastSuperCharge",
    "sourceId": 13,
    "titleTid": "TID_EVENT_MODIFIER_13",
    "descriptionTid": "TID_EVENT_MODIFIER_DESC_13",
    "iconExport": "icon_modifier_13"
  },
  {
    "index": 14,
    "sourceName": "FastPlayers",
    "sourceId": 14,
    "titleTid": "TID_EVENT_MODIFIER_14",
    "descriptionTid": "TID_EVENT_MODIFIER_DESC_14",
    "iconExport": "icon_modifier_14"
  },
  {
    "index": 21,
    "sourceName": "UnlimitedPower",
    "sourceId": 21,
    "titleTid": "TID_EVENT_MODIFIER_21",
    "descriptionTid": "TID_EVENT_MODIFIER_DESC_21",
    "iconExport": "icon_modifier_21"
  },
  {
    "index": 26,
    "sourceName": "SuddenDeath",
    "sourceId": 26,
    "titleTid": "TID_EVENT_MODIFIER_26",
    "descriptionTid": "TID_EVENT_MODIFIER_DESC_26",
    "iconExport": "icon_modifier_26"
  },
  {
    "index": 27,
    "sourceName": "DevastationCloud",
    "sourceId": 27,
    "titleTid": "TID_EVENT_MODIFIER_27",
    "descriptionTid": "TID_EVENT_MODIFIER_DESC_27",
    "iconExport": "icon_modifier_27"
  },
  {
    "index": 28,
    "sourceName": "HyperDrop",
    "sourceId": 28,
    "titleTid": "TID_EVENT_MODIFIER_28",
    "descriptionTid": "TID_EVENT_MODIFIER_DESC_28",
    "iconExport": "icon_modifier_28"
  },
  {
    "index": 31,
    "sourceName": "Quickfire",
    "sourceId": 31,
    "titleTid": "TID_EVENT_MODIFIER_31",
    "descriptionTid": "TID_EVENT_MODIFIER_DESC_31",
    "iconExport": "icon_modifier_31"
  },
  {
    "index": 34,
    "sourceName": "SecondWind",
    "sourceId": 34,
    "titleTid": "TID_EVENT_MODIFIER_34",
    "descriptionTid": "TID_EVENT_MODIFIER_DESC_34",
    "iconExport": "icon_modifier_34"
  },
  {
    "index": 38,
    "sourceName": "HealingWinds",
    "sourceId": 38,
    "titleTid": "TID_EVENT_MODIFIER_38",
    "descriptionTid": "TID_EVENT_MODIFIER_DESC_38",
    "iconExport": "icon_modifier_38"
  },
  {
    "index": 45,
    "sourceName": "FriendlyFire",
    "sourceId": 45,
    "titleTid": "TID_EVENT_MODIFIER_45",
    "descriptionTid": "TID_EVENT_MODIFIER_DESC_45",
    "iconExport": "icon_modifier_45"
  },
  {
    "index": 48,
    "sourceName": "LineOfSight",
    "sourceId": 48,
    "titleTid": "TID_EVENT_MODIFIER_48",
    "descriptionTid": "TID_EVENT_MODIFIER_DESC_48",
    "iconExport": "icon_modifier_48"
  },
  {
    "index": 50,
    "sourceName": "LoadedTiles",
    "sourceId": 50,
    "titleTid": "TID_EVENT_MODIFIER_50",
    "descriptionTid": "TID_EVENT_MODIFIER_DESC_50",
    "iconExport": "icon_modifier_50"
  },
  {
    "index": 51,
    "sourceName": "SlowDown",
    "sourceId": 51,
    "titleTid": "TID_EVENT_MODIFIER_51",
    "descriptionTid": "TID_EVENT_MODIFIER_DESC_51",
    "iconExport": "icon_modifier_51"
  },
  {
    "index": 52,
    "sourceName": "Sandstorm",
    "sourceId": 52,
    "titleTid": "TID_EVENT_MODIFIER_52",
    "descriptionTid": "TID_EVENT_MODIFIER_DESC_52",
    "iconExport": "icon_modifier_52"
  },
  {
    "index": 66,
    "sourceName": "PropHunt",
    "sourceId": 66,
    "titleTid": "TID_EVENT_MODIFIER_66",
    "descriptionTid": "TID_EVENT_MODIFIER_DESC_66",
    "iconExport": "icon_modifier_66"
  },
  {
    "index": 68,
    "sourceName": "BlobSkills",
    "sourceId": 68,
    "titleTid": "TID_EVENT_MODIFIER_68",
    "descriptionTid": "TID_EVENT_MODIFIER_DESC_68",
    "iconExport": null
  }
] as const;
export type MapMakerModifierRow = typeof MAPMAKER_MODIFIER_ROWS[number];
const indices = new Set<number>(MAPMAKER_MODIFIER_ROWS.map(row => row.index));
export function isMapMakerModifierIndex(value: unknown): value is number {
  return typeof value === 'number' && indices.has(value);
}
