import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: 'test-results/native-depth', timeout: 60000 };
const report = { status: 'running', checks: [], errors: [], failures: [], nativeAndroidComparison: 'unrun' };
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage(); page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', e => report.errors.push(e.message));
  page.on('response', r => { if (r.status() >= 400) report.failures.push(`${r.status()} ${r.url()}`); });
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
  const pixels = await page.evaluate(async () => {
    const T = await import('/node_modules/three/build/three.module.js'), { NativeActorMaterial } = await import('/src/render/materials/native-materials.ts');
    const gpu = new T.WebGLRenderer({ antialias: false, alpha: true }), target = new T.WebGLRenderTarget(4, 4, { depthBuffer: true });
    gpu.setSize(4, 4); gpu.setRenderTarget(target); gpu.setClearColor(0x0000ff, 1); gpu.autoClear = false;
    const gl = gpu.getContext(), geometry = new T.PlaneGeometry(4, 4), materials = [];
    let lastDrawState;
    const scene = new T.Scene(), camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10); camera.position.z = 2;
    const make = (mode, rgba, z = 0, clipped = false) => {
      const recipe = { index: 0, name: 'depth-fixture', source: { shader: 'uber', blendMode: mode, constants: clipped ? ['CLIP_PLANE'] : [], variables: { floatVectors: { diffuse: rgba, clipPlane: [0, 0, 0, -1] } } }, textures: {}, menuTextures: {} };
      const material = new NativeActorMaterial(recipe, {}), mesh = new T.Mesh(geometry, material); mesh.position.z = z;
      mesh.onAfterRender = () => { lastDrawState = { depthTest: gl.isEnabled(gl.DEPTH_TEST), depthWrite: gl.getParameter(gl.DEPTH_WRITEMASK), depthFunction: gl.getParameter(gl.DEPTH_FUNC) }; };
      materials.push(material); return mesh;
    };
    const red = make(4, [1, 0, 0, 1]), greenFar = make(4, [0, 1, 0, 1], -0.5), greenEqual = make(4, [0, 1, 0, 1]);
    const alpha = make(0, [0.5, 0, 0, 0.5]), alphaFar = make(0, [0.5, 0, 0, 0.5], -0.5), zeroAlpha = make(0, [0, 0, 0, 0]);
    const clipped = make(4, [1, 0, 0, 1], 0, true);
    const draw = mesh => { scene.clear(); scene.add(mesh); gpu.render(scene, camera); };
    const sample = list => {
      gpu.clear(); for (const mesh of list) draw(mesh);
      const p = new Uint8Array(4); gpu.readRenderTargetPixels(target, 2, 2, 1, 1, p); return [...p];
    };
    const opaqueNearFirst = sample([red, greenFar]), opaqueFarFirst = sample([greenFar, red]), equalDepth = sample([red, greenEqual]);
    const translucentBehindOpaque = sample([red, alphaFar]), translucentDoesNotWriteDepth = sample([alpha, greenFar]);
    const zeroAlphaDoesNotWriteDepth = sample([zeroAlpha, greenFar]), clippedDoesNotWriteDepth = sample([clipped, greenFar]);
    sample([alpha]); const alphaState = lastDrawState;
    sample([red]); const opaqueState = lastDrawState;
    alpha.material.side = T.DoubleSide; gpu.info.reset(); draw(alpha); const doubleSidedDrawCalls = gpu.info.render.calls;
    scene.clear(); for (const m of materials) m.dispose(); geometry.dispose(); target.dispose(); gpu.dispose();
    return { opaqueNearFirst, opaqueFarFirst, equalDepth, translucentBehindOpaque, translucentDoesNotWriteDepth, zeroAlphaDoesNotWriteDepth, clippedDoesNotWriteDepth, alphaState, opaqueState, doubleSidedDrawCalls };
  });
  report.pixels = pixels;
  assert.deepEqual(pixels.opaqueNearFirst, [191, 0, 0, 255]); assert.deepEqual(pixels.opaqueFarFirst, pixels.opaqueNearFirst);
  assert.deepEqual(pixels.equalDepth, [0, 191, 0, 255]); assert.deepEqual(pixels.translucentBehindOpaque, pixels.opaqueNearFirst);
  for (const name of ['translucentDoesNotWriteDepth', 'zeroAlphaDoesNotWriteDepth', 'clippedDoesNotWriteDepth']) assert.deepEqual(pixels[name], pixels.equalDepth, name);
  assert.deepEqual(pixels.opaqueState, { depthTest: true, depthWrite: true, depthFunction: 515 });
  assert.deepEqual(pixels.alphaState, { depthTest: true, depthWrite: false, depthFunction: 515 });
  assert.equal(pixels.doubleSidedDrawCalls, 1);
  report.checks.push('Actual GPU preserves opaque occlusion in either draw order and allows equal-depth replacement');
  report.checks.push('Blended surfaces obey opaque depth, while translucent/zero-alpha surfaces and discarded fragments do not occlude a later farther draw');
  report.checks.push('GL state is LEQUAL with separate opaque/alpha write masks; double-sided shader geometry draws once');
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failures, []); report.status = 'passed';
} catch (error) { report.status = 'failed'; report.error = String(error); throw error; }
finally { await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2)); await browser.close(); console.log(JSON.stringify({ status: report.status, checks: report.checks.length, errors: report.errors, failures: report.failures })); }
