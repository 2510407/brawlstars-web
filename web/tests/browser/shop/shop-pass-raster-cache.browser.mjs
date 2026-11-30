import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const here = fileURLToPath(new URL("../../", import.meta.url));
const base = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = resolve(process.env.BRAWL_OUTPUT ?? resolve(here, '../test-results/shop-pass-raster-cache-compiled-5182'));
const expectedAppEntryInput = process.env.BRAWL_EXPECTED_BUNDLE_SHA;
const expectedAppEntrySha = expectedAppEntryInput?.toLowerCase() === 'none' ? null
  : (expectedAppEntryInput ?? '824b8c8f99a25844c2e784eaaa7e167305fe323e1c70bd5d6009df9963c6bdf2').toLowerCase() || null;
const manifestPin = {
  path: process.env.BRAWL_PASS_RASTER_MANIFEST_PATH
    ?? '/assets/native/shop_pass_rasters/378595f41eab5ba66399d3efb07642a087bd0d9af3241297379007b953a26a0d/manifest.json',
  sha256: (process.env.BRAWL_PASS_RASTER_MANIFEST_SHA256
    ?? '971320df78fb02267a4fc73fb69e09b3e9ba91082f322c16772cb6d91fb946b1').toLowerCase(),
};
assert.equal(process.env.BRAWL_PASS_RASTER_MANIFEST_PATH === undefined,
  process.env.BRAWL_PASS_RASTER_MANIFEST_SHA256 === undefined,
  'Supply both adaptive manifest path and SHA-256, or neither');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const normalized = value => String(value ?? '').replaceAll('\\n', ' ').replaceAll('\u00a0', ' ').replace(/\s+/g, ' ').trim().toLocaleUpperCase('en-US');
const isCancelledMenuAudio = failure => failure.error === 'net::ERR_ABORTED' && [
  '/assets/audio/menu.ogg', '/assets/native/background_thunderfrogs/frog_stars_menu_music_01.ogg',
].some(path => failure.url.endsWith(path));
const viewports = [
  { name: '1600x900', width: 1600, height: 900 },
  { name: '1280x720', width: 1280, height: 720 },
];
const report = {
  status: 'running',
  base,
  manifestPin,
  expectedAppEntrySha256: expectedAppEntrySha,
  runnerSha256: sha(await readFile(new URL(import.meta.url))),
  scope: 'Two fresh viewport contexts verify the six cached source PNG blobs, authored placements, localized Pass labels/categories, route cleanup and post-Shop-entry actor-resource requests; a third fresh context verifies atomic failure and retry. This does not claim app-wide pixel identity, native global fidelity, FPS, or performance improvement.',
  methodLimits: [
    'PNG body SHA-256 and decoded RGBA SHA-256 are checked only for the six source portrait images.',
    'No full-screen or native screenshot pixel parity is inferred.',
    'No FPS or CPU/GPU improvement is inferred from this route test.',
  'The application entry SHA is compared with the frozen candidate unless BRAWL_EXPECTED_BUNDLE_SHA is overridden or cleared.',
  ],
  contexts: [],
};

await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const baseOrigin = new URL(base).origin;
let fatal = false;

function assertPinnedInput(manifest, path, bytes) {
  const source = manifest.sourceInputs?.find(input => input.path === path);
  assert.ok(source, `Manifest has no live source-input pin for ${path}`);
  assert.equal(sha(bytes), source.sha256, `Live source input differs from manifest pin: ${path}`);
  return source;
}

