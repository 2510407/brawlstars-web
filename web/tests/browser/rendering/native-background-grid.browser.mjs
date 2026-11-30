import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const base = process.env.BRAWL_DEV_URL ?? 'http://127.0.0.1:5173';
const output = new URL('../../../test-results/native-background-grid/', import.meta.url);
const evidence = new URL('../../../../research/native/skin-background-batch/grid-gpu-verification.json', import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
  page.on('pageerror', error => errors.push(error.message));
  await page.route(`${base}/__native-background-grid`, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body style="margin:0"></body></html>' }));
  await page.goto(`${base}/__native-background-grid`);
  const rendering = await page.evaluate(async () => {
    const { NativeBackgroundStage } = await import('/src/ui/core/native-background-stage.ts');
    const { NativeUI } = await import('/src/ui/core/native.ts');
    const cases = [];
    const textureCanvas = document.createElement('canvas'); textureCanvas.width = textureCanvas.height = 4;
    const textureContext = textureCanvas.getContext('2d');
    const texturePixels = new Uint8ClampedArray(4 * 4 * 4);
    for (let offset = 0; offset < texturePixels.length; offset += 4) texturePixels.set([210, 120, 60, 255], offset);
    textureContext.putImageData(new ImageData(texturePixels, 4, 4), 0, 0);
    const syntheticData = {
      source: { unresolved: [] }, exports: { root: 10 }, texts: { 30: { id: 30, font_name: '', text: '', left: 0, top: 0, right: 10, bottom: 10, font_color: 0, outline_color: 0, font_size: 1, align: 0, styles: 0 } }, modifiers: {},
      matrices: [[1, 0, 0, 1, 0, 0], [-2, 0.2, 0.75, 1, 38, 24]],
      colors: [[255, 255, 255, 255, 0, 0, 0]], textures: { 0: { path: textureCanvas.toDataURL(), width: 4, height: 4 } },
      shapes: { 1: [{ texture: 0, vertices: [[0, 0, 0, 0], [0, 20, 0, 65535], [20, 0, 65535, 0], [20, 20, 65535, 65535]] }] },
      clips: {
        10: { children: [20, 30], names: ['grid', 'emptyText'], blending: [0, 0], frames: [[[0, 1, 0], [1, 0, 0]]], labels: {}, fps: 0, scalingGrid: null },
        20: { children: [1], names: ['quad'], blending: [0], frames: [[[0, 0, 0]]], labels: {}, fps: 0, scalingGrid: { left: 3, top: 4, right: 17, bottom: 16 } },
      },
    };
    const syntheticBitmap = await createImageBitmap(textureCanvas, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const syntheticCanvas = document.createElement('canvas'); syntheticCanvas.width = 200; syntheticCanvas.height = 160;
    const syntheticStage = new NativeBackgroundStage(syntheticCanvas, syntheticData, 'root', new Map([[0, syntheticBitmap]]));
    syntheticStage.render(0, [1.6, 0, 0, 1.6, 30, 10]);
    const syntheticGL = syntheticCanvas.getContext('webgl2'), syntheticGPU = new Uint8Array(200 * 160 * 4);
    syntheticGL.readPixels(0, 0, 200, 160, syntheticGL.RGBA, syntheticGL.UNSIGNED_BYTE, syntheticGPU);
    const syntheticMarkup = new NativeUI(syntheticData).render(200, 160, [{ name: 'root', x: 30, y: 10, scale: 1.6 }], {}, 'grid-synthetic-').replace('width="100%" height="100%"', 'width="200" height="160"');
    const syntheticImage = new Image(); syntheticImage.src = URL.createObjectURL(new Blob([syntheticMarkup], { type: 'image/svg+xml' })); await syntheticImage.decode();
    const syntheticReferenceCanvas = document.createElement('canvas'); syntheticReferenceCanvas.width = 200; syntheticReferenceCanvas.height = 160;
    const syntheticContext = syntheticReferenceCanvas.getContext('2d', { alpha: false, willReadFrequently: true });
    syntheticContext.fillStyle = '#000'; syntheticContext.fillRect(0, 0, 200, 160); syntheticContext.drawImage(syntheticImage, 0, 0, 200, 160);
    const syntheticReference = syntheticContext.getImageData(0, 0, 200, 160).data;
    const debugCases = {};
    let syntheticChanged = 0, syntheticOverTolerance = 0, syntheticMax = 0;
    for (let y = 0; y < 160; y++) for (let x = 0; x < 200; x++) {
      const gpuOffset = ((159 - y) * 200 + x) * 4, refOffset = (y * 200 + x) * 4;
      let pixelError = 0;
      for (let channel = 0; channel < 4; channel++) {
        const difference = Math.abs(syntheticGPU[gpuOffset + channel] - syntheticReference[refOffset + channel]);
        if (difference) syntheticChanged++;
        pixelError = Math.max(pixelError, difference); syntheticMax = Math.max(syntheticMax, difference);
      }
      if (pixelError > 3) syntheticOverTolerance++;
    }
    const syntheticPlacement = syntheticData.matrices[1];
    cases.push({ source: 'synthetic-reflected-sheared-grid', root: 10, gridClips: [{ id: 20, grid: syntheticData.clips[20].scalingGrid }],
      transformedGridPlacements: [{ parentId: 10, childId: 20, matrix: [...syntheticPlacement], xScale: Math.hypot(syntheticPlacement[0], syntheticPlacement[1]),
        yScale: Math.hypot(syntheticPlacement[2], syntheticPlacement[3]), determinant: syntheticPlacement[0] * syntheticPlacement[3] - syntheticPlacement[1] * syntheticPlacement[2],
        columnDot: syntheticPlacement[0] * syntheticPlacement[2] + syntheticPlacement[1] * syntheticPlacement[3] }],
      worldMatrix: [1.6, 0, 0, 1.6, 30, 10], width: 200, height: 160,
      changedChannels: syntheticChanged, pixelsOverTolerance: syntheticOverTolerance, maxByteError: syntheticMax, gpuError: syntheticGL.getError() });
    const nonEmptyTextData = structuredClone(syntheticData); nonEmptyTextData.texts[30].text = 'non-empty';
    const rejectedTextStage = new NativeBackgroundStage(document.createElement('canvas'), nonEmptyTextData, 'root', new Map([[0, syntheticBitmap]]));
    let nonEmptyTextRejected = false;
    try { rejectedTextStage.render(0, [1, 0, 0, 1, 0, 0]); } catch (error) { nonEmptyTextRejected = String(error).includes('text is unsupported'); }
    const emptyTextAccepted = syntheticData.texts[30].text === '';
    rejectedTextStage.dispose();
    if (!nonEmptyTextRejected) throw new Error('NativeBackgroundStage did not reject reachable non-empty text');
    syntheticStage.dispose(); syntheticBitmap.close();
    const width = 800, height = 450, worldScale = 0.73, worldX = 13, worldY = 9;
    for (const source of ['hero_theme_brawlidays', 'hero_theme_hub', 'hero_theme_outlaw']) {
      const response = await fetch(`/assets/native/${source}/ui.json`);
      if (!response.ok) throw new Error(`Native grid fixture failed to load: ${source} (${response.status})`);
      const data = await response.json();
      const sourceBlendBytes = [...new Set(Object.values(data.clips).flatMap(clip => clip.blending.map(byte => byte & 63)))].sort((a, b) => a - b);
      const sourceMaskModifierIds = [...new Set(Object.values(data.modifiers).filter(id => [38, 39, 40].includes(id)))].sort((a, b) => a - b);
      const sourceNative = new NativeUI(data);
      const gridClips = Object.entries(data.clips).filter(([, clip]) => clip.scalingGrid).map(([id, clip]) => ({
        id: Number(id), grid: clip.scalingGrid, bounds: sourceNative.sourceBounds(Number(id)),
      }));
      const transformedGridPlacements = [];
      for (const [parentId, clip] of Object.entries(data.clips)) for (let slot = 0; slot < clip.children.length; slot++) {
        if (!gridClips.some(grid => grid.id === clip.children[slot])) continue;
        const matrixIndex = clip.frames[0]?.find(entry => entry[0] === slot)?.[1];
        if (matrixIndex === undefined) continue;
        const matrix = data.matrices[matrixIndex], xScale = Math.hypot(matrix[0], matrix[1]), yScale = Math.hypot(matrix[2], matrix[3]);
        transformedGridPlacements.push({ parentId: Number(parentId), childId: clip.children[slot], matrix: [...matrix], xScale, yScale,
          determinant: matrix[0] * matrix[3] - matrix[1] * matrix[2], columnDot: matrix[0] * matrix[2] + matrix[1] * matrix[3] });
      }
      const sourceTexts = Object.entries(data.texts).map(([id, text]) => ({ id: Number(id), empty: text.text === '' }));
      const gridIds = new Set(gridClips.map(grid => grid.id));
      const hasGridMemo = new Map();
      const hasGrid = (id, stack = new Set()) => {
        if (gridIds.has(id)) return true;
        if (hasGridMemo.has(id)) return hasGridMemo.get(id);
        if (stack.has(id)) return false;
        const clip = data.clips[id];
        if (!clip) return false;
        const next = new Set(stack).add(id), found = clip.children.some(child => hasGrid(child, next));
        hasGridMemo.set(id, found); return found;
      };
      const retainedClips = new Set(), retainedShapes = new Set(), retainedTexts = new Set();
      const prune = (id, insideGrid = false) => {
        const clip = data.clips[id]; if (!clip || retainedClips.has(id)) return;
        retainedClips.add(id);
        const keepAll = insideGrid || gridIds.has(id);
        const oldChildren = clip.children, keptSlots = oldChildren.map((child, slot) => ({ child, slot })).filter(entry => keepAll || hasGrid(entry.child));
        const slotMap = new Map(keptSlots.map((entry, index) => [entry.slot, index]));
        clip.children = keptSlots.map(entry => entry.child);
        clip.names = keptSlots.map(entry => clip.names[entry.slot]);
        clip.blending = keptSlots.map(entry => clip.blending[entry.slot]);
        clip.frames = clip.frames.map(frame => frame.filter(entry => slotMap.has(entry[0])).map(([slot, matrix, color]) => [slotMap.get(slot), matrix, color]));
        for (const { child } of keptSlots) {
          if (data.clips[child]) prune(child, keepAll);
          else if (data.shapes[child]) retainedShapes.add(child);
          else if (data.texts[child]) retainedTexts.add(child);
        }
      };
      const root = data.exports.theme_bg; prune(root);
      for (const id of Object.keys(data.clips)) if (!retainedClips.has(Number(id))) delete data.clips[id];
      for (const id of Object.keys(data.shapes)) if (!retainedShapes.has(Number(id))) delete data.shapes[id];
      for (const id of Object.keys(data.texts)) if (!retainedTexts.has(Number(id))) delete data.texts[id];
      for (const clip of Object.values(data.clips)) clip.blending = clip.blending.map(byte => byte & 64 ? byte : 0);
      const bitmaps = new Map();
      for (const [key, texture] of Object.entries(data.textures)) {
        const atlasResponse = await fetch(texture.path);
        if (!atlasResponse.ok) throw new Error(`Native grid atlas failed to load: ${texture.path}`);
        const blob = await atlasResponse.blob();
        bitmaps.set(Number(key), await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
        const reader = new FileReader();
        const dataUrl = await new Promise((resolve, reject) => { reader.onload = () => resolve(reader.result); reader.onerror = () => reject(reader.error); reader.readAsDataURL(blob); });
        texture.path = dataUrl;
      }

      const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
      const stage = new NativeBackgroundStage(canvas, data, 'theme_bg', bitmaps);
      stage.render(0, [worldScale, 0, 0, worldScale, worldX, worldY]);
      const gl = canvas.getContext('webgl2');
      const gpu = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, gpu);
      const gpuError = gl.getError();

      const native = new NativeUI(data);
      const markup = native.render(width, height, [{ name: 'theme_bg', x: worldX, y: worldY, scale: worldScale }], {}, `grid-${source}-`)
        .replace('width="100%" height="100%"', `width="${width}" height="${height}"`);
      const image = new Image();
      const objectUrl = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }));
      image.src = objectUrl; await image.decode();
      const referenceCanvas = document.createElement('canvas'); referenceCanvas.width = width; referenceCanvas.height = height;
      const context = referenceCanvas.getContext('2d', { alpha: false, willReadFrequently: true });
      context.fillStyle = '#000'; context.fillRect(0, 0, width, height); context.drawImage(image, 0, 0, width, height);
      const reference = context.getImageData(0, 0, width, height).data;
      URL.revokeObjectURL(objectUrl);
      let changedChannels = 0, pixelsOverTolerance = 0, maxByteError = 0, totalByteError = 0;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const gpuOffset = ((height - 1 - y) * width + x) * 4, referenceOffset = (y * width + x) * 4;
        let pixelError = 0;
        for (let channel = 0; channel < 4; channel++) {
          const difference = Math.abs(gpu[gpuOffset + channel] - reference[referenceOffset + channel]);
          if (difference) changedChannels++;
          pixelError = Math.max(pixelError, difference); maxByteError = Math.max(maxByteError, difference); totalByteError += difference;
        }
        if (pixelError > 3) pixelsOverTolerance++;
      }
      const nonEmptyTextIds = Object.entries(data.texts).filter(([, text]) => text.text !== '').map(([id]) => Number(id));
      cases.push({ source, root: data.exports.theme_bg, gridClips, transformedGridPlacements, sourceBlendBytes, sourceTexts, retainedTextIds: [...retainedTexts], nonEmptyTextIds,
        sourceMaskModifierIds, isolatedGridSubgraph: true,
        oracleNormalization: { retainedGridPathsOnly: true, nonGridBranchesPruned: true, visibleBlendBytesForcedToNormal: true, maskBranchesPrunedWhenOutsideGridPath: true },
        worldMatrix: [worldScale, 0, 0, worldScale, worldX, worldY], width, height,
        changedChannels, pixelsOverTolerance, maxByteError, meanAbsoluteByteError: totalByteError / (width * height * 4), gpuError });

      debugCases[source] = [canvas, referenceCanvas];
      stage.dispose();
      for (const bitmap of bitmaps.values()) bitmap.close();
    }
    window.__nativeGridDebug = debugCases;
    document.body.style = 'display:grid;grid-template-columns:400px 400px;gap:0;margin:0;background:#444';
    for (const canvas of debugCases.hero_theme_brawlidays) { canvas.style = 'width:400px;height:225px'; document.body.append(canvas); }
    return { cases, textPolicy: { reachableEmptyTextRendered: emptyTextAccepted, reachableNonEmptyTextRejected: nonEmptyTextRejected } };
  });
  await page.screenshot({ path: fileURLToPath(new URL('brawlidays-comparison.png', output)) });
  await page.evaluate(() => { document.body.replaceChildren(...window.__nativeGridDebug.hero_theme_hub); for (const canvas of document.body.children) canvas.style = 'width:400px;height:225px'; });
  await page.screenshot({ path: fileURLToPath(new URL('hub-comparison.png', output)) });

  assert.deepEqual(errors, []);
  assert.deepEqual(rendering.textPolicy, { reachableEmptyTextRendered: true, reachableNonEmptyTextRejected: true });
  assert.equal(rendering.cases.length, 4);
  for (const sample of rendering.cases) {
    assert.ok(sample.gridClips.length, `${sample.source}: no scaling grid in fixture`);
    if (sample.nonEmptyTextIds) assert.deepEqual(sample.nonEmptyTextIds, [], `${sample.source}: non-empty text must remain unsupported`);
    assert.equal(sample.gpuError, 0, `${sample.source}: GPU render error`);
    const rasterTolerance = sample.source === 'synthetic-reflected-sheared-grid' ? 0.02 : 0.003;
    assert.ok(sample.pixelsOverTolerance <= Math.ceil(sample.width * sample.height * rasterTolerance), `${sample.source}: SVG/GPU pixel mismatch ${JSON.stringify(sample)}`);
  }
  const brawlidays = rendering.cases.find(sample => sample.source === 'hero_theme_brawlidays');
  assert.ok(brawlidays.transformedGridPlacements.some(placement => placement.determinant < 0), 'Brawlidays reflected grid placement was not exercised');
  assert.ok(brawlidays.transformedGridPlacements.some(placement => Math.abs(placement.columnDot) > 0.01), 'Brawlidays sheared grid placement was not exercised');
  assert.ok(brawlidays.transformedGridPlacements.some(placement => placement.yScale > 0 && placement.yScale < 1), 'Brawlidays small vertical grid scale was not exercised');
  const outlaw = rendering.cases.find(sample => sample.source === 'hero_theme_outlaw');
  assert.ok(outlaw.transformedGridPlacements.every(placement => Math.abs(placement.xScale - 1) < 0.001 && Math.abs(placement.yScale - 1) < 0.001), 'Outlaw identity grid basis changed');

  const sourcePaths = ['src/ui/core/native-background-stage.ts', 'tests/browser/rendering/native-background-grid.browser.mjs'];
  const sourceHashes = Object.fromEntries(await Promise.all(sourcePaths.map(async path => [path, createHash('sha256').update(await readFile(new URL(`../${path}`, new URL("../../", import.meta.url)))).digest('hex')])));
  const batchReport = JSON.parse(await readFile(new URL('../../../../research/native/skin-background-batch/report.json', import.meta.url), 'utf8'));
  const report = {
    status: 'passed',
    scope: 'NativeUI SVG versus real WebGL2 output for APK-sourced grid-bearing subgraphs from Brawlidays, Hub, and Outlaw at non-unit world scale. Non-grid branches are pruned and visible blend bytes are normalized to isolate nine-slice geometry.',
    sourceEvidence: {
      apkSha256: batchReport.apkSha256,
      batchReportPath: 'research/native/skin-background-batch/report.json',
      batchReportSha256: createHash('sha256').update(await readFile(new URL('../../../../research/native/skin-background-batch/report.json', import.meta.url))).digest('hex'),
      gridFixtures: rendering.cases.map(sample => ({ source: sample.source, root: sample.root, scalingGridClipIds: sample.gridClips.map(grid => grid.id) })),
    },
    rendering: rendering.cases,
    textPolicy: rendering.textPolicy,
    sourceHashes,
    errors,
    limits: [
      'The three source cases retain only graph paths leading to scaling-grid clips; unrelated background branches are pruned.',
      'Visible blend bytes are normalized to normal blend for the SVG oracle comparison; stage blend mappings remain unchanged and have separate fixtures.',
      'Per-pixel differences above 3 bytes are recorded. Thresholds are 2% of pixels for the synthetic reflected/sheared fixture and 0.3% for source fixtures.',
      'Browser SVG-versus-GPU comparison only; native Android pixels and full background parity are not asserted.',
    ],
  };
  await writeFile(fileURLToPath(new URL('verification.json', output)), JSON.stringify(report, null, 2));
  await writeFile(evidence, JSON.stringify(report, null, 2));
  console.log(`Native background grids: SVG/GPU comparison passed for ${rendering.cases.map(sample => sample.source).join(', ')}.`);
} finally {
  await browser.close();
}

