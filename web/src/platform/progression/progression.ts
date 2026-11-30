import type { Mode, Row } from '../../game/core/types';
import { NATIVE_DELIVERY_POLICY, readNativeReceipts, resolveNativeDelivery, type NativeDeliveryReceipt, type NativeDeliverySource } from '../data/native-delivery';
import { isSingleTrophyStarr, resolveTrophyStarrDelivery } from './starr-catalog';
import { convertAllOwnedCredits, readLocalRecruitment, type LocalRecruitment } from './recruitment';

export const PROGRESSION_POLICY = { version: 1, build: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2' } as const;
export const CURRENCY_KEYS = ['Coins', 'PowerPoints', 'Credits', 'Bling', 'Diamonds'] as const;
export const CURRENCY_HEADERS: Record<string, Currency> = { header_gem_resource: 'Diamonds', header_power_points_resource: 'PowerPoints', header_craft_resource: 'Coins', header_cosmetic_coins_resource: 'Bling' };
export const TROPHY_MODE_UNLOCK = { index: 4, rewardType: 'EventSlot', extra: '1', mode: 'BrawlBall' } as const;
export const TROPHY_QUEST_UNLOCK = { index: 6, rewardType: 'DailyQuestsFeature' } as const;
export const TROPHY_STARR_RECEIPT_PREFIX = 'trophy-starr:';
export type Currency = typeof CURRENCY_KEYS[number];
export interface RewardReceipt { index: number; currency: Currency; amount: number; after: number }
export interface Progression { version: 1; build: string; balances: Record<Currency, number>; claimed: number[]; pendingRewards?: RewardReceipt[]; nativeDeliveries?: NativeDeliveryReceipt[]; tokenDoublers?: number; localRecruitment?: LocalRecruitment }
const count = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) >= 0;
const featureReward = (row: Row | undefined, index: number) => index === TROPHY_MODE_UNLOCK.index && row?.RewardType === TROPHY_MODE_UNLOCK.rewardType && row.RewardExtraData === TROPHY_MODE_UNLOCK.extra
  || index === TROPHY_QUEST_UNLOCK.index && row?.RewardType === TROPHY_QUEST_UNLOCK.rewardType && row.RewardCount === '' && row.RewardExtraData === '' && row.RewardData === '';
