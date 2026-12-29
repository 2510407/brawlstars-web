import { BINDINGS } from '../../game/core/config';
import { resolveAimPoint } from '../../game/core/player-facing';
import { fullSpeedStick } from './stick-vector';
import type { InputState, Vec } from '../../game/core/types';

const TOUCH = { radius: 64, deadzone: 7, leftFraction: 0.45, aimRange: 12, aimReference: 8, compatibilityClickMs: 500 } as const;
type Touch = { id: number; origin: Vec; delta: Vec; radius: number; kind: 'move' | 'attack' | 'super' };

function displayRadius(element: HTMLElement | null) {
  if (!element) return TOUCH.radius;
  const width = Number(element.dataset.nativeWidth), height = Number(element.dataset.nativeHeight), limit = Number(element.dataset.nativeDisplacement);
  const style = getComputedStyle(element), pixelsX = element.clientWidth || parseFloat(style.width), pixelsY = element.clientHeight || parseFloat(style.height);
  if (![width, height, limit, pixelsX, pixelsY].every(value => Number.isFinite(value) && value > 0)) return TOUCH.radius;
  return limit * Math.min(pixelsX / width, pixelsY / height);
}

export class InputController {
  private readonly keys = new Set<string>();
  private readonly abort = new AbortController();
  private mouse = { x: innerWidth / 2, y: innerHeight / 2 };
  private mouseDown = false;
  private mouseImpulse = false;
  private mousePointerId: number | null = null;
  private rightDown = false;
  private queuedSuper = false;
  private moveTouch: Touch | null = null;
  private aimTouch: Touch | null = null;
  private touchShot = false;
  private touchAuto = false;
  private autoImpulse = false;
  private lastTouchAim: Vec | null = null;
  private lastTouchOffset: Vec | null = null;
  private suppressSuperClickUntil = 0;
  private repeatShoot = false;
  private repeatAuto = false;
  active = false;
  superAim = false;
  onPause = () => {};
  onFullscreen = () => {};