function expectedLocalizedLabels(manifest, game, texts, delivery) {
  const expected = [];
  const addTid = (path, tid) => {
    assert.equal(typeof texts[tid], 'string', `Missing localization ${tid}`);
    expected.push({ path, tid, value: normalized(texts[tid]) });
  };
  const portraits = new Map(manifest.portraits.map(portrait => [portrait.actorSource.id, portrait.actorSource]));
  addTid('panel_vault_pass/bp_vault_anim/skin_set_1/skin_set_name/name_txt', portraits.get('DeadMariachiMiamiVice').localizedTitleTid);
  addTid('panel_vault_pass/bp_vault_anim/skin_set_2/skin_set_name/name_txt', portraits.get('BullDudeMiamiVice').localizedTitleTid);
  for (const id of ['GeishaDefault', 'SamuraiDefault']) {
    const source = portraits.get(id);
    const owner = game.roster.find(row => row.id === source.brawlerId && row.character?.Name === source.characterName);
    assert.ok(owner, `Manifest actor owner is missing from game data: ${id}`);
    addTid(`${id === 'GeishaDefault' ? 'panel_vault_pass/bp_vault_anim/brawler_1' : 'panel_vault_pass/bp_vault_anim/brawler_2'}/brawler_name/name_txt`, owner.character.TID);
  }
  addTid('panel_vault_pass/bp_vault_anim/buddy_title/TID_VAULT_PURCHASE_SCREEN_BUDDIES_TITLE', 'TID_VAULT_PURCHASE_SCREEN_BUDDIES_TITLE');
  for (const [id, namePath, categoryPath] of [
    ['buffies_1437', 'panel_vault_pass/bp_vault_anim/buddy_2/brawler_name/name_txt', 'panel_vault_pass/bp_vault_anim/buddy_2/brawler_name/TID_ACCESSORY'],
    ['buffies_1436', 'panel_vault_pass/bp_vault_anim/buddy_1/buddy_name/name_txt', 'panel_vault_pass/bp_vault_anim/buddy_1/buddy_name/TID_ITEM_NAME_OVERCHARGE'],
  ]) {
    const source = portraits.get(id);
    const owner = game.roster.find(row => row.id === source.brawlerId && row.character?.Name === source.ownerCharacter);
    const cards = delivery.cards.filter(card => card.skinIndex === source.skinIndex);
    assert.ok(owner && cards.length === 1, `Buffie localization binding is unresolved: ${id}`);
    const category = cards[0].metaType === 13 ? 'GADGET' : cards[0].metaType === 15 ? 'SP' : cards[0].metaType === 16 ? 'HC' : null;
    assert.ok(category, `Unsupported Buffie category metaType: ${cards[0].metaType}`);
    const titleTid = `TID_${category}_BUDDY_PANEL_OFFER_TITLE`;
    const title = texts[titleTid];
    assert.ok(typeof title === 'string' && title.includes('<NAME>'), `Missing Buffie offer title ${titleTid}`);
    expected.push({ path: namePath, tid: titleTid, value: normalized(title.replaceAll('<NAME>', texts[owner.character.TID])) });
    const categoryTid = categoryPath.slice(categoryPath.lastIndexOf('/') + 1);
    addTid(categoryPath, categoryTid);
  }
  return expected;
}

async function captureApplicationEntry(page) {
  const sources = await page.locator('script[type="module"][src]').evaluateAll(nodes => nodes.map(node => node.getAttribute('src')).filter(Boolean));
  assert.ok(sources.length, 'No module entry script was found');
  const source = sources.find(path => /\/assets\/index-[\w-]+\.js(?:\?|$)/.test(path))
    ?? sources.find(path => !path.includes('/@vite/client')) ?? sources[0];
  const url = new URL(source, base).href;
  const response = await page.request.get(url);
  assert.equal(response.status(), 200, `Application module entry failed: ${url}`);
  const body = await response.body();
  const entry = { url, sha256: sha(body), expectedSha256: expectedAppEntrySha,
    matchesExpected: expectedAppEntrySha === null ? null : sha(body) === expectedAppEntrySha,
    identityClaim: expectedAppEntrySha === null ? 'observed entry only; no external SHA pin supplied' : 'compared with BRAWL_EXPECTED_BUNDLE_SHA' };
  if (expectedAppEntrySha !== null) assert.equal(entry.sha256, expectedAppEntrySha, 'Application entry differs from requested compiled-entry pin');
  return entry;
}

async function readPinnedJson(page, path, expectedSha256) {
  const response = await page.request.get(new URL(path, base).href);
  assert.equal(response.status(), 200, `Metadata request failed: ${path}`);
  const bytes = await response.body();
  assert.equal(sha(bytes), expectedSha256, `Metadata bytes changed: ${path}`);
  return JSON.parse(bytes.toString('utf8'));
}

