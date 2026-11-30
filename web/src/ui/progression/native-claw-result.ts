import type { NativeData } from '../core/native';
export const CLAW_RESULT_BUILD = { controllerRva: 0xA34AF8, pressWindow: Math.fround(0.5), secondItemDelay: Math.fround(0.15) } as const;
export function clawPlaceholderBounds(data: NativeData, id: number): [number, number, number, number] {
  const visit = (id: number, stack: Set<number>): [number, number][] => {
    if (stack.has(id)) throw new Error('Cyclic claw placeholder geometry');
    const next = new Set(stack).add(id), points: [number, number][] = (data.shapes[id] ?? []).flatMap(command => command.vertices.map(v => [v[0], v[1]] as [number, number]));
    const text = data.texts[id]; if (text) points.push([text.left, text.top], [text.right, text.bottom]);
    const clip = data.clips[id];
    for (const [child, matrix] of clip?.frames[0] ?? []) {
      if (data.modifiers[clip.children[child]] !== undefined) continue;
      const m = data.matrices[matrix]; if (!m) throw new Error('Missing claw placeholder matrix');
      points.push(...visit(clip.children[child], next).map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]] as [number, number]));
    }
    return points;
  };
  const points = visit(id, new Set());
  const bounds: [number, number, number, number] = [Math.min(...points.map(p => p[0])), Math.min(...points.map(p => p[1])), Math.max(...points.map(p => p[0])), Math.max(...points.map(p => p[1]))];
  if (!bounds.every(Number.isFinite) || bounds[2] <= bounds[0] || bounds[3] <= bounds[1]) throw new Error(`Claw placeholder geometry is unresolved: ${id}`);
  return bounds;
}
export interface ClawTimeline { fps: number; labels: Record<string, number> }
export type ClawPhase = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 11 | 12 | 13 | 14 | 15;
export class ClawResultClock {
  phase: ClawPhase = 2;
  frame: number;
  private elapsed = 0;
  private first: number;
  private last: number;
  private pressTimer = 0;
  private gate = false;
  private phaseElapsed = 0;
  constructor(readonly timeline: ClawTimeline) {
    if (!(timeline.fps > 0)) throw new Error('Invalid claw source frame rate');
    for (const key of ['drop_start', 'drop_end', 'lift_start', 'lift_end', 'open_capsule_start', 'open_capsule_end', 'show_info_start', 'show_info_end']) this.label(key);
    this.frame = this.first = this.label('drop_start'); this.last = this.label('drop_end');
  }
  private label(key: string) {
    const value = this.timeline.labels[key]; if (!Number.isInteger(value) || value < 0) throw new Error(`Missing claw source label: ${key}`); return value;
  }
  private play(phase: ClawPhase, first: string, last: string) {
    this.phase = phase; this.first = this.label(first); this.last = this.label(last); this.frame = this.first; this.elapsed = 0;
    if (this.last < this.first) throw new Error('Reversed claw source interval');
  }
  descend(frame: number) {
    if (this.phase !== 2) return;
    if (!Number.isFinite(frame)) throw new Error('Invalid claw descent frame');
    this.frame = Math.min(this.last, Math.max(this.first, frame));
    if (this.frame >= this.last) this.phase = 3;
  }
  update(dt: number, pressed: boolean, prepared: boolean) {
    if (!Number.isFinite(dt) || dt < 0) throw new Error('Invalid claw result delta');
    const f = Math.fround, previous = this.phase; this.phaseElapsed += dt;
    this.pressTimer = pressed ? f(CLAW_RESULT_BUILD.pressWindow - f(dt)) : f(this.pressTimer - f(dt));
    if ((this.phase === 6 || this.phase === 7) && this.pressTimer > 0) this.gate = true;
    if ([4, 5, 8, 12, 14].includes(this.phase)) {
      this.elapsed += dt; this.frame = Math.min(this.last, this.first + Math.floor(this.elapsed * this.timeline.fps));
    }
    switch (this.phase) {
      case 3: if (prepared) this.play(4, 'drop_end', 'drop_end'); break;
      case 4: if (this.frame >= this.last) this.play(5, 'lift_start', 'lift_end'); break;
      case 5: if (this.frame >= this.last) this.phase = 6; break;
      case 6: this.phase = 7; break;
      case 7: if (this.gate) this.play(8, 'open_capsule_start', 'open_capsule_end'); break;
      case 8: if (this.frame >= this.last) { this.phase = 11; this.pressTimer = 0; } break;
      case 11: this.play(12, 'show_info_start', 'show_info_end'); this.pressTimer = 0; break;
      case 12:
        if (this.frame >= this.last && this.pressTimer > 0) { this.phase = this.timeline.labels.show_info_2_end === undefined ? 15 : 13; this.pressTimer = 0; }
        break;
      case 13: this.play(14, 'show_info_2_start', 'show_info_2_end'); this.pressTimer = 0; break;
      case 14: if (this.frame >= this.last && this.pressTimer > 0) { this.phase = 15; this.pressTimer = 0; } break;
    }
    if (this.phase !== previous) this.phaseElapsed = 0;
    return this.phase;
  }
  get segmentSeconds() { return this.elapsed; }
  get phaseSeconds() { return this.phaseElapsed; }
}
