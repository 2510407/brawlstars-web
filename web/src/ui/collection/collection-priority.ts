export interface NativeQuestPriorityCounts { count24: number; count28: number }
export interface NativeQuestPriorityRecord {
  brawlerIds: readonly string[];
  status153: number;
}
export interface CompleteNativeQuestSource {
  complete: true;
  records: readonly NativeQuestPriorityRecord[];
}

export function deriveNativeQuestPriorityCounts(source?: CompleteNativeQuestSource | null): ReadonlyMap<string, NativeQuestPriorityCounts> | null {
  if (!source?.complete) return null;
  const counts = new Map<string, NativeQuestPriorityCounts>();
  for (const record of source.records) {
    if (!Number.isInteger(record.status153) || record.status153 < 0 || record.status153 > 255) throw new Error('Invalid native quest status byte +153');
    for (const id of record.brawlerIds) {
      const pair = counts.get(id) ?? { count24: 0, count28: 0 };
      if (record.status153 !== 0) pair.count24++;
      else pair.count28++;
      counts.set(id, pair);
    }
  }
  return counts;
}

export function compareNativeQuestPriority(a: NativeQuestPriorityCounts, b: NativeQuestPriorityCounts) {
  const totalA = a.count24 + a.count28, totalB = b.count24 + b.count28;
  if (totalA >= 3 && totalB >= 3) return b.count24 - a.count24;
  if (totalA !== totalB) return totalB - totalA;
  return b.count24 - a.count24;
}

function stablePriority<T>(items: readonly T[], compare: (a: T, b: T) => number) {
  return items.map((value, index) => ({ value, index }))
    .sort((a, b) => compare(a.value, b.value) || a.index - b.index)
    .map(entry => entry.value);
}

export function applyCollectionPriorityPasses<T extends { id: string }>(
  baseSorted: readonly T[],
  preferences: { questsEnabled: boolean; favoritesEnabled: boolean; favoriteBrawlerIds: readonly string[] },
  questCounts: ReadonlyMap<string, NativeQuestPriorityCounts> | null,
): T[] {
  let result = [...baseSorted];
  if (preferences.questsEnabled && questCounts) {
    result = stablePriority(result, (a, b) => compareNativeQuestPriority(
      questCounts.get(a.id) ?? { count24: 0, count28: 0 },
      questCounts.get(b.id) ?? { count24: 0, count28: 0 },
    ));
  }
  if (preferences.favoritesEnabled) {
    const favorites = new Set(preferences.favoriteBrawlerIds);
    result = stablePriority(result, (a, b) => Number(favorites.has(b.id)) - Number(favorites.has(a.id)));
  }
  return result;
}
