import type { Row } from '../../game/core/types';
export const TROPHY_BUILD = {
  "sha": "da3625411bc9a15c661ab761f5e716cc4c8f9ff2",
  "milestones": 771,
  "worlds": 15,
  "parts": 45,
  "scenes": {
    "trophy_world_1": "dc28b8ba4e3dc4b867ee188341a3061baa4f6705a54d91a5fb6ad8f0d888f58f",
    "trophy_world_2": "971e123a036254887828c83db2a8019a7432078c2495637151dd3966421622c7",
    "trophy_world_3": "57b89e8d9ea5c699d9803d6fa8cc571ced8948f384d8f7d402eaa783cd596d28",
    "trophy_world_4": "5860ca34ab9adfa736d8393abb10a60e1c068303961cc0e0e9cf31e991644891",
    "trophy_world_5": "400addbcb7413cf32074d4bbb737b8d8522bba666a5d375a9edf3076316408d2",
    "trophy_world_6": "50ea1c5c030f714309749909d2f7772b32f01387da3726406d01d3b10b96283c",
    "trophy_world_7": "af58aa53b83b9c3d6ba88c420fd73abe301a69d59ddc0f5a449712ccd1986401",
    "trophy_world_8": "9b3b8132201555ed880fd121662f6990d81a6426d5a7a7a057dbc94d70d73661",
    "trophy_world_9": "3b1c6f85bc38c4088c3c3cb1d955a701300543815e705cfcd326139359d6f5ba",
    "trophy_world_10": "893e57f97528faa6bd8d56f3995d370f52162106138fa00940a603e01943428c",
    "trophy_world_future": "a06b0197412cc80a01658c3629edf5bd5920d853ab0c0ee867a7452e0f1231dc",
    "trophy_world_common": "d48afd32fab02f14bea577ee7bba5a019e024ce848c1df021485ddcd55e971eb",
    "trophy_world_minimap": "244b7da29f0cf02f8c8af428faf06b911650367864e87a512d7550b3b1227f6c"
  }
} as const;

export interface TrophySlot { index: number; name: string; x: number; y: number }
export interface TrophyPart {
  name: string; source: string; export: string; world: number; width: number; left: number; originX: number; viewTop: number; viewHeight: number; rewardsParent: string;
  milestones: TrophySlot[]; layers: { name: string; speed: number; origin: number }[]; components: { name: string; type: string; value: string; int: string }[];
}
export interface TrophyWorldData {
  build: { sha: string; version: string }; sceneHashes: Record<string, string>; width: number;
  iconFrames: Record<string, { frame: number; max: number | null }[]>;
  rewardArt: Record<string, Row>; eventSlots: Row[]; containers: Row[];
  worlds: { name: string; number: number; icon: string; tid: string; thresholds: number[] }[];
  parts: TrophyPart[]; milestones: Row[];
}
export function validateTrophyWorld(data: TrophyWorldData, sha: string) {
  if (data.build?.sha !== sha || sha !== TROPHY_BUILD.sha) throw new Error('Trophy World belongs to a different APK build');
  for (const [name, hash] of Object.entries(TROPHY_BUILD.scenes)) if (data.sceneHashes?.[name] !== hash) throw new Error(`Trophy World scene identity mismatch: ${name}`);
  if (data.worlds?.length !== TROPHY_BUILD.worlds || data.parts?.length !== TROPHY_BUILD.parts || data.milestones?.length !== TROPHY_BUILD.milestones) throw new Error('Trophy World tables are incomplete');
  let cursor = 0, left = 0, previous = -1;
  for (const part of data.parts) {
    if (!Object.hasOwn(TROPHY_BUILD.scenes, part.source) || !Number.isFinite(part.originX) || !Number.isSafeInteger(part.width) || part.width <= 0 || part.left !== left || !Number.isFinite(part.viewTop) || !Number.isFinite(part.viewHeight) || part.viewHeight <= 0) throw new Error(`Trophy World geometry is invalid: ${part.name}`);
    for (const slot of part.milestones) {
      const row = data.milestones[cursor];
      if (slot.index !== cursor || !Number.isFinite(slot.x) || !Number.isFinite(slot.y) || !row || Number(row.Index) !== cursor || !/^\d+$/.test(row.TrophyCount) || Number(row.TrophyCount) <= previous) throw new Error(`Trophy World milestone is invalid: ${cursor}`);
      if (row.RewardCount && !/^\d+$/.test(row.RewardCount)) throw new Error(`Trophy World reward count is invalid: ${cursor}`);
      previous = Number(row.TrophyCount); cursor++;
    }
    const world = data.worlds[part.world - 1], tier = data.parts.indexOf(part) % 3;
    if (world?.number !== part.world || world.thresholds[tier] !== previous) throw new Error(`Trophy World threshold mismatch: ${part.name}`);
    left += part.width;
  }
  if (cursor !== TROPHY_BUILD.milestones || left !== data.width) throw new Error('Trophy World coverage is incomplete');
}
