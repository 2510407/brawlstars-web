import { ActorRotation } from '../../render/actors/actor-rotation';
import type { ActorModel } from '../../render/actors/models';
import { viewport } from '../shell/native-assets';

type Context = 'home' | 'hero' | 'profile';

export class ActorRotationInput {
  private readonly abort = new AbortController();
  private readonly rotations = new WeakMap<ActorModel, ActorRotation>();
  private pointer: { id: number; area: SVGGraphicsElement; actor: ActorModel; rotation: ActorRotation } | null = null;

  constructor(resolve: (context: Context) => ActorModel | null) {
    const options = { signal: this.abort.signal, capture: true };
    document.addEventListener('pointerdown', event => {
      if (this.pointer || event.button !== 0 || !event.isPrimary) return;
      const area = (event.target as Element).closest<SVGGraphicsElement>('[data-actor-rotation]');
      if (!area) return;
      const actor = resolve(area.dataset.actorRotation as Context);
      if (!actor) return;
      const rotation = this.state(actor), x = this.coordinate(area, event);
      if (x === null) return;
      event.preventDefault(); event.stopPropagation();
      area.setPointerCapture(event.pointerId);
      rotation.begin(x); area.style.cursor = 'grabbing';
      this.pointer = { id: event.pointerId, area, actor, rotation };
    }, options);
    document.addEventListener('pointermove', event => {
      const pointer = this.pointer;
      if (!pointer || pointer.id !== event.pointerId) return;
      const x = this.coordinate(pointer.area, event);
      if (x === null || !pointer.area.isConnected) { this.cancel(); return; }
      pointer.rotation.move(x); event.preventDefault(); event.stopPropagation();
    }, options);
    document.addEventListener('pointerup', event => {
      if (this.pointer?.id !== event.pointerId) return;
      this.pointer.rotation.release(); this.finish(); event.preventDefault(); event.stopPropagation();
    }, options);
    for (const name of ['pointercancel', 'lostpointercapture'] as const) document.addEventListener(name, event => {
      if (this.pointer?.id === event.pointerId) this.cancel();
    }, options);
    window.addEventListener('blur', () => this.cancel(), { signal: this.abort.signal });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.cancel(); }, { signal: this.abort.signal });
  }

  private coordinate(area: SVGGraphicsElement, event: PointerEvent) {
    if (!area.getScreenCTM()) return null;
    // DD7A90 reads stage coordinates, independent of the actor area's own scale.
    const x = event.clientX / viewport().scale;
    return Number.isFinite(x) ? x : null;
  }
  private state(actor: ActorModel) {
    let state = this.rotations.get(actor);
    if (!state) { state = new ActorRotation(); this.rotations.set(actor, state); }
    return state;
  }
  private finish() {
    const pointer = this.pointer; this.pointer = null;
    if (!pointer) return;
    pointer.area.style.cursor = 'grab';
    if (pointer.area.hasPointerCapture(pointer.id)) pointer.area.releasePointerCapture(pointer.id);
  }
  cancel() { this.pointer?.rotation.cancel(); this.finish(); }
  update(actor: ActorModel, dt: number) {
    if (this.pointer && (!this.pointer.area.isConnected || this.pointer.actor !== actor
      || this.pointer.area.getBoundingClientRect().width === 0 || this.pointer.area.closest('[inert]'))) this.cancel();
    const rotation = this.rotations.get(actor);
    if (!rotation) return;
    const angle = rotation.update(dt) * Math.PI / 180;
    // Rotate each source actor around its own origin, retaining companion offsets.
    for (const member of actor.members) member.root.rotation.y = angle;
  }
  dispose() { this.cancel(); this.abort.abort(); }
}
