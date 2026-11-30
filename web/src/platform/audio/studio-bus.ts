import VALUES from './studio-bus-values.json';
import { studioMap, type StudioManifest } from './studio-audio-source';

export const STUDIO_BUS = VALUES;
const f = Math.fround;
const canonical = (value: unknown): string => JSON.stringify(value, (_key, item) => item && !Array.isArray(item) && typeof item === 'object' ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item);

export function validateStudioBus(manifest: StudioManifest) {
  if (canonical(manifest.build) !== canonical(VALUES.build) || canonical(manifest.banks) !== canonical(VALUES.banks) || canonical(Object.keys(manifest.events).sort()) !== canonical(Object.keys(VALUES.routes).sort())) throw new Error('Studio bus source/build identity mismatch');
}

export function studioBusVolume(input: number) {
  if (!Number.isFinite(input) || input < VALUES.sfx.minimum || input > VALUES.sfx.maximum) throw new Error('Invalid Studio bus volume');
  const value = f(input), points = VALUES.curve;
  let curve = f(points[0][1]);
  if (value >= points[0][0]) {
    let index = 0;
    while (index + 1 < points.length && value >= points[index + 1][0]) index++;
    const left = points[index], right = points[index + 1];
    curve = f(left[1]);
    if (right) {
      if (left[3] !== 0) throw new Error('Unsupported Studio bus curve type');
      const t = f(f(value - left[0]) / f(right[0] - left[0]));
      const coefficient = Math.abs(left[2]) < VALUES.arithmetic.shapeThreshold ? 0 : f(VALUES.arithmetic.shapeScale * left[2]);
      let shaped = t;
      if (coefficient !== 0) {
        const inverse = f(1 / f(f(Math.exp(coefficient)) - 1));
        const exponential = f(Math.exp(f(coefficient * t)));
        shaped = f(exponential * inverse - inverse);
      }
      curve = f(f(right[1] - left[1]) * shaped + left[1]);
    }
  }
  const db = studioMap(VALUES.mapping, curve);
  const gain = db <= VALUES.arithmetic.silentDb ? 0 : f(10 ** f(db * VALUES.arithmetic.dbScale));
  if (![curve, db, gain].every(Number.isFinite) || gain < 0) throw new Error('Invalid Studio bus gain snapshot');
  return { curve, db, gain };
}
