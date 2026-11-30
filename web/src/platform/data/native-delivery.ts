import type { Currency } from '../progression/progression';

export const NATIVE_DELIVERY_BUILD = {
  version: '70.647.1', sha: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2',
  containerClass: 80, maximumDataClass: 162, dataClassScale: 1_000_000,
  normalContainers: ['RareStar', 'SuperRareStar', 'EpicStar', 'MythicStar', 'LegendaryStar'],
  walletTypes: { 7: 'Coins', 8: 'Diamonds', 24: 'PowerPoints', 25: 'Bling' },
  recruitingCreditType: 22,
  tokenDoublerType: 2,
  supportedPresentation: 0,
} as const;
export const NATIVE_DELIVERY_POLICY = { maximumBytes: 1_048_576, maximumEntries: 4096, maximumReceipts: 4096, maximumKeyLength: 128, maximumBalance: 0x7fffffff } as const;
export interface NativeDataRef { classId: number; index: number }
export interface NativeOfferItem { field0: number; field4: number; data: NativeDataRef | null; field16: number }
export interface NativeOpeningResult { container: NativeDataRef | null; entries: NativeOfferItem[]; presentation: number; tapCount: number; counters: number[] }
export interface NativeDropItem {
  amount: number; type: number;
  data: [NativeDataRef | null, NativeDataRef | null, NativeDataRef | null, NativeDataRef | null];
  fields: [number, number, number, number, number, number]; flag: boolean;
}
export interface NativeDeliveryCollection { identifier: number; items: NativeDropItem[] }
export interface NativeDeliverySource { opening: string; collections: string[] }
export type NativeRewardResource = Currency | 'TokenDoubler';
export interface NativeCurrencyReward { currency: NativeRewardResource; amount: number; after: number; bonus?: boolean }
export interface NativeDeliveryReceipt {
  key: string; source: NativeDeliverySource; afterTrophyIndex: number;
  trophyIndex?: number;
  rewards: NativeCurrencyReward[]; stage: 'opening' | 'rewards' | 'done'; rewardIndex: number;
}

const signed32 = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= -0x80000000 && Number(value) <= 0x7fffffff;
const count = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;

export class NativeDeliveryReader {
  private offset = 0;
  private booleanBit = 0;
  constructor(private readonly bytes: Uint8Array) {
    if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > NATIVE_DELIVERY_POLICY.maximumBytes) throw new Error('Native delivery byte length is invalid');
  }
  private byte() { if (this.offset >= this.bytes.length) throw new Error(`Truncated native delivery at byte ${this.offset}`); return this.bytes[this.offset++]; }
  integer() { this.booleanBit = 0; return (this.byte() << 24) | (this.byte() << 16) | (this.byte() << 8) | this.byte(); }
  string(maximumBytes: number) {
    const length = this.integer();
    if (length === -1) return null;
    if (length < 0 || length > maximumBytes) throw new Error('Native string byte length is invalid');
    if (length > this.bytes.length - this.offset) throw new Error(`Truncated native string at byte ${this.offset}`);
    const result = new TextDecoder('utf-8', { fatal: true }).decode(this.bytes.subarray(this.offset, this.offset + length));
    if (result.includes('\0')) throw new Error('Embedded NUL in native string is unsupported');
    this.offset += length; return result;
  }
  vint() {
    this.booleanBit = 0;
    let byte = this.byte(), value = BigInt(byte & 63), bits = 6, length = 1;
    const negative = !!(byte & 64);
    while (byte & 128) {
      if (length === 5) throw new Error('Native VInt exceeds five bytes');
      byte = this.byte(); ++length;
      if (length === 5 && byte > 15) throw new Error('Native VInt exceeds signed32 payload');
      value |= BigInt(byte & 127) << BigInt(bits); bits += 7;
    }
    if (negative) value = length === 5 ? BigInt.asIntN(32, value | 0x80000000n) : value - (1n << BigInt(bits));
    const result = Number(value); if (!signed32(result)) throw new Error('Native VInt is outside signed32'); return result;
  }
  boolean() {
    if (this.booleanBit === 0) this.byte();
    const value = !!(this.bytes[this.offset - 1] & (1 << this.booleanBit)); this.booleanBit = (this.booleanBit + 1) & 7; return value;
  }
  reference(): NativeDataRef | null {
    const classId = this.vint(); if (classId === 0) return null;
    const index = this.vint();
    if (classId < 1 || classId > NATIVE_DELIVERY_BUILD.maximumDataClass || index < 0 || index >= NATIVE_DELIVERY_BUILD.dataClassScale) throw new Error('Native data reference is outside its table domain');
    return { classId, index };
  }
  list<T>(read: () => T): T[] {
    const length = this.vint();
    if (length < 0 || length > NATIVE_DELIVERY_POLICY.maximumEntries) throw new Error('Native delivery count is invalid');
    return Array.from({ length }, read);
  }
  finish() { if (this.offset !== this.bytes.length) throw new Error(`Unexpected native delivery tail at byte ${this.offset}`); }
}

