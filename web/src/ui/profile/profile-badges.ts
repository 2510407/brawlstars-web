import type { BrawlerData } from '../../game/core/types';
import { loadVerifiedJson } from '../../platform/data/verified-json';
import { NativeUI, type NativeData } from '../core/native';
import { profileTrophyTier } from '../progression/native-trophy-tier';
import { PROFILE_BADGES_BUILD } from './profile-badges-build';

const ROOT = 'trophy_tier_icon';

export class ProfileBadges {
  private readonly graphics = new Map<string, NativeUI>();

  constructor(private readonly data: NativeData, roster: readonly BrawlerData[]) {
    if (data.source.sourceSha256 !== PROFILE_BADGES_BUILD.source.sceneSha256 || data.source.unresolved.length
      || roster.length !== PROFILE_BADGES_BUILD.emblems || Object.keys(data.exports).length !== roster.length + 1) {
      throw new Error('Profile badge source changed');
    }
    for (const name of [ROOT, ...roster.map(brawler => brawler.character.EmblemExportName)]) {
      const clip = data.clips[data.exports[name]];
      if (!clip || clip.frames.length !== PROFILE_BADGES_BUILD.frames) throw new Error(`Profile badge frames missing: ${name}`);
    }
  }

  static async load(roster: readonly BrawlerData[]) {
    return new ProfileBadges(await loadVerifiedJson<NativeData>(PROFILE_BADGES_BUILD.graph), roster);
  }

  forBrawler(brawler: BrawlerData) {
    const name = brawler.character.EmblemExportName;
    let graphic = this.graphics.get(name);
    if (graphic) return graphic;
    const ids = new Set<number>();
    const visit = (id: number) => {
      if (ids.has(id)) return;
      ids.add(id);
      for (const child of this.data.clips[id]?.children ?? []) visit(child);
    };
    if (this.data.exports[name] === undefined) throw new Error(`Profile emblem is missing: ${name}`);
    visit(this.data.exports[ROOT]); visit(this.data.exports[name]);
    const select = <T>(entries: Record<number, T>) => Object.fromEntries(Object.entries(entries).filter(([id]) => ids.has(Number(id))));
    const shapes = select(this.data.shapes);
    const textures = new Set(Object.values(shapes).flatMap(commands => commands.map(command => command.texture)));
    graphic = new NativeUI({ ...this.data, exports: { [ROOT]: this.data.exports[ROOT], [name]: this.data.exports[name] },
      clips: select(this.data.clips), shapes, texts: select(this.data.texts), modifiers: select(this.data.modifiers),
      textures: Object.fromEntries(Object.entries(this.data.textures).filter(([id]) => textures.has(Number(id)))) });
    this.graphics.set(name, graphic);
    return graphic;
  }
}

export function profileBadgeState(brawler: BrawlerData, trophies: number) {
  if (!Number.isSafeInteger(trophies) || trophies < 0) throw new Error('Profile badge trophies are invalid');
  const tier = profileTrophyTier(trophies), prestige = Math.floor(trophies / 1000);
  return {
    frames: new Map([[ROOT, tier], [ROOT + '/brawler_ph', tier]]),
    symbols: new Map([[ROOT + '/brawler_ph', brawler.character.EmblemExportName]]),
    text: new Map([[ROOT + '/tier/txt', String(prestige)]]),
    hidden: new Set(prestige ? [] : [ROOT + '/tier']),
  };
}
