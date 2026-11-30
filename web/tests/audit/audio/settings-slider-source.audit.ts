import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../../../', import.meta.url);
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

test('the verified native corpus contains the exact SliderTick OGG and CSV source used by publication', async () => {
  const manifest = JSON.parse(await readFile(new URL('research/native/settings-slider-audio/manifest.json', root), 'utf8'));
  const analysis = JSON.parse(await readFile(new URL('web/assets/native.json', root), 'utf8'));
  assert.equal(analysis.sourceApkSha256, manifest.source.apkSha256);
  const [audio, csv] = await Promise.all(['assets/sfx/slider_tick_01.ogg', 'assets/csv_client/sounds.csv'].map(async name => {
    const entry = analysis.files[name];
    assert.ok(entry, `Native corpus inventory is missing ${name}`);
    const bytes = await readFile(new URL(`binaries/source/${name}`, root));
    assert.equal(bytes.byteLength, entry.bytes);
    assert.equal(hash(bytes), entry.sha256);
    return bytes;
  }));
  assert.equal(hash(audio), manifest.source.audioSha256);
  assert.equal(hash(csv), manifest.source.csvSha256);
  assert.deepEqual(audio, await readFile(new URL('web/public/assets/audio/settings/slider_tick_01.ogg', root)));
  const row = await readFile(new URL('research/native/settings-slider-audio/SliderTick.csv-row.txt', root), 'utf8');
  assert.equal(csv.toString('utf8').split(/\r?\n/)[manifest.source.csvLine - 1], row.trim());
});
