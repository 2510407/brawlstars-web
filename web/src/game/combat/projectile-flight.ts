import type { Bullet, Row } from '../core/types';

export const CANNON_FLIGHT_SOURCE = {
  projectile: 'ArtilleryDudeTurretProjectile',
  gravity: 90,
  speed: 750,
  ticksPerSecond: 20,
  earlyTicks: 1,
  logicUnitsPerTile: 300,
  maximumCoordinate: 18000,
  maximumDurationTicks: 1000,
} as const;

export interface NativeConstantFlight {
  startX: number; startY: number; endX: number; endY: number;
  startTick: number; endTick: number; tick: number;
  initialZ: number; gravity: number; speed: number;
  constantFlyTime: boolean; travelType: number; bouncePercent: number; steerLifeTime: number;
}

const i32 = (value: bigint) => BigInt.asIntN(32, value);
const divide = (a: bigint, b: bigint) => b === 0n ? 0n : a / b;
const multiply32 = (a: bigint, b: bigint) => i32(a * b);

export function nativeConstantFlight(input: NativeConstantFlight) {
  const entries = [input.startX, input.startY, input.endX, input.endY, input.startTick, input.endTick,
    input.tick, input.initialZ, input.gravity, input.speed, input.travelType, input.bouncePercent, input.steerLifeTime];
  if (!entries.every(Number.isSafeInteger) || input.endTick <= input.startTick
    || input.tick < input.startTick || input.tick > input.endTick + 1
    || input.initialZ < 0 || input.initialZ > 3000 || input.gravity !== CANNON_FLIGHT_SOURCE.gravity
    || input.speed !== CANNON_FLIGHT_SOURCE.speed || !input.constantFlyTime || input.travelType !== 0
    || input.bouncePercent !== 0 || input.steerLifeTime !== 0
    || ![input.startX, input.startY, input.endX, input.endY].every(value => value >= 0 && value <= CANNON_FLIGHT_SOURCE.maximumCoordinate)
    || ![input.startTick, input.endTick, input.tick].every(value => value >= 0 && value < 0x7fffffff)
    || input.endTick - input.startTick > CANNON_FLIGHT_SOURCE.maximumDurationTicks) return null;

  const sx = BigInt(input.startX), sy = BigInt(input.startY), ex = BigInt(input.endX), ey = BigInt(input.endY);
  const duration = BigInt(input.endTick - input.startTick), elapsed = BigInt(input.tick - input.startTick);
  const x = input.tick > input.endTick ? ex : i32(divide(multiply32(duration - elapsed, sx), duration) + divide(multiply32(elapsed, ex), duration));
  const y = input.tick > input.endTick ? ey : i32(divide(multiply32(duration - elapsed, sy), duration) + divide(multiply32(elapsed, ey), duration));
  const startHeight = input.tick > input.endTick ? 0n : divide(multiply32(BigInt(input.initialZ), duration - elapsed), duration);
  const distance = BigInt(Math.floor(Math.sqrt(Number((ex - sx) ** 2n + (ey - sy) ** 2n))));
  const currentDistance = BigInt(Math.floor(Math.sqrt(Number((x - sx) ** 2n + (y - sy) ** 2n))));
  const speed = BigInt(Math.max(100, input.speed * 100));
  const fullTime = divide(1000000n * distance, speed);
  const boundedTime = fullTime <= 100n ? 100n : fullTime;
  const time = i32(divide(1000000n * currentDistance, speed));
  const acceleration = divide(-2000000n * BigInt(input.gravity), distance * distance);
  const linear = multiply32(divide(-(boundedTime * acceleration), 1000n), time);
  const quadratic = divide(time * time, 1000n) * acceleration;
  const height = divide(multiply32(300n, divide(linear, 1000n) + divide(quadratic, 1000n)), 1000n) + startHeight;
  return { x: Number(x), y: Number(y), height: Number(height < 0n ? 0n : height > 3000n ? 3000n : height) };
}

function zeroField(row: Row, key: string) {
  const value = row[key];
  return value === undefined || value === '' || value === '0';
}

export function cannonProjectileHeightTiles(bullet: Bullet): number | null {
  const row = bullet.source;
  if (row.Name !== CANNON_FLIGHT_SOURCE.projectile || row.Gravity !== '90' || row.Speed !== '750'
    || row.ConstantFlyTime?.toLowerCase() !== 'true' || row.EarlyTicks !== String(CANNON_FLIGHT_SOURCE.earlyTicks)
    || !zeroField(row, 'TravelType')
    || !zeroField(row, 'BouncePercent') || !zeroField(row, 'SteerLifeTime')
    || bullet.originHeight === undefined || bullet.landed) return null;
  const ticksExact = bullet.flightDuration * CANNON_FLIGHT_SOURCE.ticksPerSecond;
  const endTick = Math.round(ticksExact);
  if (!Number.isFinite(ticksExact) || Math.abs(ticksExact - endTick) > 1e-6) return null;
  const tick = Math.max(0, Math.floor(bullet.age * CANNON_FLIGHT_SOURCE.ticksPerSecond + 1e-6))
    + CANNON_FLIGHT_SOURCE.earlyTicks;
  const toLogic = (value: number) => Math.trunc(value * CANNON_FLIGHT_SOURCE.logicUnitsPerTile);
  const initialZ = Math.round(bullet.originHeight * CANNON_FLIGHT_SOURCE.logicUnitsPerTile);
  const result = nativeConstantFlight({
    startX: toLogic(bullet.origin.x), startY: toLogic(bullet.origin.y),
    endX: toLogic(bullet.aim.x), endY: toLogic(bullet.aim.y),
    startTick: 0, endTick, tick, initialZ,
    gravity: CANNON_FLIGHT_SOURCE.gravity, speed: CANNON_FLIGHT_SOURCE.speed,
    constantFlyTime: true, travelType: 0, bouncePercent: 0, steerLifeTime: 0,
  });
  return result ? result.height / CANNON_FLIGHT_SOURCE.logicUnitsPerTile : null;
}
