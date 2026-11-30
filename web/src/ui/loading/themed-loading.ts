import { NativeUI, type NativeData } from '../core/native';
import { loadVerifiedJson } from '../../platform/data/verified-json';

export const THEMED_LOADING = {
  Default: {
    graph: { path: '/assets/native/loading/ui.json', sha256: '4f9d10f9390fcca51f0c475be332fb2b3d7127e89d6603e7a2f3c5aeb6662bdb' },
    source: 'assets/sc/loading.sc',
    sourceSha256: 'a840fc6cc6b49daa27e9ee6b5f096ae079b3e752cdc12ac581f99b4eea212130',
    root: 'loading_screen', rootId: 80, barId: 53, progressId: 52, percentTextId: 27, progressFrames: 100, barFrames: 101, jingle: null,
  },
  Thunderfrogs: {
    graph: { path: '/assets/native/loading_frogs/ui.json', sha256: '583757a44f66b3ae45df36c2cf225c202f648ec2a4d61d413818071adbc452a8' },
    source: 'assets/sc/loading_frogs.sc',
    sourceSha256: '78b7cff8c346a06c21976548303f17bf740f4be670ecb722d84f06d839cde64a',
    root: 'loading_screen', rootId: 80, barId: 53, progressId: 52, percentTextId: 27, progressFrames: 100, barFrames: 101,
    jingle: {
      path: '/assets/native/loading_frogs/frog_stars_loading_jingle_01.ogg',
      sha256: 'b24094032493b1a4d1b2c26af4df9a164ea85d71e0103c316b05ceeeb7cd396f',
      loop: false,
      autoPlay: false,
    },
  },
} as const;

export type LoadingTheme = keyof typeof THEMED_LOADING;
export interface ThemedLoadingAssets { theme: LoadingTheme; native: NativeUI; jingle: typeof THEMED_LOADING[LoadingTheme]['jingle'] }

export function validateThemedLoading(data: NativeData, theme: LoadingTheme) {
  const source = THEMED_LOADING[theme];
  const scenePath = (data.source as NativeData['source'] & { source?: string }).source;
  if (!source || scenePath !== source.source || data.source.sourceSha256 !== source.sourceSha256 || data.source.unresolved.length !== 0
    || data.source.version !== 5 || data.exports[source.root] !== source.rootId)
    throw new Error(`Loading scene source changed or is incomplete: ${theme}`);
  const native = new NativeUI(data);
  const entries = native.describe(source.root, Number.MAX_SAFE_INTEGER);
  for (const path of [`${source.root}/loading_bar`, `${source.root}/loading_bar/text`, `${source.root}/loading_bar/progress_bar`]) {
    const entry = entries.find(candidate => candidate.path === path);
    if (!entry) throw new Error(`Loading scene path is unresolved: ${theme}/${path}`);
    if (path.endsWith('/text') && !data.texts[entry.id]) throw new Error(`Loading percentage text field is unresolved: ${theme}/${path}`);
    if (path.endsWith('/progress_bar')) {
      const frames = data.clips[entry.id]?.frames.length ?? 0;
      if (entry.id !== source.progressId || frames !== source.progressFrames) throw new Error(`Loading progress frames are unresolved: ${theme}/${path}`);
    }
    if (path.endsWith('/loading_bar') && (entry.id !== source.barId || data.clips[entry.id]?.frames.length !== source.barFrames)) {
      throw new Error(`Loading bar frames are unresolved: ${theme}/${path}`);
    }
  }
  const percent = entries.find(entry => entry.path === `${source.root}/loading_bar/text`);
  const field = percent && data.texts[percent.id];
  if (!percent || percent.id !== source.percentTextId || !field || field.text !== ''
    || ![field.left, field.top, field.right, field.bottom, field.font_size].every(Number.isFinite)
    || field.right <= field.left || field.bottom <= field.top || field.font_size <= 0)
    throw new Error(`Loading percentage text binding changed: ${theme}`);
  return native;
}

export async function loadThemedLoading(theme: LoadingTheme): Promise<ThemedLoadingAssets> {
  if (!Object.hasOwn(THEMED_LOADING, theme)) throw new Error(`Unknown local loading theme: ${theme}`);
  const source = THEMED_LOADING[theme];
  try {
    const data = await loadVerifiedJson<NativeData>(source.graph);
    const native = validateThemedLoading(data, theme);
    return { theme, native, jingle: source.jingle };
  } catch (cause) {
    throw new Error('The loading artwork could not be loaded. Try again.', { cause });
  }
}

export async function prepareThemedLoadingArtwork(native: NativeUI) {
  const images: HTMLImageElement[] = [];
  const results = await Promise.allSettled(Object.values(native.data.textures).map(async texture => {
    const image = new Image(); images.push(image);
    image.src = texture.straightAlpha?.path ?? texture.path;
    await image.decode();
    if (image.naturalWidth !== texture.width || image.naturalHeight !== texture.height) throw new Error('Loading texture dimensions changed');
  }));
  const failure = results.find(result => result.status === 'rejected');
  if (failure?.status === 'rejected') {
    for (const image of images) image.removeAttribute('src');
    throw new Error('The loading artwork could not be loaded. Try again.', { cause: failure.reason });
  }
  return images;
}
