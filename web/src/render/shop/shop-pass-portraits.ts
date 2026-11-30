import {
  NoToneMapping,
  Mesh,
  Object3D,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
  Vector3,
} from 'three';
import type { NativeState, NativeUI } from '../../ui/core/native';
import { SkinActorLibrary, type SupportedSkinActor } from '../actors/skin-actors';
import { PRESENTATION_BUILD, presentationCamera, type PresentationSlot } from '../actors/presentation';
import type { WebGLRenderer as NativeRenderer } from 'three';
import { ModelLibrary, type ActorManifestSource, type StandaloneActorManifest } from '../actors/models';
import type { GameData, Row } from '../../game/core/types';
import { BuffiesActorLibrary } from '../actors/buffies-actors';
import { NATIVE_ANIMATION_BUILD, type NativeAnimationManifest } from '../actors/native-animation';
import { configureShopPassTimeline } from '../../ui/shop/shop-pass-animation';
import { validateBuffiesDeliveryCatalogue, type BuffiesDeliveryCatalogue } from '../../platform/progression/buffies-delivery';
import { prepareShopPassRasters, type ShopPassRasterExpected } from './shop-pass-raster-cache';
import { SHOP_PASS_BANNER_BUILD } from '../../ui/shop/shop-config';
import { SHOP_PASS_RASTER_BUILD } from './shop-pass-raster-build';
import { loadShopPassActorRecipes, validateShopPassActorRecipes } from './shop-pass-actor-recipes';

const SHOP_PASS_ACTOR_BUNDLE = '/assets/native/shop_pass_portraits/165472d389c6bba8a853840cd8a5b23a2b2a49c843e0ad38a8a961b4b79a47b5';
const BUFFIES_CATALOGUE = { path: '/assets/native/buffies/delivery.json', sha256: '4defddc0b83dccb024bee0003713f76b114015867985398eadc9a3b4332c9682' } as const;

export function shopPassBuffieTitle(metaType: 13 | 15 | 16, name: string, texts: Record<string, string>) {
  const category = metaType === 13 ? 'GADGET' : metaType === 15 ? 'SP' : 'HC';
  const tid = `TID_${category}_BUDDY_PANEL_OFFER_TITLE`;
  const template = texts[tid];
  if (!name || !template?.includes('<NAME>')) throw new Error(`Brawl Pass Buffie title is unresolved: ${tid}`);
  return template.replaceAll('<NAME>', name).replaceAll('\\n', '\n');
}

export function shopPassActorTransform(character: Row) {
  const percent = Math.fround(0.01);
  const value = (name: string) => {
    const raw = character[name] || '0';
    const number = Number(raw);
    if (!Number.isFinite(number)) throw new Error(`Brawl Pass actor field is unresolved: ${name}`);
    return Math.fround(Math.fround(number) * percent);
  };
  const scale = value('HomeScreenScale');
  return { scale: scale > 0 ? scale : 1, x: 0, y: 0, z: 0 };
}

