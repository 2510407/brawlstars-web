import type { NativeData } from '../core/native';
import { loadVerifiedJson } from '../../platform/data/verified-json';

export const SHOP_TAB_BUTTON_PACKAGES = {
  bazaar_tab_button_season: { package: "shop_tab_buttons/miami/9698e67b5fb054c6444c818a3a934b855d75981c5888b78c5802b6c2bcd43daa", runtimePackage: "shop_tab_button_sprites/miami/b74dd477c63fdbf50bfd68e974c16c00b848a5e85395c23492fb5b92943488ca", runtimeGraphSha256: "5f9ddd6eec4e54f91a249b5ecb0745a82f5d1237c024fc11548bf0e8ad6c4c9d", root: "button_navi_shop",
    priority: 2,
    sourceScSha256: "05bb9ef3e67668c131de9b58c3e90895faedcc010aaabbbd217c38b81ae1a8ca", graphSha256: "b12645cdec518f831a601ea53c5fc05a88535a487280046f40ab2587ee2d74a1",
    frames: { unselected: 'idle', selected: 'ready' }, frameLabels: ['idle', 'ready'] as const },
  bazaar_tab_button_time_limited_2: { package: "shop_tab_buttons/blackfriday/bbbc6158c6fb9491ecc9a1c3b1ec4f976bfafbd1fa2467834ef7c435de12809d", runtimePackage: "shop_tab_button_sprites/blackfriday/de4d5d3b68bfb0958f5769bb914b02138ea9ad08a43e8dc88e56efb293ce820c", runtimeGraphSha256: "1d79efd6c3c6995be499edf49eadf51560ebbe8447566524b1faa854f9c0f706", root: "button_navi_shop",
    priority: 2,
    sourceScSha256: "cbe7cb186891d5a1ee33fafe2c4fab04370361212ea48fbd35c3f9906005c2b7", graphSha256: "b868f0bfabe2e22873c33fa51ee53f1eb120b4b237e6778bbce4b02cef54ff5e",
    frames: { unselected: 'idle', selected: 'ready' }, frameLabels: ['idle', 'ready'] as const },
  bazaar_tab_button_time_limited_1: { package: "shop_tab_buttons/cybermonday/b278c6914670f60a64480ec8b64a540682822e7850c04f8505c8cee0eeda6a8a", runtimePackage: "shop_tab_button_sprites/cybermonday/0571eaae9f57c5bcf4991c3924e8cc2ce690acbdbba3b3f2522e1a98b82d360c", runtimeGraphSha256: "3e6fb4ca936b101f757767db80b15b3f013d0b9164ddc0bb2b4f42bfdc76c5ab", root: "button_navi_shop",
    priority: 2,
    sourceScSha256: "81352bd3179b8755ca5e8d19764d0220729bc13eb712415ec76531833d1878a8", graphSha256: "9cf75487026c69f0553924fc281457ffb5489177fac3302705dc741c9aec3645",
    frames: { unselected: 'idle', selected: 'ready' }, frameLabels: ['idle', 'ready'] as const },
  bazaar_tab_button_time_limited_3: { package: "shop_tab_buttons/frogs/8545360c89389e38e1b46ccc49c888c0bd3c77e02fce5d4a1c65c91b6029764a", runtimePackage: "shop_tab_button_sprites/frogs/60ebfa1cd421290202723149ff496e631f6e827f04872da47a940ece4ff29b59", runtimeGraphSha256: "de97c9e296861dafc7c74efa1acf59bca3c9ee918d8c40427345d05b5a7fde87", root: "button_navi_shop",
    priority: 3,
    sourceScSha256: "4a4e2ef43823b7a2f950e28061ade34e125a0f66f7c2532dad15306f1aee2808", graphSha256: "e8282f5d01264fd0634e3d54fb3d9757d0f720aba2ec9473cef14b1a815b24ad",
    frames: { unselected: 'idle', selected: 'ready' }, frameLabels: ['idle', 'ready'] as const },
} as const;
export type ShopTabButtonConfigId = keyof typeof SHOP_TAB_BUTTON_PACKAGES;

export async function loadShopTabButtonData(configId: ShopTabButtonConfigId): Promise<NativeData> {
  const source = SHOP_TAB_BUTTON_PACKAGES[configId];
  const data = await loadVerifiedJson<NativeData>({ path: `/assets/native/${source.runtimePackage}/ui.json`, sha256: source.runtimeGraphSha256 });
  const rootId = data.exports[source.root], root = rootId === undefined ? undefined : data.clips[rootId];
  if (data.source.sourceSha256 !== source.sourceScSha256 || data.source.version !== 5 || data.source.unresolved.length
    || rootId === undefined || !root || root.labels.idle !== 0 || root.labels.ready !== 1
    || Object.keys(data.exports).length !== 1 || Object.keys(data.exports)[0] !== source.root
    || !data.sprites || Object.keys(data.sprites).length !== Object.keys(data.shapes).length
    || Object.keys(data.shapes).some(id => !Object.hasOwn(data.sprites!, id)))
    throw new Error(`Shop tab button package identity changed: ${configId}`);
  const spritePrefix = `/assets/native/${source.runtimePackage}/`;
  for (const [shapeId, sprite] of Object.entries(data.sprites)) {
    if (!sprite.path?.startsWith(spritePrefix) || sprite.path.includes('..')
      || sprite.path !== `${spritePrefix}shapes/${shapeId}.webp`
      || !('rasterScale' in sprite) || sprite.rasterScale !== 2 || !Number.isInteger(sprite.width) || sprite.width <= 0
      || !Number.isInteger(sprite.height) || sprite.height <= 0) {
      throw new Error(`Shop tab button sprite identity changed: ${configId}/${shapeId}`);
    }
  }
  return data;
}
