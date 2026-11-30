import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { validateClub } from '../../../src/ui/social/native-club';

const source = JSON.parse(readFileSync(new URL('../../../public/assets/native/club/ui.json', import.meta.url), 'utf8')) as NativeData;

test('club acquisition rejects a different APK or missing creation/search bindings before publication', () => {
  validateClub(new NativeUI(source), source.source.sourceSha256);
  assert.throws(() => validateClub(new NativeUI(source), 'different-apk'), /different APK/);
  const changed = structuredClone(source);
  const root = changed.clips[changed.exports.band_no_band];
  root.names[root.names.indexOf('clan_search_bar')] = 'changed';
  assert.throws(() => validateClub(new NativeUI(changed), source.source.sourceSha256), /binding is missing/);
  const creation = structuredClone(source);
  delete creation.exports.band_settings;
  assert.throws(() => validateClub(new NativeUI(creation), source.source.sourceSha256), /export does not exist/);
});

test('club acquisition rejects invalid field metrics and changed account-state labels', () => {
  const invalid = structuredClone(source);
  const field = new NativeUI(invalid).describe('band_no_band', 3).find(e => e.path.endsWith('/clan_search_bar/search_txt'))!;
  invalid.texts[field.id].right = NaN;
  assert.throws(() => validateClub(new NativeUI(invalid), source.source.sourceSha256), /field is invalid/);
  const changed = structuredClone(source);
  changed.clips[changed.exports.band_no_band].labels.not_in_a_club = 1;
  assert.throws(() => validateClub(new NativeUI(changed), source.source.sourceSha256), /frames have changed/);
});
