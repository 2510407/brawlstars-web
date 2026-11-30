import { NativeUI, type NativeData, type NativeState } from '../core/native';
import type { Row } from '../../game/core/types';

export interface ConfigPath { path?: string; binding?: string; parent_binding?: string; find?: string }
interface ConfigAnimation extends ConfigPath { start?: string; end?: string; end_frame?: number; next_animation?: string }
export interface ShopConfig {
  id: string; sc_file_source?: string; sc_file?: string; other_toml_config?: string; export_name?: string;
  container_left?: string; container_right?: string; copy_configs?: string[];
  hide?: string[]; hide_binding?: string[];
  bindings?: Record<string, ConfigPath>;
  buttons?: Record<string, ConfigPath>;
  set_text?: (ConfigPath & { tid: string })[];
  move?: (ConfigPath & { offset: [number, number] })[];
  replace?: (ConfigPath & { sc_file_source: string; sc_file: string; export_name?: string })[];
  animations?: Record<string, ConfigAnimation>;
  animation?: Record<string, ConfigAnimation | string>;
  custom?: { float?: Record<string, number>; int?: Record<string, number>; vector2?: Record<string, [number, number]>; string?: Record<string, string> };
}
export interface CoinPackRow { gems: number; coins: number }
export interface CoinPackObservation {
  kind: 'verified-global-runtime-snapshot';
  observedUtc: string;
  observationPath: string;
  observationSha256: string;
  apkSha256: string;
  librarySha256: string;
  source: {
    rootRva: string; pointerOffsets: number[]; discriminatorOffset: number; discriminator: number;
    gemPricesOffset: number; countOffset: number; coinQuantitiesOffset: number; functions: string[];
  };
  scope: string;
  imageFramePolicy: string;
}
export interface ShopData {
  build: { sha: string; version: string };
  sceneHashes: { shop: string; icons: string; oddities: string };
  configs: Record<string, ShopConfig>;
  tabs: Row[]; gemPacks: Row[]; coinPacks?: CoinPackRow[]; coinPackObservation?: CoinPackObservation; offlineOddities: Record<string, string>;
  unresolved: { coinPacks: string; activeOffers: string; localizedBilling: string; missingSceneReferences: string[] };
}

export const SHOP_PASS_BANNER_BUILD = {
  source: 'b18637de41b817123ee3084770021aa9966f0dd007e02cc263dc7eec611487a2',
  graph: { path: '/assets/native/vault_pass_screen/ui.json', sha256: 'f88fbad292c38f4767e89cae9b1ff3a72337b4685fd444fafcf409fc53cf8cd6' },
  root: 'panel_vault_pass', rootId: 3261,
} as const;

export function validateShopPassBanner(data: NativeData) {
  if (data.source.sourceSha256 !== SHOP_PASS_BANNER_BUILD.source || data.source.unresolved.length
    || data.exports[SHOP_PASS_BANNER_BUILD.root] !== SHOP_PASS_BANNER_BUILD.rootId || !data.clips[SHOP_PASS_BANNER_BUILD.rootId]) {
    throw new Error('Brawl Pass shop banner belongs to a different source build');
  }
  const native = new NativeUI(data), children = new Set(native.describe(SHOP_PASS_BANNER_BUILD.root, 3).map(entry => entry.path));
  for (const path of [
    'panel_vault_pass/bp_illustration', 'panel_vault_pass/bp_vault_anim', 'panel_vault_pass/panel_offer',
    'panel_vault_pass/panel_offer/TID_PURCHASE_BRAWL_PASS_BUTTON_REDEEM', 'panel_vault_pass/bounds',
  ]) if (!children.has(path)) throw new Error(`Brawl Pass shop banner binding is missing: ${path}`);
  if (data.clips[data.clips[SHOP_PASS_BANNER_BUILD.rootId].children[data.clips[SHOP_PASS_BANNER_BUILD.rootId].names.indexOf('bp_illustration')]].labels['56'] !== 10) {
    throw new Error('Brawl Pass shop banner season frame changed');
  }
  return native;
}

export class ShopBindings {
  constructor(readonly data: ShopData, readonly native: NativeUI, readonly texts: Record<string, string>) {}

