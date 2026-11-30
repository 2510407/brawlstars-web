import VALUES from './studio-audio-values.json';

export const STUDIO_AUDIO = VALUES;
const FLOAT = { gainMin: -80, gainMax: 10, dbScale: Math.fround(.05), pitchMin: -48, pitchMax: 48, semitoneScale: Math.fround(1 / 12), percent: Math.fround(.01), uintUnit: 2 ** -31 } as const;
const f = Math.fround;
export type StudioEvent = typeof VALUES.events[keyof typeof VALUES.events];
export interface StudioReference { bank: string; soundEvent: string; params: readonly unknown[] }
export type StudioManifest = { build: { version: string; sha: string }; events: Record<string, StudioEvent>; banks: Record<string, { sha256: string; bytes: number }> };
const canonical = (value: unknown): string => JSON.stringify(value, (_key, v) => v && !Array.isArray(v) && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v);

export function validateStudioManifest(manifest: StudioManifest, build = VALUES.build) {
  if (!manifest || canonical(manifest.build) !== canonical(build) || canonical(build) !== canonical(VALUES.build) || canonical(manifest.events) !== canonical(VALUES.events) || canonical(manifest.banks) !== canonical(VALUES.banks)) throw new Error('Studio audio source/build identity mismatch');
}

export function studioEvent(reference: StudioReference, manifest: StudioManifest = VALUES): StudioEvent {
  if (!reference || !Array.isArray(reference.params) || reference.params.length) throw new Error('Studio audio parameters are unresolved');
  const guid = reference.soundEvent?.split(' | ')[0].replace(/[{}]/g, '');
  const event = manifest.events[guid];
  if (!event || event.bank !== reference.bank || !event.componentEvents.includes(reference.soundEvent)) throw new Error(`Studio audio binding mismatch: ${reference.soundEvent}`);
  if (canonical(event) !== canonical(VALUES.events[guid as keyof typeof VALUES.events])) throw new Error(`Studio audio source changed: ${guid}`);
  return event;
}

export function studioMap(points: readonly (readonly number[])[], input: number, inverse = false) {
  if (!Number.isFinite(input) || points.length < 2) throw new Error('Invalid Studio mapping input');
  const x = inverse ? 1 : 0, y = inverse ? 0 : 1, value = f(input);
  if (value < points[0][x]) return f(points[0][y]);
  let previous = points[0];
  for (let i = 1; i < points.length; i++) {
    const next = points[i];
    if (value < next[x]) return f(f(f(f(value - previous[x]) * f(next[y] - previous[y])) / f(next[x] - previous[x])) + previous[y]);
    previous = next;
  }
  return f(previous[y]);
}

export function studioRandom(state: number[]) {
  if (state.length !== 4 || !state.every(v => Number.isSafeInteger(v) && v >= 0 && v <= 0xffffffff) || state.every(v => v === 0)) throw new Error('Invalid Studio RNG state');
  const t = (state[0] ^ (state[0] << 11)) >>> 0, last = state[3];
  const word = (t ^ (t >>> 8) ^ last ^ (last >>> 19)) >>> 0;
  state.splice(0, 4, state[1], state[2], last, word);
  return { word, unit: f(f(word & 0x7fffffff) * FLOAT.uintUnit) };
}

export function studioModulation(event: StudioEvent, volumeUnit: number, pitchUnit: number) {
  if (![volumeUnit, pitchUnit].every(v => Number.isFinite(v) && v >= 0 && v <= 1)) throw new Error('Invalid Studio random sample');
  const lo = studioMap(event.volumeMapping, -f(event.randomVolumeDb), true), hi = studioMap(event.volumeMapping, 0, true);
  const volumeValue = f(f(hi - lo) * f(volumeUnit) + lo);
  const half = f(f(event.randomPitchPercent) * .5), pitchValue = f(f(half - -half) * f(pitchUnit) - half);
  const normalizedBase = studioMap(event.pitchMapping, event.pitchSemitones, true);
  const normalizedDelta = f(f(pitchValue * FLOAT.percent) * f(event.pitchMapping.at(-1)![0] - event.pitchMapping[0][0]));
  const volumeDb = f(f(event.volumeDb) + studioMap(event.volumeMapping, volumeValue));
  const semitones = studioMap(event.pitchMapping, f(normalizedBase + normalizedDelta));
  const gain = volumeDb <= FLOAT.gainMin ? 0 : f(10 ** f(Math.max(FLOAT.gainMin, Math.min(FLOAT.gainMax, volumeDb)) * FLOAT.dbScale));
  const rate = f(2 ** f(Math.max(FLOAT.pitchMin, Math.min(FLOAT.pitchMax, semitones)) * FLOAT.semitoneScale));
  return { gain, rate, volumeDb, semitones, volumeValue, pitchValue, normalizedBase, normalizedDelta };
}
