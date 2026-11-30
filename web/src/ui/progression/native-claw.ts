import { NativeAssets, viewport } from '../shell/native-assets';
import type { BuffiesMachine } from './buffies-data';
import { CLAW_MOTION, clawExpression, initialClawMotion, stepClawMotion } from './native-claw-motion';
import type { NativeState } from '../core/native';
import { updateNativeScene } from '../core/native-scene-update';
import { CLAW_RESULT_BUILD, ClawResultClock, clawPlaceholderBounds } from './native-claw-result';
import type { PreparedBuffiesResult } from '../../platform/progression/buffies-delivery';
import type { BuffiesActorLibrary } from '../../render/actors/buffies-actors';
import type { ModelLibrary } from '../../render/actors/models';
import { ClawActors, type ClawActorSlot } from '../../render/actors/claw-actors';
import { ClawNotificationLifecycle, type BuffiesNotificationState, type BuffiesNotificationAction } from '../../platform/progression/buffies-notification-phase';

const SCENE = { center: 'claw_machine_screen_center', fallback: 'gadget', layer: 'inner', stem: 'claw/inner', drop: 'inner/button', stick: 'inner/joystick' } as const;
const INPUT = { horizontalReach: 200, upperReach: -300, lowerReach: -50, keyOffset: 100 } as const;
const KEYS = { left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], drop: ['Space', 'ArrowDown'] } as const;
const KEY_SET = new Set<string>([...KEYS.left, ...KEYS.right, ...KEYS.drop]);
const CLAW_AUDIO: Record<string, string> = { sfx_claw_gacha_reveal_gadget_buffie_01: 'Claw_Gacha_Reveal_Gadget_Buffie', sfx_claw_gacha_reveal_star_buffie_01: 'Claw_Gacha_Reveal_Star_Buffie', sfx_claw_gacha_reveal_hyper_buffie_01: 'Claw_Gacha_Reveal_Hyper_Buffie', sfx_claw_gacha_reveal_bling_buffie_01: 'Claw_Gacha_Reveal_Bling_Buffie', sfx_buffie_brawler_merge_01: 'Buffie_Brawler_Merge' };

export interface ClawSound { stop(): void; playing(): boolean }
export interface ClawPreparedScene {
  result: PreparedBuffiesResult; library: BuffiesActorLibrary; brawlers: ModelLibrary; brawlerId: string;
  notification: { state: BuffiesNotificationState; persist(action: BuffiesNotificationAction): Promise<void> };
  finish(): Promise<void>;
}

