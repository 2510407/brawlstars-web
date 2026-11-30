import type { BrawlerData, GameData, Row } from '../../game/core/types';

export const NATIVE_INFO = { levelDivisor: 10, minimumPercentDamageBase: 450, minimumPercentDamagePerLevel: 50, millisecondsPerSecond: 1000, ticksPerSecond: 20, accumulatedStunSeconds: 1.5 } as const;
export interface BrawlerInfoData {
  build: GameData['build'];
  classes: { movement: number[]; reload: number[]; range: number[] };
  skillStats: Record<string, Row[]>;
  components: Record<string, Row[]>;
  traits: Record<string, Row[]>;
  actions: Record<string, Row[]>;
  projectileSkins: Record<string, Row>;
  healthCards: Record<string, Row>;
}
export interface StatLine { label: string; value: string }
type Kind = 'character' | 'skill' | 'projectile' | 'area' | 'status' | 'trait' | 'component' | 'card';
type Ref = { kind: Kind; row: Row; rows?: Row[] };
type Value = Ref | number | (Ref | number | null)[];
type Context = { brawler: BrawlerData; skill: Row; card: Row; level: number };

function field(row: Row, key: string) {
  const match = Object.keys(row).find(name => name.toLowerCase() === key.toLowerCase());
  if (!match) throw new Error(`Source field is unresolved: ${key}`);
  return row[match];
}
function integer(row: Row, key: string) {
  const raw = field(row, key);
  if (raw === '') return 0;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`Source integer is invalid: ${key}=${raw}`);
  return value;
}
function names(value: string) { return value.split(';').filter(Boolean); }
export function scaleNativeStat(value: number, level: number) { return value + Math.trunc(value / NATIVE_INFO.levelDivisor) * (level - 1); }
export function nativeClass(value: number, thresholds: number[], descending = false) {
  let index = 0;
  while (index < thresholds.length - 1 && (descending ? thresholds[index] > value : thresholds[index] < value)) index++;
  return index;
}

