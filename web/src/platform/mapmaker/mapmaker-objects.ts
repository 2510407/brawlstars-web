import type { GameData } from '../../game/core/types';
import { decodeTileByte } from '../../game/arena/tile-decoder';
import { tileCodeFootprint } from '../../game/arena/grid-tile-definitions';
import { setMapDraftTile, type MapDraft } from './map-draft';
import { nativePlacementTransform, type NativePlacementMode } from './mapmaker-placement';

export interface DraftObject {
  readonly x: number;
  readonly y: number;
  readonly code: string;
  readonly size: 1 | 2;
  readonly cell96: number | null;
}

export function mapDraftObjectAt(draft: MapDraft, x: number, y: number): Readonly<DraftObject> | null {
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) throw new TypeError('Object coordinates must be safe integers');
  const code = draft.rows[y]?.[x];
  if (code === undefined || /^\d$/.test(code)) return null;
  const object = (ax: number, ay: number, value: string): Readonly<DraftObject> => {
    const decoded = decodeTileByte(value.charCodeAt(0));
    const cell96 = decoded.status === 'resolved' && decoded.identity === 'SpringBoard' ? decoded.orientationIndex
      : decoded.status === 'resolved' && decoded.identity === 'SiegeBolt' ? null : -1;
    return Object.freeze({ x: ax, y: ay, code: value, size: tileCodeFootprint(value), cell96 });
  };
  if (code !== '.') return object(x, y, code);
  for (const [ax, ay] of [[x - 1, y], [x - 1, y - 1], [x, y - 1]]) {
    const candidate = draft.rows[ay]?.[ax];
    if (candidate !== undefined && tileCodeFootprint(candidate) === 2) return object(ax, ay, candidate);
  }
  return null;
}

export function liftMapDraftObject(game: GameData, draft: MapDraft, x: number, y: number) {
  const object = mapDraftObjectAt(draft, x, y);
  if (!object) return null;
  if (object.code === 'J' || object.cell96 === null) return null;
  return Object.freeze({ object, before: draft, lifted: setMapDraftTile(game, draft, object.x, object.y, '.') });
}

export interface DraftObjectPickup {
  readonly before: MapDraft;
  readonly lifted: MapDraft;
  readonly slots: readonly (Readonly<DraftObject> | null)[];
}

export interface ObjectPickupAdmission {
  readonly specialSelected?: boolean;
  readonly traceAllowed?: boolean;
}

export function liftMapDraftObjects(game: GameData, draft: MapDraft, x: number, y: number, mode: NativePlacementMode, admission: ObjectPickupAdmission = {}): Readonly<DraftObjectPickup> {
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) throw new TypeError('Object coordinates must be safe integers');
  let lifted = draft;
  const slots: (Readonly<DraftObject> | null)[] = [];
  for (let branch = 0; branch < 4; branch++) {
    const point = nativePlacementTransform({ mode, branch, width: draft.rows[0].length, height: draft.rows.length, x, y, footprint2: false, specialSelected: admission.specialSelected === true });
    if (branch === 0 && point.accepted && admission.traceAllowed && lifted.rows[point.y]?.[point.x] === '.' && !mapDraftObjectAt(lifted, point.x, point.y)) {
      slots.push(null, null, null, null); break;
    }
    const pickup = point.accepted ? liftMapDraftObject(game, lifted, point.x, point.y) : null;
    slots.push(pickup?.object ?? null);
    if (pickup) lifted = pickup.lifted;
  }
  return Object.freeze({ before: draft, lifted, slots: Object.freeze(slots) });
}