export class NativeDeliveryWriter {
  private readonly bytes: number[] = [];
  private booleanBit = 0;
  integer(value: number) {
    if (!signed32(value)) throw new Error('Native integer is outside signed32');
    this.booleanBit = 0; this.bytes.push(value >>> 24, value >>> 16 & 255, value >>> 8 & 255, value & 255);
  }
  string(value: string | null, maximumBytes: number) {
    if (value === null) { this.integer(-1); return; }
    if (typeof value !== 'string') throw new Error('Invalid native string');
    const bytes = new TextEncoder().encode(value);
    if (bytes.length > maximumBytes || value.includes('\0') || new TextDecoder('utf-8', { fatal: true }).decode(bytes) !== value) throw new Error('Invalid native UTF-8 string');
    this.integer(bytes.length); for (const byte of bytes) this.bytes.push(byte);
  }
  vint(value: number) {
    if (!signed32(value)) throw new Error('Native VInt is outside signed32');
    this.booleanBit = 0;
    let length = 1;
    while (length < 5 && (value < 0 ? value <= -(2 ** (6 + 7 * (length - 1))) : value >= 2 ** (6 + 7 * (length - 1)))) ++length;
    const payload = BigInt.asUintN(32, BigInt(value));
    this.bytes.push(Number(payload & 63n) | (value < 0 ? 64 : 0) | (length > 1 ? 128 : 0));
    for (let i = 1; i < length; i++) this.bytes.push(Number(payload >> BigInt(6 + 7 * (i - 1)) & (i === 4 ? 15n : 127n)) | (i < length - 1 ? 128 : 0));
  }
  boolean(value: boolean) {
    if (typeof value !== 'boolean') throw new Error('Invalid native boolean');
    if (this.booleanBit === 0) this.bytes.push(0);
    if (value) this.bytes[this.bytes.length - 1] |= 1 << this.booleanBit;
    this.booleanBit = (this.booleanBit + 1) & 7;
  }
  reference(ref: NativeDataRef | null) {
    if (ref === null) { this.vint(0); return; }
    if (!count(ref.classId) || ref.classId < 1 || ref.classId > NATIVE_DELIVERY_BUILD.maximumDataClass || !count(ref.index) || ref.index >= NATIVE_DELIVERY_BUILD.dataClassScale) throw new Error('Invalid native data reference');
    this.vint(ref.classId); this.vint(ref.index);
  }
  list<T>(list: readonly T[], write: (value: T) => void) {
    if (!Array.isArray(list) || list.length > NATIVE_DELIVERY_POLICY.maximumEntries) throw new Error('Invalid native delivery list');
    this.vint(list.length); list.forEach(write);
  }
  finish() { if (this.bytes.length > NATIVE_DELIVERY_POLICY.maximumBytes) throw new Error('Native delivery exceeds browser allocation policy'); return new Uint8Array(this.bytes); }
}

