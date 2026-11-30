import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const base = 'http://127.0.0.1:5173';
const outDir = new URL('../../../../research/native/skin-actor-batch/face-atlas-cleanup-current/', import.meta.url);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
const uncaught = [];
page.on('pageerror', error => uncaught.push(String(error)));
await page.addInitScript(() => {
  window.__unhandledRejections = [];
  addEventListener('unhandledrejection', event => window.__unhandledRejections.push(String(event.reason)));
});
let mode = 'ok';
let imageBytes;
let modifiedGraph;
let originalAtlasPath;

const publicRoot = new URL('../../../public/', import.meta.url);
const manifestPath = new URL('assets/faces/native-manifest.json', publicRoot);
const actorPath = new URL('assets/faces/native/actors/shelly.json', publicRoot);
const sourceManifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const sourceGraph = JSON.parse(await readFile(actorPath, 'utf8'));
originalAtlasPath = sourceGraph.textures[0].path;
imageBytes = await readFile(new URL(originalAtlasPath.slice(1), publicRoot));
const fixturePath = '/assets/faces/native/graphs/dc03b70dad70c63d-fixture.png';
function graphForMode(selectedMode) {
  const graph = structuredClone(sourceGraph);
  const sibling = { ...graph.textures[0], path: fixturePath };
  if (selectedMode === 'decode') sibling.sha256 = sha(Buffer.from('not an image'));
  if (selectedMode === 'dimensions') sibling.width++;
  graph.textures = [graph.textures[0], sibling];
  return JSON.stringify(graph);
}
modifiedGraph = graphForMode('ok');

await page.route('**/assets/faces/native-manifest.json', async route => {
  const response = await route.fetch();
  const manifest = await response.json();
  modifiedGraph = graphForMode(mode);
  manifest.actors.shelly.graph.path = '/face-fixture/graph.json';
  manifest.actors.shelly.graph.sha256 = sha(Buffer.from(modifiedGraph));
  manifest.actors.peer = structuredClone(manifest.actors.shelly);
  manifest.actors.peer.graph.path = '/face-fixture/peer.json';
  manifest.actors.peer.graph.sha256 = sha(Buffer.from(JSON.stringify(sourceGraph)));
  await route.fulfill({ response, body: JSON.stringify(manifest) });
});
await page.route('**/face-fixture/peer.json', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(sourceGraph) }));
await page.route('**/face-fixture/graph.json', route => route.fulfill({
  status: 200, contentType: 'application/json', body: modifiedGraph,
}));
await page.route(`**${originalAtlasPath}`, async route => {
  await new Promise(resolve => setTimeout(resolve, ['http', 'dispose'].includes(mode) ? 220 : 25));
  await route.fulfill({ status: 200, contentType: 'image/png', body: imageBytes });
});
await page.route(`**${fixturePath}`, async route => {
  if (mode === 'http') return route.fulfill({ status: 503, body: 'unavailable' });
  if (mode === 'corrupt') return route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.concat([imageBytes, Buffer.from([0])]) });
  if (mode === 'decode') return route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('not an image') });
  return route.fulfill({ status: 200, contentType: 'image/png', body: imageBytes });
});

await page.goto(base, { waitUntil: 'domcontentloaded' });
const originalModule = await page.evaluate(async ({ atlasPath, width, height }) => {
  await import('/src/render/actors/native-faces.ts');
  const atlas = { path: atlasPath, width, height };
  const atlasResponse = await fetch(atlas.path);
  const image = await createImageBitmap(await atlasResponse.blob());
  const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true }); ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, image.width, image.height).data;
  const decodedPixelSha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', pixels))).map(value => value.toString(16).padStart(2, '0')).join('');
  return { libraryModule: true, atlas: { path: atlas.path, width: atlas.width, height: atlas.height, decodedPixelSha256, sample: Array.from(pixels).slice(0, 64) } };
}, { atlasPath: originalAtlasPath, width: sourceGraph.textures[0].width, height: sourceGraph.textures[0].height });

