import type { NativeAssets } from '../shell/native-assets';
import type { NativeUI, NativeState } from '../core/native';
import { nativeViewport } from '../core/native-viewport';
import { LoadingProgress } from './loading-progress';

const LOADING = { root: 'loading_screen', bar: 'loading_screen/loading_bar', progress: 'loading_screen/loading_bar/progress_bar' } as const;
type Matrix = [number, number, number, number, number, number];
export interface LoadingInsets { left: number; right: number; top: number; bottom: number }
const NO_INSETS: LoadingInsets = { left: 0, right: 0, top: 0, bottom: 0 };

function loadingBarHeight(native: NativeUI, state: NativeState) {
  const id = native.findPath(LOADING.bar);
  if (id === undefined) throw new Error('Native loading widget is missing');
  let top = Infinity, bottom = -Infinity;
  const point = (x: number, y: number, m: Matrix) => {
    const y1 = m[1] * x + m[3] * y + m[5];
    top = Math.min(top, y1); bottom = Math.max(bottom, y1);
  };
  const walk = (id: number, path: string, m: Matrix, ancestors: number[]) => {
    if (state.hidden?.has(path)) return;
    if (ancestors.includes(id) || ancestors.length > 32) throw new Error('Invalid loading measurement graph');
    const field = native.data.texts[id];
    if (field) for (const x of [field.left, field.right]) for (const y of [field.top, field.bottom]) point(x, y, m);
    for (const command of native.data.shapes[id] ?? []) for (const vertex of command.vertices) point(vertex[0], vertex[1], m);
    const clip = native.data.clips[id];
    if (!clip) return;
    const selected = state.frames?.get(path) ?? 0;
    const frame = typeof selected === 'number' ? selected : clip.labels[selected];
    if (!clip.frames[frame]) throw new Error('Loading measurement frame is unresolved');
    for (const [slot, matrix, color] of clip.frames[frame]) {
      if (native.data.colors[color][3] === 0) continue;
      const childPath = path + '/' + (clip.names[slot] || `@${slot}`), c = native.data.matrices[matrix];
      const next: Matrix = [m[0]*c[0]+m[2]*c[1], m[1]*c[0]+m[3]*c[1],
        m[0]*c[2]+m[2]*c[3], m[1]*c[2]+m[3]*c[3],
        m[0]*c[4]+m[2]*c[5]+m[4], m[1]*c[4]+m[3]*c[5]+m[5]];
      walk(clip.children[slot], childPath, next, [...ancestors, id]);
    }
  };
  walk(id, LOADING.bar, [1, 0, 0, 1, 0, 0], []);
  if (!Number.isFinite(top) || !Number.isFinite(bottom) || bottom <= top) throw new Error('Loading measurement is empty');
  return bottom - top;
}

export function nativeLoadingLayout(native: NativeUI, state: NativeState, width: number, height: number, insets = NO_INSETS) {
  if (![insets.top, insets.bottom].every(n => Number.isSafeInteger(n) && n >= 0) || insets.top + insets.bottom >= height) throw new Error('Invalid loading insets');
  const view = nativeViewport(width, height, insets.left, insets.right);
  const x = Math.floor(view.width / 2 - insets.left / view.scale), y = Math.floor(view.height / 2 - insets.top / view.scale);
  const root = native.data.clips[native.data.exports[LOADING.root]], slot = root.names.indexOf('loading_bar');
  const element = root.frames[0].find(entry => entry[0] === slot);
  if (!element) throw new Error('Native loading bar placement is unresolved');
  const bar = [...native.data.matrices[element[1]]] as Matrix, measuredBarHeight = loadingBarHeight(native, state);
  const safeHeight = view.height - Math.trunc((insets.top + insets.bottom) / view.scale);
  bar[5] = Math.min(bar[5], safeHeight - 2 * measuredBarHeight - y);
  return { view, x, y, bar, measuredBarHeight };
}

export function nativeLoading(assets: NativeAssets, progress: number, width: number, height: number, controller = new LoadingProgress(), gpuArtwork = false) {
  if (!Number.isFinite(progress)) throw new Error('Loading progress is not finite');
  const native = assets.loading, state = assets.state(native, LOADING.root);
  if (gpuArtwork) state.hidden.add(LOADING.root + '/@0');
  for (const leaf of ['supercell_id', 'buttons_tencent', 'buttons_yoozoo', 'logo_KR', 'logo_JP', 'logo_CNT', 'logo_CNS', 'icon_prc_age']) state.hidden.add(`${LOADING.root}/${leaf}`);
  state.hidden.add(LOADING.progress + '/spinner');
  const entry = native.describe(LOADING.root, 2).find(entry => entry.path === LOADING.progress);
  if (!entry) throw new Error('Native loading progress graph is missing');
  const count = native.data.clips[entry.id]?.frames.length;
  if (!count || count < 2) throw new Error('Native loading progress frames are unresolved');
  const display = controller.update(progress, count);
  state.frames.set(LOADING.progress, display.frame);
  state.text.set(LOADING.bar + '/text', `${display.percent}%`);
  const layout = nativeLoadingLayout(native, state, width, height);
  state.transforms.set(LOADING.bar, layout.bar);
  const scene = native.render(layout.view.width, layout.view.height,
    [{ name: LOADING.root, x: layout.x, y: layout.y }], state, undefined,
    { width: width / layout.view.scale, height: height / layout.view.scale });
  return `<div class="native-loading-widget" role="progressbar" aria-label="Loading" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${display.percent}">${scene}</div>`;
}