  constructor(readonly canvas: HTMLCanvasElement, readonly project: (x: number, y: number) => Vec | null, readonly getPlayer: () => Vec | null, readonly canUseSuper: () => boolean = () => true) {
    const options = { signal: this.abort.signal };
    window.addEventListener('keydown', event => {
      if ((event.target as HTMLElement).matches('input,select,textarea')) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
      this.keys.add(event.code);
      if (event.repeat) return;
      if (event.code === BINDINGS.auto && this.active) this.autoImpulse = true;
      if (event.code === BINDINGS.pause) { event.preventDefault(); this.onPause(); }
      if (event.code === BINDINGS.fullscreen) this.onFullscreen();
      if (event.code === BINDINGS.super) this.armSuper();
    }, options);
    window.addEventListener('keyup', event => this.keys.delete(event.code), options);
    window.addEventListener('blur', () => this.reset(), options);
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.reset(); }, options);
    canvas.addEventListener('contextmenu', event => event.preventDefault(), options);
    canvas.addEventListener('pointerdown', event => {
      if (!this.active) return;
      event.preventDefault();
      canvas.setPointerCapture(event.pointerId);
      if (event.pointerType === 'mouse') {
        this.mouse = { x: event.clientX, y: event.clientY };
        this.lastTouchAim = this.lastTouchOffset = null;
        this.mousePointerId = event.pointerId;
        if (event.button === 0) this.mouseDown = this.mouseImpulse = true;
        if (event.button === 2) { this.rightDown = true; this.queuedSuper = true; }
      } else {
        if (event.clientX < innerWidth * TOUCH.leftFraction) {
          if (!this.moveTouch) this.moveTouch = this.beginTouch(event, 'move', document.querySelector('[data-stick="move"]'));
        } else if (!this.aimTouch) this.aimTouch = this.beginTouch(event, 'attack', document.querySelector('[data-stick="aim"]'));
        this.updateSticks();
      }
    }, options);
    window.addEventListener('pointerdown', event => {
      const button = (event.target as Element).closest<HTMLButtonElement>('[data-control="super"]');
      if (!button || event.pointerType === 'mouse' || !this.active || !this.canUseSuper() || button.disabled || this.aimTouch) return;
      event.preventDefault(); button.setPointerCapture(event.pointerId);
      this.suppressSuperClickUntil = Infinity;
      this.aimTouch = this.beginTouch(event, 'super', button); this.superAim = true;
      this.updateSticks();
    }, options);
    window.addEventListener('click', event => {
      if (event.detail > 0 && performance.now() < this.suppressSuperClickUntil && (event.target as Element).closest('[data-control="super"]')) {
        event.preventDefault(); event.stopImmediatePropagation();
      }
    }, { ...options, capture: true });
    window.addEventListener('pointermove', event => {
      if (event.pointerType === 'mouse') this.mouse = { x: event.clientX, y: event.clientY };
      for (const touch of [this.moveTouch, this.aimTouch]) if (touch?.id === event.pointerId) touch.delta = { x: event.clientX - touch.origin.x, y: event.clientY - touch.origin.y };
      this.updateSticks();
    }, options);
    const up = (event: PointerEvent) => {
      const cancelled = event.type !== 'pointerup';
      if (event.pointerType === 'mouse') {
        if (event.button === 0) this.mouseDown = false;
        if (event.button === 2) this.rightDown = false;
        if (this.mousePointerId === event.pointerId) {
          if (cancelled) this.mouseDown = this.rightDown = this.mouseImpulse = this.queuedSuper = false;
          this.mousePointerId = null;
        }
      }
      if (this.moveTouch?.id === event.pointerId) this.moveTouch = null;
      if (this.aimTouch?.id === event.pointerId) {
        const touch = this.aimTouch;
        touch.delta = { x: event.clientX - touch.origin.x, y: event.clientY - touch.origin.y };
        if (!cancelled) {
          const directed = Math.hypot(touch.delta.x, touch.delta.y) > TOUCH.deadzone;
          this.lastTouchOffset = directed ? this.touchAimOffset(touch) : null;
          const player = this.getPlayer();
          this.lastTouchAim = player ? resolveAimPoint(player, null, this.lastTouchOffset) : null;
          const ultimate = touch.kind === 'super' || this.superAim;
          if (ultimate) { this.queuedSuper = this.canUseSuper(); this.superAim = false; }
          else this.touchShot = directed;
          this.touchAuto = !directed && (!ultimate || this.queuedSuper);
        }
        if (touch.kind === 'super' || cancelled) this.superAim = false;
        if (touch.kind === 'super') this.suppressSuperClickUntil = performance.now() + TOUCH.compatibilityClickMs;
        this.aimTouch = null;
      }
      this.updateSticks();
    };
    window.addEventListener('pointerup', up, options);
    window.addEventListener('pointercancel', up, options);
    window.addEventListener('lostpointercapture', up, options);
  }

  private beginTouch(event: PointerEvent, kind: Touch['kind'], element: HTMLElement | null): Touch {
    if (kind !== 'move') this.lastTouchAim = this.lastTouchOffset = null;
    return { id: event.pointerId, origin: { x: event.clientX, y: event.clientY }, delta: { x: 0, y: 0 }, radius: displayRadius(element), kind };
  }

  private touchAimOffset(touch: Touch): Vec | null {
    const magnitude = Math.hypot(touch.delta.x, touch.delta.y);
    if (magnitude <= TOUCH.deadzone) return null;
    const range = Math.min(TOUCH.aimRange, magnitude / touch.radius * TOUCH.aimReference);
    return { x: touch.delta.x / magnitude * range, y: touch.delta.y / magnitude * range };
  }

  private updateSticks() {
    for (const [type, touch] of [['move', this.moveTouch], ['aim', this.aimTouch?.kind === 'attack' ? this.aimTouch : null]] as const) {
      const element = document.querySelector<HTMLElement>(`[data-stick="${type}"]`);
      if (!element) continue;
      element.classList.toggle('pressed', !!touch);
      if (touch) {
        element.style.left = `${touch.origin.x}px`;
        element.style.top = `${touch.origin.y}px`;
        const length = Math.max(touch.radius, Math.hypot(touch.delta.x, touch.delta.y));
        element.querySelector<HTMLElement>('i')!.style.transform = `translate(${touch.delta.x / length * touch.radius}px,${touch.delta.y / length * touch.radius}px)`;
      } else { element.style.left = ''; element.style.top = ''; element.querySelector<HTMLElement>('i')!.style.transform = ''; }
    }
    const body = document.querySelector<HTMLElement>('.native-super-graphic');
    if (body) {
      const touch = this.aimTouch?.kind === 'super' ? this.aimTouch : null;
      if (touch) {
        const length = Math.max(touch.radius, Math.hypot(touch.delta.x, touch.delta.y));
        body.style.transform = `translate(${touch.delta.x / length * touch.radius}px,${touch.delta.y / length * touch.radius}px)`;
      } else body.style.transform = '';
    }
  }

  read(): InputState {
    if (!this.active) this.mouseImpulse = this.queuedSuper = this.touchShot = this.touchAuto = this.autoImpulse = false;
    if (!this.active || !this.canUseSuper()) {
      this.superAim = false;
      if (this.queuedSuper) { this.queuedSuper = false; this.touchAuto = false; }
      if (this.aimTouch?.kind === 'super') { this.aimTouch = null; this.queuedSuper = this.touchAuto = false; this.suppressSuperClickUntil = performance.now() + TOUCH.compatibilityClickMs; this.updateSticks(); }
    }
    const held = (codes: readonly string[]) => codes.some(code => this.keys.has(code)) ? 1 : 0;
    let move = { x: held(BINDINGS.right) - held(BINDINGS.left), y: held(BINDINGS.down) - held(BINDINGS.up) };
    // A cursor position alone is not aim intent. In particular, a movement
    // touch must not make the actor look at the left-hand virtual stick.
    const touchPending = (this.touchShot || this.queuedSuper) && !this.touchAuto;
    let aim = touchPending ? this.lastTouchAim : null;
    let aimOffset = touchPending ? this.lastTouchOffset : null;
    if (this.moveTouch) move = fullSpeedStick(this.moveTouch.delta, this.moveTouch.radius, TOUCH.deadzone);
    const player = this.getPlayer();
    if (this.aimTouch) {
      aimOffset = this.touchAimOffset(this.aimTouch);
      aim = player ? resolveAimPoint(player, null, aimOffset) : null;
      if (aim) { this.lastTouchAim = aim; this.lastTouchOffset = aimOffset; }
    } else if (aimOffset && player) {
      aim = resolveAimPoint(player, aim, aimOffset);
    } else if (!aim && !this.touchAuto && (this.mouseDown || this.mouseImpulse || this.rightDown || this.queuedSuper || this.superAim)) {
      aim = this.project(this.mouse.x, this.mouse.y);
    }
    const shot = this.mouseDown || this.mouseImpulse || this.touchShot;
    const auto = this.keys.has(BINDINGS.auto) || this.touchAuto || this.autoImpulse;
    const ultimate = this.canUseSuper() && (this.queuedSuper || this.superAim && (shot || auto));
    const result = { move, aim, aimOffset, shoot: !ultimate && shot, super: ultimate, auto };
    this.repeatShoot = this.active && !ultimate && this.mouseDown;
    this.repeatAuto = this.active && this.keys.has(BINDINGS.auto);
    return this.active ? result : { move: { x: 0, y: 0 }, aim, shoot: false, super: false, auto: false };
  }

  get aiming() { return this.active && (!!this.aimTouch || this.mouseDown || this.mouseImpulse || this.rightDown || this.superAim); }
  consume(state: InputState) {
    if (state.super) this.superAim = false;
    this.mouseImpulse = this.queuedSuper = this.touchShot = this.touchAuto = this.autoImpulse = false;
    state.super = false; state.shoot = this.repeatShoot; state.auto = this.repeatAuto;
  }
  armSuper() { this.superAim = this.active && this.canUseSuper() && !this.superAim; }
  reset() { this.keys.clear(); this.mouseDown = this.rightDown = this.mouseImpulse = this.queuedSuper = this.touchShot = this.touchAuto = this.autoImpulse = this.repeatShoot = this.repeatAuto = false; this.mousePointerId = null; this.moveTouch = this.aimTouch = null; this.lastTouchAim = this.lastTouchOffset = null; this.superAim = false; this.suppressSuperClickUntil = Math.min(this.suppressSuperClickUntil, performance.now() + TOUCH.compatibilityClickMs); this.updateSticks(); }
  dispose() { this.abort.abort(); this.reset(); }
}