export const BRAWL_VICE_PASS_PORTRAITS = {
  build: {
    version: '70.647.1',
    fingerprint: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2',
    apkSha256: '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88',
  },
  sourceCsv: 'research/native/pass-inputs/apk/csv_client/bp_purchase_popup.csv',
  sourceRow: 'season56',
  frameLabel: '56',
  presentationContext: 'home',
  brawlers: [
    { id: 'kaze', character: 'Geisha', actorPackageId: 'GeishaDefault', profileAnimation: 'GeishaProfile', packagePath: `${SHOP_PASS_ACTOR_BUNDLE}/actors/GeishaDefault/package.json`, packageSha256: 'e5bd42da10ba51da047b4c8f523eabe3c0e02ac1dd03702b30548f09e00f404b', graphPath: 'panel_vault_pass/bp_vault_anim/brawler_1/hero_area_1/hero_ph', namePath: 'panel_vault_pass/bp_vault_anim/brawler_1/brawler_name/name_txt', rarityPath: 'panel_vault_pass/bp_vault_anim/brawler_1/brawler_name/TID_RARITY_NAME_6_UPPER' },
    { id: 'samurai', character: 'Samurai', actorPackageId: 'SamuraiDefault', profileAnimation: 'SamuraiProfile', packagePath: `${SHOP_PASS_ACTOR_BUNDLE}/actors/SamuraiDefault/package.json`, packageSha256: '356e0257235725f872e8dbe0ca468b744b6de3b1d94aa8ff419df2305f16d436', graphPath: 'panel_vault_pass/bp_vault_anim/brawler_2/hero_area_1/hero_ph', namePath: 'panel_vault_pass/bp_vault_anim/brawler_2/brawler_name/name_txt', rarityPath: 'panel_vault_pass/bp_vault_anim/brawler_2/brawler_name/TID_RARITY_HEADER_5' },
  ],
  buddies: [
    { skinIndex: 1436, character: 'ShotgunGirlBuddy', brawlerCharacter: 'ShotgunGirl', graphPath: 'panel_vault_pass/bp_vault_anim/buddy_1/hero_area_1/hero_ph', namePath: 'panel_vault_pass/bp_vault_anim/buddy_1/buddy_name/name_txt', typePath: 'panel_vault_pass/bp_vault_anim/buddy_1/buddy_name/TID_ITEM_NAME_OVERCHARGE' },
    { skinIndex: 1437, character: 'GunslingerBuddy', brawlerCharacter: 'Gunslinger', graphPath: 'panel_vault_pass/bp_vault_anim/buddy_2/hero_area_1/hero_ph', namePath: 'panel_vault_pass/bp_vault_anim/buddy_2/brawler_name/name_txt', typePath: 'panel_vault_pass/bp_vault_anim/buddy_2/brawler_name/TID_ACCESSORY' },
  ],
  buddyTitlePath: 'panel_vault_pass/bp_vault_anim/buddy_title/TID_VAULT_PURCHASE_SCREEN_BUDDIES_TITLE',
  slots: [
    {
      id: 'bull',
      skinId: 'BullDudeMiamiVice',
      graphPath: 'panel_vault_pass/bp_vault_anim/skin_set_2/hero_area_1/hero_ph',
      displayedSkinSet: 2,
      nameTid: 'TID_MIAMI_VICE_BULL_SKIN',
      poseField: 'BrawlPassPopupProfileAnim',
      fallbackField: 'ProfileAnim',
    },
    {
      id: 'poco',
      skinId: 'DeadMariachiMiamiVice',
      graphPath: 'panel_vault_pass/bp_vault_anim/skin_set_1/hero_area_1/hero_ph',
      displayedSkinSet: 1,
      nameTid: 'TID_MIAMI_VICE_POCO_SKIN',
      poseField: 'BrawlPassPopupProfileAnim',
      fallbackField: 'ProfileAnim',
    },
  ],
} as const satisfies {
  build: { version: string; fingerprint: string; apkSha256: string };
  sourceCsv: string;
  sourceRow: string;
  frameLabel: string;
  presentationContext: 'home';
  brawlers: readonly { id: string; character: string; actorPackageId: string; profileAnimation: string; packagePath: string; packageSha256: string; graphPath: string; namePath: string; rarityPath: string }[];
  buddies: readonly { skinIndex: number; character: string; brawlerCharacter: string; graphPath: string; namePath: string; typePath: string }[];
  buddyTitlePath: string;
  slots: readonly {
    id: string;
    skinId: SupportedSkinActor;
    graphPath: string;
    displayedSkinSet: number;
    nameTid: string;
    poseField: 'BrawlPassPopupProfileAnim';
    fallbackField: 'ProfileAnim';
  }[];
};

export interface ShopPassPortraitLease {
  dispose(): void;
}

export function renderShopPassPortraits(native: NativeUI, state: NativeState): Promise<ShopPassPortraitLease> {
  return renderCachedShopPassPortraits(native, state, SHOP_PASS_RASTER_BUILD.manifest, SHOP_PASS_RASTER_BUILD.renderer);
}

