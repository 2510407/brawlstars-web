import { NativeUI, type NativeData, type NativeState } from '../core/native';
import { nativeViewport } from '../core/native-viewport';
import { loadVerifiedJson } from '../../platform/data/verified-json';
import { prepareRecruitRoadArtwork } from '../progression/recruit-road-data';
import { TRAINING_FOOTER_BUILD } from './training-footer-build';

const ROOT = 'ingame_bottom_right';
export interface TrainingFooterCallbacks {
  onEditControls?(): void;
  onExit(): void;
}

// Source child positions and footer placement: libg 0x8DBD0C.
export class TrainingFooterLibrary {
  private constructor(readonly native: NativeUI) {}

  static async load() {
    const graph = await loadVerifiedJson<NativeData>(TRAINING_FOOTER_BUILD);
    if (graph.source.sourceSha256 !== TRAINING_FOOTER_BUILD.sourceSha256
      || graph.source.unresolved.length || graph.exports[ROOT] !== TRAINING_FOOTER_BUILD.roots[ROOT])
      throw new Error('Training footer source identity changed');
    const native = new NativeUI(graph);
    await prepareRecruitRoadArtwork(native);
    return new TrainingFooterLibrary(native);
  }
}

export class NativeTrainingControlsView {
  private readonly abort = new AbortController();
  private lastKey = '';

  constructor(readonly host: HTMLElement, readonly library: TrainingFooterLibrary, readonly callbacks: TrainingFooterCallbacks) {
    this.host.classList.add('native-hud-layer');
    this.host.addEventListener('click', event => {
      const action = (event.target as Element).closest<SVGElement>('[data-action^="training-footer:"]')?.dataset.action;
      if (action === 'training-footer:edit-controls') callbacks.onEditControls?.();
      else if (action === 'training-footer:exit') callbacks.onExit();
    }, { signal: this.abort.signal });
    this.host.addEventListener('keydown', event => {
      if ((event.key !== 'Enter' && event.key !== ' ') || !(event.target instanceof Element)) return;
      const action = event.target.closest<SVGElement>('[data-action^="training-footer:"]')?.dataset.action;
      if (action !== 'training-footer:edit-controls' && action !== 'training-footer:exit') return;
      event.preventDefault(); event.stopPropagation();
      if (action === 'training-footer:edit-controls') callbacks.onEditControls?.(); else callbacks.onExit();
    }, { signal: this.abort.signal });
  }

  update(texts: Record<string, string>) {
    const editLabel = texts.TID_EDIT_CONTROLS, exitLabel = texts.TID_QUIT;
    if (!editLabel || !exitLabel) throw new Error('Training footer localization is unresolved');
    const { width, height } = nativeViewport(Math.max(1, innerWidth), Math.max(1, innerHeight));
    const native = this.library.native, graph = native.data, root = graph.clips[graph.exports[ROOT]];
    const elements = root.frames[0];
    const editSlot = root.names.indexOf('edit_controls'), quitSlot = root.names.indexOf('quit');
    const editPlacement = elements.find(([slot]) => slot === editSlot), quitPlacement = elements.find(([slot]) => slot === quitSlot);
    if (!editPlacement || !quitPlacement) throw new Error('Training footer authored positions are unresolved');
    const editMatrix = graph.matrices[editPlacement[1]], quitMatrix = graph.matrices[quitPlacement[1]];
    const editBounds = native.sourceBounds(root.children[editSlot]), quitBounds = native.sourceBounds(root.children[quitSlot]);
    const transformedWidth = (matrix: typeof editMatrix, bounds: typeof editBounds) => {
      const xs = [bounds[0], bounds[2]], ys = [bounds[1], bounds[3]];
      const mapped = xs.flatMap(x => ys.map(y => matrix[0] * x + matrix[2] * y + matrix[4]));
      return Math.max(...mapped) - Math.min(...mapped);
    };
    const editWidth = transformedWidth(editMatrix, editBounds), quitWidth = transformedWidth(quitMatrix, quitBounds);
    const pairOffset = quitMatrix[4] - editMatrix[4] + (quitWidth + editWidth) / 2;
    const quitX = this.callbacks.onEditControls ? Math.floor((width + pairOffset - quitWidth) / 2) : Math.floor(width / 2);
    const editX = Math.floor((width - pairOffset + editWidth) / 2);
    const y = Math.floor(height - 16);
    const key = [width, height, editLabel, exitLabel, editX, quitX].join(':');
    if (key === this.lastKey) return;

    const place = (matrix: typeof editMatrix, x: number) => [matrix[0], matrix[1], matrix[2], matrix[3], x, y + matrix[5]] as typeof editMatrix;
    const editPath = `${ROOT}/edit_controls`, quitPath = `${ROOT}/quit`;
    const state: NativeState = {
      hidden: new Set([`${ROOT}/spectating_button`, ...(!this.callbacks.onEditControls ? [editPath] : [])]),
      text: new Map([[`${editPath}/TID_EDIT_CONTROLS`, editLabel], [`${quitPath}/TID_QUIT`, exitLabel]]),
      actions: new Map([[editPath, 'training-footer:edit-controls'], [quitPath, 'training-footer:exit']]),
      transforms: new Map([[editPath, place(editMatrix, editX)], [quitPath, place(quitMatrix, quitX)]]),
    };
    this.host.innerHTML = native.renderViewport(width, height, [{ name: ROOT, x: 0, y: 0 }], state, 'training-footer-');
    for (const [path, label] of [[editPath, editLabel], [quitPath, exitLabel]] as const) {
      this.host.querySelector<SVGElement>(`[data-native-path="${path}"]`)?.setAttribute('aria-label', label);
    }
    this.lastKey = key;
  }

  dispose() { this.abort.abort(); this.host.replaceChildren(); this.lastKey = ''; }
}
