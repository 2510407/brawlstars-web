import VALUES from './studio-polyphony-values.json';

export const STUDIO_POLYPHONY = VALUES;
const DOMAIN = { uint32Max: 0xffffffff, int32Min: -0x80000000, int32Max: 0x7fffffff } as const;
export interface StudioVoiceSnapshot { id: number | string; serial: number; state: number }

export const studioVoiceOrder = (a: number, b: number) => (b - a) | 0;

export function studioVictims<T extends StudioVoiceSnapshot>(voices: readonly T[], maximum: number, policy = VALUES.policy): T[] {
  if (policy !== VALUES.policy || !Number.isSafeInteger(maximum) || maximum <= 0 || maximum > DOMAIN.int32Max) throw new Error('Studio polyphony policy/limit mismatch');
  const ids = new Set<number | string>();
  for (const voice of voices) {
    if (!voice || (typeof voice.id !== 'string' && typeof voice.id !== 'number') || (typeof voice.id === 'number' && !Number.isSafeInteger(voice.id)) || ids.has(voice.id) || !Number.isSafeInteger(voice.serial) || voice.serial < 0 || voice.serial > DOMAIN.uint32Max || !Number.isSafeInteger(voice.state) || voice.state < DOMAIN.int32Min || voice.state > DOMAIN.int32Max) throw new Error('Invalid Studio voice snapshot');
    ids.add(voice.id);
  }
  return voices.filter(v => v.state >= VALUES.activeStateMin && v.state <= VALUES.activeStateMax).sort((a, b) => studioVoiceOrder(a.serial, b.serial)).slice(maximum - 1);
}

export function studioReleaseWindow(time: number, sampleRate: number, quantumFrames: number) {
  if (![time, sampleRate, quantumFrames].every(Number.isFinite) || time < 0 || !Number.isSafeInteger(sampleRate) || sampleRate <= 0 || !Number.isSafeInteger(quantumFrames) || quantumFrames < VALUES.rampFrames) throw new Error('Invalid Studio mix-clock snapshot');
  const first = Math.round(time * sampleRate), end = first + quantumFrames;
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(end)) throw new Error('Studio mix clock is outside the safe frame range');
  return { begin: (end - VALUES.rampFrames) / sampleRate, end: end / sampleRate, rampFrames: VALUES.rampFrames, quantumFrames };
}
