import { NativeUI, type NativeData } from '../core/native';
import { loadVerifiedJson } from '../../platform/data/verified-json';
import type { ShopTab } from './native-shop';

export const SHOP_THEME_BACKGROUND_EVIDENCE = {
  apkSha256: '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88',
  screenshotSha256: '033e6247905ee97a5abe3cb3953b1021f08ea980c7eec339126f28badaee9ffa',
  identityReceiptSha256: 'e9c8db6b7b1eaed95d60d5d0344ed5ae5632b7cfa1260f84947c61ca005d3ee4',
  packageGraphSha256: 'c3bffc78d35fe4255f4a4a0583fabebbff9d3a9d9f14668373ec0b81ffaa39fd',
  packageSourceSha256: '591c7362e4072d46ee571f74ea1434e3797675a738cfca65f25b99a87b60a2f7',
  tab: 'Season',
  tabId: 2,
  exportName: 'theme_popup_bg',
  exportId: 212,
} as const;

export async function loadShopThemeBackground() {
  const graph = await loadVerifiedJson<NativeData>({
    path: '/assets/native/shop_theme_miami/60ee9caaf1cda41f9786feaace491be858864f00a20f7f98f4528ec93bbd18df/ui.json',
    sha256: SHOP_THEME_BACKGROUND_EVIDENCE.packageGraphSha256,
  });
  if (graph.source.sourceSha256 !== SHOP_THEME_BACKGROUND_EVIDENCE.packageSourceSha256
    || graph.source.unresolved.length || graph.exports[SHOP_THEME_BACKGROUND_EVIDENCE.exportName] !== SHOP_THEME_BACKGROUND_EVIDENCE.exportId) {
    throw new Error('Shop theme belongs to a different source build');
  }
  return new NativeUI(graph);
}

export function shopBackgroundPlacement(scene: NativeUI, width: number, height: number) {
  const root = scene.data.exports.shop_screen_center;
  const clip = scene.data.clips[root];
  const index = clip?.names.indexOf('bg_ph') ?? -1;
  const element = clip?.frames[0].find(([child]) => child === index);
  const matrix = element && scene.data.matrices[element[1]];
  if (scene.data.source.sourceSha256 !== '32cfc8ddf13b032c259267edaf6bfa81c18d7efd0f7b8cadf1005a4ae05d4b41'
    || !matrix || matrix.slice(0, 4).some((value, i) => value !== [1, 0, 0, 1][i])) {
    throw new Error('Shop background source placement changed');
  }
  return { x: width / 2 + matrix[4], y: height / 2 + matrix[5], scale: 1 };
}

export function shopBackgroundForTab(selected: ShopTab, base: NativeUI, oddities: NativeUI, season?: NativeUI) {
  if (selected === 'OdditiesShop') return { native: oddities, exportName: 'bgr_shop_oddities' } as const;
  if (selected === SHOP_THEME_BACKGROUND_EVIDENCE.tab) {
    if (!season) throw new Error('Shop theme has not been prepared');
    const graph = season.data;
    if (!(graph.source.sourceSha256 === SHOP_THEME_BACKGROUND_EVIDENCE.packageSourceSha256
    && graph.source.unresolved.length === 0
    && graph.exports[SHOP_THEME_BACKGROUND_EVIDENCE.exportName] === SHOP_THEME_BACKGROUND_EVIDENCE.exportId)) {
      throw new Error('Shop theme belongs to a different source build');
    }
    return { native: season, exportName: SHOP_THEME_BACKGROUND_EVIDENCE.exportName } as const;
  }
  return { native: base, exportName: 'bg_anim_skulls' } as const;
}

export function renderShopBackground(selected: ShopTab, base: NativeUI, oddities: NativeUI, width: number, height: number, scene: NativeUI, season?: NativeUI) {
  const source = shopBackgroundForTab(selected, base, oddities, season);
  if (selected === 'Season') return source.native.renderViewport(width, height,
    [{ name: source.exportName, ...shopBackgroundPlacement(scene, width, height) }]);
  return source.native.artwork(source.exportName, width, height);
}