export function modeUnlocked(mode: Mode, value: Progression | null | undefined) { return mode !== TROPHY_MODE_UNLOCK.mode || readProgression(value)?.claimed.includes(TROPHY_MODE_UNLOCK.index) === true; }
export function dailyQuestsUnlocked(value: Progression | null | undefined) { return readProgression(value)?.claimed.includes(TROPHY_QUEST_UNLOCK.index) === true; }
export function readProgression(value: unknown): Progression | null {
  if (value === undefined) return { ...PROGRESSION_POLICY, balances: { Coins: 0, PowerPoints: 0, Credits: 0, Bling: 0, Diamonds: 0 }, claimed: [] };
  if (!value || typeof value !== 'object') return null;
  const row = value as Partial<Progression>;
  const recruitment = row.localRecruitment === undefined ? undefined : readLocalRecruitment(row.localRecruitment);
  if (recruitment === null) return null;
  if (row.tokenDoublers !== undefined && (!count(row.tokenDoublers) || row.tokenDoublers > NATIVE_DELIVERY_POLICY.maximumBalance)) return null;
  if (row.version !== 1 || row.build !== PROGRESSION_POLICY.build || !row.balances || CURRENCY_KEYS.some(key => !count(row.balances?.[key])) || !Array.isArray(row.claimed) || row.claimed.some((n, i) => !count(n) || n !== i + 1)) return null;
  const pending = row.pendingRewards === undefined ? [] : row.pendingRewards;
  if (!Array.isArray(pending) || pending.length > row.claimed.length || pending.some((r, i) => !r || !count(r.index) || !row.claimed!.includes(r.index) || i > 0 && r.index <= pending[i - 1].index || !CURRENCY_KEYS.includes(r.currency) || !count(r.amount) || r.amount < 1 || !count(r.after) || r.after < r.amount || r.after > row.balances![r.currency] + (r.currency === 'Credits' ? recruitment?.fame ?? 0 : 0))) return null;
  let nativeDeliveries: NativeDeliveryReceipt[] = [];
  try { if (row.nativeDeliveries !== undefined) nativeDeliveries = readNativeReceipts(row.nativeDeliveries); } catch { return null; }
  if (nativeDeliveries.some(receipt => receipt.afterTrophyIndex > row.claimed!.length || receipt.rewards.some(reward => reward.after > (reward.currency === 'TokenDoubler' ? row.tokenDoublers ?? 0 : row.balances![reward.currency])))) return null;
  return { version: 1, build: row.build, balances: { ...row.balances }, claimed: [...row.claimed], ...(pending.length ? { pendingRewards: pending.map(r => ({ ...r })) } : {}), ...(nativeDeliveries.length ? { nativeDeliveries } : {}), ...(row.tokenDoublers === undefined ? {} : { tokenDoublers: row.tokenDoublers }), ...(recruitment === undefined ? {} : { localRecruitment: recruitment }) };
}
export function validateLedger(value: Progression | null | undefined, milestones: readonly Row[]) {
  const ledger = readProgression(value);
  if (!ledger) throw new Error('Saved reward history is invalid. No balances were changed.');
  const trophyDrops = new Map<number, NativeDeliveryReceipt>();
  for (const receipt of ledger.nativeDeliveries ?? []) if (receipt.trophyIndex !== undefined) {
    const index = receipt.trophyIndex;
    if (!ledger.claimed.includes(index) || trophyDrops.has(index) || receipt.key !== TROPHY_STARR_RECEIPT_PREFIX + index || !isSingleTrophyStarr(milestones[index])) throw new Error('Saved trophy Starr provenance is invalid. No balances were changed.');
    resolveTrophyStarrDelivery(receipt.source); trophyDrops.set(index, receipt);
  }
  if (ledger.claimed.some(index => !milestones[index] || !CURRENCY_KEYS.includes(milestones[index].RewardType as Currency) && !featureReward(milestones[index], index) && !trophyDrops.has(index))) throw new Error('Saved reward history is invalid. No balances were changed.');
  if (ledger.pendingRewards?.some(r => milestones[r.index].RewardType !== r.currency || Number(milestones[r.index].RewardCount) !== r.amount)) throw new Error('Saved reward presentation is invalid. No balances were changed.');
  const conversions = new Map(ledger.localRecruitment?.conversions.map(receipt => [receipt.index, receipt]) ?? []);
  if ([...conversions.values()].some(receipt => !ledger.claimed.includes(receipt.index) || milestones[receipt.index]?.RewardType !== 'Credits' || receipt.credits < Number(milestones[receipt.index].RewardCount))) throw new Error('Saved recruitment provenance is invalid. No balances were changed.');
  const remaining = { ...ledger.balances, TokenDoubler: ledger.tokenDoublers ?? 0 };
  let remainingFame = ledger.localRecruitment?.fame ?? 0;
  if (ledger.nativeDeliveries?.length || ledger.localRecruitment) {
    for (let index = ledger.claimed.length; index >= 0; --index) {
      for (const delivery of [...ledger.nativeDeliveries ?? []].reverse()) if (delivery.afterTrophyIndex === index) for (const reward of [...delivery.rewards].reverse()) {
        if (reward.after !== remaining[reward.currency]) throw new Error('Saved native reward totals are inconsistent. No balances were changed.');
        remaining[reward.currency] -= reward.amount;
      }
      const conversion = conversions.get(index);
      if (conversion) {
        if (remaining.Credits !== 0 || remainingFame !== conversion.fameAfter) throw new Error('Saved credit conversion totals are inconsistent. No balances were changed.');
        remaining.Credits += conversion.credits; remainingFame -= conversion.fame;
      }
      const row = milestones[index], currency = row?.RewardType as Currency;
      if (index > 0 && CURRENCY_KEYS.includes(currency)) {
        const pending = ledger.pendingRewards?.find(receipt => receipt.index === index), amount = Number(row.RewardCount);
        if (!count(amount) || amount < 1 || pending && pending.after !== remaining[currency] || remaining[currency] < amount) throw new Error('Saved reward totals are inconsistent. No balances were changed.');
        remaining[currency] -= amount;
      }
    }
    if (remainingFame !== 0) throw new Error('Saved Fame totals are inconsistent. No balances were changed.');
    if (remaining.TokenDoubler !== 0) throw new Error('Saved doubler totals are inconsistent. No balances were changed.');
    return ledger;
  }
  if (remaining.TokenDoubler !== 0) throw new Error('Saved doubler totals are inconsistent. No balances were changed.');
  for (const receipt of [...ledger.pendingRewards ?? []].reverse()) {
    if (receipt.after !== remaining[receipt.currency]) throw new Error('Saved reward totals are inconsistent. No balances were changed.');
    remaining[receipt.currency] -= receipt.amount;
  }
  return ledger;
}
export function nextTrophyReward(value: Progression | null | undefined) { const ledger = readProgression(value); return ledger ? ledger.claimed.length + 1 : null; }
export function claimReward(value: Progression | null | undefined, milestones: readonly Row[], index: number, peak: number | null) {
  const ledger = validateLedger(value, milestones), row = milestones[index];
  if (!row || index !== ledger.claimed.length + 1) throw new Error('Collect the previous reward first.');
  const threshold = Number(row.TrophyCount);
  if (!row.TrophyCount || !count(threshold) || peak === null || !count(peak) || peak < threshold) throw new Error('This trophy milestone has not been reached.');
  if (featureReward(row, index)) { ledger.claimed.push(index); return ledger; }
  const currency = row.RewardType as Currency;
  if (!CURRENCY_KEYS.includes(currency)) throw new Error(row.RewardType.endsWith('Feature') || row.RewardType === 'EventSlot' ? 'This feature unlock is unavailable.' : 'This reward draw is unavailable.');
  const amount = Number(row.RewardCount);
  if (!count(amount) || amount <= 0 || !Number.isSafeInteger(ledger.balances[currency] + amount)) throw new Error('The reward amount is invalid. No balances were changed.');
  ledger.balances[currency] += amount; ledger.claimed.push(index);
  (ledger.pendingRewards ??= []).push({ index, currency, amount, after: ledger.balances[currency] });
  if (currency === 'Credits') {
    ledger.localRecruitment = convertAllOwnedCredits(ledger.localRecruitment, ledger.balances.Credits, index); ledger.balances.Credits = 0;
    return validateLedger(ledger, milestones);
  }
  return ledger;
}

