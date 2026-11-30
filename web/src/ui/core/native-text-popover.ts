import { NativeUI, layoutNativeText } from './native';
import { viewport } from '../shell/native-assets';
import { validateHomeResourceGraph } from '../lobby/home-resource-popover';
import { computeHomeResourceLayout } from '../lobby/home-resource-layout';

const BUBBLE = 'popover_9slice';
const TEXT = 'popover_text_left';
const VIEW = { gap: 16, edge: 8, lineHeight: 1.1 } as const;

export class NativeTextPopover {
  private panel: HTMLElement | null = null;
  private target: HTMLElement;

  constructor(private readonly root: HTMLElement, private readonly native: NativeUI,
    private readonly text: string, target: HTMLElement) {
    this.target = target;
  }

  render(target?: HTMLElement): void {
    if (target) this.target = target;
    validateHomeResourceGraph(this.native.data);

    const native = this.native;
    const fieldId = native.describe(TEXT, 1).find(entry => entry.path === `${TEXT}/text`)?.id;
    const field = fieldId === undefined ? undefined : native.data.texts[fieldId];
    if (!field || fieldId === undefined) throw new Error('Native tooltip text field is unresolved');

    const context = document.createElement('canvas').getContext('2d');
    if (!context) throw new Error('Native tooltip text measurement is unavailable');
    const measure = (value: string, size: number) => {
      context.font = `${size}px Lilita`;
      return context.measureText(value).width;
    };
    const message = this.text.replace(/\\n/g, '\n');
    const lines = layoutNativeText({ ...field, bottom: field.top + 100000 }, message, measure).lines;
    const textHeight = field.bottom - field.top + (lines.length - 1) * field.font_size * VIEW.lineHeight;
    const graph = new NativeUI({ ...native.data, texts: {
      ...native.data.texts, [fieldId]: { ...field, bottom: field.top + textHeight },
    } });

    const clip = native.data.clips[native.data.exports[BUBBLE]];
    const bubble = clip.children[clip.names.indexOf('bubble')];
    const wick = clip.children[clip.names.indexOf('wick')];
    const fill = clip.children[clip.names.indexOf('fill')];
    if (bubble === undefined || wick === undefined || fill === undefined) throw new Error('Native tooltip artwork is incomplete');
    const bounds = native.sourceBounds(bubble), inner = native.sourceBounds(fill);
    const insets = [
      inner[0] - bounds[0], inner[1] - bounds[1], bounds[2] - inner[2], bounds[3] - inner[3],
    ];
    if (insets.some(inset => inset !== 32)) throw new Error('Native tooltip source insets changed');

    const { width, height, scale } = viewport();
    const targetRect = this.target.getBoundingClientRect();
    const rootRect = this.root.getBoundingClientRect();
    const anchorX = (targetRect.left + targetRect.width / 2 - rootRect.left) / scale;
    const targetBottom = (targetRect.bottom - rootRect.top) / scale;
    const padding = insets[0] / 2;
    const layout = computeHomeResourceLayout({
      contentWidth: field.right - field.left,
      contentHeight: textHeight,
      anchorX: 0,
      anchorY: 0,
      offset: 0,
      padding,
      syntheticPopoverHeight: textHeight + insets[1] * 2,
    });
    const bubbleWidth = layout.bubbleWidth, bubbleHeight = layout.bubbleHeight;
    const x = Math.max(bubbleWidth / 2 + VIEW.edge,
      Math.min(width - bubbleWidth / 2 - VIEW.edge, anchorX));
    const top = Math.max(VIEW.edge,
      Math.min(height - bubbleHeight - VIEW.edge, targetBottom + VIEW.gap));

    const state = { hidden: new Set<string>(), transforms: new Map<string, [number, number, number, number, number, number]>() };
    state.hidden.add(`${BUBBLE}/fill`);
    state.transforms.set(`${BUBBLE}/bubble`, [
      ...layout.bubbleScaleSlots, x, top - layout.bubbleGeometricTopY + layout.bubblePosition[1],
    ]);
    state.transforms.set(`${BUBBLE}/wick`, [
      ...layout.wickRotationMatrixSlots,
      Math.max(x - bubbleWidth / 2 + insets[0],
        Math.min(x + bubbleWidth / 2 - insets[2], anchorX)),
      top + layout.wickYRelativeToBubbleGeometricTop,
    ]);

    const textState = { text: new Map<string, string>() };
    textState.text.set(`${TEXT}/text`, message);
    const textClip = graph.data.clips[graph.data.exports[TEXT]];
    const transform = graph.data.matrices[textClip.frames[0][0][1]];
    const textX = x - bubbleWidth / 2 + insets[0] - field.left - transform[4];
    const textY = top + insets[1] - field.top - transform[5];

    this.panel?.remove();
    const panel = document.createElement('div');
    panel.className = 'native-text-popover';
    panel.setAttribute('role', 'tooltip');
    Object.assign(panel.style, {
      position: 'absolute', inset: '0', zIndex: '6', pointerEvents: 'none',
    });
    panel.innerHTML = native.renderViewport(width, height, [{ name: BUBBLE, x: 0, y: 0 }], state)
      + graph.renderViewport(width, height, [{ name: TEXT, x: textX, y: textY }], textState);
    for (const svg of panel.querySelectorAll<SVGElement>(':scope > svg')) {
      Object.assign(svg.style, { position: 'absolute', inset: '0' });
    }
    this.root.append(panel);
    this.panel = panel;
  }

  dispose(): void {
    this.panel?.remove();
    this.panel = null;
  }
}