export async function renderCachedShopPassPortraits(native: NativeUI, state: NativeState,
  pin: ActorManifestSource, rendererSource: ShopPassRasterExpected['renderer']): Promise<ShopPassPortraitLease> {
  const slots = [...BRAWL_VICE_PASS_PORTRAITS.slots, ...BRAWL_VICE_PASS_PORTRAITS.brawlers, ...BRAWL_VICE_PASS_PORTRAITS.buddies];
  const [prepared, game, texts, catalogue] = await Promise.all([
    prepareShopPassRasters(native, pin, {
      build: BRAWL_VICE_PASS_PORTRAITS.build,
      graph: { ...SHOP_PASS_BANNER_BUILD.graph, sourceSha256: SHOP_PASS_BANNER_BUILD.source,
        root: SHOP_PASS_BANNER_BUILD.root, rootId: SHOP_PASS_BANNER_BUILD.rootId },
      renderer: rendererSource, paths: slots.map(slot => slot.graphPath),
    }),
    checkedJson<GameData>('/assets/game-data.json'), checkedJson<Record<string, string>>('/assets/native/texts.json'),
    checkedPinnedJson<BuffiesDeliveryCatalogue>(BUFFIES_CATALOGUE.path, BUFFIES_CATALOGUE.sha256),
  ]);
  validateBuffiesDeliveryCatalogue(catalogue);
  if (game.build.version !== BRAWL_VICE_PASS_PORTRAITS.build.version || game.build.sha !== BRAWL_VICE_PASS_PORTRAITS.build.fingerprint)
    throw new Error('Pass raster game data belongs to another build');
  const actorIds = new Map<string, string>([
    ...BRAWL_VICE_PASS_PORTRAITS.slots.map(slot => [slot.graphPath, slot.skinId] as [string, string]),
    ...BRAWL_VICE_PASS_PORTRAITS.brawlers.map(slot => [slot.graphPath, slot.actorPackageId] as [string, string]),
    ...BRAWL_VICE_PASS_PORTRAITS.buddies.map(slot => [slot.graphPath, `buffies_${slot.skinIndex}`] as [string, string]),
  ]);
  if (prepared.some(({ raster }) => raster.actorSource?.id !== actorIds.get(raster.graphPath)))
    throw new Error('Pass raster actor binding changed');
  const recipes = await loadShopPassActorRecipes(game, BRAWL_VICE_PASS_PORTRAITS, catalogue);
  validateShopPassActorRecipes(prepared.map(item => item.raster), recipes);
  const text = (tid: string) => {
    const value = texts[tid];
    if (typeof value !== 'string' || !value) throw new Error('Pass raster localization is missing: ' + tid);
    return value.replaceAll('\\n', '\n');
  };
  const labels = new Map<string, string>();
  for (const slot of BRAWL_VICE_PASS_PORTRAITS.brawlers) {
    const source = game.roster.find(row => row.id === slot.id && row.character.Name === slot.character);
    if (!source?.skin || !source.skinConf || source.skinConf.ProfileAnim !== slot.profileAnimation)
      throw new Error('Pass raster brawler binding changed: ' + slot.id);
    labels.set(slot.namePath, text(source.character.TID));
    labels.set(slot.rarityPath, text(slot.rarityPath.slice(slot.rarityPath.lastIndexOf('/') + 1)));
  }
  for (const slot of BRAWL_VICE_PASS_PORTRAITS.buddies) {
    const owner = game.roster.find(row => row.character.Name === slot.brawlerCharacter);
    const cards = catalogue.cards.filter(card => card.skinIndex === slot.skinIndex);
    if (!owner || cards.length !== 1 || cards[0].character !== owner.character.Name)
      throw new Error('Pass raster Buffie binding changed: ' + slot.skinIndex);
    labels.set(slot.namePath, shopPassBuffieTitle(cards[0].metaType, text(owner.character.TID), texts));
    labels.set(slot.typePath, text(slot.typePath.slice(slot.typePath.lastIndexOf('/') + 1)));
  }
  labels.set(BRAWL_VICE_PASS_PORTRAITS.buddyTitlePath, text('TID_VAULT_PURCHASE_SCREEN_BUDDIES_TITLE'));
  const images = state.images ??= new Map(), hidden = state.hidden ??= new Set(), dynamicText = state.text ??= new Map();
  const installed: { path: string; href: string; container: string }[] = [];
  const revealed = new Set<string>();
  const previousLabels = new Map([...labels.keys()].map(path => [path, dynamicText.get(path)]));
  const titleContainer = BRAWL_VICE_PASS_PORTRAITS.buddyTitlePath.replace('/TID_VAULT_PURCHASE_SCREEN_BUDDIES_TITLE', '');
  const titleWasHidden = hidden.has(titleContainer);
  let labelsApplied = false;
  const releaseImages = () => {
    const owned = new Set<string>();
    for (const { path, href, container } of installed) {
      if (images.get(path)?.href === href) { images.delete(path); hidden.add(path); owned.add(container); }
      URL.revokeObjectURL(href);
    }
    for (const container of revealed) if (owned.has(container)) hidden.add(container);
    if (owned.size && titleWasHidden) hidden.add(titleContainer);
    if (labelsApplied && owned.size) for (const [path, value] of labels) {
      const belongs = path === BRAWL_VICE_PASS_PORTRAITS.buddyTitlePath
        || [...owned].some(container => path.startsWith(container + '/'));
      if (!belongs || dynamicText.get(path) !== value) continue;
      const previous = previousLabels.get(path);
      if (previous === undefined) dynamicText.delete(path); else dynamicText.set(path, previous);
    }
  };
  try {
    for (const { raster, blob } of prepared) {
      const href = URL.createObjectURL(blob), container = raster.graphPath.slice(0, raster.graphPath.lastIndexOf('/hero_area_1'));
      installed.push({ path: raster.graphPath, href, container });
      images.set(raster.graphPath, { href, ...raster.placement });
      hidden.delete(raster.graphPath);
      if (hidden.delete(container)) revealed.add(container);
    }
    for (const [path, value] of labels) dynamicText.set(path, value);
    labelsApplied = true;
    hidden.delete(titleContainer);
    configureShopPassTimeline(native, state);
  } catch (error) { releaseImages(); throw error; }
  let disposed = false;
  return { dispose() { if (disposed) return; disposed = true; releaseImages(); } };
}

