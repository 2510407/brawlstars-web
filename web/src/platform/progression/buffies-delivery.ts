import type { Row } from '../../game/core/types';
import { NativeDeliveryReader, NativeDeliveryWriter, nativeBytes, nativeHex, type NativeOfferItem } from '../data/native-delivery';

export const BUFFIES_DELIVERY_BUILD = {
  version: '70.647.1', sha: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2',
  apk: '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88',
  catalogue: 'b5c3c3ca03c69dda262b694fdb41b1f25bb6f522212f166ddce3f1f4faef657b',
  notificationType: 100, cardItem: 5, skinItem: 4, cardTable: 23, skinTable: 29, machineTable: 126,
  dataClassScale: 1_000_000,
  buddyType: 323, categories: { 13: 'gadget', 15: 'starr_power', 16: 'hypercharge' },
  tableCounts: { cards: 1551, skins: 1946, skin_confs: 1834, characters: 482, buddy_shop: 11 },
  nativeStringLimit: 900000,
} as const;
export const BUFFIES_INBOX_POLICY = { maximumRewards: 16, maximumReceipts: 128, maximumHexBytes: 1_048_576 } as const;
export interface BuffiesNotification {
  identifier: number; viewed: boolean; field16: number; message: string | null; field48: number;
  rewards: (NativeOfferItem | null)[];
}
export type BuffiesCategory = typeof BUFFIES_DELIVERY_BUILD.categories[keyof typeof BUFFIES_DELIVERY_BUILD.categories];
export interface BuffiesDeliveryCard { name: string; index: number; machine: string; character: string; metaType: 13 | 15 | 16; kind: BuffiesCategory; skin: string; skinIndex: number }
export interface BuffiesDeliverySkin { name: string; index: number; machine: string; character: string; skin: Row; conf: Row; characterData: Row }
export interface BuffiesDeliveryCatalogue {
  build: { version: string; sha: string }; apkSha256: string; catalogueSha256: string;
  tableCounts: Record<keyof typeof BUFFIES_DELIVERY_BUILD.tableCounts, number>;
  machines: { name: string; index: number }[]; cards: BuffiesDeliveryCard[]; skins: BuffiesDeliverySkin[];
}
export interface PreparedBuffiesResult {
  notification: BuffiesNotification; machine: string; kind: BuffiesCategory | 'skin';
  card: BuffiesDeliveryCard | null; skin: BuffiesDeliverySkin; dataId: number;
}
export interface BuffiesInbox { version: 1; build: string; notifications: string[] }
const indexIn = (value: unknown, size: number): value is number => Number.isInteger(value) && Number(value) >= 0 && Number(value) < size;

export function decodeBuffiesNotification(bytes: Uint8Array): BuffiesNotification {
  const reader = new NativeDeliveryReader(bytes);
  const identifier = reader.integer(), viewed = reader.boolean(), field16 = reader.integer();
  const message = reader.string(BUFFIES_DELIVERY_BUILD.nativeStringLimit), field48 = reader.vint();
  const rewards = reader.list(() => reader.boolean() ? { field0: reader.vint(), field4: reader.vint(), data: reader.reference(), field16: reader.vint() } : null);
  reader.finish();
  if (rewards.length > BUFFIES_INBOX_POLICY.maximumRewards) throw new Error('Buffies notification exceeds the supported reward slots');
  return { identifier, viewed, field16, message, field48, rewards };
}
export function encodeBuffiesNotification(record: BuffiesNotification) {
  if (record.rewards.length > BUFFIES_INBOX_POLICY.maximumRewards) throw new Error('Buffies notification exceeds the supported reward slots');
  const writer = new NativeDeliveryWriter(); writer.integer(record.identifier); writer.boolean(record.viewed); writer.integer(record.field16);
  writer.string(record.message, BUFFIES_DELIVERY_BUILD.nativeStringLimit); writer.vint(record.field48);
  writer.list(record.rewards, item => {
    writer.boolean(item !== null);
    if (item !== null) { writer.vint(item.field0); writer.vint(item.field4); writer.reference(item.data); writer.vint(item.field16); }
  });
  return writer.finish();
}

export function validateBuffiesDeliveryCatalogue(data: BuffiesDeliveryCatalogue) {
  const build = BUFFIES_DELIVERY_BUILD;
  if (!data || data.build?.version !== build.version || data.build.sha !== build.sha || data.apkSha256 !== build.apk || data.catalogueSha256 !== build.catalogue) throw new Error('Buffies delivery catalogue belongs to a different build');
  if (Object.entries(build.tableCounts).some(([table, count]) => data.tableCounts?.[table as keyof typeof build.tableCounts] !== count)
      || data.machines?.length !== 11 || data.cards?.length !== 99 || data.skins?.length !== 132) throw new Error('Buffies delivery catalogue is incomplete');
  for (const [rows, count] of [[data.machines, build.tableCounts.buddy_shop], [data.cards, build.tableCounts.cards], [data.skins, build.tableCounts.skins]] as const) {
    if (new Set(rows.map(r => r.name)).size !== rows.length || new Set(rows.map(r => r.index)).size !== rows.length
        || rows.some(r => typeof r.name !== 'string' || !r.name || !indexIn(r.index, count))) throw new Error('Buffies delivery catalogue has invalid or duplicate indices');
  }
  for (const skin of data.skins) {
    if (!data.machines.some(m => m.name === skin.machine) || skin.skin?.Name !== skin.name || skin.skin.Conf !== skin.conf?.Name
        || typeof skin.conf?.Character !== 'string' || skin.conf.Character.split(';')[0] !== skin.character || skin.characterData?.Name !== skin.character) throw new Error(`Buffies delivery skin is incomplete: ${skin.name}`);
  }
  for (const card of data.cards) {
    const skin = data.skins.find(s => s.index === card.skinIndex);
    if (!(card.metaType in build.categories) || build.categories[card.metaType] !== card.kind || !data.machines.some(m => m.name === card.machine)
        || skin?.name !== card.skin || skin.machine !== card.machine || !card.character) throw new Error(`Buffies delivery card is incomplete: ${card.name}`);
  }
  for (const machine of data.machines) if (data.cards.filter(c => c.machine === machine.name).length !== 9 || data.skins.filter(s => s.machine === machine.name).length !== 12) throw new Error('Buffies delivery machine is incomplete');
}

