import { escape } from './icons';
import { compileNativeLoop, nativeVisibilityTrack, type NativeLoop } from './native-motion';
import { nativeViewport } from './native-viewport';
import type { NativeDefinitionPool } from './native-definitions';
import { nativeNineSliceMarkup } from './native-nine-slice';

type Matrix = [number, number, number, number, number, number];
type ColorTransform = [number, number, number, number, number, number, number];
type Vertex = [number, number, number, number];
type Element = [number, number, number];
interface NativeClip {
  children: number[];
  names: string[];
  blending: number[];
  frames: Element[][];
  labels: Record<string, number>;
  fps: number;
  scalingGrid: { left: number; top: number; right: number; bottom: number } | null;
}
interface NativeText {
  id: number;
  font_name: string;
  text: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
  font_color: number;
  outline_color: number;
  font_size: number;
  align: number;
  styles: number;
}
export const TEXT_LAYOUT = { lineHeight: 1.1, multilineHeightRatio: 2.5, bottomInset: 4, searchSteps: 14 } as const;
export function nativeColorTagSyntax(content: string) {
  return content.replace(/<c([0-9a-f]+)([^0-9a-f])/giu, (tag, hex: string, delimiter: string) =>
    (hex.length === 6 || hex.length === 8) && delimiter !== '>' ? `<c${hex}>` : tag);
}
export function layoutNativeText(field: Pick<NativeText, 'left' | 'right' | 'top' | 'bottom' | 'font_size'> & Partial<Pick<NativeText, 'styles'>>, content: string, measure?: (text: string, size: number) => number, measureHeight: (size: number) => number = size => size) {
  const paragraphs = nativeColorTagSyntax(content).replace(/<c[0-9a-f]+>|<\/c>/gi, '').split('\n');
  const width = field.right - field.left, height = field.bottom - field.top;
  const multiline = field.styles === undefined ? height > field.font_size * TEXT_LAYOUT.multilineHeightRatio : !!(field.styles & 16);
  const wrap = (size: number) => !measure || !multiline || width <= 0 ? paragraphs : paragraphs.flatMap(line => {
    const wrapped: string[] = [];
    let current = '';
    for (const word of line.split(/\s+/)) {
      const next = current ? `${current} ${word}` : word;
      if (current && measure(next, size) > width) { wrapped.push(current); current = word; }
      else current = next;
    }
    return [...wrapped, current];
  });
  const fits = (size: number, lines: string[]) => !measure || lines.every(line => measure(line, size) <= width)
    && (!multiline || lines.length === 1 && field.styles !== undefined
      || measureHeight(size) + size * (lines.length - 1) * TEXT_LAYOUT.lineHeight <= height - TEXT_LAYOUT.bottomInset);
  let size = field.font_size, lines = wrap(size);
  if (measure && width > 0 && !fits(size, lines)) {
    let low = 0, high = size;
    for (let step = 0; step < TEXT_LAYOUT.searchSteps; step++) {
      const candidate = (low + high) / 2;
      if (fits(candidate, wrap(candidate))) low = candidate;
      else high = candidate;
    }
    size = low; lines = wrap(size);
  }
  return { size, lines };
}
export interface NativeData {
  source: { sourceSha256: string; version: number; unresolved: string[] };
  exports: Record<string, number>;
  clips: Record<number, NativeClip>;
  shapes: Record<number, { texture: number; vertices: Vertex[]; solidColor?: [number, number, number, number] }[]>;
  texts: Record<number, NativeText>;
  modifiers: Record<number, number>;
  matrices: Matrix[];
  colors: ColorTransform[];
  textures: Record<number, { path: string; width: number; height: number; sha256?: string; straightAlpha?: { path: string; sha256: string };
    sourceRegion?: { width: number; height: number; x: number; y: number } }>;
  sprites?: Record<number, { path?: string; x: number; y: number; width: number; height: number; tiles?: { path: string; x: number; y: number; width: number; height: number }[] }>;
}
export interface NativeState {
  definitions?: NativeDefinitionPool;
  loops?: Map<string, NativeLoop>;
  symbols?: Map<string, string>;
  hidden?: Set<string>;
  frames?: Map<string, number | string>;
  text?: Map<string, string>;
  textWidths?: Map<string, number>;
  textVerticalCenters?: Map<string, number>;
  fixedTextSize?: Set<string>;
  colorTransforms?: Map<string, ColorTransform>;
  actions?: Map<string, string>;
  transforms?: Map<string, Matrix>;
  images?: Map<string, { href: string; x: number; y: number; width: number; height: number }>;
  fragments?: Map<string, string>;
}
export interface NativeLayer { name: string; x: number; y: number; scale?: number; scaleX?: number; scaleY?: number }

