import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Group } from 'three';
import { SkinActorLibrary, SKIN_ACTOR_PACKAGES } from '../../../src/render/actors/skin-actors';
import { presentationTransform } from '../../../src/render/actors/presentation';

const evidence = JSON.parse(readFileSync(new URL('../../../../research/native/skin-actor-batch/skin-companions/companion-source-evidence.json', import.meta.url), 'utf8'));

test('paired skin presentations preserve native context membership, transforms and joint lifecycle', () => {
  for (const [id, expectedHomeMembers] of [['ShamanPanda', 2], ['SpawnerDudeAgentP', 1]] as const) {
    const pin = SKIN_ACTOR_PACKAGES[id];
    const data = JSON.parse(readFileSync(new URL('../public' + pin.path, new URL("../../", import.meta.url)), 'utf8'));
    const pet = evidence.companions.find((entry: any) => entry.skin.Name === data.sourceRows.skin.PetSkin);
    assert.ok(pet);
    const calls: string[] = [];
    function models(name: string) {
      return {
        sourceActor: () => ({ root: new Group(), mixer: {}, actions: {}, current: 'idle',
          play: () => calls.push(name + ':play'), sequence: () => calls.push(name + ':sequence'),
          update: () => calls.push(name + ':update'), stop: () => calls.push(name + ':stop') }),
        renderFaces: () => calls.push(name + ':faces'), dispose: () => calls.push(name + ':dispose'),
      };
    }
    const child = new (SkinActorLibrary as any)(pet.skin.Name, models('pet'), {
      sourceRows: { skin: pet.skin, skinConf: pet.skinConf, character: pet.resolvedCharacterRow },
    });
    const library = new (SkinActorLibrary as any)(id, models('owner'), data, child) as SkinActorLibrary;
    for (const context of ['home', 'hero'] as const) {
      const group = library.presentation(context);
      const count = context === 'home' ? expectedHomeMembers : 2;
      assert.equal(group.members.length, count);
      assert.equal(group.root.children.length, count);
      if (count === 2) {
        const source = { id, character: data.sourceRows.character, skin: data.sourceRows.skin };
        const transform = presentationTransform({ id: pet.skin.Name, character: pet.resolvedCharacterRow, skin: pet.skin }, context, source);
        assert.deepEqual(group.members[1].root.position.toArray(), [transform.x, transform.y, transform.z]);
        assert.deepEqual(group.members[1].root.scale.toArray(), [transform.scale, transform.scale, transform.scale]);
      }
      calls.length = 0;
      group.play('lobby'); group.sequence('hero', 'heroLoop'); group.update(1 / 60); group.stop();
      for (const action of ['play', 'sequence', 'update', 'stop'])
        assert.equal(calls.filter(call => call.endsWith(':' + action)).length, count);
    }
    calls.length = 0;
    library.renderFaces({} as any); library.dispose(); library.dispose();
    assert.deepEqual(calls, ['owner:faces', 'pet:faces', 'pet:dispose', 'owner:dispose']);
    assert.throws(() => library.presentation('hero'), /disposed/);
  }
});
