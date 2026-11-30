const float = (bits: number) => new Float32Array(new Uint32Array([bits]).buffer)[0];
export const CLAW_MOTION = {
  halfPi: float(0x3fc90fd0), inputOffset: float(0x3ea0d973), inputMin: float(0xbffd567c), inputMax: float(0xbf59258f),
  followOld: float(0x3f19999a), followNew: float(0x3ecccccc), restTolerance: float(0x3ca3d70a),
  springGain: 1000, springMin: 40, springMax: 400, step: float(0x3c83126f), springStep: float(0x3c51b718), damping: float(0x3f4ccccd),
  pressureUp: 20, pressureDown: -10, targetLeftGain: float(0x401cb4df), targetRightGain: float(0x3fb12582),
  targetDeadzone: float(0x3d23d70a), targetGain: float(0x40cccccd), targetLimit: 400, returnDelay: 0.5, returnSpeed: 800,
  swayDamping: float(0x3f7ae148), swayNew: float(0x3e4ccccc), swayOld: float(0x3f4ccccd),
  ropeLength: 563, degrees: float(0x42652eed), pressureMax: 1, initialInputAngle: float(0x40490fd0),
  expressionCount: 12, seedModulo: 0x1177f,
  maximumPresses: 0x7fffffff,
} as const;
const f = Math.fround;
const madd = (a: number, b: number, c: number) => f(a * b + c);
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));

export interface ClawMotion {
  inputAngle: number; stickAngle: number; stickVelocity: number;
  homeX: number; targetX: number; displayX: number; velocity: number; returnElapsed: number;
  pressure: number; dropElapsed: number;
}
export interface ClawInput { active: boolean; presses: number; phase: number; forceX: number }

export function clawExpression(seed: number, draw: number) {
  if (![seed, draw].every(Number.isInteger) || seed < 0 || seed > 0x7fffffff || draw < 0 || draw > 0x7fffffff) throw new Error('Invalid claw face RNG snapshot');
  const previous = seed % CLAW_MOTION.expressionCount, next = (seed + draw % CLAW_MOTION.seedModulo) | 0;
  if (next < 0) throw new Error('Claw face seed overflow');
  let expression = next % CLAW_MOTION.expressionCount;
  if (expression === previous) expression = (previous + 1) % CLAW_MOTION.expressionCount;
  return { seed: next, expression: expression + 1 };
}

export function initialClawMotion(homeX = 0): ClawMotion {
  if (!Number.isFinite(homeX)) throw new Error('Claw origin is invalid');
  return { inputAngle: CLAW_MOTION.initialInputAngle, stickAngle: 0, stickVelocity: 0, homeX: f(homeX), targetX: 0, displayX: 0, velocity: 0, returnElapsed: 0, pressure: 0, dropElapsed: 0 };
}

export function stepClawMotion(previous: ClawMotion, input: ClawInput, elapsed: number): ClawMotion {
  if (!Object.values(previous).every(Number.isFinite) || !Number.isFinite(elapsed) || elapsed < 0
      || !Number.isInteger(input.presses) || input.presses < 0 || input.presses > CLAW_MOTION.maximumPresses || !Number.isInteger(input.phase) || input.phase < 1 || input.phase > 15
      || !Number.isFinite(input.forceX) || typeof input.active !== 'boolean') throw new Error('Claw input snapshot is invalid');
  const state = { ...previous }, c = CLAW_MOTION, dt = f(elapsed);
  if (input.active) {
    state.stickVelocity = 0;
    const desired = clamp(f(state.inputAngle + c.inputOffset), c.inputMin, c.inputMax);
    state.stickAngle = madd(desired, c.followNew, f(state.stickAngle * c.followOld));
  } else {
    const displacement = f(state.stickAngle + c.halfPi), distance = Math.abs(displacement);
    let velocity = state.stickVelocity;
    if (distance > c.restTolerance) {
      const force = clamp(f(distance * c.springGain), c.springMin, c.springMax);
      velocity = madd(displacement < 0 ? force : -force, c.step, velocity);
    } else if (Math.abs(velocity) < 0.5) velocity = f(velocity * c.damping);
    state.stickAngle = madd(velocity, c.springStep, state.stickAngle);
    state.stickVelocity = f(velocity * c.damping);
  }
  const oldPressure = state.pressure;
  state.pressure = clamp(madd(input.presses > 0 ? c.pressureUp : c.pressureDown, dt, oldPressure), 0, 1);
  const descent = Math.max(0, f(madd(state.pressure, f(input.presses + 2), -2) * dt));
  state.dropElapsed = Math.max(0, f(state.dropElapsed + descent));
  if (oldPressure <= 0 && state.pressure > 0) state.velocity = f(state.velocity + (state.targetX < state.displayX ? 1 : -1));
  const displacement = f(state.stickAngle + c.halfPi), signed = f(displacement * (displacement < 0 ? c.targetLeftGain : c.targetRightGain));
  const magnitude = Math.max(0, f(Math.abs(signed) - c.targetDeadzone));
  state.targetX = clamp(madd(signed < 0 ? -magnitude : magnitude, c.targetGain, state.targetX), -c.targetLimit, c.targetLimit);
  if (input.phase >= 5) {
    state.returnElapsed = f(state.returnElapsed + dt);
    if (state.returnElapsed >= c.returnDelay) {
      if (state.targetX < state.homeX) state.targetX = Math.min(state.homeX, madd(dt, c.returnSpeed, state.targetX));
      else if (state.targetX > state.homeX) state.targetX = Math.max(state.homeX, madd(dt, -c.returnSpeed, state.targetX));
    }
  }
  const attenuation = input.phase >= 5 ? clamp(f(state.returnElapsed - c.returnDelay), 0, 1) : 0;
  const force = madd(f(1 - attenuation), f(input.forceX), f(state.targetX - state.displayX));
  state.velocity = f(madd(force, c.step, state.velocity) * c.swayDamping);
  const next = f(state.velocity + state.displayX);
  state.displayX = input.phase <= 5 ? next : madd(next, c.swayOld, f(state.targetX * c.swayNew));
  return state;
}
