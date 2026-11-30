import { NativeUI, layoutNativeText, type NativeData } from '../core/native';
import { viewport, type NativeAssets } from '../shell/native-assets';
import { computeHomeResourceLayout } from './home-resource-layout';

export const HOME_RESOURCE_BUILD = {
  scene: '5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812',
  graph: { path: '/assets/native/buffies_common/ui.json', sha256: '79edeb5f69a5c13dcffd48f36437c4a4bf7e67b96e8be6db00939f3068a99f8f' },
  keys: { Coins: 'TID_TOP_TOOL_TIP_COINS', Diamonds: 'TID_TOP_TOOL_TIP_GEMS', PowerPoints: 'TID_TOP_TOOL_TIP_POWER_POINTS', Bling: 'TID_TOP_TOOL_TIP_BLING_GENERIC' },
  openSound: 'Bubble_Popup_Menu_In', closeSound: 'Bubble_Popup_Menu_Out',
} as const;
const VIEW = { gap: 0, edge: 8, lineHeight: 1.1 } as const;
export type HomeResource = keyof typeof HOME_RESOURCE_BUILD.keys;
export function isHomeResource(value: string): value is HomeResource { return Object.hasOwn(HOME_RESOURCE_BUILD.keys, value); }

export function validateHomeResourceGraph(data: NativeData) {
  if (data.source.sourceSha256 !== HOME_RESOURCE_BUILD.scene || data.source.unresolved.length) throw new Error('Resource popover belongs to a different build');
  const native = new NativeUI(data), clip = data.clips[data.exports.popover_9slice];
  if (!clip || !['bubble', 'wick', 'fill'].every(name => clip.names.includes(name)) || !native.describe('popover_text_left', 1).some(e => e.path.endsWith('/text') && data.texts[e.id]?.font_size > 0)) throw new Error('Resource popover bindings are incomplete');
  return native;
}