export function decodeNativeOpening(bytes: Uint8Array): NativeOpeningResult {
  const reader = new NativeDeliveryReader(bytes);
  const container = reader.reference();
  if (container && container.classId !== NATIVE_DELIVERY_BUILD.containerClass) throw new Error('Native opening reference is not a container');
  const entries = reader.list(() => ({ field0: reader.vint(), field4: reader.vint(), data: reader.reference(), field16: reader.vint() }));
  const presentation = reader.vint(), tapCount = reader.vint(), counters = reader.list(() => reader.vint()); reader.finish();
  return { container, entries, presentation, tapCount, counters };
}
export function encodeNativeOpening(result: NativeOpeningResult) {
  const writer = new NativeDeliveryWriter(); writer.reference(result.container);
  writer.list(result.entries, entry => { writer.vint(entry.field0); writer.vint(entry.field4); writer.reference(entry.data); writer.vint(entry.field16); });
  writer.vint(result.presentation); writer.vint(result.tapCount); writer.list(result.counters, value => writer.vint(value)); return writer.finish();
}
export function decodeNativeCollection(bytes: Uint8Array): NativeDeliveryCollection {
  const reader = new NativeDeliveryReader(bytes), identifier = reader.vint();
  const items = reader.list((): NativeDropItem => {
    const amount = reader.vint(), first = reader.reference(), type = reader.vint();
    const second = reader.reference(), third = reader.reference(), fourth = reader.reference();
    const fields = Array.from({ length: 6 }, () => reader.vint()) as NativeDropItem['fields'];
    return { amount, type, data: [first, second, third, fourth], fields, flag: reader.boolean() };
  }); reader.finish(); return { identifier, items };
}
export function encodeNativeCollection(collection: NativeDeliveryCollection) {
  const writer = new NativeDeliveryWriter(); writer.vint(collection.identifier);
  writer.list(collection.items, item => {
    if (item.data.length !== 4 || item.fields.length !== 6) throw new Error('Native drop layout changed');
    writer.vint(item.amount); writer.reference(item.data[0]); writer.vint(item.type);
    item.data.slice(1).forEach(ref => writer.reference(ref)); item.fields.forEach(value => writer.vint(value)); writer.boolean(item.flag);
  }); return writer.finish();
}
export function nativeHex(bytes: Uint8Array) { return [...bytes].map(value => value.toString(16).padStart(2, '0')).join(''); }
export function nativeBytes(hex: string) {
  if (typeof hex !== 'string' || !hex.length || hex.length > NATIVE_DELIVERY_POLICY.maximumBytes * 2 || hex.length % 2 || !/^[0-9a-f]+$/.test(hex)) throw new Error('Saved native delivery bytes are invalid');
  return new Uint8Array(hex.match(/../g)!.map(pair => Number.parseInt(pair, 16)));
}

