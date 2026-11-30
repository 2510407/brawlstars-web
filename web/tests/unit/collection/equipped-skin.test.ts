import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { equippedSkin } from '../../../src/platform/profile/equipped-skin';
import { LOCAL_SKIN_UNLOCK_POLICY, SKIN_SOURCE_BUILD } from '../../../src/platform/profile/skin-profile';

test('equipped artwork accepts browser-local unlocked skins without granting account inventory', async () => {
  const previousFetch = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = async input => { requests++; return new Response(readFileSync(new URL('../public' + String(input), new URL("../../", import.meta.url)))); };
  const account = { skinPossession: { sourceBuild: SKIN_SOURCE_BUILD, ownedSkinNames: ['BullGuyFootbull'] }, skinPreferences: { selectedSkinByBrawler: { bull: 'BullGuyFootbull' } } };
  try {
    assert.equal(await equippedSkin({}, 'bull'), null); assert.equal(requests, 0);
    assert.equal(await equippedSkin(account, 'bull'), 'BullGuyFootbull');
    assert.equal(await equippedSkin(account, 'colt'), null);
    const locallyUnlocked = { ...account, localSkinUnlockPolicy: LOCAL_SKIN_UNLOCK_POLICY,
      skinPossession: { sourceBuild: SKIN_SOURCE_BUILD, ownedSkinNames: [] } };
    assert.equal(await equippedSkin(locallyUnlocked, 'bull'), 'BullGuyFootbull');
    assert.deepEqual(locallyUnlocked.skinPossession.ownedSkinNames, [], 'local unlock does not add account-owned names');
    await assert.rejects(equippedSkin({ ...account, skinPreferences: { selectedSkinByBrawler: { colt: 'BullGuyFootbull' } } }, 'colt'), /does not belong/);
  } finally { globalThis.fetch = previousFetch; }
});
