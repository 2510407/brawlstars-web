import { NativeUI } from '../core/native';
import type { GameData, Row } from '../../game/core/types';
import { buffiesDisplayBounds } from './buffies-geometry';
import { validateLedger, type Progression } from '../../platform/progression/progression';

export const RECRUIT_ROAD_BUILD = {
  version: '70.647.1', sha: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2',
  sourceSha256: '5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812',
  graph: { path: '/assets/native/recruit_road/ui.json', sha256: '6226f503fc1c070327309eff41e69a6e0bfc0b70d726dc8d5d45c39b73efa8c4' },
  data: { path: '/assets/native/recruit_road/data.json', sha256: '678e21226eb6c7d674d30ed9dc3f2a230223754b32f7036615b4bbaaa27ce2ed' },
  tableSha256: 'f178aedafc927934cebca6f13cf68fbcb771e72c1b68d3294a12697629ab8af6', tiers: 24,
} as const;
export const LOCAL_RECRUIT_ROAD_POLICY = { provenance: 'local-all-playable' } as const;
const ROOTS = ['recruit_road_center', 'recruit_road_hud_top', 'recruit_road_hud_top_left', 'recruit_road_screen_header', 'fame_panel', 'recruit_road_info_screen_center', 'fame_info_screen_center'] as const;
export interface RecruitRoadData { build: { version: string; sha: string }; source: { scene: string; table: string }; tiers: Row[] }
export interface RecruitRoadAssets { native: NativeUI; data: RecruitRoadData }
export interface LocalRecruitRoadSnapshot { provenance: typeof LOCAL_RECRUIT_ROAD_POLICY.provenance; owned: readonly string[]; queue: readonly never[]; fame: number }
const int32 = (n: number) => Number.isInteger(n) && n >= -0x80000000 && n <= 0x7fffffff;

export function localRecruitRoadSnapshot(game: GameData, progression?: Progression | null, milestones: readonly Row[] = []): LocalRecruitRoadSnapshot {
  const owned = game.roster.map(b => b.id);
  if (game.build.sha !== RECRUIT_ROAD_BUILD.sha || !owned.length || new Set(owned).size !== owned.length) throw new Error('Local recruitment roster is invalid');
  const ledger = validateLedger(progression, milestones);
  return { provenance: LOCAL_RECRUIT_ROAD_POLICY.provenance, owned, queue: [], fame: ledger.localRecruitment?.fame ?? 0 };
}

export function validateRecruitRoad({ native, data }: RecruitRoadAssets) {
  const build = RECRUIT_ROAD_BUILD;
  if (data.build?.sha !== build.sha || data.build?.version !== build.version || data.source?.scene !== build.sourceSha256 || data.source?.table !== build.tableSha256 || native.data.source.sourceSha256 !== build.sourceSha256) throw new Error('Recruitment resources belong to a different build');
  if (!Array.isArray(data.tiers) || data.tiers.length !== build.tiers) throw new Error('Fame tier catalogue is incomplete');
  const names = new Set<string>();
  for (const row of data.tiers) {
    if (!row || !row.Name || names.has(row.Name) || !/^\d+$/.test(row.FameToNext) || !int32(Number(row.FameToNext)) || Number(row.FameToNext) < 1 || !/^\d+$/.test(row.Group) || Number(row.Group) < 1 || !row.TID?.startsWith('TID_') || row.IconSWF !== 'sc/ui.sc') throw new Error('Invalid Fame tier record');
    names.add(row.Name);
    for (const key of ['IconExportName', 'IconBigExportName', 'IconStarsExportName']) if (native.data.exports[row[key]] === undefined) throw new Error('Fame tier artwork is unresolved');
  }
  for (const name of ROOTS) if (native.data.exports[name] === undefined) throw new Error(`Recruitment scene is unresolved: ${name}`);
  for (const path of ['fame_panel/fame_big_tier_ph', 'fame_panel/fame_tier_title', 'fame_panel/progress_bar/bar', 'recruit_road_center/scroll_area']) {
    const entry = native.describe(path.split('/')[0], 4).find(e => e.path === path);
    if (!entry) throw new Error(`Recruitment binding is unresolved: ${path}`);
  }
}

export function fameTier(points: number, data: RecruitRoadData) {
  if (!int32(points) || data.tiers.length !== RECRUIT_ROAD_BUILD.tiers) throw new Error('Invalid Fame selection snapshot');
  let cumulative = 0;
  for (const [index, row] of data.tiers.entries()) {
    const cost = Number(row.FameToNext); cumulative += cost;
    if (cumulative > points || index === data.tiers.length - 1) return { index, row, cost, cumulative, progress: points + cost - cumulative };
  }
  throw new Error('Fame tier is unresolved');
}

export function fameIconPlacement(native: NativeUI, icon: string) {
  const panel = native.data.clips[native.data.exports.fame_panel], child = panel.names.indexOf('fame_big_tier_ph');
  const element = panel.frames[0].find(e => e[0] === child); if (!element) throw new Error('Fame icon placeholder is missing');
  const m = native.data.matrices[element[1]];
  if (m[1] || m[2] || m[0] <= 0 || m[3] <= 0) throw new Error('Fame placeholder transform is unsupported');
  const before = buffiesDisplayBounds(native.data, panel.children[child]), after = buffiesDisplayBounds(native.data, native.data.exports[icon]), f32 = Math.fround;
  const scaleX = f32(f32((before[2] - before[0]) * m[0]) / f32(after[2] - after[0]));
  const scaleY = f32(f32((before[3] - before[1]) * m[3]) / f32(after[3] - after[1]));
  if (![scaleX, scaleY].every(n => Number.isFinite(n) && n > 0)) throw new Error('Fame icon dimensions are invalid');
  return { x: Math.floor(m[4]), y: Math.floor(m[5]), scaleX, scaleY };
}

export async function prepareRecruitRoadArtwork(native: NativeUI, roots?: readonly string[]) {
  const paths = new Set<string>();
  let shapeIds = Object.keys(native.data.shapes).map(Number);
  if (roots) {
    const visited = new Set<number>(), shapes = new Set<number>();
    const pending = roots.map(name => {
      const id = native.data.exports[name];
      if (id === undefined) throw new Error(`Native artwork root is missing: ${name}`);
      return id;
    });
    while (pending.length) {
      const id = pending.pop()!;
      if (visited.has(id)) continue;
      visited.add(id);
      if (native.data.shapes[id]) shapes.add(id);
      const clip = native.data.clips[id];
      if (clip) for (const frame of clip.frames) for (const [child] of frame) pending.push(clip.children[child]);
    }
    shapeIds = [...shapes];
  }
  for (const id of shapeIds) {
    const sprite = native.data.sprites?.[Number(id)]; if (!sprite) throw new Error('Recruitment shape raster is missing');
    for (const tile of sprite.tiles ?? [sprite]) {
      if (!tile.path) throw new Error('Recruitment raster path is missing'); paths.add(tile.path);
    }
  }
  await Promise.all([...paths].map(path => new Promise<void>((resolve, reject) => {
    const image = new Image(); image.onload = () => resolve(); image.onerror = () => reject(new Error(`Recruitment artwork failed to load: ${path}`)); image.src = path;
  })));
}