let renderSequence = 0;
const FILTER_ATTRIBUTES = 'x="-30%" y="-30%" width="160%" height="160%" color-interpolation-filters="sRGB"';
function filterBody(c: ColorTransform) {
  return `<feColorMatrix type="matrix" values="${c[0] / 255} 0 0 0 ${c[4] / 255} 0 ${c[1] / 255} 0 0 ${c[5] / 255} 0 0 ${c[2] / 255} 0 ${c[6] / 255} 0 0 0 ${c[3] / 255} 0"/>`;
}

function affine(vertices: Vertex[], texture: { width: number; height: number }) {
  const [p, q, r] = vertices;
  const u0 = p[2] / 65535 * texture.width;
  const v0 = p[3] / 65535 * texture.height;
  const du1 = q[2] / 65535 * texture.width - u0;
  const dv1 = q[3] / 65535 * texture.height - v0;
  const du2 = r[2] / 65535 * texture.width - u0;
  const dv2 = r[3] / 65535 * texture.height - v0;
  const determinant = du1 * dv2 - du2 * dv1;
  if (Math.abs(determinant) < 1e-8) return null;
  const dx1 = q[0] - p[0];
  const dy1 = q[1] - p[1];
  const dx2 = r[0] - p[0];
  const dy2 = r[1] - p[1];
  const a = (dx1 * dv2 - dx2 * dv1) / determinant;
  const c = (dx2 * du1 - dx1 * du2) / determinant;
  const b = (dy1 * dv2 - dy2 * dv1) / determinant;
  const d = (dy2 * du1 - dy1 * du2) / determinant;
  return { matrix: [a, b, c, d, p[0] - a * u0 - c * v0, p[1] - b * u0 - d * v0], points: vertices.map(v => `${v[2] / 65535 * texture.width},${v[3] / 65535 * texture.height}`).join(' ') };
}

function svgMatrix(matrix: Matrix) { return `matrix(${matrix.join(' ')})`; }
export function nativeArgb(value: number) { return `rgba(${value >>> 16 & 255},${value >>> 8 & 255},${value & 255},${(value >>> 24) / 255})`; }

export function nativeTextOutline(field: Pick<NativeText, 'font_name' | 'outline_color' | 'styles'>) {
  const color = field.font_name === 'Lilita One' && (field.styles & 2) !== 0 && field.outline_color === 0
    ? 0xff000000 : field.outline_color;
  return nativeArgb(color);
}

function coloredTextLines(content: string, lines: string[]) {
  if (!/<c[0-9a-f]+>|<\/c>/i.test(content)) return lines.map(escape);
  const stack: (string | null)[] = [null], colors: (string | null)[] = [];
  let plain = '', offset = 0;
  const append = (text: string) => { plain += text; for (let i = 0; i < text.length; i++) colors.push(stack.at(-1)!); };
  for (const match of content.matchAll(/<c([0-9a-f]+)>|<\/c>/gi)) {
    append(content.slice(offset, match.index));
    if (match[1]) stack.push(match[1].length === 6 ? `#${match[1]}` : match[1].length === 8 ? nativeArgb(Number.parseInt(match[1], 16)) : null);
    else if (stack.length > 1) stack.pop();
    offset = match.index + match[0].length;
  }
  append(content.slice(offset));
  let cursor = 0;
  return lines.map(line => {
    const runs: { color: string | null; text: string }[] = [];
    for (let index = 0; index < line.length; index++) {
      const character = line[index];
      if (!/\s/.test(character)) while (cursor < plain.length && /\s/.test(plain[cursor])) cursor++;
      const color = colors[cursor] ?? null;
      if (/\s/.test(character)) while (cursor < plain.length && /\s/.test(plain[cursor])) cursor++;
      else cursor++;
      const previous = runs.at(-1);
      if (previous?.color === color) previous.text += character;
      else runs.push({ color, text: character });
    }
    return runs.map(run => run.color ? `<tspan fill="${run.color}">${escape(run.text)}</tspan>` : escape(run.text)).join('');
  });
}

