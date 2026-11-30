import type { NativeUI } from '../core/native';
import { NativeMotionPlayer } from '../core/native-motion';
import { createScrollTween, stepScrollTween } from '../core/native-scroll-tween';
import { viewport, type NativeAssets } from '../shell/native-assets';
import { RANKED_LEAGUES, RANKED_REFERENCE, rankedDivision, rankedPage, rankedSwipePage, rankedPageGeometry, type RankedSession } from '../../platform/ranked/ranked-track';
import type { RankedPassActor } from '../../render/actors/ranked-pass-actor';
import { RANKED_ACTOR_FIELD, rankedBackground, rankedCard, rankedHud } from './ranked-scene';

export class NativeRankedView {
  private readonly abort = new AbortController();
  private readonly cards = new Map<string, string>();
  private motion: NativeMotionPlayer | null = null;
  private selected: number;
  private actor: RankedPassActor | null = null;
  private drag: { id: number; x: number; left: number; samples: { x: number; time: number }[] } | null = null;
  private settle = 0;
  private animation = 0;
  private travel = 0;
  private fading = 0;
  private paused = false;
  private touchActive = false;
  private wheelTime = -Infinity;
  private scroll!: HTMLElement;
  private view = viewport();

  constructor(private readonly host: HTMLElement, private readonly native: NativeUI, private readonly assets: Pick<NativeAssets, 'state' | 'texts'>,
    readonly session: Readonly<RankedSession> = RANKED_REFERENCE) {
    this.selected = rankedDivision(session.points).group - 1;
    host.addEventListener('pointerdown', this.pointerDown, { signal: this.abort.signal });
    host.addEventListener('pointermove', this.pointerMove, { signal: this.abort.signal });
    host.addEventListener('pointerup', this.pointerUp, { signal: this.abort.signal });
    host.addEventListener('pointercancel', this.pointerUp, { signal: this.abort.signal });
    host.addEventListener('keydown', this.keyDown, { signal: this.abort.signal });
    host.addEventListener('wheel', this.wheel, { passive: false, signal: this.abort.signal });
    host.addEventListener('click', event => {
      if ((event.target as Element).closest('[data-action="ranked-current"]')) { event.stopPropagation(); this.goTo(rankedDivision(session.points).group - 1, 0.6); }
    }, { capture: true, signal: this.abort.signal });
    this.render();
    void import('../../render/actors/ranked-pass-actor').then(module => module.RankedPassActor.load(this.native, RANKED_ACTOR_FIELD)).then(actor => {
      if (this.abort.signal.aborted) { actor.dispose(); return; }
      this.actor = actor;
      actor.mount(this.host.querySelector('[data-ranked-pass-actor]')!);
      actor.setPaused(this.paused);
    }).catch(error => { if (!this.abort.signal.aborted) { this.host.dataset.rankedActorError = String(error); console.error(error); } });
  }

  get diagnostics() { return { selected: this.selected, league: RANKED_LEAGUES[this.selected][0].label, points: this.session.points }; }
  setPaused(paused: boolean) { this.paused = paused; this.motion?.setPaused(paused); this.actor?.setPaused(paused); }

  resize() {
    const active = this.host.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.action : undefined;
    this.cards.clear();
    this.render();
    if (active) [...this.host.querySelectorAll<HTMLElement>('[data-action]')].find(node => node.dataset.action === active)?.focus({ preventScroll: true });
  }