async function captureBlobPortraits(page, manifest, contextName, round) {
  const entries = await page.evaluate(async () => {
    const images = [...document.querySelectorAll('.native-shop-pass-banner image[href^="blob:"]')];
    const digest = async data => [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))]
      .map(value => value.toString(16).padStart(2, '0')).join('');
    const rows = [];
    for (const image of images) {
      const href = image.getAttribute('href');
      const response = await fetch(href);
      if (!response.ok) throw new Error(`Could not fetch cached portrait Blob: ${response.status}`);
      const blob = await response.blob();
      const pngBytes = await blob.arrayBuffer();
      const bitmap = await createImageBitmap(blob);
      const width = bitmap.width;
      const height = bitmap.height;
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('Canvas 2D context is unavailable for RGBA verification');
      context.drawImage(bitmap, 0, 0);
      bitmap.close();
      const rgbaView = context.getImageData(0, 0, canvas.width, canvas.height).data;
      const rgba = rgbaView.buffer.slice(rgbaView.byteOffset, rgbaView.byteOffset + rgbaView.byteLength);
      rows.push({
        graphPath: image.closest('[data-native-path]')?.getAttribute('data-native-path') ?? null,
        href,
        blobType: blob.type,
        pngSha256: await digest(pngBytes),
        rgbaSha256: await digest(rgba),
        width,
        height,
        placement: {
          x: Number(image.getAttribute('x')),
          y: Number(image.getAttribute('y')),
          width: Number(image.getAttribute('width')),
          height: Number(image.getAttribute('height')),
        },
      });
    }
    return rows;
  });
  assert.equal(entries.length, 6, `${contextName}/${round}: expected six Blob PNGs`);
  const expectedByPath = new Map(manifest.portraits.map(portrait => [portrait.graphPath, portrait]));
  assert.equal(new Set(entries.map(entry => entry.graphPath)).size, 6, `${contextName}/${round}: duplicate or missing graph paths`);
  for (const entry of entries) {
    const expected = expectedByPath.get(entry.graphPath);
    assert.ok(expected, `${contextName}/${round}: unexpected portrait source path ${entry.graphPath}`);
    assert.equal(entry.blobType, 'image/png', `${entry.graphPath}: Blob type`);
    assert.equal(entry.pngSha256, expected.image.sha256, `${entry.graphPath}: encoded PNG SHA-256`);
    assert.equal(entry.rgbaSha256, expected.image.rgbaSha256, `${entry.graphPath}: decoded RGBA SHA-256`);
    assert.equal(entry.width, expected.image.width, `${entry.graphPath}: decoded width`);
    assert.equal(entry.height, expected.image.height, `${entry.graphPath}: decoded height`);
    assert.deepEqual(entry.placement, expected.placement, `${entry.graphPath}: SVG image placement`);
    const density = expected.image.samplingDensity ?? 1;
    const idealPixelRatio = expected.image.idealPixelRatio ?? 1;
    assert.ok(Number.isFinite(density) && density > 0, `${entry.graphPath}: invalid raster sampling density`);
    assert.equal(idealPixelRatio, density, `${entry.graphPath}: sampling density and ideal pixel ratio differ`);
    assert.equal(entry.width, Math.floor(entry.placement.width * density), `${entry.graphPath}: physical PNG width differs from logical placement density`);
    assert.equal(entry.height, Math.floor(entry.placement.height * density), `${entry.graphPath}: physical PNG height differs from logical placement density`);
    entry.samplingDensity = density;
    entry.idealPixelRatio = idealPixelRatio;
  }
  return entries;
}

async function verifyLocalizedLabels(page, expected, contextName, round) {
  const checked = [];
  for (const label of expected) {
    const locator = page.locator(`[data-native-path="${label.path}"]`);
    assert.equal(await locator.count(), 1, `${contextName}/${round}: expected one text node at ${label.path}`);
    const actualText = await locator.evaluate(node => {
      const text = node.querySelector('text');
      if (!text) return node.textContent ?? '';
      return [...text.children].map(line => line.textContent ?? '').join(' ');
    });
    assert.equal(normalized(actualText), label.value, `${contextName}/${round}: localized text mismatch at ${label.path}`);
    checked.push({ path: label.path, tid: label.tid, text: actualText, normalized: normalized(actualText) });
  }
  return checked;
}