export function resolveBuffiesNotification(bytes: Uint8Array, catalogue: BuffiesDeliveryCatalogue): PreparedBuffiesResult {
  validateBuffiesDeliveryCatalogue(catalogue);
  const notification = decodeBuffiesNotification(bytes);
  if (notification.identifier < 0) throw new Error('Buffies notification identifier is invalid');
  let firstCard: BuffiesDeliveryCard | null = null, firstSkin: BuffiesDeliverySkin | null = null;
  for (const item of notification.rewards) {
    if (item === null) continue;
    if (item.field0 === BUFFIES_DELIVERY_BUILD.cardItem) {
      const card = catalogue.cards.find(c => c.index === item.field16);
      if (!card) throw new Error(`Buffies delivery card is unresolved: ${item.field16}`);
      firstCard ??= card;
    } else if (item.field0 === BUFFIES_DELIVERY_BUILD.skinItem) {
      const skin = catalogue.skins.find(s => s.index === item.field16);
      if (!skin) throw new Error(`Buffies delivery skin is unresolved: ${item.field16}`);
      firstSkin ??= skin;
    } else throw new Error(`Unsupported Buffies reward item: ${item.field0}`);
  }
  if (firstCard) return { notification, machine: firstCard.machine, kind: firstCard.kind, card: firstCard, skin: catalogue.skins.find(s => s.index === firstCard.skinIndex)!, dataId: BUFFIES_DELIVERY_BUILD.cardTable * BUFFIES_DELIVERY_BUILD.dataClassScale + firstCard.index };
  if (firstSkin) return { notification, machine: firstSkin.machine, kind: 'skin', card: null, skin: firstSkin, dataId: BUFFIES_DELIVERY_BUILD.skinTable * BUFFIES_DELIVERY_BUILD.dataClassScale + firstSkin.index };
  throw new Error('Buffies notification has no supported result');
}

export function readBuffiesInbox(value: unknown): BuffiesInbox | null {
  if (value === undefined) return { version: 1, build: BUFFIES_DELIVERY_BUILD.sha, notifications: [] };
  try {
    if (!value || typeof value !== 'object') return null;
    const record = value as BuffiesInbox;
    if (record.version !== 1 || record.build !== BUFFIES_DELIVERY_BUILD.sha || !Array.isArray(record.notifications) || record.notifications.length > BUFFIES_INBOX_POLICY.maximumReceipts) return null;
    let size = 0; const identifiers = new Set<number>();
    for (const source of record.notifications) {
      const notification = decodeBuffiesNotification(nativeBytes(source)); size += source.length / 2;
      if (size > BUFFIES_INBOX_POLICY.maximumHexBytes || notification.identifier < 0 || identifiers.has(notification.identifier)) return null;
      identifiers.add(notification.identifier);
    }
    return { version: 1, build: record.build, notifications: [...record.notifications] };
  } catch { return null; }
}
export function prepareBuffiesNotification(value: unknown, source: string, catalogue: BuffiesDeliveryCatalogue): BuffiesInbox {
  const inbox = readBuffiesInbox(value); if (!inbox) throw new Error('Saved Buffies inbox is invalid. No notification was replaced.');
  const result = resolveBuffiesNotification(nativeBytes(source), catalogue);
  let duplicate = false;
  for (const previous of inbox.notifications) {
    const prior = resolveBuffiesNotification(nativeBytes(previous), catalogue);
    if (prior.notification.identifier === result.notification.identifier) {
      if (previous !== source) throw new Error('Buffies notification identifier already has different bytes');
      duplicate = true;
    }
  }
  if (duplicate) return inbox;
  inbox.notifications.push(source);
  const next = readBuffiesInbox(inbox); if (!next) throw new Error('Buffies inbox allocation policy exceeded'); return next;
}
export function preparedBuffiesResults(value: unknown, catalogue: BuffiesDeliveryCatalogue) {
  const inbox = readBuffiesInbox(value); if (!inbox) throw new Error('Saved Buffies inbox is invalid');
  return inbox.notifications.map(source => resolveBuffiesNotification(nativeBytes(source), catalogue));
}
export function snapshotBuffiesNotification(bytes: Uint8Array) { return nativeHex(bytes); }
