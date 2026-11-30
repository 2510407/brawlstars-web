export const CURRENT_COLLECTION_SORT_ORDER = [0, 1, 2, 3, 4, 5, 10, 7, 8, 9] as const;
export type CurrentCollectionSort = typeof CURRENT_COLLECTION_SORT_ORDER[number];
export const CURRENT_COLLECTION_SORT_LABELS: Record<CurrentCollectionSort, string> = {
  0: 'TID_HERO_SORTING_RARITY', 1: 'TID_HERO_SORTING_RARITY_DESC',
  2: 'TID_HERO_SORTING_TROPHIES_DESC', 3: 'TID_HERO_SORTING_TROPHIES',
  4: 'TID_HERO_SORTING_RANKUP', 5: 'TID_HERO_SORTING_POWER_DESC',
  10: 'TID_HERO_SORTING_POWER_ASC', 7: 'TID_HERO_SORTING_NAME',
  8: 'TID_HERO_SORTING_HAS_NEW_STUFF', 9: 'TID_HERO_SORTING_BY_CLASS',
};
export type CatalogueCollectionSort = 0 | 1 | 2 | 3 | 7;
export function isCatalogueCollectionSort(value: number): value is CatalogueCollectionSort {
  return value === 0 || value === 1 || value === 2 || value === 3 || value === 7;
}
export interface CurrentCollectionSortKey {
  rarity: number;
  sortOrder: number;
  trophies: number;
  power: number;
  secondaryPower: number;
  hasSpecialPower: boolean;
  rankProgress: number;
  name: string;
  hasNewStuff: boolean;
}

const cmp = (a: number, b: number) => a === b ? 0 : a < b ? -1 : 1;
const bytes = new TextEncoder();

function compareNames(a: string, b: string) {
  const aa = bytes.encode(a.split('\0', 1)[0]), bb = bytes.encode(b.split('\0', 1)[0]);
  for (let i = 0; i < Math.min(aa.length, bb.length); i++) {
    if (aa[i] !== bb[i]) return cmp(aa[i], bb[i]);
    if (aa[i] === 0) return 0;
  }
  return cmp(aa.length, bb.length);
}

export function compareCatalogueCollection(a: Pick<CurrentCollectionSortKey, 'rarity' | 'sortOrder' | 'trophies' | 'name'>, b: Pick<CurrentCollectionSortKey, 'rarity' | 'sortOrder' | 'trophies' | 'name'>, sort: CatalogueCollectionSort) {
  const rarity = () => cmp(a.rarity, b.rarity) || cmp(a.sortOrder, b.sortOrder);
  switch (sort) {
    case 0: return rarity();
    case 1: return cmp(b.rarity, a.rarity) || cmp(a.sortOrder, b.sortOrder);
    case 2: return cmp(b.trophies, a.trophies) || rarity();
    case 3: return cmp(a.trophies, b.trophies) || rarity();
    case 7: return compareNames(a.name, b.name);
  }
}

export function compareCurrentCollection(a: CurrentCollectionSortKey, b: CurrentCollectionSortKey, sort: CurrentCollectionSort) {
  if (isCatalogueCollectionSort(sort)) return compareCatalogueCollection(a, b, sort);
  const rarity = () => cmp(a.rarity, b.rarity) || cmp(a.sortOrder, b.sortOrder);
  switch (sort) {
    case 9: return rarity();
    case 4: return cmp(a.rankProgress, b.rankProgress) || rarity();
    case 5: case 10: {
      const direction = sort === 5 ? -1 : 1;
      return direction * (cmp(a.power, b.power) || cmp(a.secondaryPower, b.secondaryPower))
        || cmp(Number(b.hasSpecialPower), Number(a.hasSpecialPower)) || rarity();
    }
    case 8: return cmp(Number(b.hasNewStuff), Number(a.hasNewStuff)) || rarity();
    default: throw new Error('Unknown current collection sort');
  }
}
