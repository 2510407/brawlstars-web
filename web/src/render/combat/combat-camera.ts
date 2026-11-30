import { PerspectiveCamera, Vector3 } from 'three';
import type { GameData, Vec } from '../../game/core/types';
import { COMBAT_CAMERA_SOURCE as SOURCE } from '../generated/combat-camera';
import { EFFECT_SHAKE } from '../effects/effect-shake';

export const COMBAT_CAMERA_BUILD = {
  ...SOURCE,
  logicUnits: 300, displayTileX: 48, displayTileY: 36,
  normalFov: 15, near: 1000, far: 30000, displayToWorldX: 6.25,
  targetOffset: 280, followOffset: 48, sideMargin: 72,
  referenceHalfWidth: 512, referenceHalfHeight: 288,
  distanceThreshold: .5, retentionStart: Math.fround(.99),
  retentionFloor: Math.fround(.6), retentionDecay: Math.fround(.1),
} as const;
const POLICY = { samplingHz: 60, maximumCatchUpSeconds: 1, clockEpsilon: 1e-9 } as const;
const f32 = Math.fround;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export interface CameraSnapshot { point: Vec; mapWidth: number; mapHeight: number }
export interface CombatViewport { width: number; height: number; scale: number; sideInset: number; topInset: number }

export function combatViewport(width: number, height: number, mapWidth: number): CombatViewport {
  if (![width, height].every(value => Number.isFinite(value) && value > 0) || !Number.isSafeInteger(mapWidth) || mapWidth <= 0) throw new Error('Combat camera viewport is invalid');
  const scale = Math.min(width * SOURCE.screenWidthFactor, height * SOURCE.screenHeightFactor);
  const w = Math.round(width / scale), h = Math.round(height / scale);
  const ratio = f32(f32(f32(h * SOURCE.aspectThreshold) / w) - 1);
  return { width: w, height: h, scale,
    sideInset: mapWidth > 21 ? Math.max(0, w * .5 - COMBAT_CAMERA_BUILD.referenceHalfWidth) : 0,
    topInset: ratio > .01 ? f32(ratio * COMBAT_CAMERA_BUILD.referenceHalfHeight) : 0 };
}

export function combatFocus(snapshot: CameraSnapshot, viewport: CombatViewport): Vec {
  const b = COMBAT_CAMERA_BUILD;
  if (![snapshot.point.x, snapshot.point.y].every(Number.isFinite) || ![snapshot.mapWidth, snapshot.mapHeight].every(value => Number.isSafeInteger(value) && value > 0)) throw new Error('Combat camera snapshot is invalid');
  const worldWidth = f32(snapshot.mapWidth * b.displayTileX), worldHeight = f32(snapshot.mapHeight * b.displayTileY);
  const halfX = f32(viewport.width * .5 / SOURCE.defaultZoom), halfY = f32(viewport.height * .5 / SOURCE.defaultZoom);
  const minX = f32(halfX - f32(viewport.sideInset + b.sideMargin)), maxX = f32(f32(worldWidth - halfX) + f32(viewport.sideInset + b.sideMargin));
  const minY = f32(halfY - f32(viewport.topInset + SOURCE.topMargin)), maxY = f32(f32(worldHeight - halfY) + f32(viewport.topInset + SOURCE.bottomMargin));
  const x = f32(snapshot.point.x * b.displayTileX), y = f32(f32(snapshot.point.y * b.displayTileY) - b.followOffset);
  return { x: minX >= maxX ? f32(worldWidth * .5) : clamp(x, minX, maxX), y: Math.min(Math.max(y, minY), maxY) };
}

export function combatPerspective(width: number, height: number, zoom: number = SOURCE.defaultZoom) {
  const b = COMBAT_CAMERA_BUILD;
  if (![width, height, zoom].every(value => Number.isFinite(value) && value > 0)) throw new Error('Combat camera perspective input is invalid');
  const ratio = f32(height / width);
  const fov = f32(ratio * SOURCE.aspectThreshold) <= 1 ? b.normalFov : f32(f32(Math.atan(f32(ratio * SOURCE.atanFactor))) * SOURCE.atanDegrees);
  const angle = f32(fov * SOURCE.halfRadiansPerDegree);
  const tangent = f32(Math.tan(angle));
  const distance = f32(f32(zoom * SOURCE.distanceSlope + SOURCE.distanceIntercept) * SOURCE.distanceBase);
  if (!Number.isFinite(distance) || distance <= b.near || tangent <= 0 || !Number.isFinite(tangent)) throw new Error('Combat camera projection is outside the source frustum');
  return { fov, tangent, distance, aspect: f32(1 / ratio), near: b.near / b.logicUnits, far: b.far / b.logicUnits };
}

