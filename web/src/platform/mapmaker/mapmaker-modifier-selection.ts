import { isMapMakerModifierIndex } from './mapmaker-modifier-catalogue';

export function savedMapMakerModifiers(value: unknown): readonly number[] {
  if (!Array.isArray(value) || !value.every(isMapMakerModifierIndex))
    throw new Error('Saved map modifier identity is invalid. Stored data was kept.');
  return Object.freeze([...new Set<number>(value)].sort((a, b) => a - b));
}

export function nativeMapModifierLine(indices: readonly number[]): string {
  if (!indices.every(value => Number.isInteger(value) && value >= -0x80000000 && value <= 0xffffffff))
    throw new Error('Invalid native modifier integer');
  return indices.length ? `M ${indices.map(value => value | 0).join(' ')}\n` : '';
}
