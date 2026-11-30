import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = path.resolve(fileURLToPath(new URL("../../", import.meta.url)), '../..');
const BASE_URL = process.env.BRAWL_URL ?? 'http://127.0.0.1:5173';
const OUTPUT = path.resolve(process.env.BRAWL_OUTPUT ?? path.join(ROOT, 'research/verification/profile-actor-layer-single-svg-20261129'));
const SOURCE_ROOT = path.resolve(process.env.BRAWL_SOURCE_ROOT ?? path.join(ROOT, 'web/src'));
const WIDTH = 1600, HEIGHT = 900;
const GRAPH = path.join(ROOT, 'web/public/assets/native/profile/ui.json');
const SOURCE_FILES = [
  'ui/profile/profile-actor-layer.ts', 'ui/profile/native-profile.ts', 'ui/core/native.ts', 'ui/core/native-viewport.ts', 'ui/shell/app.ts', 'style.css',
];
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const report = {
  status: 'running', url: BASE_URL, output: OUTPUT,
  fixture: 'Source profile SVG with transparent/magenta foreignObject at the native hero_ph draw-order location',
  pixelCases: [], browserErrors: [], failedResponses: [], lifecycle: [], sourceHashes: {},
  primaryRendererActorIdentity: [],
  source: {}, limits: [
    'The pixel fixture does not render a model, actor, camera, or WebGL content.',
    'Magenta is a test-only opaque canvas fill used to reveal the source SVG mask.',
    'Browser resize results are not Android resize observations.',
  ],
};

await mkdir(OUTPUT, { recursive: true });
const graphBytes = await readFile(GRAPH);
const graph = JSON.parse(graphBytes.toString('utf8'));
const rootClip = graph.clips[graph.exports.popup_profile];
const cardSlot = rootClip.names.indexOf('battle_card');
assert.ok(cardSlot >= 0);
const cardId = rootClip.children[cardSlot], cardClip = graph.clips[cardId];
const heroSlot = cardClip.names.indexOf('hero_item');
assert.ok(heroSlot >= 0);
const cardFrames = Object.entries(cardClip.labels).sort((a, b) => a[1] - b[1]);
const rootFrames = Object.entries(rootClip.labels).sort((a, b) => a[1] - b[1]);
assert.equal(cardClip.frames.length, 3, 'Inspect source before changing frame coverage');
assert.equal(rootClip.frames.length, 2, 'Inspect source before changing frame coverage');
assert.equal(rootFrames.length, 2);
assert.equal(cardFrames.length, 3);
const youFrame = cardClip.frames[cardClip.labels.you];
const maskModifier = childId => graph.modifiers[String(childId)] ?? graph.modifiers[childId];
const captureIndex = youFrame.findIndex(entry => maskModifier(cardClip.children[entry[0]]) === 38);
assert.ok(captureIndex >= 0, 'The source actor mask capture marker is missing');
const capturedEntry = youFrame[captureIndex + 1];
const maskStartEntry = youFrame[captureIndex + 2];
assert.equal(maskModifier(cardClip.children[maskStartEntry[0]]), 39);
assert.ok(youFrame.some((entry, index) => index > captureIndex && maskModifier(cardClip.children[entry[0]]) === 40));
const captureClip = graph.clips[cardClip.children[capturedEntry[0]]];
const maskShapeEntry = captureClip.frames[0][0];
const maskShapeId = captureClip.children[maskShapeEntry[0]];
assert.equal(maskShapeId, 90);
const maskShape = graph.shapes[String(maskShapeId)][0];
const maskSourceGeometry = {
  shapeId: maskShapeId,
  vertices: maskShape.vertices.map(vertex => [vertex[0], vertex[1]]),
  captureMatrix: graph.matrices[capturedEntry[1]],
  shapeMatrix: graph.matrices[maskShapeEntry[1]],
};
report.source = {
  sourceSha256: graph.source.sourceSha256,
  graphSha256: sha256(graphBytes),
  popupProfileExport: graph.exports.popup_profile,
  rootFrames: rootFrames.map(([label, index]) => ({ label, index })),
  battleCardFrames: cardFrames.map(([label, index]) => ({ label, index })),
  foreignObjectAnchor: 'popup_profile/battle_card/hero_item/hero_area/hero_ph',
};
report.sourceHashes = Object.fromEntries(await Promise.all(SOURCE_FILES.map(async name => [name, sha256(await readFile(path.join(SOURCE_ROOT, name)))])));

