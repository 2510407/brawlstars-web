
export type NativePlacementTransformInput = {
  mode: number;
  branch: number;
  width: number;
  height: number;
  x: number;
  y: number;
  footprint2: boolean;
  specialSelected: boolean;
};

export type NativePlacementTransformResult = {
  accepted: boolean;
  x: number;
  y: number;
};

export const NATIVE_PLACEMENT_MODE_LABELS_BY_RAW_VALUE = Object.freeze({
  0: Object.freeze({ label: "NORMAL", frame: 0 }),
  1: Object.freeze({ label: "MIRROR_X", frame: 1 }),
  2: Object.freeze({ label: "MIRROR_Y", frame: 2 }),
  3: Object.freeze({ label: "MIRROR_DIAGONAL", frame: 4 }),
  4: Object.freeze({ label: "MIRROR_BOTH", frame: 3 }),
} as const);

export type NativePlacementMode = keyof typeof NATIVE_PLACEMENT_MODE_LABELS_BY_RAW_VALUE;

export const MAPMAKER_PLACEMENT_SOURCE = Object.freeze({
  elfSha256: 'ec549efe54b89a06c11a11e48f89bae109c954aa4871aad8611d5a850102ca74',
  transformRva: 0xc9f02c,
  transformSha256: 'e5660301e37e98cc630fff55e2b41be9664f095b1c7d6367bf25f05b9286e370',
  fixtures: 'research/native/mapmaker-native-placement/oracle/native-fixtures.json',
} as const);

const i32 = (value: number): number => value | 0;
const add32 = (left: number, right: number): number => (left + right) | 0;
const sub32 = (left: number, right: number): number => (left - right) | 0;
const mul32 = (left: number, right: number): number => Math.imul(left, right);

export function nativePlacementTransform({
  mode: rawMode,
  branch: rawBranch,
  width: rawWidth,
  height: rawHeight,
  x: rawX,
  y: rawY,
  footprint2,
  specialSelected,
}: NativePlacementTransformInput): NativePlacementTransformResult {
  const mode = i32(rawMode);
  const branch = i32(rawBranch);
  const width = i32(rawWidth);
  const height = i32(rawHeight);
  let x = i32(rawX);
  let y = i32(rawY);
  const a5 = footprint2 ? 1 : 0;
  const maxX = sub32(width, 1);
  const maxY = sub32(height, 1);

  if (mode !== 0) {
    if (a5 === 0) {
      if (branch !== 0) {
        if (mode === 4) {
          if (maxX === mul32(2, x)) {
            if (maxY === mul32(2, y)) {
              return { accepted: false, x, y };
            }
          }
        } else if (mode !== 2) {
          if (mode === 1 && maxX === mul32(2, x)) {
            return { accepted: false, x, y };
          }
        } else if (maxY === mul32(2, y)) {
          return { accepted: false, x, y };
        }
      }
    } else {
      const widthEdge = maxX >= 0 ? maxX : width;
      const xMid = widthEdge >> 1;
      if (x === xMid) x = sub32(x, 2);
      else if (x === sub32(xMid, 1)) x = sub32(x, 1);

      const heightEdge = maxY >= 0 ? maxY : add32(maxY, 1);
      const yMid = heightEdge >> 1;
      if (y === yMid) y = sub32(y, 2);
      else if (y === sub32(yMid, 1)) y = sub32(y, 1);
    }
  }

  if (specialSelected) return { accepted: branch === 0, x, y };

  if (branch === 0) return { accepted: true, x, y };

  if (branch === 1) {
    if (mode === 4 || mode === 1) {
      x = sub32(sub32(maxX, a5), x);
      return { accepted: true, x, y };
    }
    return { accepted: false, x, y };
  }

  if (branch === 2) {
    if (mode === 4 || mode === 2) {
      y = sub32(sub32(maxY, a5), y);
      return { accepted: true, x, y };
    }
    return { accepted: false, x, y };
  }

  if (branch === 3 && (sub32(mode, 3) >>> 0) <= 1) {
    x = sub32(maxX, x);
    y = sub32(maxY, y);
    if (a5 === 0) return { accepted: true, x, y };
    x = sub32(x, 1);
    y = sub32(y, 1);
    return { accepted: true, x, y };
  }

  return { accepted: false, x, y };
}

export function nativePlacementNextMode(rawMode: number): number {
  const mode = i32(rawMode);
  return mode <= 3 ? add32(mode, 1) : 0;
}