export function acknowledgeReward(value: Progression | null | undefined, milestones: readonly Row[], index: number) {
  const ledger = validateLedger(value, milestones);
  const next = nextPendingPresentation(ledger);
  if (next?.kind !== 'trophy' || next.receipt.index !== index) throw new Error('This reward presentation has already changed. Reload before continuing.');
  ledger.pendingRewards!.shift(); if (!ledger.pendingRewards!.length) delete ledger.pendingRewards;
  return ledger;
}

export function acceptNativeDelivery(value: Progression | null | undefined, milestones: readonly Row[], key: string, source: NativeDeliverySource) {
  const ledger = validateLedger(value, milestones);
  if (typeof key !== 'string' || !key.length || key.length > NATIVE_DELIVERY_POLICY.maximumKeyLength) throw new Error('Native delivery receipt key is invalid');
  const old = ledger.nativeDeliveries?.find(receipt => receipt.key === key);
  if (old) { if (!source || old.source.opening !== source.opening || !Array.isArray(source.collections) || old.source.collections.length !== source.collections.length || old.source.collections.some((hex, index) => hex !== source.collections[index])) throw new Error('This native receipt key already belongs to different bytes'); return ledger; }
  if ((ledger.nativeDeliveries?.length ?? 0) >= NATIVE_DELIVERY_POLICY.maximumReceipts) throw new Error('Native delivery history reached the browser storage limit');
  const resolved = resolveNativeDelivery(source);
  const rewards = resolved.rewards.map(reward => {
    const after = (reward.currency === 'TokenDoubler' ? ledger.tokenDoublers ?? 0 : ledger.balances[reward.currency]) + reward.amount;
    if (!Number.isSafeInteger(after) || after > NATIVE_DELIVERY_POLICY.maximumBalance) throw new Error('Native currency overflow handling is unresolved. No balances were changed.');
    if (reward.currency === 'TokenDoubler') ledger.tokenDoublers = after;
    else ledger.balances[reward.currency] = after;
    return { ...reward, after };
  });
  (ledger.nativeDeliveries ??= []).push({ key, source: { opening: source.opening, collections: [...source.collections] }, afterTrophyIndex: ledger.claimed.length, rewards, stage: 'opening', rewardIndex: 0 });
  return ledger;
}

