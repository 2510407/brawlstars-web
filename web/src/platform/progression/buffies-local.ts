import { BUFFIES_DELIVERY_BUILD, decodeBuffiesNotification, encodeBuffiesNotification, resolveBuffiesNotification, type BuffiesDeliveryCatalogue } from './buffies-delivery';
import { nativeBytes, nativeHex } from '../data/native-delivery';
import { grantBuffieOwnership, ownedBuffieCards, readBuffiesOwnership } from './buffies-ownership';
import { BUFFIES_NOTIFICATION_PHASE, clawNotificationActions, type BuffiesNotificationAction } from './buffies-notification-phase';

export const LOCAL_BUFFIES_POLICY = { version: 1, freePulls: 1, maximumDraws: 1, choices: 9, randomRange: 0x1_0000_0000 } as const;
export interface LocalBuffiesAccount { version: 1; build: string; draws: { source: string; presented: boolean; notificationCommands?: BuffiesNotificationAction[] }[] }
export function readLocalBuffies(value: unknown): LocalBuffiesAccount | null {
  if (value === undefined) return { version: 1, build: BUFFIES_DELIVERY_BUILD.sha, draws: [] };
  if (!value || typeof value !== 'object') return null;
  const row = value as LocalBuffiesAccount;
  if (row.version !== 1 || row.build !== BUFFIES_DELIVERY_BUILD.sha || !Array.isArray(row.draws) || row.draws.length > LOCAL_BUFFIES_POLICY.maximumDraws) return null;
  try {
    if (row.draws.some(draw => !draw || typeof draw.presented !== 'boolean' || typeof draw.source !== 'string' || nativeBytes(draw.source).length > 1024)) return null;
    for (const draw of row.draws) {
      const bytes = nativeBytes(draw.source), n = decodeBuffiesNotification(bytes), item = n.rewards[0];
      if (nativeHex(bytes) !== draw.source || n.identifier !== 0 || n.viewed || n.field16 !== 0 || n.message !== null || n.field48 !== 0
        || n.rewards.length !== 1 || !item || item.field0 !== BUFFIES_DELIVERY_BUILD.cardItem || item.field4 !== 1 || item.data !== null) return null;
      if (draw.notificationCommands !== undefined) {
        const commands = draw.notificationCommands;
        if (!Array.isArray(commands) || commands.length > 2 || Array.from(commands).some((command, index) => !command || command.notificationId !== n.identifier || command.expectedType !== 0 || command.type !== (index === 0 ? 528 : 514))) return null;
      }
    }
    return { version: 1, build: row.build, draws: row.draws.map(draw => ({ ...draw, ...(draw.notificationCommands === undefined ? {} : { notificationCommands: draw.notificationCommands.map(command => ({ ...command })) }) })) };
  } catch { return null; }
}
export function localBuffiesSnapshot(value: unknown, catalogue: BuffiesDeliveryCatalogue) {
  const account = readLocalBuffies(value); if (!account) throw new Error('Saved local Buffies account is invalid');
  const draws = account.draws.map(draw => ({ ...draw, result: resolveBuffiesNotification(nativeBytes(draw.source), catalogue) }));
  if (draws.some(draw => !draw.result.card || draw.result.notification.rewards.length !== 1)) throw new Error('Saved local Buffies grant is invalid');
  const ownership = draws.reduce((state, draw) => grantBuffieOwnership(state, draw.result.card!.name, catalogue), readBuffiesOwnership(undefined, catalogue));
  return { account, draws, ownership, cards: ownedBuffieCards(ownership, catalogue), paymentMarker73: draws.length ? 1 : 0 };
}
export function uniformBuffiesChoice(next: () => number, count: number) {
  if (!Number.isSafeInteger(count) || count < 1 || count > LOCAL_BUFFIES_POLICY.choices) throw new Error('Invalid local Buffies pool');
  const limit = Math.floor(LOCAL_BUFFIES_POLICY.randomRange / count) * count;
  for (;;) {
    const sample = next(); if (!Number.isSafeInteger(sample) || sample < 0 || sample >= LOCAL_BUFFIES_POLICY.randomRange) throw new Error('Invalid local Buffies random sample');
    if (sample < limit) return sample % count;
  }
}
export function prepareLocalBuffies(value: unknown, machine: string, catalogue: BuffiesDeliveryCatalogue, next: () => number) {
  const snapshot = localBuffiesSnapshot(value, catalogue), pending = snapshot.draws.find(draw => !draw.presented);
  if (pending) return { account: snapshot.account, result: pending.result };
  if (snapshot.account.draws.length >= LOCAL_BUFFIES_POLICY.freePulls) throw new Error('The free pull has been used. Paid pulls are not connected yet.');
  const choices = catalogue.cards.filter(card => card.machine === machine);
  if (choices.length !== LOCAL_BUFFIES_POLICY.choices) throw new Error('Local Buffies machine pool is incomplete');
  const card = choices[uniformBuffiesChoice(next, choices.length)];
  const source = nativeHex(encodeBuffiesNotification({ identifier: 0, viewed: false, field16: 0, message: null, field48: 0,
    rewards: [{ field0: BUFFIES_DELIVERY_BUILD.cardItem, field4: 1, data: null, field16: card.index }] }));
  const account: LocalBuffiesAccount = { ...snapshot.account, draws: [{ source, presented: false }] };
  return { account, result: resolveBuffiesNotification(nativeBytes(source), catalogue) };
}
export function finishLocalBuffies(value: unknown, source: string, catalogue: BuffiesDeliveryCatalogue) {
  const { account } = localBuffiesSnapshot(value, catalogue);
  const draw = account.draws.find(draw => draw.source === source); if (!draw) throw new Error('Local Buffies result is no longer pending');
  if (!draw.presented && !localBuffiesNotificationState(account, source, catalogue).removed) throw new Error('Claw notification actions are not recorded');
  draw.presented = true; return account;
}
export function localBuffiesNotificationState(value: unknown, source: string, catalogue: BuffiesDeliveryCatalogue) {
  const { draws } = localBuffiesSnapshot(value, catalogue), draw = draws.find(draw => draw.source === source);
  if (!draw) throw new Error('Local Buffies notification source is unresolved');
  return { identifier: draw.result.notification.identifier, viewed: !!draw.notificationCommands?.some(command => command.type === BUFFIES_NOTIFICATION_PHASE.viewType), removed: !!draw.notificationCommands?.some(command => command.type === BUFFIES_NOTIFICATION_PHASE.removeType) };
}
export function recordLocalBuffiesNotification(value: unknown, source: string, action: BuffiesNotificationAction, catalogue: BuffiesDeliveryCatalogue) {
  const { account } = localBuffiesSnapshot(value, catalogue), state = localBuffiesNotificationState(account, source, catalogue);
  if (!action || action.notificationId !== state.identifier || action.expectedType !== BUFFIES_NOTIFICATION_PHASE.expectedType || ![528, 514].includes(action.type)) throw new Error('Local Buffies notification action is invalid');
  const draw = account.draws.find(draw => draw.source === source)!;
  if (draw.notificationCommands?.some(command => command.type === action.type)) return account;
  const next = clawNotificationActions(state, action.type === BUFFIES_NOTIFICATION_PHASE.viewType ? BUFFIES_NOTIFICATION_PHASE.view : BUFFIES_NOTIFICATION_PHASE.remove)[0];
  if (!next || next.type !== action.type || draw.presented) throw new Error('Local Buffies notification action is out of order');
  (draw.notificationCommands ??= []).push({ ...action }); return account;
}
