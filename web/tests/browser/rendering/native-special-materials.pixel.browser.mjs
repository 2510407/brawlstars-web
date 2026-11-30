import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const base = process.env.BRAWL_DEV_URL ?? 'http://127.0.0.1:5173';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 640 } });
  await page.goto(base);
  await page.waitForFunction(() => document.querySelector('.native-home'), { timeout: 60000 });
  const result = await page.evaluate(async () => {
    const [{ NativeActorMaterial }, THREE] = await Promise.all([
      import('/src/render/materials/native-materials.ts'), import('/node_modules/.vite/deps/three.js'),
    ]);
    const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, preserveDrawingBuffer: true });
    renderer.setSize(8, 8); renderer.setPixelRatio(1);
    const target = new THREE.WebGLRenderTarget(8, 8, { format: THREE.RGBAFormat, type: THREE.UnsignedByteType, depthBuffer: false, stencilBuffer: false });
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10); camera.position.z = 2;
    const geometry = new THREE.PlaneGeometry(2, 2);
    const sample = material => {
      const scene = new THREE.Scene(); scene.add(new THREE.Mesh(geometry, material));
      renderer.setRenderTarget(target); renderer.setClearColor(0x000000, 0); renderer.clear(true, true, true); renderer.render(scene, camera);
      const pixel = new Uint8Array(4); renderer.readRenderTargetPixels(target, 4, 4, 1, 1, pixel); scene.clear(); return [...pixel];
    };
    const mask = new THREE.DataTexture(new Uint8Array([64, 128, 192, 255]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
    mask.wrapS = mask.wrapT = THREE.RepeatWrapping; mask.minFilter = mask.magFilter = THREE.NearestFilter; mask.needsUpdate = true;
    const opacityRecipe = { index: 0, name: 'opacity', source: { shader: 'uber', constants: [], blendMode: 0,
      variables: { booleans: { enableOpacityScreenSpace: true, enableOpacityAnimation: true } } }, textures: {}, menuTextures: {} };
    const opacity = new NativeActorMaterial(opacityRecipe, { opacityTex: mask });
    const opacityPixel = sample(opacity);
    const stencil = new THREE.DataTexture(new Uint8Array([51, 102, 153, 204]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
    stencil.wrapS = stencil.wrapT = THREE.RepeatWrapping; stencil.minFilter = stencil.magFilter = THREE.NearestFilter; stencil.needsUpdate = true;
    const hologramRecipe = { index: 0, name: 'hologram', source: { shader: 'hologram', constants: ['STENCIL', 'COLORIZE', 'EMISSION'], blendMode: 1,
      variables: { floatVectors: { colorize: [0.5, 0.75, 1, 0.5], emission: [0.1, 0.15, 0.2, 1] } } }, textures: {}, menuTextures: {} };
    const hologram = new NativeActorMaterial(hologramRecipe, { stencilTex: stencil });
    const hologramPixel = sample(hologram);
    const glError = renderer.getContext().getError();
    opacity.dispose(); hologram.dispose(); mask.dispose(); stencil.dispose(); geometry.dispose(); target.dispose(); renderer.dispose();
    const textureOpacity = ((64 + 128) / 255) * (192 / 255);
    return { opacityPixel, hologramPixel, glError, opacityExpectedAlpha: Math.round(textureOpacity * 255),
      opacityExpectedRgb: Math.round(0.75 * textureOpacity * 255), hologramExpected: [51, 115, 204, 102] };
  });
  assert.ok(Math.abs(result.opacityPixel[3] - result.opacityExpectedAlpha) <= 1, `Opacity output ${result.opacityPixel}, expected alpha ${result.opacityExpectedAlpha}`);
  for (const channel of result.opacityPixel.slice(0, 3)) assert.ok(Math.abs(channel - result.opacityExpectedRgb) <= 1, 'Texture opacity must scale premultiplied RGB');
  assert.deepEqual(result.hologramPixel.map(value => Math.round(value)), result.hologramExpected);
  assert.equal(result.glError, 0);
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  const sourceFiles = [
    ['web/src/render/materials/native-materials.ts', '../src/render/native-materials.ts'],
    ['research/native/shaders/hologram.frag.shader.0.glsl', '../../research/native/shaders/hologram.frag.shader.0.glsl'],
    ['research/native/shaders/uber.frag.shader.0.glsl', '../../research/native/shaders/uber.frag.shader.0.glsl'],
  ];
  const appSources = Object.fromEntries(await Promise.all(sourceFiles.map(async ([label, relative]) => [label, hash(await readFile(new URL(relative, new URL("../../", import.meta.url))))])));
  const report = { status: 'passed', test: 'native opacity mask pixel and Hologram fragment arithmetic', appSources, ...result };
  const reportPath = path.resolve(process.env.BRAWL_PIXEL_REPORT ?? '../test-results/native-special-materials-pixel/verification.json');
  const { mkdir } = await import('node:fs/promises'); await mkdir(path.dirname(reportPath), { recursive: true });
  await writeFile(reportPath, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ status: report.status, opacityPixel: report.opacityPixel, hologramPixel: report.hologramPixel, reportPath }));
} finally { await browser.close(); }
