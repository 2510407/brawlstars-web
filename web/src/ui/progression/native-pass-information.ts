import { NativeUI, type NativeState } from '../core/native';
import { viewport } from '../shell/native-assets';
import { NativeMotionPlayer } from '../core/native-motion';

const ROOT = 'vault_pass_info_screen_center';
const ROOT_PATH = ROOT;
const SOURCE_SHA256 = 'b18637de41b817123ee3084770021aa9966f0dd007e02cc263dc7eec611487a2';
export const PASS_INFORMATION_GRAPH = { path: '/assets/native/vault_information/ui.json', sha256: '18398feb57fff949ad2b8cb5fab225afcc6d72086e9e5454956673a098237fea' } as const;
export const PASS_INFORMATION_PLAYBACK = { first: 0, last: 199, frames: 200, fps: 60, once: true, sound: 'Vault_Season_Open' } as const;
const OK_BUTTON_PATH = `${ROOT}/ok_button`;
const GOT_IT_ACTION = 'vault-pass-info-got-it';
const TIDS = [
  'TID_INFO_BUTTON_GOTIT',
  'TID_VAULT_INFO_POPUP_INFO1', 'TID_VAULT_INFO_POPUP_INFO2',
  'TID_VAULT_INFO_POPUP_INFO3', 'TID_VAULT_INFO_POPUP_INFO4',
  'TID_VAULT_INFO_POPUP_SUBTITLE', 'TID_VAULT_INFO_POPUP_TITLE',
  'TID_VAULT_PLUS_EXCLUSIVE', 'TID_VAULT_TYPE_BRAWLER',
  'TID_VAULT_TYPE_BUDDY', 'TID_VAULT_TYPE_CURRENCY', 'TID_VAULT_TYPE_SKIN'
] as const;

export function nativePassInformation(native: NativeUI, texts: Record<string, string>, root: HTMLElement, onClose: () => void, sound: (name: string) => void = () => {}) {
  if (native.data.source.sourceSha256 !== SOURCE_SHA256) throw new Error('Vault Pass information belongs to a different APK build');
  const rootId = native.data.exports[ROOT];
  if (rootId === undefined) throw new Error(`Native Vault Pass export is missing: ${ROOT}`);
  const clip = native.data.clips[rootId];
  if (!clip || clip.frames.length !== PASS_INFORMATION_PLAYBACK.frames || clip.fps !== PASS_INFORMATION_PLAYBACK.fps) throw new Error('Vault Pass root timeline is unresolved');

  const entries = native.describe(ROOT, 16);
  const pathsByLeaf = new Map<string, string[]>();
  for (const entry of entries) {
    const leaf = entry.path.split('/').at(-1)!;
    pathsByLeaf.set(leaf, [...(pathsByLeaf.get(leaf) ?? []), entry.path]);
  }
  const textPaths = new Map<string, string>();
  for (const tid of TIDS) {
    const paths = pathsByLeaf.get(tid);
    if (!paths?.length) throw new Error(`Vault Pass localization field is missing: ${tid}`);
    if (typeof texts[tid] !== 'string' || !texts[tid].trim()) throw new Error(`Vault Pass localization is missing: ${tid}`);
    for (const path of paths) textPaths.set(path, texts[tid].replace(/\\+n/g, '\n'));
  }
  if (!pathsByLeaf.has('ok_button')) throw new Error(`Native Vault Pass button is missing: ${OK_BUTTON_PATH}`);
  const buttonPaths = pathsByLeaf.get('ok_button')!;
  if (!buttonPaths.includes(OK_BUTTON_PATH)) throw new Error(`Native Vault Pass button path is unresolved: ${OK_BUTTON_PATH}`);
  if (!entries.some(entry => entry.path === `${OK_BUTTON_PATH}/TID_INFO_BUTTON_GOTIT`)) {
    throw new Error('Native Vault Pass Got It binding is unresolved');
  }

  const state: NativeState = {
    loops: new Map([[ROOT_PATH, PASS_INFORMATION_PLAYBACK]]),
    text: textPaths,
    actions: new Map([[OK_BUTTON_PATH, GOT_IT_ACTION]])
  };
  root.setAttribute('aria-label', texts.TID_VAULT_INFO_POPUP_TITLE);
  if (!root.style.position) root.style.position = 'relative';
  if (!root.style.overflow) root.style.overflow = 'hidden';

  let disposed = false;
  let closed = false;
  let motion: NativeMotionPlayer | null = null;

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    motion?.dispose(); motion = null;
    root.removeEventListener('click', onClick);
    root.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('resize', onResize);
  };
  const finish = () => {
    if (disposed || closed) return;
    closed = true;
    dispose();
    onClose();
  };
  const onClick = (event: MouseEvent) => {
    const target = event.target;
    if (target instanceof Element && target.closest('[data-action]')?.getAttribute('data-action') === GOT_IT_ACTION) { event.stopPropagation(); finish(); }
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(); return; }
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const target = event.target;
    if (target instanceof Element && target.closest('[data-action]')?.getAttribute('data-action') === GOT_IT_ACTION) {
      event.preventDefault(); event.stopPropagation(); finish();
    }
  };
  const draw = () => {
    if (disposed || closed) return;
    const view = viewport();
    const layers = [{ name: ROOT, x: view.width / 2, y: view.height / 2 }];
    const focusedPath = root.contains(document.activeElement)
      ? (document.activeElement as Element).closest<SVGElement>('[data-action]')?.dataset.nativePath
      : undefined;
    root.innerHTML = native.renderViewport(view.width, view.height, layers, state, 'vault-pass-info-');
    if (focusedPath) {
      const replacement = [...root.querySelectorAll<SVGElement>('[data-native-path]')].find(element => element.dataset.nativePath === focusedPath);
      replacement?.focus({ preventScroll: true });
    }
  };
  const onResize = () => draw();

  root.addEventListener('click', onClick);
  root.addEventListener('keydown', onKeyDown);
  window.addEventListener('resize', onResize);
  try {
    draw();
    motion = new NativeMotionPlayer(root, true);
    sound(PASS_INFORMATION_PLAYBACK.sound);
  } catch (error) { dispose(); throw error; }

  return {
    render: draw,
    resize: onResize,
    dispose
  };
}
