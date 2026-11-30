import { PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import type { PreparedBuffiesResult } from '../../platform/progression/buffies-delivery';
import type { BuffiesActorLibrary } from './buffies-actors';
import { type ActorModel, type ModelLibrary } from './models';
import { presentationCamera, presentationTransform, PRESENTATION_BUILD } from './presentation';
import { CharacterCompositor } from './character-compositor';

const SURFACE = { maximumRatio: 2, maximumDimension: 2048, overscan: 3, degree: Math.PI / 180 } as const;
export interface ClawActorSlot { key: 'buffie' | 'brawler'; bounds: [number, number, number, number]; placement: readonly number[] }
export function clawInitialScale(home: number, requested: number) {
  if (![home, requested].every(value => Number.isFinite(value) && value > 0)) throw new Error('Claw actor scale is invalid');
  return requested === 1 ? home : requested;
}
export function clawActorCamera(width: number, height: number, outputWidth: number, outputHeight: number, offset: readonly number[], camera = new PerspectiveCamera()) {
  if (offset.length !== 3 || !offset.every(Number.isFinite)) throw new Error('Claw camera offset is invalid');
  presentationCamera({ x: outputWidth / 2, y: outputHeight / 2, width, height, context: 'home' }, outputWidth, outputHeight, camera);
  camera.position.set(PRESENTATION_BUILD.eye[0] - offset[0], PRESENTATION_BUILD.eye[1] - offset[1], PRESENTATION_BUILD.eye[2] - offset[2]);
  camera.lookAt(-offset[0], -offset[1], -offset[2]); camera.updateMatrixWorld(true); return camera;
}
export class ClawActors {
  private readonly renderer = new WebGLRenderer({ alpha: true, antialias: true });
  private readonly camera = new PerspectiveCamera();
  private readonly scene = new Scene();
  private readonly outline = new CharacterCompositor();
  private readonly actors = new Map<string, ActorModel>();
  private readonly canvases = new Map<string, HTMLCanvasElement>();
  private disposed = false;
  private won = false;
  constructor(private readonly library: BuffiesActorLibrary, private readonly brawlers: ModelLibrary,
    private readonly result: PreparedBuffiesResult, readonly slots: readonly ClawActorSlot[], brawlerId: string) {
    try {
      const buffie = library.instantiate(result.skin.index); this.actors.set('buffie', buffie);
      const hero = brawlers.presentation(brawlerId, 'home'); this.actors.set('brawler', hero);
      const source = library.source(result.skin.index), settings = library.settings(result.skin.index, 'unlocking');
      buffie.root.scale.setScalar(clawInitialScale(presentationTransform(source, 'home').scale, settings.scale));
      buffie.root.rotation.y = settings.rotation * SURFACE.degree;
      buffie.play('buddySwing'); hero.play('idle');
      for (const [key, actor] of this.actors) { actor.root.visible = false; this.scene.add(actor.root); const canvas = document.createElement('canvas'); canvas.dataset.clawActor = key; canvas.style.cssText = 'width:100%;height:100%;display:block'; this.canvases.set(key, canvas); }
      this.renderer.setClearColor(0, 0);
    } catch (error) { this.dispose(); throw error; }
  }
  markup(slot: ClawActorSlot) {
    const width = (slot.bounds[2] - slot.bounds[0]) * SURFACE.overscan, height = (slot.bounds[3] - slot.bounds[1]) * SURFACE.overscan;
    const [a, b, c, d, x, y] = slot.placement, det = a * d - b * c;
    if (!Number.isFinite(det) || det === 0) throw new Error('Claw placeholder placement is singular');
    const inverse = [d / det, -b / det, -c / det, a / det, (c * y - d * x) / det, (b * x - a * y) / det];
    return `<g transform="matrix(${inverse.join(' ')})"><foreignObject x="${-width / 2}" y="${-height / 2}" width="${width}" height="${height}" style="overflow:visible"><div xmlns="http://www.w3.org/1999/xhtml" data-live-surface="claw-${slot.key}" style="width:100%;height:100%;pointer-events:none"></div></foreignObject></g>`;
  }
  win() {
    if (this.won) return; this.won = true;
    for (const actor of this.actors.values()) actor.sequence('win', 'idle');
    const settings = this.library.settings(this.result.skin.index, 'afterUnlocking'), buffie = this.actors.get('buffie')!;
    buffie.root.scale.setScalar(settings.scale); buffie.root.rotation.y = settings.rotation * SURFACE.degree;
  }
  render(host: HTMLElement, dt: number, scale: number) {
    if (this.disposed) return;
    for (const actor of this.actors.values()) actor.update(dt);
    this.library.models.renderFaces(this.renderer); this.brawlers.renderFaces(this.renderer);
    const settings = this.library.settings(this.result.skin.index, this.won ? 'afterUnlocking' : 'unlocking');
    for (const slot of this.slots) {
      const mount = host.querySelector<HTMLElement>(`[data-live-surface="claw-${slot.key}"]`); if (!mount) continue;
      const actor = this.actors.get(slot.key)!, canvas = this.canvases.get(slot.key)!;
      if (canvas.parentElement !== mount) mount.replaceChildren(canvas);
      const width = slot.bounds[2] - slot.bounds[0], height = slot.bounds[3] - slot.bounds[1], outputWidth = width * SURFACE.overscan, outputHeight = height * SURFACE.overscan;
      const ratio = Math.min(Math.min(devicePixelRatio, SURFACE.maximumRatio) * scale, SURFACE.maximumDimension / Math.max(outputWidth, outputHeight));
      if (![width, height, ratio].every(n => Number.isFinite(n) && n > 0)) throw new Error('Claw actor surface exceeds GPU bounds');
      this.renderer.setDrawingBufferSize(outputWidth, outputHeight, ratio);
      clawActorCamera(width, height, outputWidth, outputHeight, slot.key === 'buffie' ? settings.offset : [0, 0, 0], this.camera);
      this.renderer.clear(); actor.root.visible = true;
      try { this.outline.render(this.renderer, this.scene, this.camera, 2 * ratio); } finally { actor.root.visible = false; }
      if (canvas.width !== this.renderer.domElement.width || canvas.height !== this.renderer.domElement.height) { canvas.width = this.renderer.domElement.width; canvas.height = this.renderer.domElement.height; }
      const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('Claw actor canvas is unavailable');
      ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(this.renderer.domElement, 0, 0);
    }
  }
  dispose() {
    if (this.disposed) return; this.disposed = true;
    for (const actor of this.actors.values()) { actor.stop(); actor.root.removeFromParent(); }
    this.actors.clear(); for (const canvas of this.canvases.values()) canvas.remove(); this.canvases.clear();
    this.outline.dispose(); this.renderer.dispose(); this.renderer.forceContextLoss();
  }
}
