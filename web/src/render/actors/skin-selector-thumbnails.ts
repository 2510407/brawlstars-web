import { SKIN_SELECTOR_PORTRAIT_BUILD } from './skin-selector-portraits';

export interface SelectorThumbnailPin { path: string; sha256: string }
export interface SelectorThumbnailIndex {
  apkSha256: string;
  build: { version: string; fingerprint: string };
  sourceIndexSha256: string;
  actorBounds: number[];
  referenceBounds: number[];
  width: number;
  height: number;
  portraits: Record<string, SelectorThumbnailPin & { bytes: number; width: number; height: number; titleTid?: string }>;
}

const indexes = new Map<string, Promise<SelectorThumbnailIndex>>();
const images = new Map<string, Promise<Blob>>();
const digest = async (bytes: ArrayBuffer) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
  .map(value => value.toString(16).padStart(2, '0')).join('');

async function checkedBytes(pin: SelectorThumbnailPin) {
  if (!/^\/assets\/native\//.test(pin.path) || !/^[a-f0-9]{64}$/.test(pin.sha256))
    throw new Error('Invalid selector thumbnail resource pin');
  const response = await fetch(pin.path);
  if (!response.ok) throw new Error(`Selector thumbnail: HTTP ${response.status}`);
  const bytes = await response.arrayBuffer();
  if (await digest(bytes) !== pin.sha256) throw new Error('Selector thumbnail identity changed');
  return bytes;
}

function validateThumbnailProjection(index: SelectorThumbnailIndex, sourceIndexSha256: string,
  actorBounds: readonly number[], referenceBounds: readonly number[]) {
  const sameBounds = (actual: number[], expected: readonly number[]) => Array.isArray(actual) && actual.length === 4
    && actual.every((value, i) => Number.isFinite(value) && Math.abs(value - expected[i]) < 1e-6);
  if (index.apkSha256 !== SKIN_SELECTOR_PORTRAIT_BUILD.apkSha256
    || index.build?.version !== SKIN_SELECTOR_PORTRAIT_BUILD.version
    || index.build?.fingerprint !== SKIN_SELECTOR_PORTRAIT_BUILD.fingerprint
    || index.sourceIndexSha256 !== sourceIndexSha256
    || !sameBounds(index.actorBounds, actorBounds) || !sameBounds(index.referenceBounds, referenceBounds)
    || !Number.isInteger(index.width) || index.width <= 0 || !Number.isInteger(index.height) || index.height <= 0
    || !index.portraits || typeof index.portraits !== 'object') throw new Error('Selector thumbnail source or projection changed');
}

export function validateSelectorThumbnailIndex(index: SelectorThumbnailIndex, sourceIndexSha256: string,
  actorBounds: readonly number[], referenceBounds: readonly number[]) {
  validateThumbnailProjection(index, sourceIndexSha256, actorBounds, referenceBounds);
  for (const entry of Object.values(index.portraits)) if (entry.width !== index.width || entry.height !== index.height
    || !Number.isInteger(entry.bytes) || entry.bytes <= 0
    || entry.titleTid !== undefined && (typeof entry.titleTid !== 'string' || !entry.titleTid.startsWith('TID_')
      || entry.titleTid.length <= 4 || entry.titleTid.length > 256 || /\p{Cc}/u.test(entry.titleTid))) throw new Error('Selector thumbnail dimensions or title changed');
  return index;
}

export async function loadSelectorThumbnail(pin: SelectorThumbnailPin, name: string, sourceIndexSha256: string,
  actorBounds: readonly number[], referenceBounds: readonly number[]): Promise<{ blob: Blob; titleTid?: string } | null> {
  let pending = indexes.get(pin.sha256);
  if (!pending) {
    pending = checkedBytes(pin).then(bytes => validateSelectorThumbnailIndex(
      JSON.parse(new TextDecoder().decode(bytes)) as SelectorThumbnailIndex, sourceIndexSha256, actorBounds, referenceBounds));
    indexes.set(pin.sha256, pending);
    void pending.catch(() => indexes.delete(pin.sha256));
  }
  const index = await pending;
  validateThumbnailProjection(index, sourceIndexSha256, actorBounds, referenceBounds);
  const entry = index.portraits[name];
  if (!entry) return null;
  let image = images.get(entry.sha256);
  if (!image) {
    image = (async () => {
      const bytes = await checkedBytes(entry);
      if (bytes.byteLength !== entry.bytes) throw new Error('Selector thumbnail size changed');
      const blob = new Blob([bytes], { type: 'image/png' }), bitmap = await createImageBitmap(blob);
      try {
        if (bitmap.width !== entry.width || bitmap.height !== entry.height) throw new Error('Selector thumbnail pixels have different dimensions');
      } finally { bitmap.close(); }
      return blob;
    })();
    if (images.size >= 128) images.delete(images.keys().next().value!);
    images.set(entry.sha256, image);
    void image.catch(() => images.delete(entry.sha256));
  }
  return { blob: await image, titleTid: entry.titleTid };
}