await page.evaluate(() => {
  window.__faceAtlasLifecycle = { created: [], revoked: [], disposed: 0 };
  const state = window.__faceAtlasLifecycle;
  const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = blob => { const url = create(blob); state.created.push(url); return url; };
  URL.revokeObjectURL = url => { state.revoked.push(url); return revoke(url); };
});
await page.evaluate(async () => {
  const { NativeFaceLibrary, NATIVE_FACE_BUILD } = await import('/src/render/actors/native-faces.ts');
  const three = await import('/node_modules/.vite/deps/three.js');
  const originalDispose = three.Texture.prototype.dispose;
  three.Texture.prototype.dispose = function (...args) { window.__faceAtlasLifecycle.disposed++; return originalDispose.apply(this, args); };
  window.__faceCtor = NativeFaceLibrary;
  window.__faceBuild = NATIVE_FACE_BUILD;
});

const results = [];
async function probe(name, selectedMode) {
  mode = selectedMode;
  const trackingStart = await page.evaluate(() => ({ created: window.__faceAtlasLifecycle.created.length, revoked: window.__faceAtlasLifecycle.revoked.length, disposed: window.__faceAtlasLifecycle.disposed }));
  const firstResult = await page.evaluate(async ({ name }) => {
    const library = new window.__faceCtor();
    const timingStart = performance.now();
    const settle = async () => {
      try {
        await library.load({ version: window.__faceBuild.version, sha: window.__faceBuild.fingerprint });
        await library.ensure('shelly');
        const textures = await Promise.all([...library.textures.values()]);
        const image = textures[0].image;
        const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true }); ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(0, 0, image.width, image.height).data;
        const decodedPixelSha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', pixels))).map(value => value.toString(16).padStart(2, '0')).join('');
        return { ok: true, decoded: textures.map(texture => ({ width: texture.image.width, height: texture.image.height })), decodedPixelSha256, firstPixels: Array.from(pixels).slice(0, 64) };
      }
      catch (error) { return { ok: false, error: String(error) }; }
    };
    const first = await settle();
    const elapsedMs = performance.now() - timingStart;
    const afterFirst = library.diagnostics;
    window.__lifecycleLibrary = library;
    return { first, elapsedMs, afterFirst };
  }, { name });
  let second;
  if (!firstResult.first.ok) {
    mode = 'ok';
    second = await page.evaluate(async () => {
      try {
        const library = window.__lifecycleLibrary;
        await library.load({ version: window.__faceBuild.version, sha: window.__faceBuild.fingerprint });
        await library.ensure('shelly'); return { ok: true, diagnostics: library.diagnostics };
      } catch (error) { return { ok: false, error: String(error) }; }
    });
  }
  const afterRetry = await page.evaluate(() => window.__lifecycleLibrary.diagnostics);
  const disposed = await page.evaluate(async () => {
    const library = window.__lifecycleLibrary;
    library.dispose();
    await new Promise(resolve => setTimeout(resolve, 0));
    return library.diagnostics;
  });
  const tracking = await page.evaluate(start => ({ created: window.__faceAtlasLifecycle.created.slice(start.created), revoked: window.__faceAtlasLifecycle.revoked.slice(start.revoked), disposedDelta: window.__faceAtlasLifecycle.disposed - start.disposed, unhandledRejections: window.__unhandledRejections.slice() }), trackingStart);
  results.push({ name, ...firstResult, second, afterRetry, disposed, tracking });
}

await probe('http-failure-then-retry', 'http');
await probe('corrupt-bytes', 'corrupt');
await probe('decode-failure', 'decode');
await probe('dimension-mismatch', 'dimensions');
await probe('valid-decode', 'ok');

