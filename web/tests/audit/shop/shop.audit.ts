import { readFileSync, writeFileSync } from 'node:fs';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
const data = JSON.parse(readFileSync('public/assets/native/shop/ui.json', 'utf8')) as NativeData;
const native = new NativeUI(data);
const roots = Object.fromEntries(Object.entries(data.exports).map(([name, id]) => {
  let bounds = null;
  try { bounds = native.sourceBounds(id); } catch {  }
  return [name, { id, bounds, clip: data.clips[id] ? { fps: data.clips[id].fps, labels: data.clips[id].labels, frames: data.clips[id].frames.length, children: data.clips[id].frames[0].map(([i, m]) => ({ name: data.clips[id].names[i] || `@${i}`, id: data.clips[id].children[i], matrix: data.matrices[m] })) } : null }];
}));
writeFileSync('../research/native/shop-layout-evidence.json', JSON.stringify({ source: data.source, exports: roots, paths: Object.keys(data.exports).flatMap(name => native.describe(name, 5)) }, null, 2));
for (const name of ['shop_screen_header', 'shop_screen_hud_left', 'panel_resourses_gems', 'shop_item_resourses_gems']) console.log(name, JSON.stringify(roots[name]));