type HeroPresentation = ReturnType<SkinActorLibrary['presentation']>;

type PassActor = Pick<HeroPresentation, 'root' | 'members' | 'update' | 'stop'>;

export function shopPassRasterWindow(root: Object3D, camera: PerspectiveCamera, width: number, height: number) {
  let left = 0, top = 0, right = width, bottom = height;
  const point = new Vector3();
  root.updateMatrixWorld(true);
  root.traverseVisible(node => {
    if (!(node instanceof Mesh)) return;
    const positions = node.geometry.getAttribute('position');
    let inside = false, beforeNear = false, beyondFar = false;
    for (let i = 0; i < positions.count; i++) {
      node.getVertexPosition(i, point).applyMatrix4(node.matrixWorld).project(camera);
      if (![point.x, point.y, point.z].every(Number.isFinite)) throw new Error('Invalid Pass posed projection');
      if (point.z < -1) { beforeNear = true; continue; }
      if (point.z > 1) { beyondFar = true; continue; }
      inside = true;
      const x = (point.x + 1) * width / 2, y = (1 - point.y) * height / 2;
      left = Math.min(left, Math.floor(x) - 1); right = Math.max(right, Math.ceil(x) + 1);
      top = Math.min(top, Math.floor(y) - 1); bottom = Math.max(bottom, Math.ceil(y) + 1);
    }
    if (inside && (beforeNear || beyondFar) || beforeNear && beyondFar)
      throw new Error(`Pass mesh crosses a camera depth plane: ${node.name}`);
  });
  return { left, top, width: right - left, height: bottom - top };
}

function popupPose(skinConf: Row) {
  const dedicated = skinConf.BrawlPassPopupProfileAnim?.trim();
  const field = dedicated ? 'BrawlPassPopupProfileAnim' : 'ProfileAnim';
  const reference = dedicated || skinConf.ProfileAnim?.trim();
  if (!reference) throw new Error(`Brawl Pass source pose is missing: ${skinConf.Name ?? 'unknown skin'}`);
  return { field, reference };
}

async function checkedJson<T>(path: string): Promise<T> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Brawl Pass source data returned HTTP ${response.status}: ${path}`);
  return response.json() as Promise<T>;
}

interface ShopPassActorPackage {
  build: { version: string; sha: string };
  apkSha256: string;
  id: string;
  brawlerId: string;
  sourceRows: { skin: Row; skinConf: Row; character: Row };
  manifests: Record<'standalone-manifest.json' | 'native-animation-manifest.json' | 'native-face-manifest.json' | 'native-material-manifest.json', ActorManifestSource>;
}

async function checkedPinnedJson<T>(path: string, expectedSha256: string): Promise<T> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Brawl Pass actor data returned HTTP ${response.status}: ${path}`);
  const bytes = await response.arrayBuffer();
  const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join('');
  if (digest !== expectedSha256) throw new Error(`Brawl Pass actor source identity changed: ${path}`);
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