  private render() {
    cancelAnimationFrame(this.travel); this.travel = 0;
    clearTimeout(this.fading);
    this.motion?.dispose();
    this.view = viewport();
    const { width, height, scale } = this.view;
    this.host.style.setProperty('--ui-scale', String(scale));
    this.host.innerHTML = `<div data-ranked-background style="position:absolute;inset:0;pointer-events:none">${rankedBackground(this.native, this.selected, width, height)}</div>
      <div class="native-ranked-scroll" role="region" aria-label="Ranked leagues" tabindex="0" style="position:absolute;inset:0;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;overscroll-behavior:contain;touch-action:none;pointer-events:auto">
      <div style="position:relative;width:${((RANKED_LEAGUES.length - 1) * 1000 + width) * scale}px;height:100%">${RANKED_LEAGUES.map((_, index) => `<div data-ranked-page="${index}" style="position:absolute;left:${index * 1000 * scale}px;top:0;width:${width * scale}px;height:100%;scroll-snap-align:start;pointer-events:none"><div data-ranked-card style="position:absolute;left:${(width / 2 - 500) * scale}px;top:0;width:${1000 * scale}px;height:100%"></div></div>`).join('')}</div></div>
      <div data-ranked-hud style="position:absolute;inset:0;pointer-events:none">${rankedHud(this.native, this.assets, this.session, width, height)}</div>`;
    this.scroll = this.host.querySelector('.native-ranked-scroll')!;
    this.scroll.scrollLeft = this.selected * 1000 * scale;
    this.scroll.addEventListener('scroll', this.onScroll, { passive: true, signal: this.abort.signal });
    this.paintCards();
    this.updateArrows();
    this.actor?.mount(this.host.querySelector('[data-ranked-pass-actor]')!);
    this.motion = new NativeMotionPlayer(this.host, true);
    this.motion.setPaused(this.paused);
  }

  private paintCards() {
    for (const element of this.host.querySelectorAll<HTMLElement>('[data-ranked-page]')) {
      const page = Number(element.dataset.rankedPage), active = page === this.selected;
      const target = element.querySelector<HTMLElement>('[data-ranked-card]')!;
      if (Math.abs(page - this.selected) > 1) { target.innerHTML = ''; delete target.dataset.pose; continue; }
      const key = `${page}:${Number(active)}`;
      if (target.dataset.pose === key) continue;
      let markup = this.cards.get(key);
      if (!markup) { markup = rankedCard(this.native, this.assets, page, this.session, active, this.view.height); this.cards.set(key, markup); }
      target.innerHTML = markup; target.dataset.pose = key;
    }
    this.positionCards();
  }

  private positionCards() {
    const offset = this.scroll.scrollLeft / this.view.scale;
    for (const element of this.host.querySelectorAll<HTMLElement>('[data-ranked-page]')) {
      const geometry = rankedPageGeometry(offset, Number(element.dataset.rankedPage), 1000);
      element.style.transform = `translateY(${geometry.y * this.view.scale}px)`;
      const progress = element.querySelector<SVGElement>('[data-native-path$="/progress_bar"]');
      if (progress) progress.style.opacity = String(geometry.progressOpacity);
    }
  }

  private updateArrows() {
    const current = rankedDivision(this.session.points).group - 1;
    for (const [side, show] of [['left', this.selected > current], ['right', this.selected < current]] as const) {
      const button = this.host.querySelector<SVGElement>(`[data-native-path="competitive_track_screen_hud_${side}/${side}_button"]`);
      if (button) button.style.display = show ? '' : 'none';
    }
    this.host.dataset.rankedLeague = RANKED_LEAGUES[this.selected][0].label;
  }

