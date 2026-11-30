import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { HOME_TROPHY_REWARD_BUILD } from '../../../src/ui/lobby/home-trophy-reward-build';
import { homeTrophyRewardFragment } from '../../../src/ui/lobby/home-trophy-reward-render';

const read = (path: string) => JSON.parse(readFileSync(new URL(path, new URL("../../", import.meta.url)), 'utf8'));
const parent = new NativeUI(read('../public/assets/native/ui.json') as NativeData);

test('all published reward frames fit both real empty-text home insertion points', () => {
  const placeholders = parent.describe('mainscreen_hud_top_left', 6).filter(entry => /\/icon_league_reward(?:_big)?$/.test(entry.path));
  assert.equal(placeholders.length, 2);
  let rendered = 0;
  for (const [exportName, graph] of Object.entries(HOME_TROPHY_REWARD_BUILD.graphs)) {
    const data = read('../public' + graph.path) as NativeData, source = new NativeUI(data);
    const before = JSON.stringify(data), root = data.exports[exportName];
    for (const [clipId, clip] of Object.entries(data.clips)) {
      for (const childId of clip.children) {
        assert.ok(data.clips[childId] || data.shapes[childId] || data.texts[childId]
          || Object.hasOwn(data.modifiers, childId),
        `${exportName} clip ${clipId} keeps child ${childId} typed`);
      }
      for (const frame of clip.frames) for (const [childIndex, matrixIndex, colorIndex] of frame) {
        assert.ok(clip.children[childIndex] !== undefined, `${exportName} clip ${clipId} frame child index resolves`);
        assert.ok(data.matrices[matrixIndex], `${exportName} clip ${clipId} frame matrix resolves`);
        assert.ok(data.colors[colorIndex], `${exportName} clip ${clipId} frame color resolves`);
      }
    }
    const labels = Object.keys(data.clips[root].labels);
    for (const frameLabel of labels.length ? labels : [undefined]) {
      for (const placeholder of placeholders) {
        assert.ok(parent.data.texts[placeholder.id], 'the actual empty source text slot is retained');
        const html = homeTrophyRewardFragment(parent, placeholder.id, source, { row: {}, index: 1, offerType: 41, exportName, frameLabel });
        assert.ok(html.includes(`data-home-trophy-reward="${exportName}"`));
        assert.ok(html.includes('<image '), 'source artwork is rendered');
        assert.ok(!/NaN|Infinity/.test(html));
        rendered++;
      }
    }
    assert.equal(JSON.stringify(data), before);
  }
  assert.equal(rendered, 28);
});
