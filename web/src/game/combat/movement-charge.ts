import values from './movement-charge-values.json';
import type { BrawlerData, GameData, Vec } from '../core/types';

export const MOVEMENT_CHARGE = values;
const BRIDGE = { unitsPerTile: 300, clockEpsilon: 1e-10, intMax: 0x7fffffff, nativeIntMaxRoot: 65535, percent: 100 } as const;
export interface MovementChargeState { elapsed: number; x: number; y: number; remainder: number }
export interface MovementChargeParameters { distanceUnits: number; chargeUnits: number }

export function normalSuperChargeUnits(damage: number, multiplier: number) {
  if (![damage, multiplier].every(Number.isSafeInteger) || damage < 0 || multiplier < 0 || damage * multiplier > BRIDGE.intMax) throw new Error('Invalid normal Super charge snapshot');
  return Math.trunc(damage * multiplier / BRIDGE.percent);
}

export function movementChargeParameters(build: GameData['build'], brawler: BrawlerData): MovementChargeParameters | null {
  if (build.version !== values.build.version || build.sha !== values.build.sha) throw new Error('Movement charge belongs to a different APK build');
  const binding = (values.bindings as Record<string, typeof values.bindings.max>)[brawler.id];
  if (!binding) return null;
  if (brawler.character.Name !== binding.character || brawler.character.Traits !== binding.traits) throw new Error(`Movement charge character binding mismatch: ${brawler.id}`);
  return { distanceUnits: binding.distanceUnits, chargeUnits: binding.chargeUnits };
}

export function nativeMovementCharge(dx: number, dy: number, remainder: number, parameters: MovementChargeParameters) {
  const { distanceUnits, chargeUnits } = parameters;
  if (![dx, dy, remainder, distanceUnits, chargeUnits].every(Number.isSafeInteger) || distanceUnits <= 0 || remainder < 0 || remainder >= distanceUnits || chargeUnits < 0) throw new Error('Invalid movement charge snapshot');
  const squared = dx * dx + dy * dy;
  if (!Number.isSafeInteger(squared) || squared > BRIDGE.intMax || remainder + Math.floor(Math.sqrt(squared)) > BRIDGE.intMax) throw new Error('Movement charge distance overflow');
  const distance = squared === BRIDGE.intMax ? BRIDGE.nativeIntMaxRoot : Math.floor(Math.sqrt(squared));
  const accumulated = remainder + distance, steps = Math.trunc(accumulated / distanceUnits), units = steps * chargeUnits;
  if (!Number.isSafeInteger(units) || units > BRIDGE.intMax) throw new Error('Movement charge amount overflow');
  return { remainder: accumulated % distanceUnits, units };
}

export function movementChargeOrigin(point: Vec): MovementChargeState {
  const x = Math.trunc(point.x * BRIDGE.unitsPerTile), y = Math.trunc(point.y * BRIDGE.unitsPerTile);
  if (![x, y].every(Number.isSafeInteger)) throw new Error('Invalid movement charge origin');
  return { elapsed: 0, x, y, remainder: 0 };
}

export function advanceMovementCharge(state: MovementChargeState, point: Vec, dt: number, parameters: MovementChargeParameters) {
  if (![state.elapsed, dt].every(Number.isFinite) || state.elapsed < 0 || state.elapsed >= 1 / values.samplingHz || dt < 0 || dt > 1 / values.samplingHz) throw new Error('Invalid movement charge clock');
  const next = movementChargeOrigin(point), elapsed = state.elapsed + dt;
  if (elapsed + BRIDGE.clockEpsilon < 1 / values.samplingHz) return { ...state, elapsed, units: 0 };
  const result = nativeMovementCharge(next.x - state.x, next.y - state.y, state.remainder, parameters);
  return { x: next.x, y: next.y, elapsed: Math.max(0, elapsed - 1 / values.samplingHz), remainder: result.remainder, units: result.units };
}