export class NativeUI {
  private definitionPool?: NativeDefinitionPool;
  private sharedShapes = new Map<number, string>();
  private sharedColors = new Map<string, string>();
  private prefix = '';
  private slices: string[] = [];
  private readonly boundsCache = new Map<number, [number, number, number, number] | null>();
  private measure = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  private readonly shapes = new Map<number, string>();
  private masks: string[] = [];
  private maskId = 0;
  private usedShapes = new Set<number>();
  private usedColors = new Set<number>();
  private colorOverrides: ColorTransform[] = [];

  constructor(readonly data: NativeData) {
    if (data.source.unresolved.length) throw new Error('Native interface contains unresolved transforms');
  }

  sourceBounds(id: number, frame = 0) {
    const clip = this.data.clips[id];
    if (!Number.isInteger(frame) || frame < 0 || (clip ? frame >= clip.frames.length : frame !== 0)) throw new Error(`Native bounds frame is invalid: ${id}/${frame}`);
    const bounds = this.bounds(id, frame);
    if (!bounds) throw new Error(`Native geometry bounds are unresolved: ${id}`);
    return [...bounds] as [number, number, number, number];
  }

  static async load(source = 'ui') {
    const response = await fetch(`/assets/native/${source === 'ui' ? '' : `${source}/`}ui.json`);
    if (!response.ok) throw new Error(`Native interface data returned HTTP ${response.status}`);
    const data = await response.json() as NativeData;
    return new NativeUI(data);
  }

  artwork(name: string, width: number, height: number) {
    const id = this.data.exports[name];
    if (id === undefined) throw new Error(`Native artwork is missing: ${name}`);
    const bounds = this.bounds(id);
    if (!bounds || bounds[2] <= bounds[0] || bounds[3] <= bounds[1]) throw new Error(`Native artwork bounds are empty: ${name}`);
    const scale = Math.max(width / (bounds[2] - bounds[0]), height / (bounds[3] - bounds[1]));
    return this.render(width, height, [{ name, x: width / 2 - (bounds[0] + bounds[2]) * scale / 2, y: height / 2 - (bounds[1] + bounds[3]) * scale / 2, scale }]);
  }

  findPath(path: string): number | undefined {
    const segments = path.split('/'), root = this.data.exports[segments[0]];
    if (root === undefined) return undefined;
    const walk = (id: number, index: number, ancestors: Set<number>): number | undefined => {
      if (ancestors.has(id)) return undefined;
      if (index === segments.length) return id;
      const clip = this.data.clips[id];
      if (!clip) return undefined;
      const next = new Set(ancestors).add(id);
      for (let slot = 0; slot < clip.children.length; slot++) {
        if ((clip.names[slot] || `@${slot}`) !== segments[index]) continue;
        const found = walk(clip.children[slot], index + 1, next);
        if (found !== undefined) return found;
      }
      return undefined;
    };
    return walk(root, 1, new Set());
  }

  describe(name: string, depth = 3): { path: string; id: number; labels: string[]; text?: string }[] {
    const id = this.data.exports[name];
    if (id === undefined) throw new Error(`Native export does not exist: ${name}`);
    const result: { path: string; id: number; labels: string[]; text?: string }[] = [];
    const walk = (id: number, path: string, remaining: number, stack: Set<number>) => {
      if (stack.has(id)) return;
      const clip = this.data.clips[id];
      result.push({ path, id, labels: Object.keys(clip?.labels ?? {}), text: this.data.texts[id]?.text });
      if (!clip || remaining <= 0) return;
      const next = new Set(stack).add(id);
      clip.children.forEach((child, index) => walk(child, `${path}/${clip.names[index] || `@${index}`}`, remaining - 1, next));
    };
    walk(id, name, depth, new Set());
    return result;
  }

