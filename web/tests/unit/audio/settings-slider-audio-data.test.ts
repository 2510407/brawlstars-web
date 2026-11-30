import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { SETTINGS_SLIDER_AUDIO_BUILD } from '../../../src/platform/audio/settings-slider-audio-build';

const repo = path.resolve(fileURLToPath(new URL("../../", import.meta.url)), '../..');
const packageDir = path.join(repo, 'research/native/settings-slider-audio');
const auditDir = path.join(repo, 'research/native/settings-source-audit/slider-audio');
const publishedPath = path.join(repo, 'web/public/assets/audio/settings/slider_tick_01.ogg');
const sha256 = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');

type Manifest = {
  source: { apkSha256: string; csvSha256: string; audioEntry: string; audioSha256: string; audioBytes: number; csvLine: number; rawCsvFields: Record<string, string> };
  validation: { oggHeader: string; sampleRateHz: number; channels: number };
  limits: string[];
};
type Publication = {
  status: string;
  source: { apkSha256: string; csvSha256: string; audioEntry: string };
  file: { path: string; sha256: string; bytes: number };
  reference: { volume: number; pitch: number; maximumByType: number; maxRepeatMs: number };
  referenceLimits: string[];
  nativeHelperSemanticsResolved: boolean;
};

async function readJson<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, 'utf8')) as T;
}

function firstOggPacket(bytes: Buffer): Buffer {
  assert.equal(bytes.toString('ascii', 0, 4), 'OggS', 'Ogg page capture pattern');
  assert.equal(bytes[4], 0, 'Ogg page version');
  const segmentCount = bytes[26];
  assert.ok(segmentCount !== undefined, 'Ogg page segment count exists');
  const lacing = bytes.subarray(27, 27 + segmentCount);
  assert.equal(lacing.length, segmentCount, 'Ogg segment table is complete');
  let packetLength = 0;
  let packetComplete = false;
  for (const segmentLength of lacing) {
    packetLength += segmentLength;
    if (segmentLength < 255) { packetComplete = true; break; }
  }
  assert.ok(packetComplete, 'first Ogg packet ends on the first page');
  const start = 27 + segmentCount;
  const packet = bytes.subarray(start, start + packetLength);
  assert.equal(packet.length, packetLength, 'first Ogg packet payload is complete');
  return packet;
}

test('SliderTick publication matches verified OGG fixtures, pinned source hashes, and metadata', async () => {
  const [publishedAudio, stagedAudio, csvRow, manifest] = await Promise.all([
    readFile(publishedPath),
    readFile(path.join(packageDir, 'slider_tick_01.ogg')),
    readFile(path.join(packageDir, 'SliderTick.csv-row.txt'), 'utf8'),
    readJson<Manifest>(path.join(packageDir, 'manifest.json')),
  ]);

  assert.equal(sha256(stagedAudio), manifest.source.audioSha256, 'APK OGG SHA-256 matches source manifest');
  assert.equal(stagedAudio.length, manifest.source.audioBytes, 'APK OGG byte length matches source manifest');
  assert.deepEqual(publishedAudio, stagedAudio, 'published OGG is byte-identical to the verified source fixture');
  assert.equal(sha256(publishedAudio), 'bd0291c83549b2ec2cc8f8f7066d1da9df2cf33a02fdac0057425ea505f8e407');
  assert.equal(publishedAudio.length, 3839);

  const packet = firstOggPacket(publishedAudio);
  assert.equal(packet[0], 1, 'Vorbis identification packet type');
  assert.equal(packet.toString('ascii', 1, 7), 'vorbis', 'Vorbis identification signature');
  assert.equal(packet.readUInt32LE(7), 0, 'Vorbis version');
  assert.equal(packet[11], 1, 'Vorbis channel count');
  assert.equal(packet.readUInt32LE(12), 44100, 'Vorbis sample rate');
  assert.equal(manifest.validation.oggHeader, 'valid OggS/Vorbis identification header');
  assert.equal(manifest.validation.sampleRateHz, 44100);
  assert.equal(manifest.validation.channels, 1);

  assert.equal(SETTINGS_SLIDER_AUDIO_BUILD.source.csvSha256, manifest.source.csvSha256, 'APK sounds.csv SHA-256 matches source manifest');
  assert.equal(manifest.source.csvLine, 4097);
  const sourceCsvRow = csvRow.trim();
  assert.equal(sourceCsvRow, '"SliderTick","sfx/slider_tick_01.ogg",,20,20,100,100,1,2,30,,,,,,,,,,');
  assert.equal(manifest.source.rawCsvFields.Name, 'SliderTick');
  assert.equal(manifest.source.rawCsvFields.FileNames, 'sfx/slider_tick_01.ogg');
  assert.equal(manifest.source.rawCsvFields.MinVolume, '20');
  assert.equal(manifest.source.rawCsvFields.MaxVolume, '20');
  assert.equal(manifest.source.rawCsvFields.MinPitch, '100');
  assert.equal(manifest.source.rawCsvFields.MaxPitch, '100');
  assert.equal(manifest.source.rawCsvFields.MaximumByType, '2');
  assert.equal(manifest.source.rawCsvFields.MaxRepeatMs, '30');
});

test('static build module and web publication manifest retain bounded CSV references', async () => {
  const [manifest, publication, buildSource] = await Promise.all([
    readJson<Manifest>(path.join(packageDir, 'manifest.json')),
    readJson<Publication>(path.join(packageDir, 'web-publication.json')),
    readFile(path.join(repo, 'web/src/platform/audio/settings-slider-audio-build.ts'), 'utf8'),
  ]);
  const module = SETTINGS_SLIDER_AUDIO_BUILD;

  assert.equal(module.name, 'SliderTick');
  assert.equal(module.source.apkSha256, manifest.source.apkSha256);
  assert.equal(module.source.csvSha256, manifest.source.csvSha256);
  assert.equal(module.file.path, publication.file.path);
  assert.equal(module.file.path, '/assets/audio/settings/slider_tick_01.ogg');
  assert.equal(module.file.sha256, manifest.source.audioSha256);
  assert.deepEqual(module.reference, { volume: 0.2, pitch: 1, maximumByType: 2, maxRepeatMs: 30 });
  assert.equal(publication.status, 'published-static-audio');
  assert.deepEqual(publication.reference, module.reference);
  assert.equal(publication.file.bytes, 3839);
  assert.equal(publication.file.sha256, module.file.sha256);
  assert.equal(publication.source.audioEntry, 'assets/sfx/slider_tick_01.ogg');
  assert.equal(publication.nativeHelperSemanticsResolved, false);
  assert.ok(publication.referenceLimits.some(limit => /do not claim to reproduce native helper or playback semantics/i.test(limit)));
  assert.ok(buildSource.includes('maximumByType: 2'));
  assert.ok(buildSource.includes('maxRepeatMs: 30'));
});

test('audit test notes document the source references and unresolved native limits', async () => {
  const notes = await readJson<Record<string, unknown>>(path.join(auditDir, 'data-test-notes.json'));
  assert.equal(notes.status, 'verified-static-publication');
  assert.ok(Array.isArray(notes.limits));
  assert.ok((notes.limits as string[]).some(limit => /native helper/i.test(limit)));
});