export function applyCombatCamera(camera: PerspectiveCamera, width: number, height: number, focus: Vec, target = new Vector3(), zoom: number = SOURCE.defaultZoom, shake: Vec = { x: 0, y: 0 }) {
  if (![focus.x, focus.y].every(Number.isFinite)) throw new Error('Combat camera focus is invalid');
  const b = COMBAT_CAMERA_BUILD, projection = combatPerspective(width, height, zoom);
  target.set(focus.x * b.displayToWorldX / b.logicUnits, 0, (focus.y * SOURCE.displayToWorldY + b.targetOffset) / b.logicUnits);
  if (![shake.x, shake.y].every(Number.isFinite)) throw new Error('Combat camera shake is invalid');
  target.x += shake.x * EFFECT_SHAKE.cameraScale / b.logicUnits;
  target.z -= shake.y * EFFECT_SHAKE.cameraScale / b.logicUnits;
  camera.position.copy(target).add(new Vector3(0, projection.distance * SOURCE.eyeHeight / b.logicUnits, -projection.distance * SOURCE.eyeDepth / b.logicUnits));
  camera.up.set(0, 1, 0); camera.lookAt(target);
  camera.fov = projection.fov; camera.aspect = projection.aspect; camera.near = projection.near; camera.far = projection.far;
  const top = projection.near * projection.tangent, right = top * projection.aspect;
  camera.projectionMatrix.makePerspective(-right, right, top, -top, projection.near, projection.far);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  camera.updateMatrixWorld(true);
  return target;
}

export function advanceCombatFocus(current: Vec, goal: Vec, retention: number, dt: number) {
  if (![current.x, current.y, goal.x, goal.y, retention, dt].every(Number.isFinite) || dt <= 0 || retention < 0 || retention > 1) throw new Error('Combat camera follow state is invalid');
  const dx = f32(goal.x - current.x), dy = f32(goal.y - current.y);
  const distance = f32(Math.sqrt(f32(dy * dy + f32(dx * dx))));
  if (distance <= COMBAT_CAMERA_BUILD.distanceThreshold) retention = 0;
  else {
    if (retention < .5) retention = COMBAT_CAMERA_BUILD.retentionStart;
    retention = Math.max(COMBAT_CAMERA_BUILD.retentionFloor, f32(retention - dt * COMBAT_CAMERA_BUILD.retentionDecay));
  }
  return { x: f32(f32(current.x - goal.x) * retention + goal.x), y: f32(f32(current.y - goal.y) * retention + goal.y), retention };
}

export class CombatCamera {
  readonly target = new Vector3();
  private width = 1;
  private height = 1;
  private stage: CombatViewport | null = null;
  private focus: Vec | null = null;
  private retention = 0;
  private elapsed = 0;
  private failure: string | null = null;
  private signature = '';
  constructor(readonly camera: PerspectiveCamera, build: GameData['build']) {
    if (build.version !== SOURCE.build.version || build.sha !== SOURCE.build.sha) throw new Error('Combat camera belongs to a different APK build');
  }
  reset() { this.focus = null; this.retention = 0; this.elapsed = 0; this.signature = ''; this.failure = null; }
  resize(width: number, height: number) {
    if (![width, height].every(value => Number.isFinite(value) && value > 0)) { this.failure = 'Combat camera canvas has no valid viewport'; this.focus = null; return false; }
    if (width !== this.width || height !== this.height) { this.width = width; this.height = height; this.reset(); }
    return true;
  }
  update(snapshot: CameraSnapshot, dt: number, shake: Vec = { x: 0, y: 0 }) {
    try {
      if (!Number.isFinite(dt) || dt < 0) throw new Error('Combat camera clock is invalid');
      if (this.failure) throw new Error(this.failure);
      const signature = `${snapshot.mapWidth}:${snapshot.mapHeight}:${this.width}:${this.height}`;
      const stage = combatViewport(this.width, this.height, snapshot.mapWidth), goal = combatFocus(snapshot, stage);
      if (!this.focus || signature !== this.signature || dt > POLICY.maximumCatchUpSeconds) { this.focus = { ...goal }; this.elapsed = 0; this.retention = 0; }
      else {
        this.elapsed += dt;
        const ticks = Math.floor(this.elapsed * POLICY.samplingHz + POLICY.clockEpsilon);
        this.elapsed -= ticks / POLICY.samplingHz;
        for (let index = 0; index < ticks; index++) {
          const next = advanceCombatFocus(this.focus, goal, this.retention, f32(1 / POLICY.samplingHz));
          this.focus = { x: next.x, y: next.y }; this.retention = next.retention;
        }
      }
      this.stage = stage; this.signature = signature;
      applyCombatCamera(this.camera, this.width, this.height, this.focus, this.target, SOURCE.defaultZoom, shake);
      return true;
    } catch (error) { this.focus = null; this.elapsed = 0; this.retention = 0; this.signature = ''; this.stage = null; this.failure = error instanceof Error ? error.message : String(error); return false; }
  }
  recover() { if (this.failure) this.reset(); }
  get diagnostics() { return { failure: this.failure, focus: this.focus && { ...this.focus }, target: this.target.toArray(), retention: this.retention, stage: this.stage, fov: this.camera.fov }; }
}