export class ClawView {
  private readonly abort = new AbortController();
  private readonly held = new Set<number | string>();
  private readonly keys = new Set<string>();
  private readonly sounds = new Map<string, ClawSound>();
  private stickPointer: number | null = null;
  private motion = initialClawMotion();
  private readonly born = performance.now();
  private previous: number | null = null;
  private raf = 0;
  private failed = false;
  private readonly stage: HTMLElement;
  private readonly header: HTMLElement;
  private readonly base: NativeState;
  private readonly bindings: Map<string, number>;
  private readonly faces: { path: string; expression: number; phase: number; clip: number }[] = [];
  private readonly resultClock: ClawResultClock;
  private readonly actors: ClawActors | null;
  private readonly category: string;
  private advancePressed = false;
  private finishing = false;
  private notificationPending = false;
  private readonly notificationLifecycle: ClawNotificationLifecycle | null;
  private readonly emitted = new Set<string>();
  constructor(private readonly root: HTMLElement, private readonly assets: NativeAssets, private readonly machine: BuffiesMachine,
    private readonly headerMarkup: () => string, private readonly sound: (name: string) => ClawSound | undefined,
    private readonly resultUnavailable: () => void, private readonly prepared?: ClawPreparedScene) {
    if (!assets.buffies) throw new Error('Claw source snapshot is not prepared');
    this.notificationLifecycle = prepared ? new ClawNotificationLifecycle(prepared.notification.state) : null;
    for (const name of [SCENE.center, machine.ClawJoystickExportName, machine.ClawButtonExportName]) {
      if (!(name in assets.buffies.native.data.exports)) throw new Error(`Claw source root is missing: ${name}`);
    }
    const native = assets.buffies.native;
    const entries = native.describe(SCENE.center, 12);
    this.bindings = new Map([...entries, ...native.describe(machine.ClawJoystickExportName, 3), ...native.describe(machine.ClawButtonExportName, 3)].map(e => [e.path, e.id]));
    this.base = assets.state(native, SCENE.center); this.base.symbols = new Map();
    this.category = prepared?.result.kind ?? SCENE.fallback;
    const body = `${SCENE.center}/inner/${this.category}`, bodyClip = native.data.clips[this.bindings.get(body)!];
    this.resultClock = new ClawResultClock(bodyClip); this.actors = null;
    if (prepared) {
      try {
        const paths = { buffie: body + '/buddy_collected/buddy/ph', brawler: body + '/brawler/hero_item/inner/hero_area/hero_ph' } as const;
        const slots: ClawActorSlot[] = Object.entries(paths).map(([key, path]) => ({ key: key as ClawActorSlot['key'], bounds: clawPlaceholderBounds(native.data, this.bindings.get(path)!), placement: this.placement(path) }));
        this.actors = new ClawActors(prepared.library, prepared.brawlers, prepared.result, slots, prepared.brawlerId);
        this.base.fragments = new Map(slots.map(slot => [paths[slot.key], this.actors!.markup(slot)]));
        this.base.hidden!.add(body + '/buddy_selected/inner/buddy'); this.base.hidden!.add(body + '/brawler/hero_shadow');
        for (const leaf of ['ok_button', 'buy_button', 'chance_button', 'close_button']) this.base.hidden!.add(body + '/' + leaf);
        const brawler = assets.game.roster.find(b => b.id === prepared.brawlerId)!;
        this.base.text!.set(body + '/brawler_name/txt', assets.texts[brawler.character.TID]);
        const card = assets.buffies.data.cards[prepared.result.card?.name ?? ''];
        if (card) this.base.text!.set(body + '/buffed_title/txt', assets.texts[card.TID]);
        for (const entry of entries.filter(e => e.path.startsWith(body + '/') && /\/(description_[12]|buff_description_[12]|item_[12]_locked)\//.test(e.path) && e.text !== undefined)) this.base.text!.set(entry.path, '');
        if (card) {
          if (!assets.clawPresentation) throw new Error('Claw equipment presentation is not prepared');
          assets.clawPresentation.apply(card, body, this.base, this.bindings, assets.texts);
        }
      } catch (error) { this.actors?.dispose(); throw error; }
    }
    const random = () => crypto.getRandomValues(new Uint32Array(1))[0] & 0x7fffffff;
    let seed = random() % CLAW_MOTION.seedModulo;
    const expressionClip = native.data.clips[native.data.exports.buddy_capsule_face];
    for (const entry of entries.filter(e => e.path.startsWith(body + '/') && e.path.endsWith('/face_ph') && /\/(front|back)_capsules\//.test(e.path))) {
      const choice = clawExpression(seed, random()); seed = choice.seed;
      const clip = expressionClip.children[expressionClip.frames[expressionClip.labels['expression_' + choice.expression]][0][0]];
      this.faces.push({ path: entry.path, expression: choice.expression, phase: random() % native.data.clips[clip].frames.length, clip });
      this.base.symbols.set(entry.path, 'buddy_capsule_face');
    }
    root.className = 'native-buffies-claw'; root.setAttribute('aria-label', 'Claw Machine'); root.tabIndex = -1;
    root.innerHTML = '<div class="native-claw-stage"></div><div class="native-claw-header"></div>';
    this.stage = root.querySelector<HTMLElement>('.native-claw-stage')!; this.header = root.querySelector<HTMLElement>('.native-claw-header')!;
    try { this.resize(); } catch (error) { this.actors?.dispose(); this.abort.abort(); throw error; }
    root.addEventListener('pointerdown', this.down, { signal: this.abort.signal });
    root.addEventListener('pointermove', this.move, { signal: this.abort.signal });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) root.addEventListener(type, this.up, { signal: this.abort.signal });
    root.addEventListener('click', event => { if ((event.target as Element).closest('[data-action^="claw-"]')) { event.preventDefault(); event.stopPropagation(); } }, { signal: this.abort.signal });
    root.addEventListener('keydown', this.keyDown, { signal: this.abort.signal });
    root.addEventListener('keyup', this.keyUp, { signal: this.abort.signal });
    window.addEventListener('blur', this.release, { signal: this.abort.signal });
    document.addEventListener('visibilitychange', () => {
      this.release(); this.previous = null; cancelAnimationFrame(this.raf);
      if (!document.hidden && !this.abort.signal.aborted && !this.notificationPending) this.raf = requestAnimationFrame(this.tick);
    }, { signal: this.abort.signal });
    this.raf = requestAnimationFrame(this.tick); root.focus({ preventScroll: true });
  }
  private sourceState(): NativeState { return { ...this.base, frames: new Map(this.base.frames), text: new Map(this.base.text), hidden: new Set(this.base.hidden), actions: new Map(this.base.actions), transforms: new Map(this.base.transforms) }; }
  private down = (event: PointerEvent) => {
    const action = (event.target as Element).closest<HTMLElement>('[data-action]')?.dataset.action;
    if (this.resultClock.phase >= 6 && !action) { event.preventDefault(); this.advancePressed = true; return; }
    if (this.resultClock.phase !== 2) return;
    if (action !== 'claw-stick' && action !== 'claw-drop') return;
    event.preventDefault(); event.stopPropagation(); this.root.focus({ preventScroll: true });
    if (action === 'claw-stick') {
      if (this.stickPointer !== null || !this.setStick(event.clientX, event.clientY, true)) return;
      this.stickPointer = event.pointerId;
    } else this.held.add(event.pointerId);
    this.root.setPointerCapture(event.pointerId);
  };
  private move = (event: PointerEvent) => { if (this.stickPointer === event.pointerId) { event.preventDefault(); this.setStick(event.clientX, event.clientY, false); } };
  private up = (event: Event) => {
    const id = (event as PointerEvent).pointerId;
    this.held.delete(id);
    if (this.stickPointer === id) { this.stickPointer = null; this.motion.inputAngle = -CLAW_MOTION.halfPi; }
    if (event.type !== 'lostpointercapture' && this.root.hasPointerCapture(id)) this.root.releasePointerCapture(id);
  };
  private setStick(x: number, y: number, initial: boolean) {
    const graphic = this.root.querySelector<SVGGraphicsElement>(`[data-native-path="${this.machine.ClawJoystickExportName}/${SCENE.stick}"]`), matrix = graphic?.getScreenCTM();
    if (!matrix) throw new Error('Claw joystick transform is unavailable');
    const dx = (x - matrix.e) / viewport().scale, dy = Math.min(INPUT.lowerReach, (y - matrix.f) / viewport().scale);
    if (initial && (Math.abs(dx) >= INPUT.horizontalReach || dy <= INPUT.upperReach)) return false;
    this.motion.inputAngle = Math.fround(Math.atan2(dy, dx)); return true;
  }
  private keyDown = (event: KeyboardEvent) => {
    if (this.resultClock.phase >= 6 && (event.code === 'Space' || event.code === 'Enter')) { event.preventDefault(); event.stopPropagation(); this.advancePressed = true; return; }
    if (this.resultClock.phase !== 2) return;
    if (!KEY_SET.has(event.code)) return;
    event.preventDefault(); event.stopPropagation(); this.keys.add(event.code); this.syncKeys();
  };
  private keyUp = (event: KeyboardEvent) => {
    if (!this.keys.has(event.code)) return;
    event.preventDefault(); event.stopPropagation(); this.keys.delete(event.code); this.syncKeys();
  };
  private syncKeys() {
    if (KEYS.drop.some(key => this.keys.has(key))) this.held.add('keyboard'); else this.held.delete('keyboard');
    const direction = Number(KEYS.right.some(key => this.keys.has(key))) - Number(KEYS.left.some(key => this.keys.has(key)));
    if (direction) this.motion.inputAngle = Math.fround(Math.atan2(-INPUT.keyOffset, INPUT.keyOffset * direction));
    else if (this.stickPointer === null) this.motion.inputAngle = -CLAW_MOTION.halfPi;
  }
  private release = () => {
    this.stickPointer = null; this.held.clear(); this.keys.clear(); this.motion.inputAngle = -CLAW_MOTION.halfPi;
    for (const handle of this.sounds.values()) handle.stop(); this.sounds.clear();
  };
  private updateSound(name: string, active: boolean) {
    const current = this.sounds.get(name);
    if (!active) { current?.stop(); this.sounds.delete(name); }
    else if (!current?.playing()) { const handle = this.sound(name); if (handle) this.sounds.set(name, handle); }
  }
  private tick = (time: number) => {
    if (this.abort.signal.aborted || document.hidden || this.failed || this.notificationPending) return;
    const dt = this.previous === null ? 0 : Math.max(0, (time - this.previous) / 1000); this.previous = time;
    try {
      const before = this.motion, phase = this.resultClock.phase;
      this.motion = stepClawMotion(before, { active: phase === 2 && (this.stickPointer !== null || KEYS.left.some(k => this.keys.has(k)) || KEYS.right.some(k => this.keys.has(k))), presses: phase === 2 ? this.held.size : 0, phase, forceX: 0 }, dt);
      this.updateSound('Claw_Gacha_Move', phase === 2 && before.targetX !== this.motion.targetX);
      this.updateSound('Claw_Machine_Down', phase === 2 && this.motion.dropElapsed > before.dropElapsed);
      this.resultClock.update(dt, this.advancePressed, !!this.prepared); this.advancePressed = false;
      if (phase !== this.resultClock.phase && this.resultClock.phase === 5) this.soundOnce('Claw_Machine_Up');
      const complete = this.draw(time);
      this.actors?.render(this.stage, this.resultClock.phase >= 4 ? dt : 0, viewport().scale);
      if (complete && !this.prepared) {
        this.failed = true; this.release(); this.root.dataset.clawPhase = 'waiting-result';
        this.resultUnavailable(); return;
      }
      if (this.notificationLifecycle?.needs(this.resultClock.phase)) {
        this.notificationPending = true;
        void this.notificationLifecycle.enter(this.resultClock.phase, action => this.prepared!.notification.persist(action)).then(() => {
          this.notificationPending = false; this.previous = null;
          cancelAnimationFrame(this.raf);
          if (!this.abort.signal.aborted && !this.failed && !document.hidden) this.raf = requestAnimationFrame(this.tick);
        }).catch(error => {
          this.notificationPending = false;
          if (!this.abort.signal.aborted) { this.failed = true; this.release(); this.root.dispatchEvent(new CustomEvent('claw-failure', { bubbles: true, detail: error })); }
        });
        return;
      }
      if (this.resultClock.phase === 15 && !this.finishing) {
        this.finishing = true; this.release();
        void this.prepared!.finish().catch(error => { if (!this.abort.signal.aborted) this.root.dispatchEvent(new CustomEvent('claw-failure', { bubbles: true, detail: error })); });
        return;
      }
      this.raf = requestAnimationFrame(this.tick);
    } catch (error) {
      this.failed = true; this.release(); this.root.dispatchEvent(new CustomEvent('claw-failure', { bubbles: true, detail: error }));
    }
  };
  private soundOnce(name: string) { if (!this.emitted.has(name)) { this.emitted.add(name); const handle = this.sound(name); if (handle) this.sounds.set(name, handle); } }
  private draw(time: number) {
    const { width, height } = viewport(), native = this.assets.buffies!.native;
    const age = Math.max(0, (time - this.born) / 1000);
    const state = this.sourceState(), body = `${SCENE.center}/inner/${this.category}`, clip = native.data.clips[this.bindings.get(body)!];
    for (const face of this.faces) {
      state.frames!.set(face.path, 'expression_' + face.expression);
      const child = native.data.clips[face.clip];
      state.frames!.set(face.path + '/face_' + face.expression, (face.phase + Math.floor(age * child.fps)) % child.frames.length);
    }
    state.frames!.set(SCENE.center + '/inner', this.category);
    const start = clip.labels.drop_start, end = clip.labels.drop_end;
    if (this.resultClock.phase === 2) this.resultClock.descend(start + Math.min(end - start, Math.trunc(Math.fround(this.motion.dropElapsed / Math.max(Math.fround(1 / clip.fps), CLAW_MOTION.step)))));
    const frame = this.resultClock.frame, phase = this.resultClock.phase;
    state.frames!.set(body, frame);
    if (phase < 4) state.hidden!.add(body + '/buddy_selected');
    const selected = body + '/buddy_selected/inner', selectedClip = native.data.clips[this.bindings.get(selected)!];
    state.frames!.set(selected, phase <= 5 ? 'default' : phase <= 7 ? selectedClip.labels.idle_loop_start + Math.floor(age * selectedClip.fps) % (selectedClip.labels.idle_loop_end - selectedClip.labels.idle_loop_start + 1)
      : Math.min(selectedClip.labels.reveal_end, selectedClip.labels.reveal_start + Math.floor((phase === 8 ? this.resultClock.segmentSeconds : (selectedClip.labels.reveal_end - selectedClip.labels.reveal_start) / selectedClip.fps) * selectedClip.fps)));
    for (const [index, leaf] of ['item_1_ph', 'item_2_ph'].entries()) {
      const path = body + '/' + leaf, item = native.data.clips[this.bindings.get(path)!];
      if (item?.labels.active !== undefined) state.frames!.set(path, phase >= 8 ? 'active' : 0);
      state.hidden!.add(path + '/notification');
      const effectPath = path + '/sp_ani', effect = native.data.clips[this.bindings.get(effectPath)!];
      if (effect && phase >= 11) state.frames!.set(effectPath, phase <= 12 ? Math.min(effect.frames.length - 1, Math.max(0, Math.floor((this.resultClock.phaseSeconds - index * CLAW_RESULT_BUILD.secondItemDelay) * effect.fps))) : effect.frames.length - 1);
    }
    for (const [label, index] of Object.entries(clip.labels)) if (CLAW_AUDIO[label] && frame >= index) this.soundOnce(CLAW_AUDIO[label]);
    if (clip.labels.play_win_ani !== undefined && frame >= clip.labels.play_win_ani) this.actors?.win();
    const stem = body + '/' + SCENE.stem, stemClip = native.data.clips[this.bindings.get(stem)!];
    state.frames!.set(stem, phase >= 5 ? Math.min(stemClip.labels.lift_end, stemClip.labels.lift_start + Math.floor((phase === 5 ? this.resultClock.segmentSeconds : (stemClip.labels.lift_end - stemClip.labels.lift_start) / stemClip.fps) * stemClip.fps)) : frame > start ? stemClip.labels.drop_start + Math.trunc(Math.fround(Math.fround((stemClip.labels.drop_end - stemClip.labels.drop_start) * (frame - start)) / (end - start)))
      : stemClip.labels.idle_loop_start + Math.floor(age * stemClip.fps) % (stemClip.labels.idle_loop_end - stemClip.labels.idle_loop_start + 1));
    const angle = Math.fround(Math.fround(Math.atan2(-CLAW_MOTION.ropeLength, Math.fround(this.motion.targetX - this.motion.displayX))) * CLAW_MOTION.degrees + 90), rad = angle * Math.PI / 180;
    state.transforms!.set(stem, [Math.cos(rad), Math.sin(rad), -Math.sin(rad), Math.cos(rad), this.motion.targetX, 0]);
    const left = this.machine.ClawJoystickExportName, right = this.machine.ClawButtonExportName;
    for (const root of [left, right]) {
      const s = this.assets.state(native, root); for (const [key, value] of s.text) state.text!.set(key, value);
      const entry = native.data.clips[native.data.exports[root]];
      state.frames!.set(root, phase >= 8 ? 'ani_out_idle' : phase === 7 ? Math.min(entry.labels.ani_out_idle, entry.labels.ani_out_start + Math.floor(this.resultClock.phaseSeconds * entry.fps)) : Math.min(entry.labels.idle, Math.floor(age * entry.fps)));
    }
    state.actions!.set(left + '/' + SCENE.stick, 'claw-stick'); state.actions!.set(right + '/' + SCENE.drop, 'claw-drop');
    const stickAngle = Math.fround(this.motion.stickAngle * CLAW_MOTION.degrees + 90) * Math.PI / 180;
    const original = this.placement(left + '/' + SCENE.stick);
    state.transforms!.set(left + '/' + SCENE.stick, [Math.cos(stickAngle), Math.sin(stickAngle), -Math.sin(stickAngle), Math.cos(stickAngle), original[4], original[5]]);
    const button = native.data.clips[this.bindings.get(right + '/' + SCENE.drop)!];
    state.frames!.set(right + '/' + SCENE.drop, this.motion.pressure > 0 ? button.labels.drop_start + Math.trunc(Math.fround(this.motion.pressure * (button.labels.drop_end - button.labels.drop_start)))
      : button.labels.idle_start + Math.floor(age * button.fps) % (button.labels.idle_end - button.labels.idle_start + 1));
    updateNativeScene(this.stage, native.renderViewport(width, height, [{ name: SCENE.center, x: width / 2, y: height / 2 }, { name: left, x: 0, y: height }, { name: right, x: width, y: height }], state, 'buffies-claw-'));
    this.root.dataset.clawPhase = phase === 2 ? 'controls' : String(phase); this.root.dataset.clawFrame = String(frame); this.root.dataset.clawCategory = this.category; return phase === 3;
  }
  private placement(path: string) {
    const parent = path.slice(0, path.lastIndexOf('/')), leaf = path.slice(path.lastIndexOf('/') + 1), native = this.assets.buffies!.native;
    const clip = native.data.clips[this.bindings.get(parent)!];
    const child = clip.names.indexOf(leaf); return native.data.matrices[clip.frames[0].find(e => e[0] === child)![1]];
  }
  resize() { if (this.abort.signal.aborted) return; this.header.innerHTML = this.headerMarkup(); this.draw(performance.now()); }
  dispose() { cancelAnimationFrame(this.raf); this.release(); this.abort.abort(); this.actors?.dispose(); this.root.remove(); }
}