export function resolveNativeDelivery(source: NativeDeliverySource) {
  if (!source || !Array.isArray(source.collections) || !source.collections.length || source.collections.length > NATIVE_DELIVERY_POLICY.maximumEntries) throw new Error('Native delivery collection list is invalid');
  if (typeof source.opening !== 'string' || source.collections.some(hex => typeof hex !== 'string') || source.opening.length + source.collections.reduce((sum, hex) => sum + hex.length, 0) > NATIVE_DELIVERY_POLICY.maximumBytes * 2) throw new Error('Native delivery snapshot exceeds browser allocation policy');
  const opening = decodeNativeOpening(nativeBytes(source.opening));
  const container = opening.container?.classId === NATIVE_DELIVERY_BUILD.containerClass && NATIVE_DELIVERY_BUILD.normalContainers[opening.container.index];
  if (!container) throw new Error('This native container presentation is unresolved');
  if (opening.tapCount < -1 || opening.tapCount > 4 || opening.presentation !== NATIVE_DELIVERY_BUILD.supportedPresentation) throw new Error('Native presentation configuration is unresolved');
  const collections = source.collections.map(hex => decodeNativeCollection(nativeBytes(hex)));
  const rewards = collections.flatMap(collection => collection.items.map(item => {
    if (item.type === NATIVE_DELIVERY_BUILD.recruitingCreditType) throw new Error('Native credit recruitment fulfillment is unresolved');
    if (item.type === NATIVE_DELIVERY_BUILD.tokenDoublerType) {
      if (item.amount < 1) throw new Error('Native reward amount is invalid');
      return { currency: 'TokenDoubler' as const, amount: item.amount, bonus: collection.identifier !== 100 };
    }
    const currency = NATIVE_DELIVERY_BUILD.walletTypes[item.type as keyof typeof NATIVE_DELIVERY_BUILD.walletTypes];
    if (!currency) throw new Error(`Native reward fulfillment is unresolved for drop type ${item.type}`);
    if (item.amount < 1) throw new Error('Native reward amount is invalid');
    return { currency: currency as Currency, amount: item.amount };
  }));
  if (!rewards.length || rewards.length > NATIVE_DELIVERY_POLICY.maximumEntries) throw new Error('Native delivery reward count is invalid');
  return { opening, container, collections, rewards };
}

export function readNativeReceipts(value: unknown): NativeDeliveryReceipt[] {
  if (!Array.isArray(value) || value.length > NATIVE_DELIVERY_POLICY.maximumReceipts) throw new Error('Native receipt history is invalid');
  const keys = new Set<string>(); let previousTrophyIndex = 0, unfinished = false;
  return value.map(raw => {
    const row = raw as NativeDeliveryReceipt;
    if (!row || typeof row.key !== 'string' || !row.key.length || row.key.length > NATIVE_DELIVERY_POLICY.maximumKeyLength || keys.has(row.key) || !count(row.afterTrophyIndex) || row.afterTrophyIndex < previousTrophyIndex || row.trophyIndex !== undefined && (!count(row.trophyIndex) || row.trophyIndex < 1 || row.trophyIndex !== row.afterTrophyIndex) || !Array.isArray(row.rewards) || !count(row.rewardIndex) || !['opening', 'rewards', 'done'].includes(row.stage)) throw new Error('Saved native receipt is invalid');
    const resolved = resolveNativeDelivery(row.source);
    if (unfinished && row.stage !== 'opening') throw new Error('Saved native presentation order is invalid');
    if (row.rewards.length !== resolved.rewards.length || row.rewardIndex > row.rewards.length || row.stage === 'opening' && row.rewardIndex !== 0 || row.stage === 'rewards' && row.rewardIndex >= row.rewards.length || row.stage === 'done' && row.rewardIndex !== row.rewards.length) throw new Error('Saved native receipt stage is invalid');
    for (const [i, reward] of row.rewards.entries()) if (reward.currency !== resolved.rewards[i].currency || reward.amount !== resolved.rewards[i].amount || reward.bonus !== ('bonus' in resolved.rewards[i] ? resolved.rewards[i].bonus : undefined) || !count(reward.after) || reward.after < reward.amount || reward.after > NATIVE_DELIVERY_POLICY.maximumBalance) throw new Error('Saved native reward is invalid');
    keys.add(row.key); previousTrophyIndex = row.afterTrophyIndex; unfinished ||= row.stage !== 'done';
    return { key: row.key, source: { opening: row.source.opening, collections: [...row.source.collections] }, afterTrophyIndex: row.afterTrophyIndex, ...(row.trophyIndex === undefined ? {} : { trophyIndex: row.trophyIndex }), rewards: row.rewards.map(reward => ({ ...reward })), stage: row.stage, rewardIndex: row.rewardIndex };
  });
}