  private changeBackground() {
    const container = this.host.querySelector<HTMLElement>('[data-ranked-background]')!;
    clearTimeout(this.fading);
    while (container.children.length > 1) container.firstElementChild!.remove();
    const next = document.createElement('div');
    next.style.cssText = 'position:absolute;inset:0;opacity:0';
    next.innerHTML = rankedBackground(this.native, this.selected, this.view.width, this.view.height);
    container.append(next);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { container.replaceChildren(next); next.style.opacity = '1'; return; }
    next.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, fill: 'forwards' });
    this.fading = window.setTimeout(() => { next.style.opacity = '1'; container.replaceChildren(next); }, 500);
  }

  private onScroll = () => {
    if (!this.animation) this.animation = requestAnimationFrame(() => {
      this.animation = 0;
      const selected = rankedPage(this.scroll.scrollLeft / this.view.scale, 1000);
      if (selected !== this.selected) {
        this.selected = selected;
        this.changeBackground();
        this.updateArrows();
        this.paintCards();
      }
      this.positionCards();
    });
    clearTimeout(this.settle);
    if (!this.drag && !this.touchActive && !this.travel) this.settle = window.setTimeout(() => this.goTo(rankedPage(this.scroll.scrollLeft / this.view.scale, 1000)), 160);
  };

  goTo(page: number, duration = 0.3) {
    cancelAnimationFrame(this.travel); this.travel = 0; clearTimeout(this.settle);
    const target = Math.max(0, Math.min(RANKED_LEAGUES.length - 1, page)) * 1000 * this.view.scale;
    this.scroll.style.scrollSnapType = 'none';
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || Math.abs(target - this.scroll.scrollLeft) < 0.5) {
      this.scroll.scrollLeft = target; return;
    }
    let tween = createScrollTween([this.scroll.scrollLeft, 0, 1], [target, 0, 1], duration), previous: number | undefined;
    const step = (now: number) => {
      tween = stepScrollTween(tween, previous === undefined ? 0 : (now - previous) / 1000); previous = now;
      this.scroll.scrollLeft = tween.value[0];
      this.travel = tween.active ? requestAnimationFrame(step) : 0;
    };
    this.travel = requestAnimationFrame(step);
  }

  private pointerDown = (event: PointerEvent) => {
    if ((event.target as Element).closest('[data-action]')) return;
    if (event.pointerType === 'touch') this.touchActive = true;
    if (event.button !== 0) return;
    cancelAnimationFrame(this.travel); this.travel = 0; clearTimeout(this.settle);
    this.drag = { id: event.pointerId, x: event.clientX, left: this.scroll.scrollLeft, samples: [{ x: event.clientX, time: event.timeStamp }] };
    this.scroll.style.scrollSnapType = 'none';
    this.host.setPointerCapture(event.pointerId);
  };
  private pointerMove = (event: PointerEvent) => {
    if (this.drag?.id !== event.pointerId) return;
    this.scroll.scrollLeft = this.drag.left + this.drag.x - event.clientX;
    const samples = this.drag.samples;
    samples.push({ x: event.clientX, time: event.timeStamp });
    while (samples.length > 2 && samples[1].time < event.timeStamp - 100) samples.shift();
  };
  private pointerUp = (event: PointerEvent) => {
    if (event.pointerType === 'touch') this.touchActive = false;
    if (this.drag?.id !== event.pointerId) return;
    const first = this.drag.samples[0], last = this.drag.samples.at(-1)!;
    const start = this.drag.left;
    const seconds = (event.timeStamp - first.time) / 1000;
    const velocity = event.type === 'pointercancel' || event.timeStamp - last.time > 100 || seconds <= 0 ? 0 : (first.x - last.x) / seconds;
    this.drag = null;
    if (this.host.hasPointerCapture(event.pointerId)) this.host.releasePointerCapture(event.pointerId);
    this.goTo(event.type === 'pointercancel' ? rankedPage(this.scroll.scrollLeft, 1000 * this.view.scale) : rankedSwipePage(start, this.scroll.scrollLeft, velocity, 1000 * this.view.scale));
  };
  private wheel = (event: WheelEvent) => {
    if (this.paused || (event.target as Element).closest('[data-action]')) return;
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (!delta) return;
    event.preventDefault();
    if (event.timeStamp - this.wheelTime < 300) return;
    this.wheelTime = event.timeStamp;
    this.goTo(this.selected + Math.sign(delta));
  };
  private keyDown = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault(); event.stopPropagation(); this.goTo(this.selected + (event.key === 'ArrowRight' ? 1 : -1));
  };

  dispose() { this.abort.abort(); clearTimeout(this.settle); clearTimeout(this.fading); cancelAnimationFrame(this.travel); cancelAnimationFrame(this.animation); this.motion?.dispose(); this.actor?.dispose(); this.cards.clear(); }
}
