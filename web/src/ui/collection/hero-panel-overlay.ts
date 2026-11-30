import type { NativeData } from '../core/native';
import { HERO_RIGHT_HUD_BUILD } from './hero-right-hud-build';
import { loadHeroPanel } from './hero-panel';
import { LobbyBackgroundCanvas } from '../lobby/lobby-background-canvas';

export class HeroPanelOverlay {
  private panels: SVGElement[] = [];
  private constructor(private readonly host: HTMLElement, private readonly artwork: LobbyBackgroundCanvas) {}

  static async create(data: NativeData) {
    const panel = await loadHeroPanel(data);
    const host = document.createElement('div');
    host.id = 'native-hero-panel'; host.hidden = true;
    host.style.cssText = 'position:fixed;inset:0;z-index:2;pointer-events:none;overflow:hidden;mix-blend-mode:multiply';
    document.body.append(host);
    try {
      const artwork = await LobbyBackgroundCanvas.create(host, panel, HERO_RIGHT_HUD_BUILD.root,
        () => { host.hidden = true; }, 'hero-right', { clearColor: [1, 1, 1, 1] });
      return new HeroPanelOverlay(host, artwork);
    } catch (error) {
      host.remove();
      console.warn('Hero panel composition is unavailable; retaining the SVG panel.', error);
      return null;
    }
  }

  private fallback(show: boolean) {
    for (const node of this.panels) {
      const display = show ? '' : 'none';
      if (node.style.display !== display) node.style.display = display;
    }
  }

  update(now: number, visible: boolean) {
    this.artwork.update(now, true, !visible, true);
    if (visible && (this.panels.length !== 2 || this.panels.some(node => !node.isConnected))) {
      this.fallback(true);
      const root = HERO_RIGHT_HUD_BUILD.root;
      this.panels = [...document.querySelectorAll<SVGElement>(`[data-native-path="${root}/@0"],[data-native-path="${root}/@1"]`)];
    }
    const ready = visible && this.artwork.ready && this.panels.length === 2;
    if (this.host.hidden === ready) this.host.hidden = !ready;
    this.fallback(!ready);
  }

  dispose() {
    this.fallback(true); this.artwork.dispose(); this.host.remove();
  }
}