export class HomeResourcePopover {
  private readonly abort = new AbortController();
  private generation = 0;
  private currency: HomeResource | null = null;
  private panel: HTMLElement | null = null;
  private native: NativeUI | null = null;
  private target: HTMLElement | null = null;
  constructor(private root: HTMLElement, private assets: NativeAssets, private sound: (name: string) => void, private failure: (error: Error) => void) {
    document.addEventListener('pointerdown', event => {
      const target = event.target as Element;
      if (this.currency && !target.closest('.native-home-resource-popover') && !target.closest('[data-action^="home-resource:"]')) this.close(false);
    }, { signal: this.abort.signal, capture: true });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && this.currency) { event.preventDefault(); event.stopImmediatePropagation(); this.close(true); }
    }, { signal: this.abort.signal, capture: true });
  }
  async toggle(currency: HomeResource, target: HTMLElement) {
    if (this.currency === currency) { this.close(true); return; }
    this.close(false); this.currency = currency; this.target = target; target.focus();
    target.setAttribute('aria-busy', 'true'); target.setAttribute('aria-expanded', 'false');
    const request = ++this.generation;
    try {
      const native = await this.assets.ensureHomeResourcePopover();
      if (this.abort.signal.aborted || request !== this.generation || !this.root.querySelector('.native-home')) return;
      const current = this.root.querySelector<HTMLElement>(`.native-home [data-action="home-resource:${currency}"]`);
      if (!current) { this.close(false); return; }
      this.target = current; this.native = native; current.removeAttribute('aria-busy'); current.setAttribute('aria-expanded', 'true');
      this.render(); this.sound(HOME_RESOURCE_BUILD.openSound);
    } catch (error) {
      if (!this.abort.signal.aborted && request === this.generation) { this.close(false); this.failure(error instanceof Error ? error : new Error(String(error))); }
    }
  }
  render() {
    if (!this.currency || !this.native || this.abort.signal.aborted) return;
    const target = this.root.querySelector<HTMLElement>(`.native-home [data-action="home-resource:${this.currency}"]`);
    if (!target) { this.close(false); return; }
    if (target !== this.target) { this.target = target; target.setAttribute('aria-expanded', 'true'); target.focus({ preventScroll: true }); }
    const native = this.native, { width, height, scale } = viewport(), bubbleRoot = 'popover_9slice', textRoot = 'popover_text_left';
    const fieldId = native.describe(textRoot, 1).find(e => e.path.endsWith('/text'))!.id, field = native.data.texts[fieldId];
    const source = this.assets.texts[HOME_RESOURCE_BUILD.keys[this.currency]];
    if (source === undefined) throw new Error('Resource explanation text is missing');
    const message = source.replace(/\\+n/g, '\n');
    const context = document.createElement('canvas').getContext('2d'); if (!context) throw new Error('Resource text measurement is unavailable');
    const measure = (value: string, size: number) => { context.font = `${size}px Lilita`; return context.measureText(value).width; };
    const wrappedField = { ...field, styles: field.styles | 16 };
    const lines = layoutNativeText({ ...wrappedField, bottom: field.top + 100000 }, message, measure).lines;
    const textHeight = field.bottom - field.top + (lines.length - 1) * field.font_size * VIEW.lineHeight;
    const graph = new NativeUI({ ...native.data, texts: { ...native.data.texts, [fieldId]: { ...wrappedField, bottom: field.top + textHeight } } });
    const clip = native.data.clips[native.data.exports[bubbleRoot]], bubble = clip.children[clip.names.indexOf('bubble')], fill = clip.children[clip.names.indexOf('fill')];
    const bounds = native.sourceBounds(bubble), inner = native.sourceBounds(fill);
    const paddingX = (bounds[2] - bounds[0] - inner[2] + inner[0]) / 2, paddingY = (bounds[3] - bounds[1] - inner[3] + inner[1]) / 2;
    if (paddingX !== paddingY) throw new Error('Resource popover source insets changed');
    const layout = computeHomeResourceLayout({ contentWidth: field.right - field.left, contentHeight: textHeight,
      anchorX: 0, anchorY: 0, offset: 0, padding: paddingX / 2, syntheticPopoverHeight: textHeight + paddingY * 2 });
    const bw = layout.bubbleWidth, bh = layout.bubbleHeight;
    const rect = target.getBoundingClientRect(), anchorX = (rect.left + rect.width / 2) / scale;
    const x = Math.max(bw / 2 + VIEW.edge, Math.min(width - bw / 2 - VIEW.edge, anchorX));
    const top = Math.max(VIEW.edge, Math.min(height - bh - VIEW.edge, rect.bottom / scale + VIEW.gap));
    const state = this.assets.state(native, bubbleRoot); state.hidden.add(bubbleRoot + '/fill');
    state.transforms.set(bubbleRoot + '/bubble', [...layout.bubbleScaleSlots, x, top - layout.bubbleGeometricTopY + layout.bubblePosition[1]]);
    state.transforms.set(bubbleRoot + '/wick', [...layout.wickRotationMatrixSlots, Math.max(x - bw / 2 + paddingX, Math.min(x + bw / 2 - paddingX, anchorX)), top + layout.wickYRelativeToBubbleGeometricTop]);
    const textState = this.assets.state(graph, textRoot); textState.text.set(textRoot + '/text', message);
    const textClip = graph.data.clips[graph.data.exports[textRoot]], transform = graph.data.matrices[textClip.frames[0][0][1]];
    const textX = x - bw / 2 + paddingX - field.left - transform[4], textY = top + paddingY - field.top - transform[5];
    this.panel?.remove(); const panel = document.createElement('div'); panel.className = 'native-home-resource-popover'; panel.setAttribute('role', 'tooltip'); panel.dataset.currency = this.currency;
    panel.innerHTML = native.renderViewport(width, height, [{ name: bubbleRoot, x: 0, y: 0 }], state) + graph.renderViewport(width, height, [{ name: textRoot, x: textX, y: textY }], textState);
    this.root.append(panel); this.panel = panel;
  }
  close(focus = false) {
    const visible = !!this.panel; ++this.generation; this.panel?.remove(); this.panel = null; this.currency = null;
    this.target?.removeAttribute('aria-busy'); this.target?.setAttribute('aria-expanded', 'false');
    if (focus && this.target?.isConnected) this.target.focus(); this.target = null;
    if (visible) this.sound(HOME_RESOURCE_BUILD.closeSound);
  }
  dispose() { this.close(false); this.abort.abort(); }
}