export class BrawlerInfo {
  readonly unresolved = new Map<string, { id: string; field: string; reason: string }>();
  private areas: Record<string, Row>;
  constructor(readonly game: GameData, readonly source: BrawlerInfoData, readonly texts: Record<string, string>) {
    if (source.build.sha !== game.build.sha) throw new Error('Brawler information belongs to a different APK build');
    this.areas = Object.fromEntries(game.areas.map(area => [area.Name, area]));
  }
  private attempt<T>(brawler: BrawlerData, name: string, operation: () => T): T | null {
    try { return operation(); }
    catch (error) { this.unresolved.set(`${brawler.id}:${name}`, { id: brawler.id, field: name, reason: error instanceof Error ? error.message : String(error) }); return null; }
  }
  private localize(key: string) {
    const value = this.texts[key];
    if (value === undefined) throw new Error(`Native localization is unresolved: ${key}`);
    return value.replace(/\\n/g, '\n');
  }
  private reference(kind: Kind, name: string): Ref {
    const row = kind === 'skill' ? this.game.schemas?.skills[name] : kind === 'character' ? this.game.schemas?.characters[name] : kind === 'projectile' ? this.game.schemas?.projectiles[name] : kind === 'area' ? this.areas[name] : kind === 'status' ? this.game.schemas?.statuses?.[name] : kind === 'trait' ? this.source.traits[name]?.[0] : this.source.components[name]?.[0];
    if (!row) throw new Error(`Native ${kind} reference is unresolved: ${name}`);
    return { kind, row, rows: kind === 'component' ? this.source.components[name] : undefined };
  }
  private property(node: Ref, key: string): Value {
    const lower = key.toLowerCase();
    const links: Partial<Record<Kind, Record<string, [Kind, string]>>> = {
      character: { weaponskill: ['skill', 'WeaponSkill'], ultiskill: ['skill', 'UltimateSkill'], component: ['component', 'Components'], statuseffect: ['status', 'StatusEffect'] },
      skill: { secondaryskill: ['skill', 'SecondarySkill'], projectile: ['projectile', 'Projectiles'], summonedcharacter: ['character', 'SummonedCharacters'], areaeffect: ['area', 'AreaEffectObject'], areaeffectobject2: ['area', 'AreaEffectObject2'] },
      projectile: { spawnareaeffectobject: ['area', 'SpawnAreaEffectObject'], spawnareaeffectobject2: ['area', 'SpawnAreaEffectObject2'], chainareaeffect: ['area', 'ChainAreaEffect'] },
      area: { chainareaeffect: ['area', 'ChainAreaEffect'], statuseffectenemy: ['status', 'StatusEffectEnemy'] },
      card: { skill: ['skill', 'Skill'], character: ['character', 'Target'] }
    };
    if (node.kind === 'component') {
      const columns: Record<string, [Kind, string]> = { areaeffect: ['area', 'AreaEffects'], trait: ['trait', 'Traits'], statuseffect: ['status', 'StatusEffects'], skill: ['skill', 'Skills'], projectile: ['projectile', 'Projectiles'] };
      if (lower === 'value' || lower === 'values') return node.rows!.flatMap(row => row.Values ? names(row.Values).map(Number) : [null]);
      const link = columns[lower];
      if (!link) throw new Error(`Native component property is unresolved: ${key}`);
      return node.rows!.flatMap(row => row[link[1]] ? names(row[link[1]]).map(name => this.reference(link[0], name)) : [null]);
    }
    if (node.kind === 'projectile' && lower === 'component') {
      const skin = this.source.projectileSkins[node.row.Name];
      if (!skin || skin.LogicProjectile !== node.row.Name) throw new Error(`Default projectile skin is unresolved: ${node.row.Name}`);
      return names(skin.Components).map(name => this.reference('component', name));
    }
    const link = links[node.kind]?.[lower];
    if (link) return names(field(node.row, link[1])).map(name => this.reference(link[0], name));
    if (node.kind === 'status' && lower === 'duration') return integer(node.row, 'DurationTicks');
    if (node.kind === 'area' && lower === 'innerradiusdamage') return Math.trunc(integer(node.row, 'Damage') * integer(node.row, 'InnerRadiusDamagePercent') / 100);
    if (node.kind === 'skill' && lower === 'totalrange') {
      const projectile = names(node.row.Projectiles)[0];
      const source = projectile ? this.game.schemas?.projectiles[projectile] : undefined;
      if (source?.TravelType) throw new Error(`Projectile-specific range requires native binding: ${source.Name}`);
      return integer(node.row, 'CastingRange');
    }
    if (node.kind === 'skill' && lower === 'levelscaledholdtoshootdamagepersecond') {
      const interval = integer(node.row, 'MsBetweenAttacks');
      if (interval <= 0) throw new Error('Held attack interval is invalid');
      return integer(node.row, 'Damage') * Math.trunc(NATIVE_INFO.millisecondsPerSecond / interval);
    }
    return integer(node.row, key);
  }
  expression(expression: string, context: Context): number {
    const parts = expression.replace(/^<!|>$/g, '').split('.');
    const root = parts.shift()!.toLowerCase();
    if (!['character', 'card', 'skill'].includes(root)) throw new Error(`Native expression root is unresolved: ${root}`);
    let value: Value = root === 'character' ? { kind: 'character', row: context.brawler.character } : root === 'card' ? { kind: 'card', row: context.card } : { kind: 'skill', row: context.skill };
    for (const part of parts) {
      const token = /^(\w+)(?:\[(\d+)\])?$/.exec(part);
      if (!token) throw new Error(`Native expression syntax is unresolved: ${part}`);
      const key = token[1], lower = key.toLowerCase();
      if (Array.isArray(value)) { if (value[0] === null || value[0] === undefined) throw new Error(`Native expression has an empty reference: ${part}`); value = value[0]; }
      if (typeof value === 'number') {
        if (lower === 'scalestattolevel') value = scaleNativeStat(value, context.level);
        else if (lower === 'reducefrom100') value = 100 - value;
        else if (lower === 'addto100') value += 100;
        else if (lower === 'ticksasseconds') value /= NATIVE_INFO.ticksPerSecond;
        else if (lower === 'msasseconds') value /= NATIVE_INFO.millisecondsPerSecond;
        else if (lower === 'scaleweapondamagelevel') value = Math.trunc(value * integer(context.brawler.weapon, 'Damage') / 100);
        else throw new Error(`Native expression modifier is unresolved: ${key}`);
      } else value = this.property(value, key);
      if (token[2] !== undefined) {
        if (!Array.isArray(value)) throw new Error(`Native expression index is unresolved: ${part}`);
        const selected: Ref | number | null | undefined = value[Number(token[2])];
        if (selected === null || selected === undefined) throw new Error(`Native expression index is unresolved: ${part}`);
        value = selected;
      }
    }
    if (Array.isArray(value)) { const first = value[0]; if (first === null || first === undefined) throw new Error('Native expression resolved an empty slot'); value = first; }
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`Native expression does not resolve to a scalar: ${expression}`);
    return value;
  }
  private burst(skill: Row) {
    const interval = integer(skill, 'MsBetweenAttacks'), active = Math.max(1, integer(skill, 'ActiveTime'));
    return Math.max(1, integer(skill, 'NumBulletsInOneAttack')) * (interval > 0 ? Math.trunc(active / interval) : 1);
  }
  private multiply(value: number, count: number) {
    return count > 1 ? this.localize('TID_HERO_INFO_ATTACK_DAMAGE_MULTIPLIER').replace('<AMMO>', String(count)).replace('<DAMAGE>', String(value)) : String(value);
  }
  private category(value: number, kind: keyof BrawlerInfoData['classes']) {
    const index = nativeClass(value, this.source.classes[kind], kind === 'reload');
    return this.localize(`TID_HERO_INFO_${kind === 'range' ? 'RANGE' : 'SPEED'}_${index}`);
  }
  private macro(key: string, context: Context): string | number {
    const { skill } = context;
    const labels: Record<string, string> = { '@DamageLabel': 'TID_HERO_INFO_ATTACK_DAMAGE', '@CriticalDamageLabel': 'TID_STAT_CRITICAL_DAMAGE_LABEL', '@RangeLabel': 'TID_HERO_INFO_ATTACK_RANGE', '@ReloadLabel': 'TID_HERO_INFO_ATTACK_SPEED', '@UltiUsesLabel': 'TID_STAT_ULTI_USES' };
    if (labels[key]) return this.localize(labels[key]);
    if (key === '@RangeValue') return this.category(this.expression('<!skill.totalRange>', context), 'range');
    if (key === '@ReloadValue') return this.category(integer(skill, 'RechargeTime'), 'reload');
    if (key === '@UltiUsesValue') return integer(context.brawler.character, 'UltiUses');
    throw new Error(`Native stat macro is unresolved: ${key}`);
  }
  private format(value: number, format: string, context: Context) {
    if (!format) return String(value);
    if (format === '@BulletMultiplierFormat') return this.multiply(value, this.burst(context.skill));
    if (format === '@PercentFormat') return `${value}%`;
    if (format === '@SignedPercentFormat') return `${value > 0 ? '+' : ''}${value}%`;
    if (format === '@TicksAsSecondsFormat') return String(value / NATIVE_INFO.ticksPerSecond);
    if (format === '@RangeClassFormat') return this.category(value, 'range');
    throw new Error(`Native stat format is unresolved: ${format}`);
  }
  private legacyDamage(context: Context) {
    const { skill, brawler } = context;
    if (integer(skill, 'PercentDamage') > 0) return this.localize('TID_PERCENT_DAMAGE_STAT_DESC').replace('<PERCENT>', String(integer(skill, 'PercentDamage'))).replace('<MIN_DAMAGE>', String(NATIVE_INFO.minimumPercentDamageBase + NATIVE_INFO.minimumPercentDamagePerLevel * context.level));
    const area = this.areas[skill.AreaEffectObject];
    let value = area && integer(area, 'Damage') > 0 ? integer(area, 'Damage') : integer(skill, 'Damage');
    if (skill.HoldToShoot.toLowerCase() === 'true') {
      const interval = integer(skill, 'MsBetweenAttacks');
      if (interval <= 0) throw new Error('Held attack interval is invalid');
      value *= Math.trunc(NATIVE_INFO.millisecondsPerSecond / interval);
    }
    if (skill === brawler.weapon && brawler.character.UniqueProperty === 'IS_ROCK') {
      const collision = this.expression('<!character.component[0].values[3]>', context);
      const status = this.reference('status', names(skill.ActivationSelfStatusEffects)[0]);
      value = collision + Math.trunc(collision * integer(status.row, 'DamageBoostPercent') / 100);
    } else if (skill === brawler.weapon && brawler.character.UniqueProperty === 'IS_ATTRACTOR') {
      value = this.expression('<!skill.projectile.component[0].values[2]>', context);
    }
    return this.multiply(scaleNativeStat(Math.abs(value), context.level), this.burst(skill));
  }
  summary(brawler: BrawlerData) {
    const context = { brawler, skill: brawler.weapon, card: brawler.attackCard!, level: 1 };
    const custom = this.source.skillStats[brawler.weapon.SkillInfoStats]?.find(row => row.SummaryValue);
    return {
      health: String(integer(brawler.character, 'Hitpoints')),
      attack: this.attempt(brawler, 'summary.attack', () => custom ? this.format(this.expression(custom.SummaryValue, context), custom.SummaryFormat, context) : this.legacyDamage(context)),
      superName: this.localize(brawler.superCard!.TID)
    };
  }
  description(brawler: BrawlerData, superSkill: boolean) {
    const skill = superSkill ? brawler.super : brawler.weapon, card = superSkill ? brawler.superCard! : brawler.attackCard!;
    return this.attempt(brawler, `description.${superSkill ? 'super' : 'attack'}`, () => {
      const variant = ['IS_JESTER', 'IS_ATTACHER', 'IS_STACKER'].includes(brawler.character.UniqueProperty) && skill.CustomString;
      let text = this.localize((variant || card.TID) + '_DESC');
      const context = { brawler, skill, card, level: 1 };
      text = text.replace(/<![^>]+>/g, expression => String(this.expression(expression, context)));
      const projectile = this.game.schemas?.projectiles[names(skill.Projectiles)[0]];
      const area = projectile && this.areas[projectile.SpawnAreaEffectObject];
      const legacy: Record<string, () => number> = {
        time: () => area ? Math.trunc(integer(area, 'TimeMs') / 1000) : Math.trunc(integer(skill, 'ActiveTime') / 1000),
        num: () => integer(skill, 'MsBetweenAttacks'),
        accumulatedStun: () => NATIVE_INFO.accumulatedStunSeconds,
        damageDecayChain: () => 100 - integer(this.game.schemas!.projectiles[projectile!.ChainBullet], 'DamagePercentStart')
      };
      if (projectile?.UniqueProperty === '12') {
        legacy.VALUE1 = () => Math.trunc(integer(projectile, 'CustomUniquePropertyValue') / NATIVE_INFO.ticksPerSecond);
        legacy.VALUE2 = () => integer(card, 'Value2');
      } else if (projectile?.UniqueProperty === '14') {
        legacy.VALUE1 = () => integer(card, 'Value');
      }
      if (integer(brawler.character, 'PowerLevelsType') === 2 && superSkill) {
        legacy.lvl3DamageBuff = () => {
          const first = this.reference('skill', skill.SecondarySkill2).row;
          const second = this.reference('skill', skill.SecondarySkill3).row;
          const base = integer(first, 'Damage');
          if (base <= 0) throw new Error('Native staged damage denominator is invalid');
          return Math.trunc(100 * integer(second, 'Damage') / base) - 100;
        };
      }
      const directArea = this.areas[skill.AreaEffectObject], secondArea = this.areas[skill.AreaEffectObject2];
      if (superSkill && directArea && integer(directArea, 'TimeMs') > 0) legacy.VALUE1 = () => Math.trunc(integer(directArea, 'TimeMs') / NATIVE_INFO.millisecondsPerSecond);
      if (superSkill && brawler.character.UniqueProperty === 'IS_MEEPLE' && area) legacy.VALUE1 = () => Math.trunc(integer(area, 'TimeMs') / NATIVE_INFO.millisecondsPerSecond);
      if (!superSkill && secondArea?.Type === 'WeakSpotAttack') legacy.VALUE1 = () => integer(secondArea, 'CustomValue');
      if (!superSkill && brawler.character.UniqueProperty === 'IS_DOMAIN') {
        const ownedArea = this.areas[directArea?.ChainAreaEffect];
        if (!ownedArea) throw new Error('Native domain area is unresolved');
        const status = this.reference('status', ownedArea.StatusEffectSelf).row;
        legacy.VALUE1 = () => integer(status, 'SpeedBoostPercent');
        legacy.VALUE2 = () => integer(status, 'DamageBoostPercent');
      }
      if (superSkill && brawler.character.UniqueProperty === 'IS_DAREDEVIL') {
        legacy.VALUE1 = () => Math.trunc(integer(skill, 'CastingTime') / (NATIVE_INFO.millisecondsPerSecond / NATIVE_INFO.ticksPerSecond)) / NATIVE_INFO.ticksPerSecond;
        legacy.VALUE2 = () => this.expression('<!character.component[0].values[0].ticksAsSeconds>', context);
      }
      if (superSkill && brawler.character.UniqueProperty === 'SKATER' && secondArea) {
        const blast = this.areas[secondArea.ChainAreaEffect];
        if (!blast) throw new Error('Native skater blast area is unresolved');
        const enemyStatus = this.reference('status', blast.StatusEffectEnemy).row;
        const selfStatus = this.reference('status', secondArea.StatusEffectSelf).row;
        legacy.VALUE1 = () => scaleNativeStat(this.statusDamage(enemyStatus), context.level);
        legacy.VALUE2 = () => integer(enemyStatus, 'DurationTicks') / NATIVE_INFO.ticksPerSecond;
        legacy.VALUE3 = () => integer(selfStatus, 'AmmoReducePercent');
      }
      if (brawler.character.UniqueProperty === 'IS_FUTURE_GIRL') {
        if (superSkill) {
          const turret = this.reference('character', names(skill.SummonedCharacters)[0]).row;
          const fieldArea = this.areas[turret.AreaEffect];
          if (!fieldArea) throw new Error('Native shield generator area is unresolved');
          legacy.VALUE = () => integer(this.reference('status', fieldArea.StatusEffectSelf).row, 'DamagePercentRedirectToSource');
        } else {
          const action = this.source.actions[projectile?.OnAllyHitActions ?? '']?.[0];
          if (!action || action.Type !== 'GiveConsumableShield_Ally') throw new Error('Native ally shield action is unresolved');
          const trait = names(brawler.character.Traits).flatMap(name => this.source.traits[name] ?? []).find(row => row.Type === 'AddConsumableShieldWhenDealingDamage');
          legacy.DAMAGE = () => scaleNativeStat(integer(skill, 'Damage'), context.level);
          legacy.SHIELD_GIVE = () => scaleNativeStat(Number(names(action.Values)[0]), context.level);
          legacy.SHIELD_GAIN = () => scaleNativeStat(trait ? Math.trunc(Number(names(trait.Value)[0]) * integer(skill, 'Damage') / 100) : 0, context.level);
        }
      }
      text = text.replace(/<([^>]+)>/g, (tag, name) => {
        if (/^c[0-9a-f]+$|^\/c$/i.test(name)) return tag;
        const resolve = legacy[name];
        if (!resolve) throw new Error(`Native description token is unresolved: ${tag}`);
        return String(resolve());
      });
      return text;
    });
  }
  private statusDamage(status: Row) {
    const interval = integer(status, 'TriggerRate');
    const initial = status.TriggerOnFirstTick.toLowerCase() === 'true' ? 1 : 0;
    const count = Math.max(0, initial + (interval > 0 ? Math.trunc(integer(status, 'DurationTicks') / interval) : 0));
    return count * integer(status, 'Damage');
  }
  details(brawler: BrawlerData, superSkill: boolean): StatLine[] {
    const skill = superSkill ? brawler.super : brawler.weapon, card = superSkill ? brawler.superCard! : brawler.attackCard!;
    const context = { brawler, skill, card, level: 1 };
    const configured = this.source.skillStats[skill.SkillInfoStats];
    if (configured) return configured.flatMap((row, index) => {
      const line = this.attempt(brawler, `${skill.Name}.stat.${index}`, () => {
        const label = row.Label.startsWith('@') ? String(this.macro(row.Label, context)) : this.localize(row.Label);
        const value = row.Value.startsWith('@') ? String(this.macro(row.Value, context)) : this.format(this.expression(row.Value, context), row.Format, context);
        return { label, value };
      });
      return line ? [line] : [];
    });
    const result: StatLine[] = [];
    const damage = this.attempt(brawler, `${skill.Name}.damage`, () => this.legacyDamage(context));
    if (damage && damage !== '0') result.push({ label: this.localize(card.PowerNumberTID), value: damage });
    if (Number(skill.CastingRange) > 0) result.push({ label: this.localize('TID_HERO_INFO_ATTACK_RANGE'), value: this.category(Number(skill.CastingRange), 'range') });
    if (!superSkill && Number(skill.RechargeTime) > 0) result.push({ label: this.localize('TID_HERO_INFO_ATTACK_SPEED'), value: this.category(Number(skill.RechargeTime), 'reload') });
    return result;
  }
  speed(brawler: BrawlerData) { return this.category(integer(brawler.character, 'Speed'), 'movement'); }
}
