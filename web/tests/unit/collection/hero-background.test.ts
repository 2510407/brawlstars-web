import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { heroBackgroundFile, heroSkinCampaigns } from '../../../src/ui/collection/hero-background';
import { HERO_BACKGROUND_BUILD } from '../../../src/ui/collection/hero-background-build';
import { SKIN_ACTOR_PACKAGES } from '../../../src/render/actors/skin-actor-packages';

const bytes = readFileSync(new URL('../public' + HERO_BACKGROUND_BUILD.path, new URL("../../", import.meta.url)));
const catalogue = JSON.parse(bytes.toString());

test('every installed primary skin resolves its native campaign to a published scene', () => {
  const files = new Set<string>();
  for (const skin of Object.keys(SKIN_ACTOR_PACKAGES)) {
    const file = heroBackgroundFile(catalogue, heroSkinCampaigns(catalogue, skin));
    assert.ok(catalogue.graphs[file], `${skin}: missing ${file}`);
    files.add(file);
  }
  assert.ok(files.size >= 12);
});
test('hero backgrounds retain the target campaign rows and immutable scene/texture identities', () => {
  const sha = (data: Buffer) => createHash('sha256').update(data).digest('hex');
  assert.equal(sha(bytes), HERO_BACKGROUND_BUILD.sha256);
  assert.equal(catalogue.apkSha256, HERO_BACKGROUND_BUILD.apkSha256);
  assert.equal(catalogue.campaigns.SUPERBOWL.file, 'sc/theme_superbowl.sc');
  for (const source of Object.values(catalogue.graphs) as { path: string; sha256: string; sourceSha256: string; root: string }[]) {
    const data = readFileSync(new URL('../public' + source.path, new URL("../../", import.meta.url)));
    assert.equal(sha(data), source.sha256);
    const graph = JSON.parse(data.toString());
    assert.equal(graph.source.sourceSha256, source.sourceSha256);
    assert.deepEqual(graph.source.unresolved, []);
    assert.ok(graph.clips[graph.exports[source.root]]);
    for (const texture of Object.values(graph.textures) as { path: string; sha256: string }[])
      assert.equal(sha(readFileSync(new URL('../public' + texture.path, new URL("../../", import.meta.url)))), texture.sha256);
  }
});

test('hero uses the equipped campaign rather than the lobby theme', () => {
  assert.equal(heroBackgroundFile(catalogue, []), 'sc/ui.sc');
  assert.equal(heroBackgroundFile(catalogue, ['SUPERBOWL']), 'sc/theme_superbowl.sc');
  assert.throws(() => heroBackgroundFile(catalogue, ['missing']), /Unknown skin campaign/);
});

test('native campaign fallback and second-campaign branch preserve the source order', () => {
  const fixture = { ...catalogue, campaigns: {
    first: { file: '', useSecondCampaign: true }, second: { file: 'sc/second.sc', useSecondCampaign: false },
  } };
  assert.equal(heroBackgroundFile(fixture, ['first']), 'sc/ui.sc');
  assert.equal(heroBackgroundFile(fixture, ['first', 'second']), 'sc/second.sc');
  fixture.campaigns.first.useSecondCampaign = false;
  assert.equal(heroBackgroundFile(fixture, ['first', 'second']), 'sc/ui.sc');
});

test('CSV continuation campaigns and master fallback remain distinct from the profile selection', () => {
  const multi = Object.values(catalogue.skins).find((skin: any) => skin.campaigns.length > 1) as { campaigns: string[] };
  assert.ok(multi);
  assert.deepEqual(heroSkinCampaigns(catalogue, 'BullGuyFootbull'), ['SUPERBOWL']);
  const fixture = { ...catalogue, skins: {
    master: { masterSkin: '', campaigns: ['SUPERBOWL'] },
    child: { masterSkin: 'master', campaigns: [] },
    own: { masterSkin: 'master', campaigns: ['first', 'second'] },
  } };
  assert.deepEqual(heroSkinCampaigns(fixture, 'child'), ['SUPERBOWL']);
  assert.deepEqual(heroSkinCampaigns(fixture, 'own'), ['first', 'second']);
  assert.deepEqual(heroSkinCampaigns(fixture), []);
  assert.throws(() => heroSkinCampaigns(fixture, 'missing'), /Unknown hero skin/);
});