function sourceProjectionAnchor(native: NativeUI, graphPath: string, field: NonNullable<NativeUI['data']['texts'][number]>) {
  const parentPath = graphPath.slice(0, graphPath.lastIndexOf('/'));
  const parentId = native.findPath(parentPath);
  const parent = parentId === undefined ? undefined : native.data.clips[parentId];
  if (!parent || parent.frames.length !== 1) throw new Error(`Brawl Pass hero area is unresolved: ${parentPath}`);
  const index = parent.names.indexOf(graphPath.slice(graphPath.lastIndexOf('/') + 1));
  if (index < 0) throw new Error(`Brawl Pass hero placeholder slot is unresolved: ${graphPath}`);
  const entry = parent.frames[0].find(([child]) => child === index);
  const matrix = entry && native.data.matrices[entry[1]];
  if (!matrix) throw new Error(`Brawl Pass hero placeholder transform is unresolved: ${graphPath}`);
  const [a, b, c, d, tx, ty] = matrix;
  const determinant = a * d - b * c;
  if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-8) throw new Error(`Brawl Pass hero placeholder transform is singular: ${graphPath}`);
  const localX = (-tx * d + c * ty) / determinant;
  const localY = (-a * ty + b * tx) / determinant;
  const anchor = { x: localX - field.left, y: localY - field.top };
  if (!Number.isFinite(anchor.x) || !Number.isFinite(anchor.y)) throw new Error(`Brawl Pass hero camera anchor is invalid: ${graphPath}`);
  return anchor;
}

class ShopPassRenderer {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera();
  private disposed = false;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.renderer = new WebGLRenderer({
      canvas: this.canvas,
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
    });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = NoToneMapping;
    this.renderer.setClearColor(0x000000, 0);
  }

  async render(
    actor: PassActor,
    animations: ReadonlyMap<string, string>,
    slot: PresentationSlot,
    width: number,
    height: number,
    renderFaces: (renderer: NativeRenderer) => void,
  ) {
    if (this.disposed) throw new Error('Brawl Pass portrait renderer has been disposed');
    if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
      throw new Error(`Invalid native Brawl Pass viewport: ${width}x${height}`);
    }
    if (actor.root.parent) throw new Error('Brawl Pass portrait actor is already attached to a scene');
    if (!actor.members.length) throw new Error('Brawl Pass actor presentation is incomplete');
    for (const member of actor.members) {
      const id = String(member.root.userData.sourceActorId ?? '');
      const animation = animations.get(id);
      const action = animation ? member.actions.get(animation) : undefined;
      if (!action) throw new Error(`Brawl Pass actor is missing its source pose ${JSON.stringify(animation)} for ${id}`);
    }

    presentationCamera(slot, width, height, this.camera);

    for (const member of actor.members) {
      const animation = animations.get(String(member.root.userData.sourceActorId ?? ''))!;
      member.mixer.stopAllAction();
      const action = member.actions.get(animation)!;
      action.reset();
      action.setEffectiveWeight(1);
      action.play();
      member.current = animation;
      member.update(0);
    }
    actor.root.updateMatrixWorld(true);
    const window = shopPassRasterWindow(actor.root, this.camera, width, height);
    const view = this.camera.view!;
    this.camera.setViewOffset(view.fullWidth, view.fullHeight,
      view.offsetX + window.left, view.offsetY + window.top, window.width, window.height);
    const maximum = this.renderer.getContext().getParameter(this.renderer.getContext().MAX_RENDERBUFFER_SIZE) as number;
    if (window.width > maximum || window.height > maximum) throw new Error('Pass raster exceeds the GPU allocation limit');
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(window.width, window.height, false);
    this.renderer.setViewport(0, 0, window.width, window.height);
    this.renderer.setScissorTest(false);
    this.renderer.clear(true, true, true);

    let attached = false;
    try {
      renderFaces(this.renderer);
      this.scene.add(actor.root);
      attached = true;
      this.renderer.render(this.scene, this.camera);
      return { blob: await this.toPngBlob(), window };
    } finally {
      if (attached || actor.root.parent === this.scene) this.scene.remove(actor.root);
      this.renderer.setScissorTest(false);
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  private toPngBlob(): Promise<Blob> {
    return new Promise((resolve, reject) => {
      this.canvas.toBlob(blob => {
        if (blob) resolve(blob);
        else reject(new Error('Could not encode Brawl Pass portrait canvas as PNG'));
      }, 'image/png');
    });
  }
}