const browser = await chromium.launch({ headless: true });
try {
  const base = new globalThis.URL(BASE_URL);
  const fixtureUrl = new URL('/__profile_actor_layer_single_svg__', base.origin).href;
  const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(45000);
  page.on('pageerror', error => report.browserErrors.push(error.message));
  page.on('response', response => {
    if (response.status() >= 400 && !response.url().endsWith('/favicon.ico')) report.failedResponses.push(`${response.status()} ${response.url()}`);
  });
  await page.route(fixtureUrl, route => route.fulfill({
    status: 200, contentType: 'text/html; charset=utf-8',
    body: `<!doctype html><html><head><meta charset="utf-8"><base href="${base.origin}/"><link rel="stylesheet" href="/src/style.css"><style>html,body{width:100%;height:100%;margin:0;overflow:hidden}#stage{position:fixed;inset:0;overflow:hidden}.native-profile-art{position:absolute;inset:0}.native-profile-art>svg{display:block;width:100%;height:100%}</style></head><body><div class="native-profile" id="stage"><div class="native-profile-art" id="art"></div></div><script type="module" src="/tests/fixtures/profile-actor-layer-single-svg.fixture.ts"></script></body></html>`,
  }));
  await page.goto(fixtureUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__profileActorFixture?.ready === true);

  const rootNames = rootFrames.map(([label]) => label);
  const cardNames = cardFrames.map(([label]) => label);
  for (const rootName of rootNames) {
    for (const cardName of cardNames) {
      const fileTag = `${rootName}-${cardName}`.replace(/[^a-zA-Z0-9_-]/g, '-');
      const paths = {
        original: path.join(OUTPUT, `${fileTag}-original.png`),
        transparent: path.join(OUTPUT, `${fileTag}-transparent-foreignobject.png`),
      };
      await page.evaluate(async ({ rootName, cardName }) => window.__profileActorFixture.render(rootName, cardName, 'none'), { rootName, cardName });
      await page.evaluate(() => window.__profileActorFixture.decodeImages());
      await page.locator('#stage').screenshot({ path: paths.original, omitBackground: true });
      await page.evaluate(async ({ rootName, cardName }) => window.__profileActorFixture.render(rootName, cardName, 'transparent'), { rootName, cardName });
      await page.evaluate(() => window.__profileActorFixture.decodeImages());
      await page.locator('#stage').screenshot({ path: paths.transparent, omitBackground: true });
      report.pixelCases.push({
        frame: `${rootName}/${cardName}`,
        original: path.relative(ROOT, paths.original).replaceAll('\\', '/'),
        originalSha256: sha256(await readFile(paths.original)),
        transparent: path.relative(ROOT, paths.transparent).replaceAll('\\', '/'),
        transparentSha256: sha256(await readFile(paths.transparent)),
      });
    }
  }

  const maskPath = path.join(OUTPUT, 'your_profile-you-magenta-mask.png');
  await page.evaluate(() => window.__profileActorFixture.render('your_profile', 'you', 'magenta'));
  await page.evaluate(() => window.__profileActorFixture.decodeImages());
  await page.locator('#stage').screenshot({ path: maskPath, omitBackground: true });
  report.maskProbe = {
    path: path.relative(ROOT, maskPath).replaceAll('\\', '/'),
    sha256: sha256(await readFile(maskPath)),
    expectedSourceMask: { modifierCapture: 38, modifierBegin: 39, modifierEnd: 40, ...maskSourceGeometry },
  };
  report.maskProbe.screenPolygon = await page.evaluate(source => {
    const card = document.querySelector('#stage [data-native-path="popup_profile/battle_card"]');
    const ctm = card instanceof SVGGraphicsElement ? card.getScreenCTM() : null;
    if (!ctm) throw new Error('Could not read battle-card screen matrix for the authored mask');
    const world = new DOMMatrix([ctm.a, ctm.b, ctm.c, ctm.d, ctm.e, ctm.f])
      .multiply(new DOMMatrix(source.captureMatrix)).multiply(new DOMMatrix(source.shapeMatrix));
    return source.vertices.map(([x, y]) => {
      const point = new DOMPoint(x, y).matrixTransform(world);
      return [point.x, point.y];
    });
  }, maskSourceGeometry);

  await page.close();

  const app = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  app.setDefaultTimeout(60000);
  report.lifecycleEnvironment = await app.evaluate(() => ({ isMobileViewport: matchMedia('(pointer: coarse)').matches, maxTouchPoints: navigator.maxTouchPoints }));
  assert.ok(report.lifecycleEnvironment.maxTouchPoints > 0, 'The resize lifecycle browser context must expose touch input');
  app.on('pageerror', error => report.browserErrors.push(`app: ${error.message}`));
  app.on('response', response => {
    if (response.status() >= 400 && !response.url().endsWith('/favicon.ico')) report.failedResponses.push(`app: ${response.status()} ${response.url()}`);
  });
  await app.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await app.waitForSelector('.native-home');
  await app.locator('.native-home [data-action="profile"]').first().click();
  await app.waitForFunction(() => {
    const canvas = document.querySelector('#game');
    return !!canvas?.parentElement?.matches('foreignObject[data-profile-actor]')
      && !!document.querySelector('dialog.native-profile[open] [data-native-path="popup_profile/battle_card/hero_item/hero_area"]');
  });
  const initialActor = await app.evaluate(() => {
    const actors = window.__brawl?.renderer?.resultActors;
    const actor = actors?.[0];
    if (!actor) throw new Error('DEV profile did not create a primary renderer result actor');
    window.__profilePrimaryActorIdentity = actor;
    return { actorCount: actors.length, primaryPresent: true };
  });
  assert.equal(initialActor.primaryPresent, true);
  report.primaryRendererActorIdentity.push({ phase: 'profile-open', ...initialActor });

  const assertPrimaryActorIdentity = async phase => {
    const identity = await app.evaluate(() => ({
      primaryPresent: !!window.__brawl?.renderer?.resultActors?.[0],
      sameObject: !!window.__profilePrimaryActorIdentity
        && window.__brawl?.renderer?.resultActors?.[0] === window.__profilePrimaryActorIdentity,
      actorCount: window.__brawl?.renderer?.resultActors?.length ?? 0,
    }));
    assert.equal(identity.primaryPresent, true, `${phase}: primary renderer actor was removed`);
    assert.equal(identity.sameObject, true, `${phase}: profile update replaced the primary renderer actor`);
    report.primaryRendererActorIdentity.push({ phase, ...identity });
  };

  const inspect = async (expectedWidth, expectedHeight) => {
    const row = await app.evaluate(() => {
      const canvas = document.querySelector('#game');
      const layer = canvas?.parentElement;
      const area = document.querySelector('dialog.native-profile[open] [data-native-path="popup_profile/battle_card/hero_item/hero_area"]');
      const rect = canvas?.getBoundingClientRect();
      const layerRect = layer?.getBoundingClientRect();
      const ctm = layer instanceof SVGGraphicsElement ? layer.getScreenCTM() : null;
      return {
        viewport: [innerWidth, innerHeight],
        canvas: canvas ? {
          parentTag: layer?.tagName ?? null,
          parentDataset: layer?.getAttribute('data-profile-actor') ?? null,
          widthAttribute: canvas.width, heightAttribute: canvas.height,
          clientWidth: canvas.clientWidth, clientHeight: canvas.clientHeight,
          rect: rect ? [rect.left, rect.top, rect.width, rect.height] : null,
          position: getComputedStyle(canvas).position,
          clipPath: getComputedStyle(canvas).clipPath,
        } : null,
        layer: layer ? {
          width: Number(layer.getAttribute('width')), height: Number(layer.getAttribute('height')),
          rect: layerRect ? [layerRect.left, layerRect.top, layerRect.width, layerRect.height] : null,
          transform: layer.getAttribute('transform'),
          screenCTM: ctm ? [ctm.a, ctm.b, ctm.c, ctm.d, ctm.e, ctm.f] : null,
          childCount: layer.childElementCount,
        } : null,
        areaFound: !!area,
        actorLayerCount: document.querySelectorAll('dialog.native-profile[open] foreignObject[data-profile-actor]').length,
      };
    });
    assert.ok(row.canvas, `${expectedWidth}x${expectedHeight}: #game missing`);
    assert.equal(row.canvas.parentTag.toLowerCase(), 'foreignobject');
    assert.equal(row.canvas.parentDataset, '');
    assert.deepEqual(row.viewport, [expectedWidth, expectedHeight]);
    assert.deepEqual([row.canvas.clientWidth, row.canvas.clientHeight], [expectedWidth, expectedHeight]);
    assert.deepEqual([row.layer.width, row.layer.height], [expectedWidth, expectedHeight]);
    assert.equal(row.actorLayerCount, 1, 'Resize must leave exactly one attached actor layer');
    assert.equal(row.layer.childCount, 1);
    assert.equal(row.areaFound, true);
    for (const actual of [row.canvas.rect, row.layer.rect]) {
      assert.ok(actual, 'Expected browser geometry');
      const expected = [0, 0, expectedWidth, expectedHeight];
      actual.forEach((value, index) => assert.ok(Math.abs(value - expected[index]) < 0.001, `${expectedWidth}x${expectedHeight}: physical rect ${actual} differs from ${expected}`));
    }
    assert.ok(row.layer.screenCTM, 'foreignObject screen CTM must be measurable');
    [1, 0, 0, 1, 0, 0].forEach((expected, index) => assert.ok(Math.abs(row.layer.screenCTM[index] - expected) < 0.001, `${expectedWidth}x${expectedHeight}: foreignObject physical CTM ${row.layer.screenCTM} is not identity`));
    report.lifecycle.push({ phase: 'open-resize', ...row });
  };

  await inspect(WIDTH, HEIGHT);
  await app.locator('[data-action="profile-expand"]').click();
  await app.waitForFunction(() => document.querySelectorAll('.native-profile-emblem').length === 111);
  await assertPrimaryActorIdentity('expanded');
  await app.locator('[data-action="profile-expand"]').click();
  await app.waitForFunction(() => document.querySelectorAll('.native-profile-emblem').length === 10);
  await assertPrimaryActorIdentity('collapsed');
  for (const size of [[1920, 900], [844, 390]]) {
    await app.setViewportSize({ width: size[0], height: size[1] });
    await app.waitForFunction(([width, height]) => {
      const canvas = document.querySelector('#game'), layer = canvas?.parentElement;
      return innerWidth === width && innerHeight === height
        && layer?.matches('foreignObject[data-profile-actor]')
        && Number(layer.getAttribute('width')) === width && Number(layer.getAttribute('height')) === height
        && canvas.clientWidth === width && canvas.clientHeight === height;
    }, size);
    await app.waitForTimeout(80);
    await inspect(size[0], size[1]);
    await assertPrimaryActorIdentity(`resized-${size[0]}x${size[1]}`);
    if (size[0] === 844) {
      const resizedPath = path.join(OUTPUT, 'profile-844x390.png');
      await app.screenshot({ path: resizedPath });
      report.lifecycle.at(-1).screenshot = path.relative(ROOT, resizedPath).replaceAll('\\', '/');
      report.lifecycle.at(-1).screenshotSha256 = sha256(await readFile(resizedPath));
    }
  }

  await app.keyboard.press('Escape');
  await app.waitForFunction(() => !document.querySelector('dialog.native-profile[open]'));
  await app.waitForFunction(() => {
    const canvas = document.querySelector('#game');
    return !!canvas && canvas.parentElement === document.body;
  });
  const closed = await app.evaluate(() => {
    const canvas = document.querySelector('#game');
    return {
      canvasParentIsBody: canvas?.parentElement === document.body,
      parentTag: canvas?.parentElement?.tagName ?? null,
      attachedProfileLayers: document.querySelectorAll('foreignObject[data-profile-actor]').length,
      openProfileCount: document.querySelectorAll('dialog.native-profile[open]').length,
      canvasRect: canvas ? (() => { const r = canvas.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })() : null,
      position: canvas ? getComputedStyle(canvas).position : null,
      clipPath: canvas ? getComputedStyle(canvas).clipPath : null,
      transform: canvas ? getComputedStyle(canvas).transform : null,
    };
  });
  assert.equal(closed.canvasParentIsBody, true);
  assert.equal(closed.parentTag, 'BODY');
  assert.equal(closed.attachedProfileLayers, 0);
  assert.equal(closed.openProfileCount, 0);
  assert.deepEqual(closed.canvasRect, [0, 0, 844, 390]);
  assert.equal(closed.position, 'fixed');
  assert.equal(closed.clipPath, 'none');
  assert.equal(closed.transform, 'none');
  report.lifecycle.push({ phase: 'closed', ...closed });
  await app.close();

  assert.deepEqual(report.browserErrors, []);
  assert.deepEqual(report.failedResponses, []);
  for (const name of SOURCE_FILES) assert.equal(sha256(await readFile(path.join(SOURCE_ROOT, name))), report.sourceHashes[name], `Source changed during run: ${name}`);
  report.status = 'captured';
} catch (error) {
  report.status = 'failed';
  report.error = error instanceof Error ? `${error.name}: ${error.stack ?? error.message}` : String(error);
  throw error;
} finally {
  await browser.close();
  await writeFile(path.join(OUTPUT, 'browser-captures.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ status: report.status, output: OUTPUT, cases: report.pixelCases.length, lifecycle: report.lifecycle.length }));
}
