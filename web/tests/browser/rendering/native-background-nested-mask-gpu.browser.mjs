import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';

const base = process.env.BRAWL_DEV_URL ?? 'http://127.0.0.1:5173';
const output = 'test-results/native-background-nested-mask-gpu';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('pageerror', error => errors.push(error.message));
  await page.route(base + '/__native-background-nested-mask', route => route.fulfill({ contentType: 'text/html', body: '<body style="margin:0">' }));
  await page.goto(base + '/__native-background-nested-mask');
  const results = await page.evaluate(async () => {
    const { NativeBackgroundStage } = await import('/src/ui/core/native-background-stage.ts');
    const beginOuter = 100, clipOuter = 101, endOuter = 102;
    const beginInner = 200, clipInner = 201, endInner = 202;
    const white = [255, 255, 255, 255, 0, 0, 0];
    const markerTypes = { [beginOuter]: 38, [clipOuter]: 39, [endOuter]: 40,
      [beginInner]: 38, [clipInner]: 39, [endInner]: 40 };
    const matrix = [1, 0, 0, 1, 0, 0];
    const color = [...white];
    const bitmap = async rgba => createImageBitmap(new ImageData(new Uint8ClampedArray(rgba), 1, 1),
      { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const bitmaps = new Map([[0, await bitmap([250, 0, 0, 255])], [1, await bitmap([0, 80, 235, 255])]]);
    const quad = (left, right, texture) => [{ texture, vertices: [[left, 0, 0, 0], [left, 8, 0, 0], [right, 0, 0, 0], [right, 8, 0, 0]] }];
    const clip = (children, blending = children.map(() => 0)) => ({ children, names: children.map(String), blending,
      labels: {}, fps: 60, scalingGrid: null, frames: [children.map((_, i) => [i, 0, 0])] });
    const data = (clips, shapes) => ({ source: { unresolved: [] }, exports: { root: 10 }, texts: {}, modifiers: markerTypes,
      matrices: [matrix], colors: [color], textures: { 0: {}, 1: {} }, shapes, clips });
    const render = (label, graph) => {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 8;
      const stage = new NativeBackgroundStage(canvas, graph, 'root', bitmaps, { transparent: true });
      try {
        stage.render(0, matrix);
        const gl = canvas.getContext('webgl2'), pixels = new Uint8Array(8 * 8 * 4);
        gl.readPixels(0, 0, 8, 8, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        const sample = x => [...pixels.slice((4 * 8 + x) * 4, (4 * 8 + x) * 4 + 4)];
        return { label, left: sample(1), middle: sample(5), right: sample(7), glError: gl.getError() };
      } finally { stage.dispose(); }
    };

    const siblings = render('root-level-sibling-reset', data({ 10: clip([
      beginOuter, 1, clipOuter, 2, endOuter, beginOuter, 3, clipOuter, 4, endOuter,
    ]) }, { 1: quad(0, 4, 0), 2: quad(0, 8, 0), 3: quad(6, 8, 0), 4: quad(0, 8, 1) }));

    const intersection = render('nested-intersection-in-clip-phase', data({
      10: clip([beginOuter, 1, clipOuter, 20, endOuter]),
      20: clip([beginInner, 2, clipInner, 3, endInner]),
    }, { 1: quad(0, 6, 0), 2: quad(4, 8, 0), 3: quad(0, 8, 1) }));

    const capturePhase = render('nested-mask-in-capture-phase', data({
      10: clip([beginOuter, 20, clipOuter, 4, endOuter]),
      20: clip([beginInner, 1, clipInner, 2, endInner]),
    }, { 1: quad(3, 6, 0), 2: quad(0, 8, 0), 4: quad(0, 8, 1) }));

    const nestedSiblings = render('nested-sibling-reset-preserves-parent', data({
      10: clip([beginOuter, 5, clipOuter, 20, endOuter]),
      20: clip([beginInner, 1, clipInner, 2, endInner, beginInner, 3, clipInner, 4, endInner]),
    }, { 1: quad(0, 4, 0), 2: quad(0, 8, 0), 3: quad(6, 8, 0), 4: quad(0, 8, 1), 5: quad(0, 8, 0) }));

    const deepChildren = [], deepModifiers = {};
    let nextId = 1000;
    for (let depth = 0; depth < 9; depth++) {
      const begin = nextId++;
      deepModifiers[begin] = 38;
      deepChildren.push(begin);
    }
    deepChildren.push(1);
    const deepData = data({ 10: clip(deepChildren) }, { 1: quad(0, 8, 0) });
    deepData.modifiers = deepModifiers;
    let deepError = '';
    const deepCanvas = document.createElement('canvas'); deepCanvas.width = deepCanvas.height = 8;
    const deepStage = new NativeBackgroundStage(deepCanvas, deepData, 'root', bitmaps, { transparent: true });
    try { deepStage.render(0, matrix); } catch (error) { deepError = String(error); } finally { deepStage.dispose(); }

    for (const image of bitmaps.values()) image.close();
    return { siblings, intersection, capturePhase, nestedSiblings, deepError };
  });
  assert.deepEqual(results.siblings.left, [250, 0, 0, 255]);
  assert.deepEqual(results.siblings.middle, [0, 0, 0, 0]);
  assert.deepEqual(results.siblings.right, [0, 80, 235, 255]);
  assert.deepEqual(results.intersection.left, [0, 0, 0, 0]);
  assert.deepEqual(results.intersection.middle, [0, 80, 235, 255]);
  assert.deepEqual(results.intersection.right, [0, 0, 0, 0]);
  assert.deepEqual(results.capturePhase.left, [0, 0, 0, 0]);
  assert.deepEqual(results.capturePhase.middle, [0, 80, 235, 255]);
  assert.deepEqual(results.capturePhase.right, [0, 0, 0, 0]);
  assert.deepEqual(results.nestedSiblings.left, [250, 0, 0, 255]);
  assert.deepEqual(results.nestedSiblings.middle, [0, 0, 0, 0]);
  assert.deepEqual(results.nestedSiblings.right, [0, 80, 235, 255]);
  assert.match(results.deepError, /nesting exceeds 8 stencil bits/);
  for (const fixture of [results.siblings, results.intersection, results.capturePhase, results.nestedSiblings]) assert.equal(fixture.glError, 0);
  assert.deepEqual(errors, []);
  await writeFile(`${output}/verification.json`, JSON.stringify({ status: 'passed', base, results, errors }, null, 2));
  console.log(JSON.stringify({ status: 'passed', results }));
} finally { await browser.close(); }
