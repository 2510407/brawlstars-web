import type { BrawlerData, Row } from '../../game/core/types';
import type { Profile } from '../../platform/profile/profile';

export interface RecordTier {
  row: Row;
  title: string;
  description: string;
  target: number;
  unresolved: string[];
}

export interface RecordGroup {
  id: string;
  heroId: string | null;
  heroName: string | null;
  tracker: string;
  tiers: RecordTier[];
}

const PLACEHOLDER = /<([A-Za-z][A-Za-z0-9_]*)>/g;
const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

function numberField(value: unknown, required: boolean): number | null {
  if (typeof value !== 'string' || value.trim() === '') return required ? null : 0;
  const normalized = value.trim();
  if (!NUMBER.test(normalized)) return null;
  const result = Number(normalized);
  return Number.isFinite(result) ? result : null;
}

function enabled(row: Row): boolean {
  return row.Name !== 'Name' && row.Name !== 'string' && !!row.Name && row.Disabled?.trim().toLowerCase() !== 'true';
}

function modeFamily(mode: string): string {
  if (mode === 'Showdown' || mode === 'DuoShowdown' || mode === 'TrioShowdown') return 'showcase';
  if (!mode) return 'global';
  return 'classic';
}

function groupId(row: Row, heroId: string | null): string {
  const grouping = row.Tracker?.trim() === 'hero_wins' ? 'hero_wins' : row.Groupings?.trim() || row.Name;
  const mode = row.TargetGameModes?.trim() || '';
  return `${heroId ?? 'account'}:${grouping}:${modeFamily(mode)}:${mode || 'global'}`;
}

function resolveText(tid: string, texts: Record<string, string>, values: Record<string, string>): { text: string; unresolved: string[] } {
  if (!tid || !Object.hasOwn(texts, tid)) return { text: '', unresolved: tid ? [`TID:${tid}`] : [] };
  const unresolved: string[] = [];
  const text = texts[tid].replace(PLACEHOLDER, (whole, key: string) => {
    const value = values[key];
    if (value === undefined || value === '') { unresolved.push(key); return whole; }
    return value;
  });
  return { text, unresolved: [...new Set(unresolved)] };
}

