import type { NativeUI } from '../../ui/core/native';

interface Pin { path: string; sha256: string }
interface Field { id: number; left: number; top: number; right: number; bottom: number }
interface ShopPassRasterInstrumentedChunk {
  path: string;
  originalSha256: string;
  responseSha256: string;
  substitution: { from: string; to: string; count: number };
  captureEntrySha256?: string;
  captureRunnerSha256?: string;
}
export interface ShopPassRaster {
  graphPath: string;
  field: Field;
  image: Pin & {
    rgbaSha256: string;
    width: number;
    height: number;
    samplingDensity?: number;
    idealPixelRatio?: number;
  };
  placement: { x: number; y: number; width: number; height: number };
  actorSource: Record<string, unknown>;
}
export interface ShopPassRasterManifest {
  schemaVersion: 1;
  build: { version: string; fingerprint: string; apkSha256: string };
  sourceGraph: Pin & { sourceSha256: string; root: string; rootId: number };
  renderer: {
    bundleSha256: string;
    sourceHashes: Record<string, string>;
    instrumentedChunk?: ShopPassRasterInstrumentedChunk;
  };
  portraits: ShopPassRaster[];
}
export interface ShopPassRasterExpected {
  build: ShopPassRasterManifest['build'];
  graph: ShopPassRasterManifest['sourceGraph'];
  renderer: { bundleSha256: string; sourceSha256: string };
  paths: readonly string[];
}
const hashPattern = /^[a-f0-9]{64}$/;
const rasterPixelRatioPatch = {
  from: 'this.renderer.setPixelRatio(1)',
  to: 'this.renderer.setPixelRatio(window.__passRasterDensityByCall[window.__passRasterDensityIndex++])',
} as const;

function validInstrumentedChunk(value: ShopPassRasterInstrumentedChunk | undefined) {
  if (!value) return false;
  const substitution = value.substitution;
  return /^\/assets\/[a-zA-Z0-9_/-]+\.js$/.test(value.path) && !value.path.includes('..')
    && hashPattern.test(value.originalSha256) && hashPattern.test(value.responseSha256)
    && value.originalSha256 !== value.responseSha256
    && substitution?.from === rasterPixelRatioPatch.from && substitution.to === rasterPixelRatioPatch.to
    && substitution.count === 1
    && (value.captureEntrySha256 === undefined || hashPattern.test(value.captureEntrySha256))
    && (value.captureRunnerSha256 === undefined || hashPattern.test(value.captureRunnerSha256));
}

export function validateShopPassRasters(native: NativeUI, value: ShopPassRasterManifest,
  pin: Pin, expected: ShopPassRasterExpected) {
  if (value.schemaVersion !== 1 || Object.entries(expected.build).some(([key, wanted]) => value.build?.[key as keyof typeof value.build] !== wanted)
    || Object.entries(expected.graph).some(([key, wanted]) => value.sourceGraph?.[key as keyof typeof value.sourceGraph] !== wanted)
    || native.data.source.sourceSha256 !== expected.graph.sourceSha256
    || native.data.exports[expected.graph.root] !== expected.graph.rootId
    || value.renderer?.bundleSha256 !== expected.renderer.bundleSha256
    || value.renderer.sourceHashes?.['render/shop-pass-portraits.ts'] !== expected.renderer.sourceSha256) {
    throw new Error('Pass raster source identity changed');
  }
  if (value.renderer.instrumentedChunk && !validInstrumentedChunk(value.renderer.instrumentedChunk)) {
    throw new Error('Pass raster renderer instrumentation is invalid');
  }
  const directory = pin.path.slice(0, pin.path.lastIndexOf('/') + 1);
  if (!/^\/assets\/native\/[a-z0-9_/-]+\/$/.test(directory) || directory.includes('..')) throw new Error('Invalid Pass raster directory');
  const remaining = new Set(expected.paths);
  if (!Array.isArray(value.portraits) || value.portraits.length !== remaining.size) throw new Error('Pass raster set is incomplete');
  for (const raster of value.portraits) {
    const id = native.findPath(raster.graphPath), field = id === undefined ? undefined : native.data.texts[id];
    if (!remaining.delete(raster.graphPath) || !field || raster.field?.id !== id
      || (['left', 'top', 'right', 'bottom'] as const).some(key => raster.field[key] !== field[key])) {
      throw new Error('Pass raster placeholder changed');
    }
    const image = raster.image, placement = raster.placement;
    const hasSamplingMetadata = image?.samplingDensity !== undefined || image?.idealPixelRatio !== undefined;
    const samplingDensity = hasSamplingMetadata ? image?.samplingDensity : 1;
    const idealPixelRatio = hasSamplingMetadata ? image?.idealPixelRatio : 1;
    if (hasSamplingMetadata && (!value.renderer.instrumentedChunk || !validInstrumentedChunk(value.renderer.instrumentedChunk)
      || !Number.isFinite(samplingDensity) || !Number.isFinite(idealPixelRatio)
      || samplingDensity! <= 0 || idealPixelRatio! <= 0 || samplingDensity !== idealPixelRatio)) {
      throw new Error('Pass raster sampling-density provenance is invalid');
    }
    if (!image || !placement || !hashPattern.test(image.sha256) || !hashPattern.test(image.rgbaSha256)
      || !image.path.startsWith(directory) || !/^[a-zA-Z0-9_-]+\.png$/.test(image.path.slice(directory.length))
      || !Number.isInteger(image.width) || !Number.isInteger(image.height) || image.width <= 0 || image.height <= 0
      || image.width > 8192 || image.height > 8192
      || !placement || ![placement.x, placement.y, placement.width, placement.height].every(Number.isFinite)
      || placement.width <= 0 || placement.height <= 0
      || !Number.isInteger(placement.width) || !Number.isInteger(placement.height)
      || image.width !== Math.floor(placement.width * samplingDensity!)
      || image.height !== Math.floor(placement.height * samplingDensity!)
      || placement.x > field.left || placement.y > field.top
      || placement.x + placement.width < field.right || placement.y + placement.height < field.bottom) {
      throw new Error('Pass raster geometry or image identity is invalid');
    }
  }
  return value;
}

async function checkedBytes(pin: Pin) {
  const response = await fetch(pin.path);
  if (!response.ok) throw new Error(`Pass raster HTTP ${response.status}: ${pin.path}`);
  const bytes = await response.arrayBuffer();
  const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(v => v.toString(16).padStart(2, '0')).join('');
  if (digest !== pin.sha256) throw new Error('Pass raster bytes changed: ' + pin.path);
  return bytes;
}

export async function prepareShopPassRasters(native: NativeUI, pin: Pin, expected: ShopPassRasterExpected) {
  const manifest = validateShopPassRasters(native,
    JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await checkedBytes(pin))), pin, expected);
  const results = await Promise.allSettled(manifest.portraits.map(async raster => {
    const blob = new Blob([await checkedBytes(raster.image)], { type: 'image/png' });
    const bitmap = await createImageBitmap(blob);
    try {
      if (bitmap.width !== raster.image.width || bitmap.height !== raster.image.height) throw new Error('Pass raster dimensions changed');
    } finally { bitmap.close(); }
    return { raster, blob };
  }));
  const failed = results.find(result => result.status === 'rejected');
  if (failed?.status === 'rejected') throw failed.reason;
  return results.map(result => {
    if (result.status !== 'fulfilled') throw new Error('Incomplete Pass raster acquisition');
    return result.value;
  });
}
