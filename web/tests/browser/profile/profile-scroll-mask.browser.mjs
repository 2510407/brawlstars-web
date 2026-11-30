import { fileURLToPath } from 'node:url';
﻿import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const PROJECT = resolve(fileURLToPath(new URL("../../", import.meta.url)), '../..');
const PROOF_DIR = resolve(PROJECT, 'research/native/profile-scroll-native-current');
const OUT = resolve(process.env.BRAWL_OUTPUT ?? resolve(PROOF_DIR, 'mask-preservation/runtime-current'));
const URL = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const APK = resolve(PROJECT, 'binaries/base.apk');
const UI = resolve(PROJECT, 'web/public/assets/native/profile/ui.json');
const EXPECTED_APK = '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88';
const EXPECTED_UI = '68cac914c7c0b80289b9e71c6bca78740e352d6be66420bdc373ae6eec7602fb';
const report = { status: 'running', url: URL, expectedViewport: { width: 1440, height: 900 }, checks: [], limitations: [
  'The pixel image contains a temporary magenta DOM sentinel; it is a mask propagation probe, not a native/browser baseline comparison.',
  'The structural test establishes inherited source-mask linkage and scroll placement. It does not establish full 1:1 profile fidelity.'
] };
const sha256 = data => createHash('sha256').update(data).digest('hex');
const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
let browser;
try {
  await mkdir(OUT, { recursive: true });
  const [proof, uiBytes, apkBytes] = await Promise.all([readJson(resolve(PROOF_DIR, 'source-proof.json')), readFile(UI), readFile(APK)]);
  const ui = JSON.parse(uiBytes.toString('utf8'));
  report.source = { apkSha256: sha256(apkBytes), elfSha256: proof.elfSha256, profileUiSha256: sha256(uiBytes), source: ui.source };
  assert.equal(report.source.apkSha256, EXPECTED_APK, 'Target APK identity changed');
  assert.equal(proof.apkSha256, EXPECTED_APK, 'Source proof APK identity changed');
  assert.equal(report.source.profileUiSha256, EXPECTED_UI, 'APK-derived profile UI asset changed');
  assert.equal(ui.source.sourceSha256, '5b63f69318753578672bf4c64950fab2cb9821762decd71fbceb474ffe9026b1', 'Profile SC source identity changed');
  const root = ui.clips['449'];
  assert.ok(root, 'Profile source clip 449 missing');
  const frame = root.frames[0];
  const sourceSequence = frame.map(([childIndex]) => ({ childIndex, childId: root.children[childIndex], name: root.names[childIndex] ?? '' }));
  const modifiers = Object.fromEntries(Object.entries(ui.modifiers).map(([id, kind]) => [Number(id), kind]));
  const start = sourceSequence.findIndex(entry => modifiers[entry.childId] === 38);
  assert.ok(start >= 0, 'Frame 0 has no native mask capture marker');
  assert.equal(sourceSequence[start + 1]?.childId, 34, 'Captured frame-0 mask shape changed');
  assert.equal(modifiers[sourceSequence[start + 2]?.childId], 39, 'Frame 0 mask activation changed');
  assert.deepEqual(sourceSequence.slice(start + 3, start + 5).map(entry => entry.name), ['scroll_area', 'profile_stats'], 'Native scroll/content draw order changed');
  assert.equal(modifiers[sourceSequence[start + 5]?.childId], 40, 'Frame 0 native mask end marker changed');
  assert.ok(ui.shapes['34']?.length, 'Source mask shape 34 missing');
  report.source.frame0 = sourceSequence.slice(start, start + 6);
  report.source.modifierTypes = { capture: 38, activate: 39, end: 40 };
  report.source.maskShape34VertexRuns = ui.shapes['34'].map(run => run.vertices);
  report.checks.push('APK/source fingerprints and clip 449 frame-0 mask sequence');

  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: report.expectedViewport, deviceScaleFactor: 1 });
  report.browser = await page.evaluate(() => ({ userAgent: navigator.userAgent, devicePixelRatio }));
  page.on('pageerror', error => report.pageErrors ??= []).on('pageerror', error => report.pageErrors.push(error.message));
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('.native-home', { timeout: 30000 });
  await page.locator('[data-action="profile"]').first().click();
  await page.waitForSelector('.native-profile', { timeout: 30000 });
  const scroll = page.locator('.native-profile-scroll');
  await scroll.waitFor({ state: 'visible' });
  const scrollFrame = root.frames[0].find(([childIndex]) => root.names[childIndex] === 'scroll_area');
  const expectedScrollMatrix = ui.matrices[scrollFrame[1]];
  const structure = await scroll.evaluate(element => {
    const fo = element.closest('foreignObject');
    const svg = fo?.ownerSVGElement;
    const chain = [];
    for (let node = fo; node && node !== svg; node = node.parentElement) chain.push({ tag: node.tagName, path: node.getAttribute('data-native-path'), mask: node.getAttribute('mask'), transform: node.getAttribute('transform') });
    const inherited = [];
    for (let node = fo?.parentElement; node && node !== svg; node = node.parentElement) {
      const ref = node.getAttribute('mask');
      if (ref) inherited.push({ ref, id: ref.match(/#([^)]*)/)?.[1] ?? null });
    }
    const maskRefs = inherited.map(item => ({ ...item, sourceShapes: [...(svg?.querySelector(`#${CSS.escape(item.id ?? '')}`)?.querySelectorAll('use') ?? [])].map(use => use.getAttribute('href')) }));
    const sourceMask = maskRefs.find(mask => mask.sourceShapes.some(href => /(?:^|-)shape-34$/.test(href ?? '')));
    const matrixValues = matrix => matrix ? [matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f] : null;
    return {
      hasForeignObject: Boolean(fo),
      foreignObjectParentPath: fo?.parentElement?.getAttribute('data-native-path') ?? null,
      foreignObjectParentTag: fo?.parentElement?.tagName ?? null,
      foreignObjectParentTransform: fo?.parentElement?.getAttribute('transform') ?? null,
      insideProfileArtSvg: Boolean(svg && element.closest('.native-profile-art')?.contains(svg)),
      svgMaskShape34: sourceMask ?? null,
      foreignObjectScreenMatrix: matrixValues(fo?.getScreenCTM()),
      anchorScreenMatrix: matrixValues(fo?.parentElement?.getScreenCTM()),
      chain,
      inheritedMasks: maskRefs,
      pane: element.getBoundingClientRect().toJSON(),
      foreignObject: fo?.getBoundingClientRect().toJSON() ?? null,
      scrollMetrics: { scrollHeight: element.scrollHeight, clientHeight: element.clientHeight, initialScrollTop: element.scrollTop },
      style: { overflow: getComputedStyle(element).overflow, clipPath: getComputedStyle(element).clipPath }
    };
  });
  report.runtimeStructure = structure;
  assert.ok(structure.hasForeignObject, 'HTML scroll pane is outside an SVG foreignObject');
  assert.ok(structure.insideProfileArtSvg, 'Scroll foreignObject is outside the profile native SVG');
  assert.equal(structure.foreignObjectParentTag, 'g', 'Scroll foreignObject is not nested under the native scroll-area transform group');
  const actualAnchorMatrix = (structure.foreignObjectParentTransform.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  assert.equal(actualAnchorMatrix.length, 6, 'Scroll-area anchor has no usable SVG transform');
  assert.ok(actualAnchorMatrix.every((value, index) => Math.abs(value - expectedScrollMatrix[index]) < 1e-6), 'Scroll foreignObject anchor transform differs from the APK-authored scroll_area matrix');
  assert.ok(structure.svgMaskShape34, 'The source mask from shape 34 is not inherited by the scroll foreignObject');
  assert.ok(structure.foreignObjectScreenMatrix.every((value, index) => Math.abs(value - [1, 0, 0, 1, 0, 0][index]) < 1e-4), 'Inverse CTM does not preserve the foreignObject physical screen coordinates');
  assert.equal(structure.style.clipPath, 'none', 'A CSS-authored clip-path was added; expected the APK source mask');
  assert.ok(structure.pane.width > 0 && structure.pane.height > 0, 'Profile scroll pane has empty geometry');
  assert.ok(structure.scrollMetrics.scrollHeight > structure.scrollMetrics.clientHeight, 'Profile scroll pane has no scrollable content');
  report.checks.push('Scroll pane uses the APK scroll_area matrix, preserves screen geometry via inverse CTM and inherits source shape-34 mask');

  const scrollRange = await scroll.evaluate(element => {
    element.scrollTop = element.scrollHeight;
    const reached = element.scrollTop;
    element.scrollTop = 0;
    return { reachedBottom: reached > 0, reached, restored: element.scrollTop };
  });
  report.scrollInteraction = scrollRange;
  assert.ok(scrollRange.reachedBottom && scrollRange.restored === 0, 'Scroll pane cannot scroll and return to its top position');
  report.checks.push('SVG foreignObject scroll interaction reaches bottom and restores top');

  await scroll.evaluate(element => {
    const marker = document.createElement('div');
    marker.dataset.profileMaskPixelProbe = '';
    marker.style.cssText = 'position:absolute;inset:0;z-index:2147483647;background:rgb(255,0,255);pointer-events:none;mix-blend-mode:normal';
    element.append(marker);
  });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const box = await scroll.boundingBox();
  const screenshot = resolve(OUT, 'profile-scroll-mask-pixel-probe.png');
  await page.screenshot({ path: screenshot });
  const input = resolve(OUT, 'pixel-input.json');
  await writeFile(input, JSON.stringify({ screenshot, box, viewport: report.expectedViewport }, null, 2));
  const pixelScript = resolve(PROOF_DIR, 'mask-preservation/check_pixel_probe.py');
  const pixelOutput = execFileSync(process.env.PYTHON ?? 'python', [pixelScript, input], { encoding: 'utf8' });
  report.pixelProbe = JSON.parse(pixelOutput);
  assert.ok(report.pixelProbe.magentaPixels > 0, 'Magenta sentinel did not render');
  assert.ok(report.pixelProbe.visibleFraction < 0.99, `Mask did not clip the sentinel enough (${report.pixelProbe.visibleFraction})`);
  assert.ok(report.pixelProbe.visibleFraction > 0.20, `Unexpectedly little sentinel survived the mask (${report.pixelProbe.visibleFraction})`);
  report.checks.push('Screenshot pixels show that inherited SVG mask clips the foreignObject sentinel');
  assert.deepEqual(report.pageErrors ?? [], [], 'Page console errors');
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.error = String(error?.stack ?? error);
  throw error;
} finally {
  report.completedUtc = new Date().toISOString();
  await writeFile(resolve(OUT, 'report.json'), JSON.stringify(report, null, 2));
  await browser?.close();
  console.log(JSON.stringify(report));
}