async function closeShopAndVerifyCleanup(page, blobUrls, contextName, round, cleanupProbe) {
  await page.locator('.native-shop [data-action="close"]').click();
  await page.waitForSelector('.native-home');
  assert.equal(await page.locator('.native-shop').count(), 0, `${contextName}/${round}: Shop remained mounted after close`);
  assert.equal(await page.locator('.native-shop-pass-banner').count(), 0, `${contextName}/${round}: Pass banner remained mounted after close`);
  cleanupProbe.active = true;
  for (const url of blobUrls) cleanupProbe.urls.add(url);
  let oldUrlsRejected;
  try {
    oldUrlsRejected = await page.evaluate(async urls => Promise.all(urls.map(async href => {
      try { const response = await fetch(href); return !response.ok; }
      catch { return true; }
    })), blobUrls);
    await new Promise(resolveDelay => setTimeout(resolveDelay, 120));
  } finally { cleanupProbe.active = false; }
  assert.ok(oldUrlsRejected.every(Boolean), `${contextName}/${round}: one or more portrait Blob URLs stayed usable after close`);
  const expectedRevocationRequestFailures = cleanupProbe.requestFailures.splice(0);
  const expectedRevocationConsoleMessages = cleanupProbe.consoleMessages.splice(0);
  assert.equal(expectedRevocationRequestFailures.length, blobUrls.length,
    `${contextName}/${round}: expected a failed fetch for each revoked Blob URL`);
  assert.equal(expectedRevocationConsoleMessages.length, blobUrls.length,
    `${contextName}/${round}: expected browser diagnostics for each revoked Blob URL probe`);
  return { oldUrlCount: blobUrls.length, allOldUrlsRejectedAfterClose: true,
    exactRevokedBlobUrlsProbed: [...blobUrls],
    expectedRevocationRequestFailures,
    expectedRevocationConsoleMessages };
}