mode = 'http';
const concurrent = await page.evaluate(async () => {
  const library = new window.__faceCtor();
  await library.load({ version: window.__faceBuild.version, sha: window.__faceBuild.fingerprint });
  const before = window.__faceAtlasLifecycle.disposed;
  const result = await Promise.allSettled([library.ensure('shelly'), library.ensure('peer')]);
  const observed = { statuses: result.map(r=>r.status), diagnostics: library.diagnostics,
    disposedDuringLoad: window.__faceAtlasLifecycle.disposed - before };
  library.dispose(); await new Promise(resolve=>setTimeout(resolve,0));
  return { ...observed, afterDispose: library.diagnostics };
});
mode = 'dispose';
const disposedPending = await page.evaluate(async () => {
  const library = new window.__faceCtor();
  await library.load({ version: window.__faceBuild.version, sha: window.__faceBuild.fingerprint });
  const pending = library.ensure('shelly').then(()=>({ok:true}),error=>({ok:false,error:String(error)}));
  const deadline = performance.now()+3000;
  while (library.diagnostics.textures !== 2 && performance.now()<deadline) await new Promise(resolve=>setTimeout(resolve,1));
  const texturesAtDispose = library.diagnostics.textures;
  library.dispose(); const settled=await pending;
  await new Promise(resolve=>setTimeout(resolve,0));
  return { texturesAtDispose, settled, afterDispose:library.diagnostics, unhandled:window.__unhandledRejections.slice() };
});
const report = {
  testedAt: new Date().toISOString(), base,
  devModule: { path: '/src/render/actors/native-faces.ts', sha256: sha(await readFile(new URL('../../../src/render/actors/native-faces.ts', import.meta.url))) },
  fixture: 'Modified only the served shelly graph response to include a second sibling atlas; actual NativeFaceLibrary module and browser TextureLoader used.',
  originalAtlas: { path: originalAtlasPath, bytes: imageBytes.length, sha256: sha(imageBytes), width: originalModule.atlas.width, height: originalModule.atlas.height, decodedPixelSha256: originalModule.atlas.decodedPixelSha256, firstPixels: originalModule.atlas.sample },
  summary: {
    httpSiblingsSettledBeforeFailure: results[0].elapsedMs >= 200 && !results[0].first.ok,
    failedLoadRetrySucceeded: results[0].second?.ok === true,
    everyRejectedLoadCanRetry: results.slice(0, 4).every(result => result.second?.ok === true),
    corruptBytesRejected: !results[1].first.ok && results[1].first.error.includes('identity changed'),
    invalidImageRejected: !results[2].first.ok,
    dimensionMismatchRejected: !results[3].first.ok && results[3].first.error.includes('dimensions changed'),
    validDecodedPixelsMatchOriginal: results[4].first.decodedPixelSha256 === originalModule.atlas.decodedPixelSha256,
    allObjectUrlsRevoked: results.every(result => result.tracking.created.length === result.tracking.revoked.length && result.tracking.created.every(url => result.tracking.revoked.includes(url))),
    allLibrariesReleaseTexturesOnDispose: results.every(result => result.disposed.textures === 0),
    orphanedSiblingsReleasedAfterFailure: results.slice(0, 4).every(result => result.afterFirst.textures === 0 && result.disposed.textures === 0),
    concurrentPeerRetainsSharedAtlas: concurrent.statuses.join(',') === 'rejected,fulfilled' && concurrent.diagnostics.textures === 1 && concurrent.diagnostics.actors === 1 && concurrent.disposedDuringLoad === 0 && concurrent.afterDispose.textures === 0,
    disposeDuringAcquisitionCannotResurrectGraph: disposedPending.texturesAtDispose === 2 && !disposedPending.settled.ok && disposedPending.settled.error.includes('disposed') && disposedPending.afterDispose.actors === 0 && disposedPending.afterDispose.textures === 0 && disposedPending.unhandled.length === 0,
    noUncaughtOrUnhandled: uncaught.length === 0 && results.every(result => result.tracking.unhandledRejections.length === 0),
  },
  results, concurrent, disposedPending, uncaught, runnerSha256: sha(await readFile(new URL(import.meta.url))),
};
await mkdir(outDir, { recursive: true });
await writeFile(new URL('verification.json', outDir), JSON.stringify(report, null, 2));
await browser.close();
assert.ok(Object.values(report.summary).every(Boolean), JSON.stringify(report.summary));
console.log(JSON.stringify(report.summary));
