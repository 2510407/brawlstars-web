import { Group } from 'three';
import type { BrawlerData, GameData } from '../../game/core/types';
import { COMBAT_BODY_SOURCE as SOURCE } from '../generated/combat-body';

export const COMBAT_BODY_BUILD = { ...SOURCE, logicUnits: 300, rightAngle: 90 } as const;
const f32 = Math.fround;
export interface BodySnapshot { x: number; y: number; height: number; angle: number }
export type CombatBodySource = Pick<BrawlerData, 'id' | 'character'>;

export function combatBodyScale(character: BrawlerData['character']) {
  const text = character.Scale;
  if (typeof text !== 'string' || !/^\d+$/.test(text) || !Number.isSafeInteger(Number(text)) || Number(text) <= 0) throw new Error('Combat body source Scale is invalid');
  const scale = f32(SOURCE.modelUnits * f32(Number(text) * SOURCE.percent));
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('Combat body source scale is outside the model range');
  return scale;
}

export function normalBodyTransform(scale: number, x: number, y: number, height: number, angleDegrees: number) {
  if (![scale, x, y, height, angleDegrees].every(Number.isFinite) || scale <= 0) throw new Error('Combat body snapshot is invalid');
  const size = f32(scale * f32(height * SOURCE.heightGrowth + 1));
  if (!Number.isFinite(size) || size <= 0) throw new Error('Combat body height is outside the model range');
  const result = { scale: size / COMBAT_BODY_BUILD.logicUnits, x: f32(x) / COMBAT_BODY_BUILD.logicUnits,
    y: f32(height * SOURCE.heightProjection) / COMBAT_BODY_BUILD.logicUnits,
    z: f32(y) / COMBAT_BODY_BUILD.logicUnits, angle: f32(f32(angleDegrees) * SOURCE.radiansPerDegree) };
  if (!Object.values(result).every(Number.isFinite)) throw new Error('Combat body snapshot exceeds the source float range');
  return result;
}

export class CombatBody {
  private readonly scale: number;
  private readonly sourceValue: string;
  private failure: string | null = null;
  constructor(readonly root: Group, private readonly source: CombatBodySource, build: GameData['build']) {
    if (build.version !== SOURCE.build.version || build.sha !== SOURCE.build.sha) throw new Error('Combat body belongs to a different APK build');
    this.scale = combatBodyScale(source.character); this.sourceValue = source.character.Scale;
    root.name = `source-combat-body:${source.id}`;
    root.scale.setScalar(this.scale / COMBAT_BODY_BUILD.logicUnits);
  }
  update(snapshot: BodySnapshot, visible: boolean) {
    try {
      if (this.source.character.Scale !== this.sourceValue) throw new Error('Combat body source Scale changed; re-enter the match');
      if (![snapshot.x, snapshot.y, snapshot.height, snapshot.angle].every(Number.isFinite)) throw new Error('Combat body snapshot is invalid');
      const transform = normalBodyTransform(this.scale, snapshot.x * COMBAT_BODY_BUILD.logicUnits, snapshot.y * COMBAT_BODY_BUILD.logicUnits,
        snapshot.height * COMBAT_BODY_BUILD.logicUnits, COMBAT_BODY_BUILD.rightAngle - snapshot.angle * 180 / Math.PI);
      this.root.position.set(transform.x, transform.y, transform.z);
      this.root.rotation.set(0, transform.angle, 0); this.root.scale.setScalar(transform.scale);
      this.root.visible = visible; this.failure = null; return true;
    } catch (error) {
      this.root.visible = false; this.failure = error instanceof Error ? error.message : String(error); return false;
    }
  }
  get diagnostics() { return { id: this.source.id, sourceScale: this.sourceValue, nativeBaseScale: this.scale,
    position: this.root.position.toArray(), scale: this.root.scale.toArray(), angle: this.root.rotation.y, visible: this.root.visible, failure: this.failure,
    nativeCounterBinding: 'unresolved' as const }; }
}