for (const viewport of viewports) {
  const contextResult = {
    viewport,
    status: 'running',
    stages: [],
    errors: [],
    warnings: [],
    requestFailures: [],
    failedResponses: [],
    shopEntryResourceRequests: [],
    appEntry: null,
    rounds: [],
  };
  let context;
  let page;
  let stage = 'create-context';
  let shopEntry = false;
  const cleanupProbe = { active: false, urls: new Set(), requestFailures: [], consoleMessages: [] };
  let captureResponseTasks = [];
  const capturedSourceResponses = new Map();
  const capturePaths = new Set([manifestPin.path]);
  try {
    context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height } });
    page = await context.newPage();
    page.setDefaultTimeout(60000);
    page.on('pageerror', error => contextResult.errors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error') {
        if (cleanupProbe.active && message.text().includes('net::ERR_FILE_NOT_FOUND')) cleanupProbe.consoleMessages.push(message.text());
        else contextResult.errors.push(message.text());
      }
      else if (message.type() === 'warning') contextResult.warnings.push(message.text());
    });
    page.on('requestfailed', request => {
      const failure = { url: request.url(), error: request.failure()?.errorText ?? null };
      if (cleanupProbe.active && cleanupProbe.urls.has(failure.url) && failure.error === 'net::ERR_FILE_NOT_FOUND') {
        cleanupProbe.requestFailures.push(failure);
      } else if (isCancelledMenuAudio(failure)) {
        (contextResult.benignAbortedRequests ??= []).push(failure);
      } else contextResult.requestFailures.push(failure);
    });
    page.on('request', request => {
      if (!shopEntry) return;
      const url = new URL(request.url());
      if (url.origin !== baseOrigin) return;
      const path = url.pathname;
      if (/\.(?:glb|mtx|sctx)(?:$|\.)/i.test(path)
        || /\/(?:models?|resources)\//i.test(path)) {
        contextResult.shopEntryResourceRequests.push({ url: request.url(), resourceType: request.resourceType() });
      }
    });
    page.on('response', response => {
      if (response.status() >= 400) contextResult.failedResponses.push({ url: response.url(), status: response.status() });
      const url = new URL(response.url());
      if (!shopEntry || url.origin !== baseOrigin || !capturePaths.has(url.pathname)) return;
      const task = (async () => {
        const bytes = await response.body();
        const item = { path: url.pathname, status: response.status(), contentType: response.headers()['content-type'] ?? null, sha256: sha(bytes), bytes: bytes.length };
        const prior = capturedSourceResponses.get(url.pathname);
        if (prior) assert.equal(prior.sha256, item.sha256, `Repeated source response changed: ${url.pathname}`);
        else capturedSourceResponses.set(url.pathname, item);
      })();
      captureResponseTasks.push(task);
    });
    await page.addInitScript(() => localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({
      version: 1, selected: 'colt', music: false, sound: false,
    })));

    stage = 'open-home';
    contextResult.stages.push(stage);
    const homeStarted = Date.now();
    const homeResponse = await page.goto(base, { waitUntil: 'domcontentloaded' });
    assert.equal(homeResponse?.status(), 200, `Home response failed for ${base}`);
    await page.waitForSelector('.native-home');
    contextResult.appReadyMs = Date.now() - homeStarted;
    contextResult.serverReleaseHeader = homeResponse?.headers()['x-verified-release'] ?? null;
    contextResult.appEntry = await captureApplicationEntry(page);

    stage = 'load-fixed-manifest-and-localization-metadata';
    contextResult.stages.push(stage);
    const manifestResponse = await page.request.get(new URL(manifestPin.path, base).href);
    assert.equal(manifestResponse.status(), 200, 'Fixed raster manifest is unavailable');
    const manifestBytes = await manifestResponse.body();
    assert.equal(sha(manifestBytes), manifestPin.sha256, 'Fixed raster manifest SHA-256 mismatch');
    const manifest = JSON.parse(manifestBytes.toString('utf8'));
    contextResult.manifest = { path: manifestPin.path, sha256: sha(manifestBytes), portraitCount: manifest.portraits?.length,
      instrumentedChunk: manifest.renderer?.instrumentedChunk ?? null };
    assert.equal(manifest.schemaVersion, 1);
    assert.equal(manifest.renderer.bundleSha256, '80aae55be800023afe7f33fc5a443b4df6d8ee0f493a0859719fb30dae2a9b04', 'Raster source renderer pin changed');
    assert.equal(manifest.sourceGraph.path, '/assets/native/vault_pass_screen/ui.json');
    assert.equal(manifest.sourceGraph.root, 'panel_vault_pass');
    assert.equal(manifest.sourceGraph.rootId, 3261);
    assert.equal(manifest.portraits.length, 6);
    for (const portrait of manifest.portraits) capturePaths.add(portrait.image.path);

    const textsPin = assertPinnedInput(manifest, '/assets/native/texts.json', await (await page.request.get(new URL('/assets/native/texts.json', base).href)).body());
    const gamePin = assertPinnedInput(manifest, '/assets/game-data.json', await (await page.request.get(new URL('/assets/game-data.json', base).href)).body());
    const deliveryPin = assertPinnedInput(manifest, '/assets/native/buffies/delivery.json', await (await page.request.get(new URL('/assets/native/buffies/delivery.json', base).href)).body());
    const [texts, game, delivery] = await Promise.all([
      readPinnedJson(page, textsPin.path, textsPin.sha256),
      readPinnedJson(page, gamePin.path, gamePin.sha256),
      readPinnedJson(page, deliveryPin.path, deliveryPin.sha256),
    ]);
    const expectedLabels = expectedLocalizedLabels(manifest, game, texts, delivery);
    contextResult.localizationSourcePins = [textsPin, gamePin, deliveryPin];

    stage = 'open-shop';
    contextResult.stages.push(stage);
    shopEntry = true;
    await page.locator('[data-action=shop]').click();
    await page.waitForSelector('.native-shop');

    const acquireRound = async roundName => {
      stage = `${roundName}-open-season-tab`;
      contextResult.stages.push(stage);
      const clickStarted = Date.now();
      await page.locator('[data-action="shop-tab:Season"]').click();
      stage = `${roundName}-wait-six-blob-pngs`;
      contextResult.stages.push(stage);
      await page.waitForFunction(() => document.querySelectorAll('.native-shop-pass-banner image[href^="blob:"]').length === 6, undefined, { timeout: 60000 });
      const readyMs = Date.now() - clickStarted;
      const portraits = await captureBlobPortraits(page, manifest, viewport.name, roundName);
      const labels = await verifyLocalizedLabels(page, expectedLabels, viewport.name, roundName);
      const urls = portraits.map(portrait => portrait.href);
      return { round: roundName, clickToSixBlobsReadyMs: readyMs, portraits, urls, localizedLabels: labels };
    };

    const first = await acquireRound('initial');
    contextResult.rounds.push({ round: first.round, clickToSixBlobsReadyMs: first.clickToSixBlobsReadyMs,
      portraits: first.portraits.map(({ href, ...portrait }) => portrait), localizedLabels: first.localizedLabels });
    await page.screenshot({ path: resolve(output, `shop-pass-${viewport.name}.png`), fullPage: false });
    await Promise.all(captureResponseTasks);
    for (const portrait of manifest.portraits) {
      const response = capturedSourceResponses.get(portrait.image.path);
      assert.ok(response, `The app did not request its pinned portrait PNG: ${portrait.image.path}`);
      assert.equal(response.status, 200, `Portrait HTTP status: ${portrait.image.path}`);
      assert.equal(response.sha256, portrait.image.sha256, `App portrait response bytes changed: ${portrait.image.path}`);
      assert.equal(response.contentType?.split(';')[0], 'image/png', `Portrait response MIME type: ${portrait.image.path}`);
    }
    const manifestResponseProof = capturedSourceResponses.get(manifestPin.path);
    assert.ok(manifestResponseProof, 'The app did not request its pinned raster manifest');
    assert.equal(manifestResponseProof.sha256, manifestPin.sha256);
    contextResult.applicationSourceResponses = [...capturedSourceResponses.values()].sort((a, b) => a.path.localeCompare(b.path));

    stage = 'close-first-route-and-check-blob-cleanup';
    contextResult.stages.push(stage);
    first.cleanup = await closeShopAndVerifyCleanup(page, first.urls, viewport.name, 'initial', cleanupProbe);

    stage = 'reopen-shop-and-season';
    contextResult.stages.push(stage);
    shopEntry = true;
    await page.locator('[data-action=shop]').click();
    await page.waitForSelector('.native-shop');
    const reopened = await acquireRound('reopen');
    assert.ok(reopened.urls.every(url => !first.urls.includes(url)), 'Reopened Pass reused a revoked portrait URL');
    contextResult.rounds.push({ round: reopened.round, clickToSixBlobsReadyMs: reopened.clickToSixBlobsReadyMs,
      portraits: reopened.portraits.map(({ href, ...portrait }) => portrait), localizedLabels: reopened.localizedLabels,
      freshBlobUrlsComparedWithInitial: true });
    reopened.cleanup = await closeShopAndVerifyCleanup(page, reopened.urls, viewport.name, 'reopen', cleanupProbe);

    assert.deepEqual(contextResult.errors, [], `${viewport.name}: browser errors`);
    assert.deepEqual(contextResult.requestFailures, [], `${viewport.name}: failed requests`);
    assert.deepEqual(contextResult.failedResponses, [], `${viewport.name}: HTTP errors`);
    assert.deepEqual(contextResult.shopEntryResourceRequests, [], `${viewport.name}: unexpected model/material/texture request after Shop entry`);
    contextResult.resourcePolicy = {
      allowedAfterShopEntry: 'metadata JSON, the fixed manifest, and six cached PNGs',
      forbiddenRequestCount: 0,
      forbiddenRequests: [],
    };
    contextResult.cleanup = { initial: first.cleanup, reopen: reopened.cleanup };
    contextResult.status = 'passed';
  } catch (error) {
    fatal = true;
    contextResult.status = 'failed';
    contextResult.failureStage = stage;
    contextResult.failure = String(error.stack ?? error);
    if (page) {
      try { contextResult.failureUrl = page.url(); } catch {}
      try {
        const html = await page.locator('.native-shop-pass-banner, .native-shop, .native-home').first().evaluate(node => node.outerHTML);
        const htmlPath = resolve(output, `failure-${viewport.name}.html`);
        await writeFile(htmlPath, html);
        contextResult.failureHtml = htmlPath;
      } catch {}
      try {
        const screenshotPath = resolve(output, `failure-${viewport.name}.png`);
        await page.screenshot({ path: screenshotPath, fullPage: false });
        contextResult.failureScreenshot = screenshotPath;
      } catch {}
    }
  } finally {
    await Promise.allSettled(captureResponseTasks);
    await context?.close();
    report.contexts.push(contextResult);
  }
}