export function buildRecordsCatalogue(rows: readonly Row[], texts: Record<string, string>, roster: readonly BrawlerData[], modes: readonly Row[] = []): RecordGroup[] {
  const byHeroName = new Map(roster.map(brawler => [brawler.character.Name, brawler]));
  const activeRows = rows.filter(enabled);
  const candidates: { row: Row; hero: BrawlerData | null; target: number }[] = [];

  for (const row of activeRows) {
    const target = numberField(row.TrackerValue, true);
    const gameplayGoal = numberField(row.GameplayGoal, false);
    if (target === null || !Number.isSafeInteger(target) || target <= 0 || gameplayGoal === null) continue;
    const hero = row.TargetHero ? byHeroName.get(row.TargetHero) ?? null : null;
    if (row.TargetHero && !hero) continue;
    candidates.push({ row, hero, target });
  }

  const candidateNames = new Set(candidates.map(item => item.row.Name));
  const candidateByName = new Map(candidates.map(item => [item.row.Name, item]));
  const valid = new Set<string>();
  const state = new Map<string, 0 | 1 | 2>();
  const visit = (name: string, stack: string[]): boolean => {
    const mark = state.get(name) ?? 0;
    if (mark === 2) return valid.has(name);
    if (mark === 1) { for (const member of stack) valid.delete(member); valid.delete(name); return false; }
    const item = candidateByName.get(name);
    if (!item) return false;
    state.set(name, 1);
    const previous = item.row.PreviousTier?.trim();
    let ok = true;
    if (previous) {
      if (!candidateNames.has(previous)) ok = false;
      else {
        const prevItem = candidateByName.get(previous)!;
        ok = item.hero?.id === prevItem.hero?.id && item.row.TargetGameModes === prevItem.row.TargetGameModes
          && (!item.row.Groupings || !prevItem.row.Groupings || item.row.Groupings === prevItem.row.Groupings)
          && visit(previous, [...stack, name]);
      }
    }
    state.set(name, 2);
    if (ok) valid.add(name);
    return ok;
  };
  for (const item of candidates) visit(item.row.Name, []);

  const children = new Map<string, string[]>();
  for (const item of candidates) {
    if (!valid.has(item.row.Name)) continue;
    const previous = item.row.PreviousTier?.trim();
    if (previous) children.set(previous, [...(children.get(previous) ?? []), item.row.Name]);
  }

  const ambiguous = new Set<string>();
  for (const [parent, childNames] of children) if (childNames.length > 1) {
    const visitBranch = (name: string) => { if (ambiguous.has(name)) return; ambiguous.add(name); for (const child of children.get(name) ?? []) visitBranch(child); };
    let ancestor: string | undefined = parent;
    while (ancestor) { ambiguous.add(ancestor); ancestor = candidateByName.get(ancestor)?.row.PreviousTier || undefined; }
    for (const child of childNames) visitBranch(child);
  }

  const groups: RecordGroup[] = [];
  const seen = new Set<string>();
  const ordered = candidates.filter(item => valid.has(item.row.Name) && !ambiguous.has(item.row.Name));
  for (const item of ordered) {
    if (item.row.PreviousTier?.trim()) continue;
    const key = groupId(item.row, item.hero?.id ?? null);
    if (seen.has(key)) continue;
    const chain: typeof candidates = [];
    let current: typeof item | undefined = item;
    while (current && !ambiguous.has(current.row.Name)) {
      chain.push(current);
      const next: string | undefined = children.get(current.row.Name)?.[0];
      current = next ? candidateByName.get(next) : undefined;
    }
    if (!chain.length) continue;
    seen.add(key);
    const baseDescriptionTID = chain.find(entry => !!entry.row.DescriptionTID?.trim())?.row.DescriptionTID?.trim() ?? '';
    const tiers: RecordTier[] = chain.map(({ row, hero, target }) => {
      const substitutions: Record<string, string> = {
        ...(hero ? { BRAWLER: hero.name, Brawler: hero.name } : {}),
        ...(numberField(row.GameplayGoal, false) !== null && row.GameplayGoal ? { GameplayGoal: row.GameplayGoal } : {}),
        ...(numberField(row.TrackerValue, true) !== null ? { TrackerValue: row.TrackerValue, VALUE: row.TrackerValue } : {}),
      };
      for (const [token, column] of [['X', 'GameplayGoal'], ['Y', 'IntParam'], ['IntParam', 'IntParam'],
        ['TrackerIntParam', 'TrackerIntParam'], ['TimesPerMatch', 'TimesPerMatch']] as const)
        if (row[column] && numberField(row[column], true) !== null) substitutions[token] = row[column];
      const mode = modes.find(mode => mode.Name === row.TargetGameModes);
      if (mode?.TID && texts[mode.TID]) substitutions.GameMode = texts[mode.TID];
      const ticks = numberField(row.TicksCooldown, true);
      if (ticks !== null) substitutions.SecondsCooldown = new Intl.NumberFormat('en', { minimumFractionDigits: 1, maximumFractionDigits: 2 }).format(Math.fround(Math.fround(ticks) * Math.fround(.05)));
      const title = resolveText(row.TitleTID?.trim() ?? '', texts, substitutions);
      const description = resolveText(row.DescriptionTID?.trim() || baseDescriptionTID, texts, substitutions);
      const titleText = title.text;
      return { row, title: titleText, description: description.text, target, unresolved: [...new Set([...title.unresolved, ...description.unresolved])] };
    });
    groups.push({ id: key, heroId: item.hero?.id ?? null, heroName: item.hero?.name ?? null, tracker: item.row.Tracker?.trim() ?? '', tiers });
  }
  return groups;
}

export function recordGroupProgress(group: RecordGroup, profile: Profile): { value: number | null; target: number; completed: number | null } {
  const target = group.tiers.at(-1)?.target ?? 0;
  if (group.tracker !== 'hero_wins' || !group.heroId || profile.played !== profile.history.length || profile.wins !== profile.history.filter(entry => entry.victory).length) {
    return { value: null, target, completed: null };
  }
  const value = profile.history.filter(entry => entry.victory && entry.brawler === group.heroId).length;
  const completed = group.tiers.filter(tier => tier.target <= value).length;
  return { value, target, completed };
}