  validateCatalog() {
    const root = this.native.data.clips[this.native.data.exports.shop_item_resourses_gems], id = root?.children[root.names.indexOf('image')];
    const image = this.native.data.clips[id];
    if (!image || !Array.isArray(this.data.gemPacks) || !this.data.gemPacks.length) throw new Error('Shop gem catalog is incomplete');
    const coinRoot = this.native.data.clips[this.native.data.exports.shop_item_resourses_coins], coinImageId = coinRoot?.children[coinRoot.names.indexOf('image')];
    const coinImage = this.native.data.clips[coinImageId];
    if (!coinRoot || !coinImage || !this.native.data.exports.panel_resourses_coins) throw new Error('Shop coin source exports are incomplete');
    const names = new Set<string>();
    for (const row of this.data.gemPacks) {
      if (!row.Name || names.has(row.Name)) throw new Error('Shop SKU is missing or duplicated'); names.add(row.Name);
      for (const key of ['USD', 'Diamonds', 'FrameNumber', 'Order']) if (!/^\d+$/.test(row[key]) || !Number.isSafeInteger(Number(row[key]))) throw new Error(`Shop catalog value is invalid: ${row.Name}/${key}`);
      if (Number(row.USD) <= 0 || Number(row.Diamonds) <= 0 || Number(row.FrameNumber) >= image.frames.length) throw new Error(`Shop catalog bounds are invalid: ${row.Name}`);
      this.text(row.TID);
      for (const key of ['LabelTID', 'TagLabelTID']) if (row[key]) this.text(row[key]);
    }
    if (this.data.coinPacks !== undefined) {
      const rows = this.data.coinPacks, observation = this.data.coinPackObservation;
      if (!Array.isArray(rows) || rows.length === 0 || rows.length > 16) throw new Error('Shop coin catalog count is invalid');
      if (rows.length !== coinImage.frames.length) throw new Error('Shop coin image tiers do not match the observed row count');
      if (!observation || observation.kind !== 'verified-global-runtime-snapshot' || !/^\d{4}-\d{2}-\d{2}T/.test(observation.observedUtc)
        || !/^[a-f0-9]{64}$/.test(observation.observationSha256) || !/^[a-f0-9]{64}$/.test(observation.apkSha256)
        || !/^[a-f0-9]{64}$/.test(observation.librarySha256) || !observation.observationPath.startsWith('research/native/android-target-observation/'))
        throw new Error('Shop coin runtime provenance is incomplete');
      if (observation.source.rootRva !== '0x151D400' || observation.source.discriminatorOffset !== 80 || observation.source.discriminator !== 4
        || observation.source.gemPricesOffset !== 80 || observation.source.countOffset !== 92 || observation.source.coinQuantitiesOffset !== 96
        || JSON.stringify(observation.source.pointerOffsets) !== JSON.stringify([72, 72, 24, 32])) throw new Error('Shop coin runtime source path changed');
      for (const [index, row] of rows.entries()) {
        if (!Number.isSafeInteger(row.gems) || !Number.isSafeInteger(row.coins) || row.gems <= 0 || row.coins <= 0) throw new Error(`Shop coin catalog row is invalid: ${index}`);
      }
    }
    for (const id of ['bazaar', 'bazaar_screen_header', 'bazaar_panel_resource_grid_gems', 'bazaar_panel_resource_grid_gem_item', 'bazaar_panel_resource_grid_coins', 'bazaar_panel_resource_grid_coin_item', 'bazaar_panel_support_content_creator']) this.resolve(id);
  }

  resolve(id: string, stack = new Set<string>()): ShopConfig {
    if (stack.has(id)) throw new Error(`Cyclic Bazaar config: ${id}`);
    const row = this.data.configs[id];
    if (!row) throw new Error(`Bazaar config is missing: ${id}`);
    const next = new Set(stack).add(id), bases: ShopConfig[] = [];
    if (row.sc_file_source === 'OtherTomlConfig') bases.push(this.resolve(row.other_toml_config ?? row.sc_file!, next));
    for (const source of row.copy_configs ?? []) bases.push(this.resolve(source, next));
    let merged: ShopConfig = { id };
    for (const part of [...bases, row]) {
      const old = merged; merged = { ...old, ...part };
      for (const key of ['hide', 'hide_binding', 'set_text', 'move', 'replace'] as const) merged[key] = [...old[key] ?? [], ...part[key] ?? []] as never;
      for (const key of ['bindings', 'buttons', 'animations', 'animation'] as const) merged[key] = { ...old[key], ...part[key] } as never;
      merged.custom = {};
      for (const type of ['float', 'int', 'vector2', 'string'] as const) merged.custom[type] = { ...old.custom?.[type], ...part.custom?.[type] } as never;
    }
    return merged;
  }

  path(config: ShopConfig, root: string, ref: ConfigPath, stack = new Set<string>()): string {
    const key = ref.binding ?? ref.parent_binding;
    if (key) {
      if (stack.has(key)) throw new Error(`Cyclic Bazaar binding: ${config.id}/${key}`);
      const binding = config.bindings?.[key] ?? config.buttons?.[key];
      if (!binding) throw new Error(`Bazaar binding is missing: ${config.id}/${key}`);
      const parent = this.path(config, root, binding, new Set(stack).add(key));
      return ref.path ? `${parent}/${ref.path}` : parent;
    }
    if (ref.find) {
      const found = this.native.describe(root, 16).filter(node => node.path.endsWith('/' + ref.find));
      if (found.length !== 1) throw new Error(`Bazaar find is ambiguous or missing: ${config.id}/${ref.find}`);
      return found[0].path;
    }
    return ref.path ? `${root}/${ref.path}` : root;
  }

  text(tid: string) {
    const text = this.texts[tid];
    if (text === undefined) throw new Error(`Bazaar localization is missing: ${tid}`);
    return text.replaceAll('\\n', '\n');
  }

  apply(id: string, root: string, state: NativeState) {
    const config = this.resolve(id);
    state.hidden ??= new Set(); state.text ??= new Map(); state.frames ??= new Map(); state.symbols ??= new Map();
    for (const path of config.hide ?? []) state.hidden.add(path ? `${root}/${path}` : root);
    for (const name of config.hide_binding ?? []) state.hidden.add(this.path(config, root, { binding: name }));
    for (const ref of config.set_text ?? []) state.text.set(this.path(config, root, ref), this.text(ref.tid));
    for (const ref of config.replace ?? []) {
      const replacement = ref.sc_file_source === 'OtherTomlConfig' ? this.resolve(ref.sc_file) : undefined;
      const source = replacement?.sc_file ?? ref.sc_file;
      if (source !== 'sc/shop.sc') throw new Error(`Unsupported Bazaar replacement source: ${source}`);
      const name = ref.export_name ?? replacement?.export_name;
      if (!name || this.native.data.exports[name] === undefined) throw new Error(`Bazaar replacement export is missing: ${name}`);
      state.symbols.set(this.path(config, root, ref), name);
    }
    return config;
  }
}
