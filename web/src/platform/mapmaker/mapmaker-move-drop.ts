
export const MODE2_SLOT_STRIDE = 24;

export const MODE2_SLOT_LAYOUT = Object.freeze([
  Object.freeze({ direction: 0, originX: 2544, originY: 2548, pointer: 2552, cell96: 2560 }),
  Object.freeze({ direction: 1, originX: 2568, originY: 2572, pointer: 2576, cell96: 2584 }),
  Object.freeze({ direction: 2, originX: 2592, originY: 2596, pointer: 2600, cell96: 2608 }),
  Object.freeze({ direction: 3, originX: 2616, originY: 2620, pointer: 2624, cell96: 2632 }),
] as const);

export type Mode2Direction = 0 | 1 | 2 | 3;

export type Mode2DropSlot = {
  readonly originX: number;
  readonly originY: number;
  readonly id: string | null;
  readonly cell96: number;
};

export type Mode2TransformResult = {
  readonly accepted: boolean;
  readonly x: number;
  readonly y: number;
};

export type Mode2PlacementReturns = {
  readonly commit: boolean;
  readonly origin: boolean;
};

export type Mode2DropInput = {
  readonly slots: readonly [Mode2DropSlot, Mode2DropSlot, Mode2DropSlot, Mode2DropSlot];
  readonly transforms: readonly [
    Mode2TransformResult,
    Mode2TransformResult,
    Mode2TransformResult,
    Mode2TransformResult,
  ];
  readonly placementReturns: readonly [
    Mode2PlacementReturns,
    Mode2PlacementReturns,
    Mode2PlacementReturns,
    Mode2PlacementReturns,
  ];
};

export type Mode2PlacementCall = {
  readonly direction: Mode2Direction;
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly cell96: number;
  readonly a6: 0 | 1;
  readonly a7: 0;
  readonly accepted: boolean;
};

export type Mode2Cell = {
  readonly x: number;
  readonly y: number;
};

export type Mode2DropDisposition = "skipped" | "kept" | "committed" | "restored" | "unrestored";

export type Mode2DirectionDrop = {
  readonly direction: Mode2Direction;
  readonly slot: Mode2DropSlot;
  readonly previewHidden: boolean;
  readonly calls: readonly Mode2PlacementCall[];
  readonly disposition: Mode2DropDisposition;
  readonly placedCell: Mode2Cell | null;
};

export type Mode2DropResult = {
  readonly directions: readonly [
    Mode2DirectionDrop,
    Mode2DirectionDrop,
    Mode2DirectionDrop,
    Mode2DirectionDrop,
  ];
  readonly calls: readonly Mode2PlacementCall[];
};

const i32 = (value: number): number => value | 0;

const bit = (value: boolean): boolean => value === true;

function freezeSlot(slot: Mode2DropSlot): Mode2DropSlot {
  return Object.freeze({
    originX: slot.originX,
    originY: slot.originY,
    id: slot.id,
    cell96: slot.cell96,
  });
}

function dropDirection(
  direction: Mode2Direction,
  slot: Mode2DropSlot,
  transform: Mode2TransformResult,
  returns: Mode2PlacementReturns,
): Mode2DirectionDrop {
  const originX = i32(slot.originX);
  const originY = i32(slot.originY);
  const cell96 = i32(slot.cell96);
  const id = slot.id;

  if (id === null) {
    return Object.freeze({
      direction,
      slot: freezeSlot({ originX, originY, id: null, cell96 }),
      previewHidden: false,
      calls: Object.freeze([]),
      disposition: "skipped",
      placedCell: null,
    });
  }

  if (!bit(transform.accepted)) {
    return Object.freeze({
      direction,
      slot: freezeSlot({ originX, originY, id, cell96 }),
      previewHidden: true,
      calls: Object.freeze([]),
      disposition: "kept",
      placedCell: null,
    });
  }

  const currentX = i32(transform.x);
  const currentY = i32(transform.y);
  const commitAccepted = bit(returns.commit);
  const calls: Mode2PlacementCall[] = [
    Object.freeze({
      direction,
      id,
      x: currentX,
      y: currentY,
      cell96,
      a6: 1,
      a7: 0,
      accepted: commitAccepted,
    }),
  ];

  let disposition: Mode2DropDisposition = "committed";
  let placedCell: Mode2Cell | null = Object.freeze({ x: currentX, y: currentY });

  if (!commitAccepted) {
    const originAccepted = bit(returns.origin);
    calls.push(
      Object.freeze({
        direction,
        id,
        x: originX,
        y: originY,
        cell96,
        a6: 0,
        a7: 0,
        accepted: originAccepted,
      }),
    );
    if (originAccepted) {
      disposition = "restored";
      placedCell = Object.freeze({ x: originX, y: originY });
    } else {
      disposition = "unrestored";
      placedCell = null;
    }
  }

  return Object.freeze({
    direction,
    slot: freezeSlot({ originX, originY, id: null, cell96: -1 }),
    previewHidden: true,
    calls: Object.freeze(calls),
    disposition,
    placedCell,
  });
}

export function dropMode2Slots(input: Mode2DropInput): Mode2DropResult {
  const directions = Object.freeze([
    dropDirection(0, input.slots[0], input.transforms[0], input.placementReturns[0]),
    dropDirection(1, input.slots[1], input.transforms[1], input.placementReturns[1]),
    dropDirection(2, input.slots[2], input.transforms[2], input.placementReturns[2]),
    dropDirection(3, input.slots[3], input.transforms[3], input.placementReturns[3]),
  ] as const);
  const calls = Object.freeze(directions.flatMap((direction) => direction.calls));
  return Object.freeze({ directions, calls });
}

export function executeMode2Drop(
  slots: Mode2DropInput['slots'],
  transform: (direction: Mode2Direction, slot: Mode2DropSlot) => Mode2TransformResult,
  place: (call: Omit<Mode2PlacementCall, 'accepted'>) => boolean,
): Mode2DropResult {
  const directions = slots.map((slot, index) => {
    const direction = index as Mode2Direction;
    const point = slot.id === null ? { accepted: false, x: 0, y: 0 } : transform(direction, slot);
    let commit = false, origin = false;
    if (slot.id !== null && point.accepted) {
      const base = { direction, id: slot.id, cell96: i32(slot.cell96), a7: 0 as const };
      commit = place({ ...base, x: i32(point.x), y: i32(point.y), a6: 1 });
      if (!commit) origin = place({ ...base, x: i32(slot.originX), y: i32(slot.originY), a6: 0 });
    }
    return dropDirection(direction, slot, point, { commit, origin });
  }) as unknown as Mode2DropResult['directions'];
  return Object.freeze({ directions: Object.freeze(directions), calls: Object.freeze(directions.flatMap(row => row.calls)) });
}
