import { NativeUI, type NativeData } from '../core/native';
import { loadVerifiedJson } from '../../platform/data/verified-json';

export const LOBBY_BACKGROUNDS = {
  Default: { package: 'background_basic', root: 'bgr', sourceSha256: 'a83d9aac24d922e3b05c8aae03f612277fd30b4ea10729ea0f030d893db90f92', graphSha256: 'ae3aac4cd440a5a4a260bbde14da2f2c02f54d56913fb6c4f644d0d16983b8f5' },
  Thunderfrogs: { package: 'background_thunderfrogs', root: 'bgr_thunderfrogs', sourceSha256: 'cb48a952c50ef79292c29889c71ca2b34a97e1fe8110d7300aaabcb98851fc8c', graphSha256: '963342316447601029726fb01d24a7c96b58882be7d016d88a0d26e4e4c68edf' },
} as const;
export type LobbyTheme = keyof typeof LOBBY_BACKGROUNDS;

export const LOCAL_LOBBY_THEME: LobbyTheme = 'Thunderfrogs';

const THUNDERFROGS_MUSIC = {
  path: '/assets/native/background_thunderfrogs/frog_stars_menu_music_01.ogg',
  sha256: 'e091ca20b1d81cb4dee1f245d0c0af6046a62f3ca6ac9055248c7607900510f6',
  volume: 0.6, loop: true,
} as const;
export function lobbyThemeMusic(theme: LobbyTheme) { return theme === 'Thunderfrogs' ? THUNDERFROGS_MUSIC : null; }

export async function loadLobbyBackground(theme: LobbyTheme) {
  try {
    const source = LOBBY_BACKGROUNDS[theme];
    const data = await loadVerifiedJson<NativeData>({ path: `/assets/native/${source.package}/ui.json`, sha256: source.graphSha256 });
    validateLobbyBackground(data, theme);
    return new NativeUI(data);
  } catch (cause) {
    throw new Error('The lobby artwork could not be loaded. Try again.', { cause });
  }
}

export function validateLobbyBackground(data: NativeData, theme: LobbyTheme) {
  const source = LOBBY_BACKGROUNDS[theme];
  if (!source || data.source.sourceSha256 !== source.sourceSha256 || data.source.unresolved.length
    || data.exports[source.root] === undefined || !data.clips[data.exports[source.root]])
    throw new Error(`Lobby background source changed: ${theme}`);
}

export function lobbyBackgroundLoops(background: NativeUI, theme: LobbyTheme) {
  const hidden = [...lobbyBackgroundHidden(background, theme)];
  return new Map(background.describe(LOBBY_BACKGROUNDS[theme].root, Number.MAX_SAFE_INTEGER)
    .filter(entry => !hidden.some(path => entry.path === path || entry.path.startsWith(path + '/')))
    .filter(entry => background.data.clips[entry.id]?.frames.length > 1)
    .map(entry => [entry.path, {}]));
}

export function lobbyBackgroundHidden(background: NativeUI, theme: LobbyTheme) {
  const hidden = new Set<string>();
  const root = LOBBY_BACKGROUNDS[theme].root;
  const walk = (id: number, path: string, stack: Set<number>) => {
    if (stack.has(id)) throw new Error(`Native background cycle: ${path}`);
    const clip = background.data.clips[id];
    if (!clip) return;
    const next = new Set(stack).add(id);
    clip.children.forEach((child, index) => {
      const childPath = `${path}/${clip.names[index] || `@${index}`}`;
      if ((clip.blending[index] & 0x40) !== 0) hidden.add(childPath);
      else walk(child, childPath, next);
    });
  };
  walk(background.data.exports[root], root, new Set());
  return hidden;
}
