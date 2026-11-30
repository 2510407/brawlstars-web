import type { NativeData } from '../core/native';
import { HERO_RIGHT_HUD_BUILD } from './hero-right-hud-build';
import { HERO_PANEL_CROP_BUILD } from './hero-panel-crop-build';
import { loadVerifiedJson } from '../../platform/data/verified-json';

export function heroPanelGraph(data: NativeData): NativeData {
  const root = data.clips[HERO_RIGHT_HUD_BUILD.rootId];
  if (data.source.sourceSha256 !== HERO_RIGHT_HUD_BUILD.sourceSha256
    || data.exports[HERO_RIGHT_HUD_BUILD.root] !== HERO_RIGHT_HUD_BUILD.rootId
    || root?.labels.no_buddy !== 0 || root.children[0] !== 873 || root.children[1] !== 873
    || root.blending[0] !== 3 || root.blending[1] !== 3)
    throw new Error('Native hero multiply panel source changed');
  const panel = data.clips[873];
  if (!panel || panel.children.length !== 1 || panel.children[0] !== 580 || panel.frames.length !== 1
    || !panel.scalingGrid || !data.shapes[580]?.length)
    throw new Error('Native hero multiply panel geometry changed');
  const frame = root.frames[0].filter(([slot]) => slot === 0 || slot === 1);
  if (frame.length !== 2 || frame[0][0] !== 0 || frame[1][0] !== 1)
    throw new Error('Native hero multiply panel order changed');
  const textureIds = new Set(data.shapes[580].map(command => command.texture));
  const textures = Object.fromEntries([...textureIds].map(id => {
    const texture = data.textures[id];
    if (!texture) throw new Error('Native hero multiply panel texture is missing');
    return [id, texture];
  }));
  return {
    source: data.source,
    exports: { [HERO_RIGHT_HUD_BUILD.root]: HERO_RIGHT_HUD_BUILD.rootId },
    clips: { [HERO_RIGHT_HUD_BUILD.rootId]: { ...root, children: [873, 873], names: ['', ''],
      blending: [3, 3], frames: [frame], labels: {}, scalingGrid: null }, 873: panel },
    shapes: { 580: data.shapes[580] }, texts: {}, modifiers: {},
    matrices: data.matrices, colors: data.colors, textures,
  };
}

interface CropEvidence {
  schemaVersion: number; identityPin: string; apkSha256: string; sourceSceneSha256: string; originalGraphSha256: string;
  root: string; rootId: number;
  sourceTexture: { sha256: string; dimensions: number[] };
  cropRGBA: { dimensions: number[]; sourceRectExclusive: number[]; pixelBytesExact: boolean; cropPath: string;
    sourceCropRawRgbaSha256: string; cropRawRgbaSha256: string; publishedPngDecodedRgbaSha256: string; encodedPngSha256: string };
  shapeUV: { geometryXYUnchanged: boolean; sourceUVSequenceSha256: string; remappedUVSequenceSha256: string };
}
type CropGraph = NativeData & { cropEvidence?: CropEvidence };
const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical)
  : value !== null && typeof value === 'object' ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key, item]) => [key, canonical(item)])) : value;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export async function validateHeroPanelCrop(crop: CropGraph, original: NativeData) {
  const source = heroPanelGraph(original), e = crop.cropEvidence, texture = crop.textures[0];
  const region = texture?.sourceRegion;
  if (!e?.sourceTexture || !e.cropRGBA || !e.shapeUV || !texture || !region
    || HERO_PANEL_CROP_BUILD.sourceSha256 !== HERO_RIGHT_HUD_BUILD.sourceSha256
    || HERO_PANEL_CROP_BUILD.root !== HERO_RIGHT_HUD_BUILD.root || HERO_PANEL_CROP_BUILD.rootId !== HERO_RIGHT_HUD_BUILD.rootId
    || e.schemaVersion !== 1 || e.identityPin !== HERO_PANEL_CROP_BUILD.packagePin
    || e.apkSha256 !== HERO_RIGHT_HUD_BUILD.apkSha256 || e.sourceSceneSha256 !== source.source.sourceSha256
    || crop.source.sourceSha256 !== source.source.sourceSha256 || crop.source.unresolved.length
    || e.originalGraphSha256 !== HERO_PANEL_CROP_BUILD.originalGraphSha256
    || e.root !== HERO_RIGHT_HUD_BUILD.root || e.rootId !== HERO_RIGHT_HUD_BUILD.rootId
    || e.sourceTexture.sha256 !== source.textures[0].sha256
    || !same(e.sourceTexture.dimensions, [source.textures[0].width, source.textures[0].height])
    || texture.width !== 64 || texture.height !== 64 || region.width !== source.textures[0].width || region.height !== source.textures[0].height
    || !same(e.cropRGBA.dimensions, [64, 64]) || !same(e.cropRGBA.sourceRectExclusive, [region.x, region.y, region.x + 64, region.y + 64])
    || !e.cropRGBA.pixelBytesExact || e.cropRGBA.cropPath !== texture.path
    || !texture.path.startsWith(HERO_PANEL_CROP_BUILD.graph.path.slice(0, -'ui.json'.length))
    || texture.sha256 !== HERO_PANEL_CROP_BUILD.atlasSha256 || e.cropRGBA.encodedPngSha256 !== texture.sha256
    || e.cropRGBA.sourceCropRawRgbaSha256 !== e.cropRGBA.cropRawRgbaSha256
    || e.cropRGBA.cropRawRgbaSha256 !== e.cropRGBA.publishedPngDecodedRgbaSha256
    || !e.shapeUV.geometryXYUnchanged || e.shapeUV.sourceUVSequenceSha256 !== e.shapeUV.remappedUVSequenceSha256)
    throw new Error('Native hero panel crop provenance changed');
  const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(canonical(e)))))]
    .map(value => value.toString(16).padStart(2, '0')).join('');
  if (digest !== HERO_PANEL_CROP_BUILD.cropEvidenceSha256) throw new Error('Native hero panel crop evidence changed');
  const clip = (data: NativeData, id: number) => {
    const c = data.clips[id], g = c?.scalingGrid;
    return c ? [c.children, c.names, c.blending, c.frames, Object.entries(c.labels).sort(), c.fps, g ? [g.left, g.top, g.right, g.bottom] : null] : null;
  };
  const geometry = (data: NativeData) => [clip(data, 2333), clip(data, 873),
    data.shapes[580]?.map(c => [c.texture, c.vertices, c.solidColor ?? null]), data.matrices, data.colors];
  if (!same(crop.exports, source.exports) || !same(Object.keys(crop.textures), ['0'])
    || Object.keys(crop.clips).length !== 2 || Object.keys(crop.shapes).length !== 1
    || Object.keys(crop.texts).length || Object.keys(crop.modifiers).length || crop.sprites
    || !same(geometry(crop), geometry(source))) throw new Error('Native hero panel crop geometry changed');
  return crop;
}

const cropRequests = new WeakMap<NativeData, Promise<CropGraph>>();
export async function loadHeroPanel(data: NativeData) {
  const original = heroPanelGraph(data);
  let pending = cropRequests.get(data);
  if (!pending) {
    pending = loadVerifiedJson<CropGraph>(HERO_PANEL_CROP_BUILD.graph).then(crop => validateHeroPanelCrop(crop, data))
      .catch(error => { if (cropRequests.get(data) === pending) cropRequests.delete(data); throw error; });
    cropRequests.set(data, pending);
  }
  try {
    return await pending;
  } catch (error) {
    console.warn('Using the original hero panel atlas.', error);
    return original;
  }
}
