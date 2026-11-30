import VALUES from './studio-pan-values.json';
import type { StudioManifest } from './studio-audio-source';

export const STUDIO_PAN = VALUES;
const CONFIG = { interpretation: 'discrete' as ChannelInterpretation, channelCount: 1, channelMode: 'explicit' as ChannelCountMode };
const canonical = (value: unknown): string => JSON.stringify(value, (_key, item) => item && !Array.isArray(item) && typeof item === 'object' ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item);

export function validateStudioPan(manifest: StudioManifest) {
  if (canonical(manifest.build) !== canonical(VALUES.build) || canonical(manifest.banks) !== canonical(VALUES.banks) || canonical(Object.keys(manifest.events).sort()) !== canonical(Object.keys(VALUES.events).sort())) throw new Error('Studio Pan source/build identity mismatch');
  for (const event of Object.values(manifest.events)) {
    const source = VALUES.events[event.eventGuid as keyof typeof VALUES.events];
    if (!source || source.bank !== event.bank || source.channels !== event.channels) throw new Error('Studio Pan channel binding mismatch');
  }
}

export function studioPanMatrix(guid: string, channels: number): readonly (readonly number[])[] {
  const event = VALUES.events[guid as keyof typeof VALUES.events];
  if (!event || event.channels !== channels || event.matrix.length !== VALUES.outputChannels || event.matrix.some(row => row.length !== channels || row.some(value => !Number.isFinite(value)))) throw new Error(`Invalid Studio Pan snapshot: ${guid}/${channels}`);
  return event.matrix.map(row => Object.freeze([...row]));
}

export interface StudioPanGraph {
  readonly input: ChannelSplitterNode;
  readonly output: ChannelMergerNode;
  readonly nodes: readonly AudioNode[];
  readonly disposed: boolean;
  dispose(): void;
}

export function createStudioPan(context: BaseAudioContext, guid: string, channels: number): StudioPanGraph {
  const matrix = studioPanMatrix(guid, channels), nodes: AudioNode[] = [];
  let disposed = false;
  const own = <T extends AudioNode>(node: T): T => { nodes.push(node); return node; };
  const dispose = () => { if (disposed) return; disposed = true; nodes.forEach(node => node.disconnect()); };
  try {
    const input = own(context.createChannelSplitter(channels)), output = own(context.createChannelMerger(VALUES.outputChannels));
    input.channelInterpretation = CONFIG.interpretation;
    for (let row = 0; row < matrix.length; row++) for (let column = 0; column < channels; column++) {
      const gain = own(context.createGain()); gain.channelCount = CONFIG.channelCount; gain.channelCountMode = CONFIG.channelMode; gain.channelInterpretation = CONFIG.interpretation; gain.gain.value = matrix[row][column];
      input.connect(gain, column); gain.connect(output, 0, row);
    }
    return { input, output, nodes, get disposed() { return disposed; }, dispose };
  } catch (error) { dispose(); throw error; }
}
