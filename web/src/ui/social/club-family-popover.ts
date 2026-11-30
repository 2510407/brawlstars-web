import { NativeUI, layoutNativeText } from '../core/native';
import { viewport, type NativeAssets } from '../shell/native-assets';
import { HOME_RESOURCE_BUILD } from '../lobby/home-resource-popover';
import { computeClubFamilyLayout } from './club-family-layout';

const FAMILY = {
  action: 'club-family-info', id: 'club-family-explanation',
  bubble: 'popover_9slice', text: 'popover_text_left',
  tids: ['TID_CLAN_INFO_FF_INFO', 'TID_CLAN_INFO_FF_NOTICE_ON_OFF'],
  edge: 8, lineHeight: 1.1,
} as const;

export class ClubFamilyPopover {
  private generation = 0;
  private active = false;
  private disposed = false;
  private panel: HTMLElement | null = null;
  private native: NativeUI | null = null;
  private target: HTMLElement | null = null;
  private readonly abort = new AbortController();

  constructor(private readonly root: HTMLElement, private readonly assets: NativeAssets,
    private readonly sound: (name: string) => void, private readonly failure: () => void) {
    root.addEventListener('pointerdown', event => {
      const target = event.target;
      if (this.active && target instanceof Element && !target.closest('.native-club-family-popover')
        && !target.closest(`[data-action="${FAMILY.action}"]`)) this.close(false);
    }, { capture: true, signal: this.abort.signal });
  }

  get isOpen() { return this.active; }
  private button() { return this.root.querySelector<HTMLElement>(`[data-action="${FAMILY.action}"]`); }

  async toggle() {
    if (this.active) { this.close(true); return; }
    const button = this.button();
    if (!button || this.disposed) return;
    this.active = true; this.target = button;
    button.focus({ preventScroll: true });
    button.setAttribute('aria-busy', 'true'); button.setAttribute('aria-expanded', 'false');
    const request = ++this.generation;
    try {
      for (const key of FAMILY.tids) if (!this.assets.texts[key]?.trim()) throw new Error('Family explanation localization is missing');
      const native = await this.assets.ensureHomeResourcePopover();
      if (this.disposed || request !== this.generation || !this.active) return;
      if (!this.button()) { this.close(false); return; }
      this.native = native; this.render(); this.sound(HOME_RESOURCE_BUILD.openSound);
    } catch {
      if (!this.disposed && request === this.generation) { this.close(true); this.failure(); }
    }
  }

  render() {
    if (!this.active || this.disposed) return;
    const button = this.button();
    if (!button) { this.close(false); return; }
    if (this.target !== button) {
      this.target = button;
    }
    if (!this.native) { button.setAttribute('aria-busy', 'true'); button.setAttribute('aria-expanded', 'false'); return; }
    const native = this.native;
    const fieldId = native.describe(FAMILY.text, 1).find(entry => entry.path === `${FAMILY.text}/text`)?.id;
    const field = fieldId === undefined ? undefined : native.data.texts[fieldId];
    if (!field || fieldId === undefined) throw new Error('Family explanation text field is unresolved');
    const message = FAMILY.tids.map(key => this.assets.texts[key].replace(/\\+n/g, '\n')).join('\n\n');
    const context = document.createElement('canvas').getContext('2d');
    if (!context) throw new Error('Family explanation text measurement is unavailable');
    const measure = (value: string, size: number) => {
      context.font = `${size}px Lilita`; return context.measureText(value).width;
    };
    const lines = layoutNativeText({ ...field, bottom: field.top + 100000 }, message, measure).lines;
    const textHeight = field.bottom - field.top + (lines.length - 1) * field.font_size * FAMILY.lineHeight;
    const graph = new NativeUI({ ...native.data, texts: { ...native.data.texts,
      [fieldId]: { ...field, bottom: field.top + textHeight } } });
    const { width, height, scale } = viewport();
    const rect = button.getBoundingClientRect();
    const sourceAnchorX = (rect.left + rect.width / 2) / scale;
    const sourceAnchorY = rect.top / scale;
    const layout = computeClubFamilyLayout({ contentWidth: field.right - field.left,
      contentHeight: textHeight, anchorX: sourceAnchorX, anchorY: sourceAnchorY });
    const x = Math.max(layout.bubbleWidth / 2 + FAMILY.edge,
      Math.min(width - layout.bubbleWidth / 2 - FAMILY.edge, layout.rootPosition[0]));
    const y = Math.max(layout.bubbleHeight + FAMILY.edge,
      Math.min(height - FAMILY.edge, layout.rootPosition[1]));
    const state = this.assets.state(native, FAMILY.bubble);
    state.hidden.add(`${FAMILY.bubble}/fill`);
    state.transforms.set(`${FAMILY.bubble}/bubble`, [...layout.bubbleScaleSlots,
      x + layout.bubblePosition[0], y + layout.bubblePosition[1]]);
    state.transforms.set(`${FAMILY.bubble}/wick`, [...layout.wickRotationMatrixSlots,
      x + layout.wickPosition[0], y + layout.wickPosition[1]]);
    const textState = this.assets.state(graph, FAMILY.text);
    textState.text.set(`${FAMILY.text}/text`, message);
    const textClip = graph.data.clips[graph.data.exports[FAMILY.text]];
    const transform = graph.data.matrices[textClip.frames[0][0][1]];
    const textX = x + layout.contentPosition[0] - field.left - transform[4];
    const textY = y + layout.contentPosition[1] - field.top - transform[5];
    this.panel?.remove();
    const panel = document.createElement('div');
    panel.className = 'native-club-family-popover'; panel.id = FAMILY.id;
    panel.setAttribute('role', 'tooltip'); panel.setAttribute('aria-label', message);
    panel.innerHTML = native.renderViewport(width, height, [{ name: FAMILY.bubble, x: 0, y: 0 }], state, 'club-family-bubble-')
      + graph.renderViewport(width, height, [{ name: FAMILY.text, x: textX, y: textY }], textState, 'club-family-text-');
    this.root.append(panel); this.panel = panel;
    button.removeAttribute('aria-busy'); button.setAttribute('aria-expanded', 'true');
    button.setAttribute('aria-describedby', FAMILY.id);
  }

  close(focus = false) {
    const visible = !!this.panel;
    ++this.generation; this.active = false;
    this.panel?.remove(); this.panel = null;
    this.target?.removeAttribute('aria-busy'); this.target?.removeAttribute('aria-describedby');
    this.target?.setAttribute('aria-expanded', 'false');
    if (focus && this.target?.isConnected) this.target.focus({ preventScroll: true });
    this.target = null;
    if (visible) this.sound(HOME_RESOURCE_BUILD.closeSound);
  }

  dispose() { this.close(false); this.disposed = true; this.abort.abort(); }
}
