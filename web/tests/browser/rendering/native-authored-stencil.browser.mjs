import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const base = process.env.BRAWL_URL ?? 'http://127.0.0.1:5173';
const output = 'test-results/native-authored-stencil';
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
const report = { status: 'running', errors: [] };
page.on('pageerror', error => report.errors.push(error.message));
try {
  await page.route(base + '/__authored-stencil', route => route.fulfill({ contentType: 'text/html', body: '<body>' }));
  await page.goto(base + '/__authored-stencil');
  report.samples = await page.evaluate(async () => {
    const T = await import('/node_modules/three/build/three.module.js');
    const { NativeActorMaterial } = await import('/src/render/materials/native-materials.ts');
    const texture = new T.DataTexture(new Uint8Array([
      255, 0, 0, 255, 0, 255, 0, 255,
      0, 0, 255, 255, 255, 255, 0, 255,
    ]), 2, 2);
    texture.minFilter = texture.magFilter = T.NearestFilter; texture.needsUpdate = true;
    const recipe = { index: 0, name: 'authored-stencil', source: { shader: 'uber', constants: ['STENCIL'], blendMode: 4,
      variables: { floatVectors: { diffuse: [0, 0, 0, 1], stencilScaleOffset: [1, 1, 0, 0] } } }, textures: {}, menuTextures: {} };
    const material = new NativeActorMaterial(recipe, { stencilTex: texture });
    const geometry = new T.PlaneGeometry(2, 2), mesh = new T.Mesh(geometry, material), scene = new T.Scene(); scene.add(mesh);
    const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10); camera.position.z = 2;
    const renderer = new T.WebGLRenderer({ antialias: false, alpha: true });
    renderer.setSize(2, 2); const target = new T.WebGLRenderTarget(2, 2); renderer.setRenderTarget(target);
    const sample = () => {
      renderer.clear(); renderer.render(scene, camera);
      const pixels = new Uint8Array(16); renderer.readRenderTargetPixels(target, 0, 0, 2, 2, pixels);
      return Array.from(pixels);
    };
    const authored = sample();
    material.setFace(texture, new T.Vector4(1, 1, 0, 0));
    const dynamicOutputFlipped = sample();
    material.setFace(null); const detached = sample();
    const glError = renderer.getContext().getError();
    target.dispose(); material.dispose(); texture.dispose(); geometry.dispose(); renderer.dispose(); renderer.forceContextLoss();
    return { authored, dynamicOutputFlipped, detached, glError };
  });
  assert.deepEqual(report.samples.authored, [255,0,0,255,0,255,0,255,0,0,255,255,255,255,0,255]);
  assert.deepEqual(report.samples.dynamicOutputFlipped, [0,0,255,255,255,255,0,255,255,0,0,255,0,255,0,255]);
  assert.deepEqual(report.samples.detached, [0,0,0,255,0,0,0,255,0,0,0,255,0,0,0,255]);
  assert.equal(report.samples.glError, 0); assert.deepEqual(report.errors, []);
  report.status = 'passed';
} catch (error) { report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1; }
finally {
  report.sourceSha256 = createHash('sha256').update(await readFile('src/render/materials/native-materials.ts')).digest('hex');
  await writeFile(`${output}/verification.json`, JSON.stringify(report, null, 2));
  await browser.close(); console.log(JSON.stringify(report));
}
