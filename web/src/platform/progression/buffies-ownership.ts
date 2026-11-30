import { BUFFIES_DELIVERY_BUILD, validateBuffiesDeliveryCatalogue, type BuffiesDeliveryCard, type BuffiesDeliveryCatalogue } from './buffies-delivery';

export const BUFFIES_OWNERSHIP_BUILD = {
  fingerprint: BUFFIES_DELIVERY_BUILD.sha,
  commodityByMeta: { 13: 30, 15: 29, 16: 31 },
  ownedValues: [1, 2], initialGrant: 1, minimumValue: -0x80000000, maximumValue: 0x7fffffff,
} as const;
export interface BuffiesOwnershipEntry { dataId: number; commodity: number; value: number }
export interface BuffiesOwnership { build: string; entries: BuffiesOwnershipEntry[] }
export function ownsBuffieValue(value: number) { return value === 1 || value === 2; }
const cardId = (card: BuffiesDeliveryCard) => BUFFIES_DELIVERY_BUILD.cardTable * BUFFIES_DELIVERY_BUILD.dataClassScale + card.index;

export function readBuffiesOwnership(value: unknown, catalogue: BuffiesDeliveryCatalogue): BuffiesOwnership {
  validateBuffiesDeliveryCatalogue(catalogue);
  if (value === undefined) return { build: BUFFIES_OWNERSHIP_BUILD.fingerprint, entries: [] };
  if (!value || typeof value !== 'object') throw new Error('Buffies ownership snapshot is invalid');
  const snapshot = value as BuffiesOwnership;
  if (snapshot.build !== BUFFIES_OWNERSHIP_BUILD.fingerprint || !Array.isArray(snapshot.entries) || snapshot.entries.length > catalogue.cards.length) throw new Error('Buffies ownership snapshot belongs to an incomplete or different build');
  const seen = new Set<number>();
  for (const entry of snapshot.entries) {
    const card = catalogue.cards.find(card => cardId(card) === entry?.dataId);
    if (!card || seen.has(entry.dataId) || entry.commodity !== BUFFIES_OWNERSHIP_BUILD.commodityByMeta[card.metaType]
      || !Number.isInteger(entry.value) || entry.value < BUFFIES_OWNERSHIP_BUILD.minimumValue || entry.value > BUFFIES_OWNERSHIP_BUILD.maximumValue) throw new Error('Buffies ownership commodity is unresolved');
    seen.add(entry.dataId);
  }
  return { build: snapshot.build, entries: snapshot.entries.map(entry => ({ ...entry })) };
}
export function grantBuffieOwnership(value: unknown, cardName: string, catalogue: BuffiesDeliveryCatalogue) {
  const snapshot = readBuffiesOwnership(value, catalogue), card = catalogue.cards.find(card => card.name === cardName);
  if (!card) throw new Error('Buffies ownership grant card is unresolved');
  const id = cardId(card), current = snapshot.entries.find(entry => entry.dataId === id);
  if (current) { if (!ownsBuffieValue(current.value)) current.value = BUFFIES_OWNERSHIP_BUILD.initialGrant; }
  else snapshot.entries.push({ dataId: id, commodity: BUFFIES_OWNERSHIP_BUILD.commodityByMeta[card.metaType], value: BUFFIES_OWNERSHIP_BUILD.initialGrant });
  return snapshot;
}
export function ownedBuffieCards(value: unknown, catalogue: BuffiesDeliveryCatalogue) {
  const snapshot = readBuffiesOwnership(value, catalogue);
  return new Set(catalogue.cards.filter(card => snapshot.entries.some(entry => entry.dataId === cardId(card) && ownsBuffieValue(entry.value))).map(card => card.name));
}
