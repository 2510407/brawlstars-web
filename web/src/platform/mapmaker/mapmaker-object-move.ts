import type { GameData } from '../../game/core/types';
import { setMapDraftTile, type MapDraft } from './map-draft';
import { liftMapDraftObjects, type DraftObjectPickup, type ObjectPickupAdmission } from './mapmaker-objects';
import { executeMode2Drop, type Mode2DropInput } from './mapmaker-move-drop';
import { nativePlacementTransform, type NativePlacementMode } from './mapmaker-placement';
import { specialPlacementAtLimit, TELEPORT_LIMIT_TID } from './mapmaker-teleports';

export class MapMakerObjectMove {
  readonly pickup: Readonly<DraftObjectPickup>;
  constructor(readonly game: GameData, draft: MapDraft, x: number, y: number, readonly mode: NativePlacementMode, readonly admission: ObjectPickupAdmission = {}) {
    this.pickup = liftMapDraftObjects(game, draft, x, y, mode, admission);
  }
  get active() { return this.pickup.slots.some(Boolean); }

  preview(x: number, y: number) {
    this.checkPoint(x, y);
    return this.pickup.slots.map((slot, branch) => {
      if (!slot) return null;
      const point = this.transform(branch, x, y, slot.size === 2);
      return point.accepted ? Object.freeze({ ...point, code: slot.code, size: slot.size }) : null;
    });
  }

  drop(x: number, y: number) {
    this.checkPoint(x, y);
    let draft = this.pickup.lifted;
    let notice: typeof TELEPORT_LIMIT_TID | null = null;
    const quotaRows = draft.rows;
    const slots = this.pickup.slots.map(slot => ({ originX: slot?.x ?? 0, originY: slot?.y ?? 0, id: slot?.code ?? null, cell96: slot?.cell96 ?? -1 })) as unknown as Mode2DropInput['slots'];
    const result = executeMode2Drop(slots,
      (direction) => this.transform(direction, x, y, this.pickup.slots[direction]!.size === 2),
      call => {
        const size = this.pickup.slots[call.direction]!.size;
        if (specialPlacementAtLimit(quotaRows, call.id)) { notice = TELEPORT_LIMIT_TID; return false; }
        if (call.x < 0 || call.y < 0 || call.x + size > draft.rows[0].length || call.y + size > draft.rows.length) return false;
        if (draft.rows[call.y][call.x] === 'J') return false;
        for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) if (/^\d$/.test(draft.rows[call.y + dy][call.x + dx])) return false;
        draft = setMapDraftTile(this.game, draft, call.x, call.y, call.id);
        return true;
      });
    return Object.freeze({ draft, result, notice });
  }

  private transform(branch: number, x: number, y: number, footprint2: boolean) {
    return nativePlacementTransform({ mode: this.mode, branch, width: this.pickup.lifted.rows[0].length, height: this.pickup.lifted.rows.length, x, y, footprint2, specialSelected: this.admission.specialSelected === true });
  }
  private checkPoint(x: number, y: number) {
    if (![x, y].every(value => Number.isInteger(value) && value >= -2147483648 && value <= 2147483647)) throw new RangeError('Move coordinates must be signed 32-bit integers');
  }
}