const corruptionResult = {
  viewport: { name: '1600x900-corruption-retry', width: 1600, height: 900 },
  status: 'running',
  stages: [],
  pageErrors: [],
  consoleErrors: [],
  requestFailures: [],
  failedResponses: [],
  appEntry: null,
};
let corruptionContext;
let corruptionPage;
let corruptionStage = 'create-context';
try {
  corruptionContext = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  corruptionPage = await corruptionContext.newPage();
  corruptionPage.setDefaultTimeout(60000);
  corruptionPage.on('pageerror', error => corruptionResult.pageErrors.push(error.message));
  corruptionPage.on('console', message => { if (message.type() === 'error') corruptionResult.consoleErrors.push(message.text()); });
  corruptionPage.on('requestfailed', request => {
    const failure = { url: request.url(), error: request.failure()?.errorText ?? null };
    if (isCancelledMenuAudio(failure)) (corruptionResult.benignAbortedRequests ??= []).push(failure);
    else corruptionResult.requestFailures.push(failure);
  });
  corruptionPage.on('response', response => { if (response.status() >= 400) corruptionResult.failedResponses.push({ url: response.url(), status: response.status() }); });
  await corruptionPage.addInitScript(() => localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({
    version: 1, selected: 'colt', music: false, sound: false,
  })));

  corruptionStage = 'open-home-and-check-candidate-entry';
  corruptionResult.stages.push(corruptionStage);
  const homeResponse = await corruptionPage.goto(base, { waitUntil: 'domcontentloaded' });
  assert.equal(homeResponse?.status(), 200, 'Corruption context home response failed');
  await corruptionPage.waitForSelector('.native-home');
  corruptionResult.appEntry = await captureApplicationEntry(corruptionPage);

  corruptionStage = 'load-pinned-manifest';
  corruptionResult.stages.push(corruptionStage);
  const manifestBytes = await (await corruptionPage.request.get(new URL(manifestPin.path, base).href)).body();
  assert.equal(sha(manifestBytes), manifestPin.sha256, 'Corruption context manifest SHA mismatch');
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
  assert.equal(manifest.portraits.length, 6);
  const firstRasterPath = manifest.portraits[0].image.path;

  corruptionStage = 'inject-corrupt-first-png-and-delay-siblings';
  corruptionResult.stages.push(corruptionStage);
  const firstAttemptPaths = new Set();
  const firstAttemptSettled = new Set();
  let firstBatchRemaining = manifest.portraits.length;
  let injectedCorruption = false;
  await corruptionPage.route('**/assets/native/shop_pass_rasters/**/*.png', async route => {
    const pathname = new URL(route.request().url()).pathname;
    if (!manifest.portraits.some(portrait => portrait.image.path === pathname)) return route.continue();
    firstAttemptPaths.add(pathname);
    const initialBatchRequest = firstBatchRemaining > 0;
    if (initialBatchRequest) firstBatchRemaining -= 1;
    if (initialBatchRequest && pathname === firstRasterPath && !injectedCorruption) {
      injectedCorruption = true;
      await route.fulfill({ status: 200, contentType: 'image/png', headers: { 'cache-control': 'no-store' }, body: Buffer.from('deliberately-corrupt-png') });
    } else if (initialBatchRequest) {
      await new Promise(resolveDelay => setTimeout(resolveDelay, 180));
      await route.continue();
    } else {
      await route.continue();
    }
    firstAttemptSettled.add(pathname);
  });

  corruptionStage = 'open-shop-and-trigger-failed-acquisition';
  corruptionResult.stages.push(corruptionStage);
  await corruptionPage.locator('[data-action=shop]').click();
  await corruptionPage.waitForSelector('.native-shop');
  await corruptionPage.locator('[data-action="shop-tab:Season"]').click();
  await corruptionPage.waitForFunction(() => document.querySelectorAll('.native-shop-pass-banner image[href^="blob:"]').length === 0);
  const settledDeadline = Date.now() + 60000;
  while (firstAttemptSettled.size < manifest.portraits.length && Date.now() < settledDeadline) {
    await new Promise(resolveDelay => setTimeout(resolveDelay, 20));
  }
  assert.equal(firstAttemptSettled.size, 6, 'Not all sibling PNG requests settled after the injected failure');
  await new Promise(resolveDelay => setTimeout(resolveDelay, 100));
  corruptionResult.failureAttempt = {
    injectedPath: firstRasterPath,
    injectedCorruptPng: injectedCorruption,
    settledPortraitPaths: [...firstAttemptSettled].sort(),
    partialBlobImageCount: await corruptionPage.locator('.native-shop-pass-banner image[href^="blob:"]').count(),
    handledApplicationErrors: corruptionResult.consoleErrors.filter(message => message.includes('Shop pass portraits could not be rendered')),
  };
  assert.equal(injectedCorruption, true, 'The corrupt PNG response was not injected');
  assert.equal(corruptionResult.failureAttempt.partialBlobImageCount, 0, 'A partial cached portrait set was installed after failure');
  assert.ok(corruptionResult.failureAttempt.handledApplicationErrors.length >= 1, 'The application did not report the rejected cache acquisition');
  assert.deepEqual(corruptionResult.pageErrors, [], 'Corrupt cache response caused an unhandled page error');

  corruptionStage = 'close-reopen-and-retry';
  corruptionResult.stages.push(corruptionStage);
  await corruptionPage.locator('.native-shop [data-action="close"]').click();
  await corruptionPage.waitForSelector('.native-home');
  await corruptionPage.locator('[data-action=shop]').click();
  await corruptionPage.waitForSelector('.native-shop');
  const retryStarted = Date.now();
  await corruptionPage.locator('[data-action="shop-tab:Season"]').click();
  await corruptionPage.waitForFunction(() => document.querySelectorAll('.native-shop-pass-banner image[href^="blob:"]').length === 6);
  corruptionResult.retryClickToSixBlobsReadyMs = Date.now() - retryStarted;
  corruptionResult.retryPortraits = await captureBlobPortraits(corruptionPage, manifest, '1600x900-corruption-retry', 'retry');
  assert.deepEqual(corruptionResult.pageErrors, [], 'Retry caused an unhandled page error');
  assert.deepEqual(corruptionResult.requestFailures, [], 'Cache retry had failed network requests');
  assert.deepEqual(corruptionResult.failedResponses, [], 'Cache retry had failed HTTP responses');
  corruptionResult.retryConsoleErrors = corruptionResult.consoleErrors.filter(message => !message.includes('Shop pass portraits could not be rendered'));
  assert.deepEqual(corruptionResult.retryConsoleErrors, [], 'Retry emitted an unexpected console error');
  corruptionResult.status = 'passed';
} catch (error) {
  fatal = true;
  corruptionResult.status = 'failed';
  corruptionResult.failureStage = corruptionStage;
  corruptionResult.failure = String(error.stack ?? error);
  if (corruptionPage) {
    try { corruptionResult.failureUrl = corruptionPage.url(); } catch {}
    try {
      const html = await corruptionPage.locator('.native-shop-pass-banner, .native-shop, .native-home').first().evaluate(node => node.outerHTML);
      const htmlPath = resolve(output, 'failure-corruption-retry.html');
      await writeFile(htmlPath, html);
      corruptionResult.failureHtml = htmlPath;
    } catch {}
    try {
      const screenshotPath = resolve(output, 'failure-corruption-retry.png');
      await corruptionPage.screenshot({ path: screenshotPath, fullPage: false });
      corruptionResult.failureScreenshot = screenshotPath;
    } catch {}
  }
} finally {
  await corruptionContext?.close();
  await browser.close();
  report.corruptionRetry = corruptionResult;
}

report.status = fatal || report.contexts.some(context => context.status !== 'passed') || report.corruptionRetry.status !== 'passed' ? 'failed' : 'passed';
report.output = output;
await writeFile(resolve(output, 'runner.mjs'), await readFile(new URL(import.meta.url)));
await writeFile(resolve(output, 'verification.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
if (report.status !== 'passed') process.exitCode = 1;
