import { IdlePreloader, type IdleSchedule, type PreloadTask } from '../../platform/data/idle-preloader';
import { CURRENT_COLLECTION_BUILD } from '../collection/current-collection-build';
import type { NativeAssets } from './native-assets';

export function preloadLobby(root: HTMLElement, assets: NativeAssets, available: () => boolean) {
  const schedule: IdleSchedule = run => {
    if ('requestIdleCallback' in window) {
      const id = window.requestIdleCallback(run, { timeout: 1500 });
      return () => window.cancelIdleCallback(id);
    }
    const id = globalThis.setTimeout(run, 100);
    return () => globalThis.clearTimeout(id);
  };
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  const preloader = new IdlePreloader(schedule, () => available() && !document.hidden
    && !connection?.saveData && connection?.effectiveType !== 'slow-2g' && connection?.effectiveType !== '2g');
  const collection = () => assets.ensureBrawlerSelector(CURRENT_COLLECTION_BUILD);
  const navigation = () => Promise.all([assets.ensureNavigation(), assets.ensureProfile()]);
  const tasks: Record<string, PreloadTask> = {
    brawlers: collection,
    'profile-favorite': collection,
    brawler: () => assets.ensureBrawlerDetails(),
    'inspect-brawler': () => assets.ensureBrawlerDetails(),
    shop: () => assets.ensureShop(),
    profile: () => assets.ensureProfile(),
    friends: navigation,
    team: navigation,
    modes: () => assets.ensureModeSelector(),
    settings: () => assets.ensureSettings(),
    leaderboards: () => assets.ensureLeaderboards(),
    club: () => assets.ensureClub(),
    quests: () => assets.ensureQuests(),
  };
  const abort = new AbortController();
  const intent = (event: Event) => {
    if (!(event.target instanceof Element)) return;
    const action = event.target.closest<HTMLElement>('[data-action]')?.dataset.action;
    if (action && Object.hasOwn(tasks, action)) preloader.enqueue(action, tasks[action]);
    preloader.resume();
  };
  root.addEventListener('pointerover', intent, { signal: abort.signal, passive: true });
  root.addEventListener('focusin', intent, { signal: abort.signal });
  document.addEventListener('visibilitychange', () => preloader.resume(), { signal: abort.signal });
  preloader.enqueue('brawlers', collection);
  return () => { abort.abort(); preloader.dispose(); };
}