  renderViewport(width: number, height: number, layers: NativeLayer[], state: NativeState = {}, stablePrefix?:string) {
    const physicalWidth = Math.max(1, innerWidth), physicalHeight = Math.max(1, innerHeight);
    const view = nativeViewport(physicalWidth, physicalHeight);
    if (width !== view.width) throw new Error('Native viewport scene width does not match the current device');
    return this.render(width, height, layers, state, stablePrefix,
      { width: physicalWidth / view.scale, height: height === view.height ? physicalHeight / view.scale : height });
  }

  render(width: number, height: number, layers: NativeLayer[], state: NativeState = {}, stablePrefix?:string, projection = { width, height }) {
    if(stablePrefix!==undefined&&!/^[a-zA-Z][\w-]*-$/.test(stablePrefix))throw new Error('Invalid native scene identity');
    const nextPrefix = stablePrefix??`sc-${renderSequence++}-`;
    if (this.prefix !== nextPrefix) this.shapes.clear();
    this.prefix = nextPrefix;
    this.definitionPool = this.data.sprites && !state.loops?.size ? state.definitions : undefined;
    this.sharedShapes = new Map(); this.sharedColors = new Map();
    this.masks = [];
    this.slices = [];
    this.maskId = 0;
    this.usedShapes = new Set();
    this.usedColors = new Set();
    this.colorOverrides = [];
    const body = layers.map(layer => {
      const id = this.data.exports[layer.name];
      if (id === undefined) throw new Error(`Native export does not exist: ${layer.name}`);
      const scale = layer.scaleX === undefined && layer.scaleY === undefined ? `${layer.scale ?? 1}`
        : `${layer.scaleX ?? layer.scale ?? 1} ${layer.scaleY ?? layer.scale ?? 1}`;
      return `<g transform="translate(${layer.x} ${layer.y}) scale(${scale})">${this.object(id, layer.name, state, new Set())}</g>`;
    }).join('');
    const textures = this.data.sprites ? '' : Object.entries(this.data.textures).map(([id, texture]) => {
      const region = texture.sourceRegion;
      if (!region) return `<pattern id="${this.prefix}atlas-${id}" patternUnits="userSpaceOnUse" width="${texture.width}" height="${texture.height}"><image href="${texture.straightAlpha?.path ?? texture.path}" width="${texture.width}" height="${texture.height}"/></pattern>`;
      if (![texture.width, texture.height, region.width, region.height, region.x, region.y].every(Number.isInteger)
        || texture.width <= 0 || texture.height <= 0 || region.width <= 0 || region.height <= 0
        || region.x < 0 || region.y < 0 || region.x + texture.width > region.width || region.y + texture.height > region.height
        || texture.straightAlpha)
        throw new Error(`Native SVG atlas source region is invalid: ${id}`);
      return `<pattern id="${this.prefix}atlas-${id}" patternUnits="userSpaceOnUse" width="${region.width}" height="${region.height}"><image href="${texture.path}" x="${region.x}" y="${region.y}" width="${texture.width}" height="${texture.height}"/></pattern>`;
    }).join('');
    const filter = (id: string, c: ColorTransform) => this.sharedColors.has(id) ? '' : `<filter id="${this.prefix}${id}" ${FILTER_ATTRIBUTES}>${filterBody(c)}</filter>`;
    const filters = [...this.usedColors].filter(id => id !== 0).map(id => filter(`color-${id}`, this.data.colors[id])).join('') + this.colorOverrides.map((color, id) => filter(`override-${id}`, color)).join('');
    const shapes = [...this.usedShapes].filter(id => !this.sharedShapes.has(id)).map(id => `<g id="${this.prefix}shape-${id}">${this.shape(id)}</g>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" class="native-scene" style="isolation:isolate" viewBox="0 0 ${projection.width} ${projection.height}" width="100%" height="100%" aria-label="Brawl Stars native interface"><defs>${textures}${filters}${shapes}${this.masks.join('')}${this.slices.join('')}</defs>${body}</svg>`;
  }

  private shapeReference(id: number) {
    let shared = this.sharedShapes.get(id);
    if (!shared && this.definitionPool) {
      shared = this.definitionPool.defineLeaf('g', '', this.shape(id)) ?? undefined;
      if (shared) this.sharedShapes.set(id, shared);
    }
    return shared ?? `${this.prefix}shape-${id}`;
  }

  private colorReference(id: string, color: ColorTransform) {
    let shared = this.sharedColors.get(id);
    if (!shared && this.definitionPool) {
      shared = this.definitionPool.defineLeaf('filter', FILTER_ATTRIBUTES, filterBody(color)) ?? undefined;
      if (shared) this.sharedColors.set(id, shared);
    }
    return shared ?? `${this.prefix}${id}`;
  }

  fragment(name: string, state: NativeState = {}) {
    const svg = this.render(1, 1, [{ name, x: 0, y: 0 }], state);
    return svg.slice(svg.indexOf('>') + 1, -'</svg>'.length);
  }

  private frame(clip: NativeClip, path: string, state: NativeState) {
    const requested = state.frames?.get(path);
    if (typeof requested === 'number') {
      if (requested < 0 || requested >= clip.frames.length) throw new Error(`Native frame does not exist: ${path} [${requested}]`);
      return requested;
    }
    if (typeof requested === 'string') {
      const index = clip.labels[requested];
      if (index === undefined) throw new Error(`Native frame label does not exist: ${path} [${requested}]`);
      return index;
    }
    return 0;
  }

  private object(id: number, path: string, state: NativeState, stack: Set<number>): string {
    if (state.hidden?.has(path)) return '';
    const symbol = state.symbols?.get(path);
    if (symbol) {
      const replacement = this.data.exports[symbol];
      if (replacement === undefined) throw new Error(`Native injected export does not exist: ${symbol}`);
      if (replacement !== id) return this.object(replacement, path, state, stack);
    }
    if (stack.has(id)) throw new Error(`Native display graph cycle: ${path}`);
    const action = state.actions?.get(path);
    const attributes = `data-native-path="${escape(path)}"${action ? ` data-action="${escape(action)}" role="button" tabindex="0" aria-label="${escape(action)}" class="native-action"` : ''}`;
    const fragment = state.fragments?.get(path);
    if (fragment !== undefined) return `<g ${attributes}>${fragment}</g>`;
    const injected = state.images?.get(path);
    if (injected) return `<g ${attributes}><image href="${escape(injected.href)}" x="${injected.x}" y="${injected.y}" width="${injected.width}" height="${injected.height}"/></g>`;
    if (this.data.shapes[id]) { this.usedShapes.add(id); return `<g ${attributes}><use href="#${this.shapeReference(id)}"/></g>`; }
    const text = this.data.texts[id];
    if (text) {
      const width = state.textWidths?.get(path);
      return `<g ${attributes}>${this.text(width === undefined ? text : { ...text, right: text.left + width }, state.text?.get(path), state.fixedTextSize?.has(path), state.textVerticalCenters?.get(path))}</g>`;
    }
    const clip = this.data.clips[id];
    if (!clip) {
      if (this.data.modifiers[id] !== undefined) return '';
      throw new Error(`Native display object is missing: ${id} at ${path}`);
    }
    const nextStack = new Set(stack).add(id);
    const loop = state.loops?.get(path);
    if (loop && state.frames?.has(path)) throw new Error(`Native frame is both static and animated: ${path}`);
    if (loop?.bake) {
      const first = loop.first ?? 0, last = loop.last ?? clip.frames.length - 1;
      if (!Number.isInteger(first) || !Number.isInteger(last) || first < 0 || last <= first || last >= clip.frames.length || !Number.isFinite(clip.fps) || clip.fps <= 0) throw new Error(`Invalid native baked interval: ${path}`);
      if ([...state.actions?.keys() ?? []].some(action => action === path || action.startsWith(path + '/'))) throw new Error(`Interactive native clips cannot use baked playback: ${path}`);
      const loops = new Map(state.loops); loops.delete(path);
      const frames = new Map(state.frames);
      const body: string[] = [];
      const poses = new Map<string, { frame: number; visible: number[] }>();
      for (let frame = first; frame <= last; frame++) {
        const key = JSON.stringify(clip.frames[frame]);
        const pose = poses.get(key);
        if (pose) pose.visible.push(frame - first);
        else poses.set(key, { frame, visible: [frame - first] });
      }
      for (const { frame, visible } of poses.values()) {
        frames.set(path, frame);
        const track = nativeVisibilityTrack(last - first + 1, clip.fps, visible, loop.once);
        body.push(`<g data-native-motion="${track.key}" style="display:${visible.includes(0) ? '' : 'none'}">${this.object(id, path, { ...state, loops, frames }, stack)}</g>`);
      }
      return `<g data-native-loop="${escape(path)}">${body.join('')}</g>`;
    }
    const motion = loop ? compileNativeLoop(this.data, id, loop) : null;
    let elements = clip.frames[loop?.first ?? this.frame(clip, path, state)] ?? [];
    if (loop?.reconcileChildren && motion) {
      elements = motion.map(track => {
        const childIndex = track.childIndex;
        if (childIndex === undefined) throw new Error(`Native timeline child identity is missing: ${path}`);
        const entry = clip.frames.slice(loop.first ?? 0, (loop.last ?? clip.frames.length - 1) + 1).find(frame => frame.some(element => element[0] === childIndex))?.find(element => element[0] === childIndex);
        if (!entry) throw new Error(`Native timeline child placement is missing: ${path}/${childIndex}`);
        return entry;
      });
    }
    let elementIndex = 0;
    let body = '';
    let capture = false;
    let mask = '';
    let masked = false;
    let maskReference = '';
    for (const [childIndex, matrixIndex, colorIndex] of elements) {
      const track = motion?.[elementIndex++];
      const child = clip.children[childIndex];
      const type = this.data.modifiers[child];
      if (type === 38) { capture = true; continue; }
      if (type === 39) {
        maskReference = `${this.prefix}mask-${this.maskId++}`;
        this.masks.push(`<mask id="${maskReference}" maskUnits="userSpaceOnUse" x="-4096" y="-4096" width="8192" height="8192" style="mask-type:alpha">${mask}</mask>`);
        masked = true;
        continue;
      }
      if (type === 40) { masked = false; mask = ''; continue; }
      const matrix = this.data.matrices[matrixIndex];
      const color = this.data.colors[colorIndex];
      if (!matrix || !color) throw new Error(`Native transform is missing: ${path}`);
      const childPath = `${path}/${clip.names[childIndex] || `@${childIndex}`}`;
      let content = this.object(child, childPath, state, nextStack);
      let placement = state.transforms?.get(childPath) ?? matrix;
      if (track && state.transforms?.has(childPath)) throw new Error(`Native transform is both static and animated: ${childPath}`);
      const grid = this.data.clips[child]?.scalingGrid;
      if (content && grid) {
        const sx = Math.hypot(placement[0], placement[1]);
        const sy = Math.hypot(placement[2], placement[3]);
        const bounds = this.bounds(child);
        if (bounds && sx > 0 && sy > 0 && (Math.abs(sx - 1) > 0.001 || Math.abs(sy - 1) > 0.001)) {
          content = this.nineSlice(content, bounds, grid, sx, sy);
          placement = [placement[0] / sx, placement[1] / sx, placement[2] / sy, placement[3] / sy, placement[4], placement[5]];
        }
      }
      this.usedColors.add(colorIndex);
      if (track) for (const sample of track.samples) this.usedColors.add(sample.color);
      const override = state.colorTransforms?.get(childPath);
      if (override && (track || override.length !== 7 || !override.every(value => Number.isFinite(value) && value >= 0 && value <= 255))) throw new Error(`Native color override is invalid or animated: ${childPath}`);
      const filterId = override ? this.colorReference(`override-${this.colorOverrides.push(override) - 1}`, override) : colorIndex ? this.colorReference(`color-${colorIndex}`, color) : '';
      const style = [track?.samples[0]?.visible === false ? 'display:none' : '', clip.blending[childIndex] === 8 ? 'mix-blend-mode:plus-lighter' : clip.blending[childIndex] === 4 ? 'mix-blend-mode:screen' : ''].filter(Boolean).join(';');
      const transformed = `<g transform="${svgMatrix(placement)}"${track ? ` data-native-motion="${track.key}" data-native-motion-prefix="${this.prefix}"` : ''}${filterId ? ` filter="url(#${filterId})"` : ''}${style ? ` style="${style}"` : ''}>${content}</g>`;
      if (capture) { mask = transformed; capture = false; }
      else body += masked ? `<g mask="url(#${maskReference})">${transformed}</g>` : transformed;
    }
    return `<g ${attributes}>${body}</g>`;
  }

  private readonly frameBoundsCache = new Map<string, [number, number, number, number] | null>();
  private bounds(id: number, frame = 0): [number, number, number, number] | null {
    const key = `${id}:${frame}`;
    if (frame === 0 && this.boundsCache.has(id)) return this.boundsCache.get(id)!;
    if (frame !== 0 && this.frameBoundsCache.has(key)) return this.frameBoundsCache.get(key)!;
    const points: [number, number][] = (this.data.shapes[id] ?? []).flatMap(c => c.vertices.map(v => [v[0], v[1]] as [number, number]));
    const clip = this.data.clips[id];
    for (const [child, matrix, color] of clip?.frames[frame] ?? []) {
      if (this.data.colors[color][3] === 0) continue;
      const bounds = this.bounds(clip.children[child]);
      const m = this.data.matrices[matrix];
      if (bounds) for (const x of [bounds[0], bounds[2]]) for (const y of [bounds[1], bounds[3]]) points.push([m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
    }
    const result: [number, number, number, number] | null = points.length ? [Math.min(...points.map(p => p[0])), Math.min(...points.map(p => p[1])), Math.max(...points.map(p => p[0])), Math.max(...points.map(p => p[1]))] : null;
    if (frame === 0) this.boundsCache.set(id, result);
    else this.frameBoundsCache.set(key, result);
    return result;
  }

  private nineSlice(content: string, bounds: [number, number, number, number], grid: NonNullable<NativeClip['scalingGrid']>, sx: number, sy: number) {
    const axis = (min: number, a: number, b: number, max: number, scale: number) => {
      a = Math.max(min, Math.min(a, max)); b = Math.max(a, Math.min(b, max));
      const edge = a - min + max - b;
      const factor = edge > 0 ? Math.min(1, (max - min) * scale / edge) : 1;
      return { source: [min, a, b, max], dest: [min * scale, min * scale + (a - min) * factor, max * scale - (max - b) * factor, max * scale] };
    };
    const x = axis(bounds[0], grid.left, grid.right, bounds[2], sx);
    const y = axis(bounds[1], grid.top, grid.bottom, bounds[3], sy);
    const id = `${this.prefix}slice-${this.slices.length}`;
    const owner = /^<g\b([^>]*)>([\s\S]*)<\/g>$/.exec(content);
    const source = owner?.[2] ?? content;
    const shared = this.definitionPool?.defineSlice(source, x, y);
    if (shared != null) return `<g${owner?.[1] ?? ''}>${shared}</g>`;
    const markup = nativeNineSliceMarkup(id, source, x, y);
    this.slices.push(...markup.definitions);
    return `<g${owner?.[1] ?? ''}>${markup.paint}</g>`;
  }

  private shape(id: number) {
    const sprite = this.data.sprites?.[id];
    if (sprite) return (sprite.tiles ?? [sprite]).map(tile => {
      if (!tile.path) throw new Error(`Native raster is missing: ${id}`);
      return `<image href="${tile.path}" x="${tile.x}" y="${tile.y}" width="${tile.width}" height="${tile.height}"/>`;
    }).join('');
    const cached = this.shapes.get(id);
    if (cached !== undefined) return cached;
    const commands = this.data.shapes[id];
    const result: string[] = [];
    for (const command of commands) {
      const texture = this.data.textures[command.texture];
      if (!texture) throw new Error(`Native texture is missing: ${command.texture}`);
      if (texture.sourceRegion && (![texture.width, texture.height, texture.sourceRegion.width, texture.sourceRegion.height, texture.sourceRegion.x, texture.sourceRegion.y].every(Number.isInteger)
        || texture.width <= 0 || texture.height <= 0 || texture.sourceRegion.width <= 0 || texture.sourceRegion.height <= 0
        || texture.sourceRegion.x < 0 || texture.sourceRegion.y < 0
        || texture.sourceRegion.x + texture.width > texture.sourceRegion.width || texture.sourceRegion.y + texture.height > texture.sourceRegion.height
        || texture.straightAlpha)) throw new Error(`Native SVG atlas source region is invalid: ${command.texture}`);
      for (let i = 0; i < command.vertices.length - 2; i++) {
        if (command.solidColor) {
          const [r, g, b, a] = command.solidColor;
          result.push(`<polygon points="${command.vertices.slice(i, i + 3).map(v => `${v[0]},${v[1]}`).join(' ')}" fill="rgba(${r},${g},${b},${a / 255})"/>`);
          continue;
        }
        const triangle = affine([command.vertices[i], command.vertices[i + 1], command.vertices[i + 2]], texture.sourceRegion
          ? { width: texture.sourceRegion.width, height: texture.sourceRegion.height } : texture);
        if (triangle) result.push(`<polygon points="${triangle.points}" transform="matrix(${triangle.matrix.join(' ')})" fill="url(#${this.prefix}atlas-${command.texture})"/>`);
      }
    }
    const value = result.join('');
    this.shapes.set(id, value);
    return value;
  }

  private text(field: NativeText, replacement?: string, fixedSize = false, verticalCenter?: number) {
    const content = nativeColorTagSyntax(replacement ?? field.text);
    if (!content || !field.font_size) return '';
    const center = (field.align & 3) === 2;
    const right = (field.align & 3) === 1;
    const x = center ? (field.left + field.right) / 2 : right ? field.right : field.left;
    const anchor = center ? 'middle' : right ? 'end' : 'start';
    const { size, lines } = layoutNativeText(field, content, !fixedSize && this.measure ? (line, fontSize) => {
      this.measure!.font = `${fontSize}px Lilita`;
      return this.measure!.measureText(line).width;
    } : undefined, this.measure ? fontSize => {
      this.measure!.font = `${fontSize}px Lilita`;
      const metrics = this.measure!.measureText('Mg');
      return metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent;
    } : undefined);
    let baseline = field.top + size;
    if (verticalCenter !== undefined) {
      if (this.measure) this.measure.font = `${size}px Lilita`;
      const metrics = this.measure?.measureText(lines.join(''));
      const ascent = metrics?.actualBoundingBoxAscent ?? size * 0.8;
      const descent = metrics?.actualBoundingBoxDescent ?? size * 0.2;
      baseline = verticalCenter + (ascent - descent - (lines.length - 1) * size * TEXT_LAYOUT.lineHeight) / 2;
    }
    const fullColor = /^<c([0-9a-f]{6}|[0-9a-f]{8})>[^<]*<\/c>$/i.exec(content);
    const fill = fullColor ? fullColor[1].length === 6 ? `#${fullColor[1]}` : nativeArgb(Number.parseInt(fullColor[1],16)) : nativeArgb(field.font_color);
    const stroke = nativeTextOutline(field);
    const markup = fullColor ? lines.map(escape) : coloredTextLines(content, lines);
    return `<text x="${x}" y="${baseline}" font-family="Lilita" font-size="${size}" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round" paint-order="stroke" text-anchor="${anchor}" style="white-space:pre">${markup.map((line, index) => `<tspan x="${x}" y="${baseline + index * size * TEXT_LAYOUT.lineHeight}">${line}</tspan>`).join('')}</text>`;
  }

}