export function claimTrophyStarrDelivery(value: Progression | null | undefined, milestones: readonly Row[], index: number, peak: number | null, source: NativeDeliverySource) {
  const ledger = validateLedger(value, milestones), row = milestones[index];
  const key = TROPHY_STARR_RECEIPT_PREFIX + index;
  const old = ledger.nativeDeliveries?.find(receipt => receipt.key === key);
  if (old) {
    if (old.trophyIndex !== index) throw new Error('This receipt key is not a trophy Starr delivery');
    return acceptNativeDelivery(ledger, milestones, key, source);
  }
  if (!row || index !== ledger.claimed.length + 1) throw new Error('Collect the previous reward first.');
  const threshold = Number(row.TrophyCount);
  if (!row.TrophyCount || !count(threshold) || peak === null || !count(peak) || peak < threshold) throw new Error('This trophy milestone has not been reached.');
  if (!isSingleTrophyStarr(row)) throw new Error('This milestone does not grant one normal random Starr Drop');
  resolveTrophyStarrDelivery(source);
  const next = acceptNativeDelivery(ledger, milestones, key, source), receipt = next.nativeDeliveries!.at(-1)!;
  next.claimed.push(index); receipt.trophyIndex = index; receipt.afterTrophyIndex = index;
  return validateLedger(next, milestones);
}
export function nextPendingPresentation(ledger: Progression) {
  const trophy = ledger.pendingRewards?.[0], native = ledger.nativeDeliveries?.find(receipt => receipt.stage !== 'done');
  return native && (!trophy || native.afterTrophyIndex < trophy.index) ? { kind: 'native' as const, receipt: native } : trophy ? { kind: 'trophy' as const, receipt: trophy } : null;
}
export function acknowledgeNativeOpening(value: Progression | null | undefined, milestones: readonly Row[], key: string) {
  const ledger = validateLedger(value, milestones), next = nextPendingPresentation(ledger);
  if (next?.kind !== 'native' || next.receipt.key !== key || next.receipt.stage !== 'opening') throw new Error('This native opening has already changed. Reload before continuing.');
  next.receipt.stage = 'rewards'; return ledger;
}
export function acknowledgeNativeReward(value: Progression | null | undefined, milestones: readonly Row[], key: string, rewardIndex: number) {
  const ledger = validateLedger(value, milestones), next = nextPendingPresentation(ledger);
  if (next?.kind !== 'native' || next.receipt.key !== key || next.receipt.stage !== 'rewards' || next.receipt.rewardIndex !== rewardIndex) throw new Error('This native reward presentation has already changed. Reload before continuing.');
  ++next.receipt.rewardIndex;
  if (next.receipt.rewardIndex === next.receipt.rewards.length) next.receipt.stage = 'done'; return ledger;
}