export async function bakeShopPassPortraits(
  native: NativeUI,
  state: NativeState,
): Promise<ShopPassPortraitLease> {
  const renderer = new ShopPassRenderer();
  const urls: string[] = [];
  const installed: { path: string; href: string }[] = [];
  const revealedContainers = new Set<string>();
  const actors: PassActor[] = [];
  const brawlerLibraries: ModelLibrary[] = [];
  let buddies: BuffiesActorLibrary | null = null;
  const images = state.images ??= new Map();
  const hidden = state.hidden ??= new Set();
  const dynamicText = state.text ??= new Map();

  try {
    const [game, texts, animationManifest, buffiesCatalogue] = await Promise.all([
      checkedJson<GameData>('/assets/game-data.json'),
      checkedJson<Record<string, string>>('/assets/native/texts.json'),
      checkedJson<NativeAnimationManifest>(NATIVE_ANIMATION_BUILD.manifest),
      checkedPinnedJson<BuffiesDeliveryCatalogue>(BUFFIES_CATALOGUE.path, BUFFIES_CATALOGUE.sha256),
    ]);
    validateBuffiesDeliveryCatalogue(buffiesCatalogue);
    if (game.build.version !== PRESENTATION_BUILD.version || game.build.sha !== PRESENTATION_BUILD.fingerprint
      || animationManifest.build.version !== game.build.version || animationManifest.build.sha !== game.build.sha) throw new Error('Brawl Pass actor source data belongs to a different APK build');
    const text = (tid: string) => {
      const value = texts[tid];
      if (typeof value !== 'string' || !value) throw new Error(`Brawl Pass localization is missing: ${tid}`);
      return value;
    };
    buddies = await BuffiesActorLibrary.load();
    await Promise.all(BRAWL_VICE_PASS_PORTRAITS.buddies.map(slot => buddies!.ensure(slot.skinIndex)));

    const renderSlot = async (
      graphPath: string,
      actor: PassActor,
      animations: ReadonlyMap<string, string>,
      drawFaces: (renderer: NativeRenderer) => void,
    ) => {
      const id = native.findPath(graphPath);
      if (id === undefined) throw new Error(`Brawl Vice source portrait slot is missing: ${graphPath}`);
      const field = native.data.texts[id];
      if (!field || ![field.left, field.top, field.right, field.bottom].every(Number.isFinite)) {
        throw new Error(`Brawl Vice portrait placeholder is not a source TextField: ${graphPath}`);
      }
      const x = field.left, y = field.top;
      const viewportWidth = field.right - field.left, viewportHeight = field.bottom - field.top;
      const width = Math.round(viewportWidth), height = Math.round(viewportHeight);
      if (viewportWidth <= 0 || viewportHeight <= 0 || width !== viewportWidth || height !== viewportHeight) {
        throw new Error(`Brawl Vice source portrait placeholder has invalid dimensions: ${graphPath}`);
      }
      const anchor = sourceProjectionAnchor(native, graphPath, field);
      const presentationSlot: PresentationSlot = { x: anchor.x, y: anchor.y, width: viewportWidth, height: viewportHeight, context: BRAWL_VICE_PASS_PORTRAITS.presentationContext };
      const { blob, window } = await renderer.render(actor, animations, presentationSlot, width, height, drawFaces);
      const href = URL.createObjectURL(blob);
      urls.push(href);
      installed.push({ path: graphPath, href });
      images.set(graphPath, { href, x: x + window.left, y: y + window.top, width: window.width, height: window.height });
      hidden.delete(graphPath);
      const container = graphPath.slice(0, graphPath.lastIndexOf('/hero_area_1'));
      if (container !== graphPath && hidden.has(container)) {
        hidden.delete(container);
        revealedContainers.add(container);
      }
    };

    for (const slot of BRAWL_VICE_PASS_PORTRAITS.slots) {
      const library = await SkinActorLibrary.loadPortrait(slot.skinId);
      let actor: HeroPresentation | null = null;
      try {
        const binding = library.brawlPassPopupAnimation();
        actor = library.presentation(BRAWL_VICE_PASS_PORTRAITS.presentationContext);
        if (actor.members.length !== 1) throw new Error(`Brawl Pass paired actor layout is unresolved: ${slot.skinId}`);
        const source = game.roster.find(brawler => brawler.id === slot.id);
        if (!source || library.brawlerId !== source.id) throw new Error(`Brawl Pass skin owner is unresolved: ${slot.skinId}`);
        const transform = shopPassActorTransform(source.character);
        actor.members[0].root.scale.setScalar(transform.scale);
        actor.members[0].root.position.set(transform.x, transform.y, transform.z);
        actors.push(actor);
        await renderSlot(slot.graphPath, actor, new Map([[library.id, binding.action]]), activeRenderer => library.renderFaces(activeRenderer));
      } finally {
        if (actor) {
          actor.stop();
          const index = actors.indexOf(actor); if (index >= 0) actors.splice(index, 1);
        }
        library.dispose();
      }
    }

    for (const slot of BRAWL_VICE_PASS_PORTRAITS.brawlers) {
      const actorLibrary = new ModelLibrary();
      let actor: PassActor | null = null;
      try {
        const source = game.roster.find(brawler => brawler.id === slot.id && brawler.character.Name === slot.character);
        if (!source?.skin || !source.skinConf) throw new Error(`Brawl Pass source brawler binding changed: ${slot.character}`);
        const packagePath = slot.packagePath;
        const actorPackage = await checkedPinnedJson<ShopPassActorPackage>(packagePath, slot.packageSha256);
        if (actorPackage.build.version !== game.build.version || actorPackage.build.sha !== game.build.sha
          || actorPackage.apkSha256 !== BRAWL_VICE_PASS_PORTRAITS.build.apkSha256
          || actorPackage.id !== slot.actorPackageId || actorPackage.brawlerId !== slot.id
          || actorPackage.sourceRows.character.Name !== source.character.Name
          || actorPackage.sourceRows.skin.Name !== source.skin.Name
          || actorPackage.sourceRows.skinConf.Name !== source.skinConf.Name
          || actorPackage.sourceRows.skinConf.ProfileAnim !== slot.profileAnimation
          || source.skinConf.ProfileAnim !== slot.profileAnimation) {
          throw new Error(`Brawl Pass source portrait package changed: ${slot.actorPackageId}`);
        }
        const [standalone, animations] = await Promise.all([
          checkedPinnedJson<StandaloneActorManifest>(actorPackage.manifests['standalone-manifest.json'].path, actorPackage.manifests['standalone-manifest.json'].sha256),
          checkedPinnedJson<NativeAnimationManifest>(actorPackage.manifests['native-animation-manifest.json'].path, actorPackage.manifests['native-animation-manifest.json'].sha256),
        ]);
        const profileBinding = animations.actors[slot.actorPackageId]?.bindings.profile;
        if (animations.build.version !== game.build.version || animations.build.sha !== game.build.sha
          || profileBinding?.field !== 'ProfileAnim' || profileBinding.reference !== slot.profileAnimation) {
          throw new Error(`Brawl Pass APK ProfileAnim binding is missing: ${slot.actorPackageId}/${slot.profileAnimation}`);
        }
        await actorLibrary.loadStandalone(standalone, animations, actorPackage.manifests['native-face-manifest.json'], actorPackage.manifests['native-material-manifest.json']);
        await actorLibrary.ensure([slot.actorPackageId]);
        const member = actorLibrary.sourceActor(slot.actorPackageId, 'menu');
        const transform = shopPassActorTransform(source.character);
        member.root.scale.setScalar(transform.scale);
        member.root.position.set(transform.x, transform.y, transform.z);
        actor = { root: member.root, members: [member], update: dt => member.update(dt), stop: () => member.stop() };
        const pose = popupPose(source.skinConf);
        if (pose.reference !== slot.profileAnimation || pose.field !== 'ProfileAnim') throw new Error(`Brawl Pass source pose fallback changed: ${slot.actorPackageId}`);
        const action = actorLibrary.sourceAction(slot.actorPackageId, pose.reference, pose.field).action;
        const name = text(source.character.TID);
        const rarity = text(slot.id === 'kaze' ? 'TID_RARITY_NAME_6_UPPER' : 'TID_RARITY_HEADER_5');
        actors.push(actor);
        await renderSlot(slot.graphPath, actor, new Map([[slot.actorPackageId, action]]), activeRenderer => actorLibrary.renderFaces(activeRenderer));
        dynamicText.set(slot.namePath, name);
        dynamicText.set(slot.rarityPath, rarity);
        brawlerLibraries.push(actorLibrary);
      } catch (error) {
        if (actor) {
          actor.stop();
          const index = actors.indexOf(actor); if (index >= 0) actors.splice(index, 1);
        }
        actorLibrary.dispose();
        console.warn(`Brawl Pass source portrait remains hidden: ${slot.character}`, error);
        throw error;
      }
    }

    dynamicText.set(BRAWL_VICE_PASS_PORTRAITS.buddyTitlePath, text('TID_VAULT_PURCHASE_SCREEN_BUDDIES_TITLE'));
    for (const slot of BRAWL_VICE_PASS_PORTRAITS.buddies) {
      const source = buddies.source(slot.skinIndex);
      if (source.skinConf.Character !== slot.character) throw new Error(`Brawl Pass Buffie source binding changed: ${slot.skinIndex}`);
      const brawler = game.roster.find(entry => entry.character.Name === slot.brawlerCharacter);
      if (!brawler) throw new Error(`Brawl Pass Buffie owner is unresolved: ${slot.brawlerCharacter}`);
      const cards = buffiesCatalogue.cards.filter(card => card.skinIndex === slot.skinIndex);
      const card = cards[0];
      if (cards.length !== 1 || card.character !== brawler.character.Name || card.skin !== source.skin.Name)
        throw new Error(`Brawl Pass Buffie card binding is unresolved: ${slot.skinIndex}`);
      const actor = buddies.instantiate(slot.skinIndex);
      const transform = shopPassActorTransform(source.character);
      actor.root.scale.setScalar(transform.scale);
      actor.root.position.set(transform.x, transform.y, transform.z);
      actors.push({ root: actor.root, members: [actor], update: dt => actor.update(dt), stop: () => actor.stop() });
      const pose = popupPose(source.skinConf);
      const animation = buddies.models.sourceAction(actor.root.userData.sourceActorId, pose.reference, pose.field).action;
      await renderSlot(slot.graphPath, actors[actors.length - 1], new Map([[actor.root.userData.sourceActorId, animation]]), activeRenderer => buddies!.models.renderFaces(activeRenderer));
      dynamicText.set(slot.namePath, shopPassBuffieTitle(card.metaType, text(brawler.character.TID), texts));
      dynamicText.set(slot.typePath, text(slot.typePath.slice(slot.typePath.lastIndexOf('/') + 1)));
    }

    const buddyTitleContainer = BRAWL_VICE_PASS_PORTRAITS.buddyTitlePath.replace('/TID_VAULT_PURCHASE_SCREEN_BUDDIES_TITLE', '');
    if (hidden.has(buddyTitleContainer)) {
      hidden.delete(buddyTitleContainer);
      revealedContainers.add(buddyTitleContainer);
    }

    const expectedPaths = [
      ...BRAWL_VICE_PASS_PORTRAITS.slots.map(slot => slot.graphPath),
      ...BRAWL_VICE_PASS_PORTRAITS.brawlers.map(slot => slot.graphPath),
      ...BRAWL_VICE_PASS_PORTRAITS.buddies.map(slot => slot.graphPath),
    ];
    const installedPaths = new Set(installed.map(item => item.path));
    const missing = expectedPaths.filter(path => !installedPaths.has(path));
    if (missing.length) throw new Error(`Brawl Pass portrait set is incomplete: ${missing.join(', ')}`);

    configureShopPassTimeline(native, state);
  } catch (error) {
    for (const { path, href } of installed) {
      if (images.get(path)?.href === href) images.delete(path);
      hidden.add(path);
    }
    revealedContainers.forEach(path => hidden.add(path));
    urls.forEach(URL.revokeObjectURL);
    actors.forEach(actor => actor.stop());
    buddies?.dispose(); brawlerLibraries.forEach(library => library.dispose());
    renderer.dispose();
    throw error;
  }

  actors.forEach(actor => actor.stop());
  actors.length = 0;
  buddies?.dispose();
  buddies = null;
  brawlerLibraries.forEach(library => library.dispose());
  brawlerLibraries.length = 0;
  renderer.dispose();
  let disposed = false;
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const { path, href } of installed) {
        if (state.images?.get(path)?.href === href) state.images.delete(path);
        state.hidden?.add(path);
      }
      revealedContainers.forEach(path => state.hidden?.add(path));
      urls.forEach(URL.revokeObjectURL);
    },
  };
}

export const SHOP_PASS_CAMERA = {
  source: 'libg.so E4D6CC/E4DABC/8D23BC HeroModelItem context 5',
  fov: PRESENTATION_BUILD.fov,
  near: PRESENTATION_BUILD.near,
  far: PRESENTATION_BUILD.far,
  eye: PRESENTATION_BUILD.eye,
  target: PRESENTATION_BUILD.target,
} as const;
