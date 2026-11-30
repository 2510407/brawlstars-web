import { readFileSync, writeFileSync } from 'node:fs';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';

const data = JSON.parse(readFileSync(new URL('../../../public/assets/native/navigation/ui.json', import.meta.url), 'utf8')) as NativeData;
const native = new NativeUI(data);
const structure = Object.fromEntries(Object.entries(data.exports).map(([name, id]) => {
  const clip = data.clips[id];
  return [name, { id, clip: clip ? { names: clip.names, children: clip.children, frames: clip.frames.length, labels: clip.labels } : null }];
}));
const paths = Object.keys(data.exports).flatMap(name => native.describe(name, 5).map(node => ({ ...node, rect: data.texts[node.id] ?? null })));
writeFileSync(new URL('../../../../research/native/navigation-ui-structure.json', import.meta.url), JSON.stringify(structure, null, 2));
writeFileSync(new URL('../../../../research/native/navigation-ui-paths.json', import.meta.url), JSON.stringify(paths, null, 2));
const report = Object.fromEntries(Object.entries(data.exports).map(([name, id]) => {
  let bounds: [number, number, number, number] | null = null;
  try { bounds = native.sourceBounds(id); } catch {  }
  return [name, { id, bounds, children: (data.clips[id]?.frames[0] ?? []).map(([index, matrix, color]) => ({ name: data.clips[id].names[index] || `@${index}`, id: data.clips[id].children[index], matrix: data.matrices[matrix], color: data.colors[color] })) }];
}));
writeFileSync(new URL('../../../../research/native/navigation-layout-evidence.json', import.meta.url), JSON.stringify({ source: data.source, exports: report }, null, 2));
console.log(JSON.stringify({ exports: Object.keys(report).length, paths: paths.length, emptyFirstFrameBounds: Object.entries(report).filter(([, entry]) => entry.bounds === null).map(([name]) => name) }));
