import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: 'test-results/native-materials', timeout: 60000 };
const report = { status: 'running', checks: [], errors: [], consoleErrors: [], failures: [], injectedFailures: [], nativeAndroidComparison: 'unrun' };
const manifest = JSON.parse(await readFile(new URL('../../../public/assets/materials/manifest.json', import.meta.url), 'utf8'));
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true });
let page;
try {
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); page.setDefaultTimeout(CONFIG.timeout);
  const bullTexture = manifest.textures[manifest.actors.bull.materials[0].textures.diffuseTex].path;
  page.on('pageerror', e => report.errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !m.location().url.endsWith(bullTexture)) report.consoleErrors.push(m.text()); });
  page.on('response', r => { if (r.status() >= 400 && !(r.status() === 500 && r.url().endsWith(bullTexture))) report.failures.push(`${r.status()} ${r.url()}`); });
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
  const pixels = await page.evaluate(async () => {
    const T = await import('/node_modules/three/build/three.module.js'), { NativeActorMaterial } = await import('/src/render/materials/native-materials.ts');
    const gpu = new T.WebGLRenderer({ antialias: false, alpha: true }), target = new T.WebGLRenderTarget(4, 4, { depthBuffer: false });
    gpu.setSize(4, 4); gpu.setRenderTarget(target); gpu.setClearColor(0x0000ff, 1);
    const scene = new T.Scene(), camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10); camera.position.z = 2; camera.updateMatrixWorld();
    const geometry = new T.PlaneGeometry(2, 2), textures = [], materials = [];
    const tex = data => { const t = new T.DataTexture(new Uint8Array(data), 1, 1); t.needsUpdate = true; textures.push(t); return t; };
    const recipe = (mode = 4) => ({ index: 0, name: 'gpu-source', source: { shader: 'uber', blendMode: mode, constants: ['DIFFUSE', 'SPECULAR', 'LIGHTMAP', 'OPACITY'], variables: { floats: { opacity: 1 } } }, textures: {}, menuTextures: {} });
    const material = new NativeActorMaterial(recipe(), { diffuseTex: tex([128, 160, 200, 255]), specularTex: tex([40, 60, 80, 255]), lightmapDiffuse: tex([128, 64, 32, 255]), lightmapSpecular: tex([20, 40, 60, 255]) }); materials.push(material);
    const mesh = new T.Mesh(geometry, material); scene.add(mesh);
    const sample = () => { gpu.clear(); gpu.render(scene, camera); const p = new Uint8Array(4); gpu.readRenderTargetPixels(target, 2, 2, 1, 1, p); return [...p]; };
    const lit = sample(), expected = [128 * 128 / 255 + 40 * 20 / 255, 160 * 64 / 255 + 60 * 40 / 255, 200 * 32 / 255 + 80 * 60 / 255].map(v => Math.round(v * 0.75));
    material.setFace(tex([20, 40, 60, 128]), new T.Vector4(0, 0, 0.5, 0.5));
    const face = sample(), expectedFace = expected.map((v, i) => Math.round(v * (1 - 128 / 255) + [20, 40, 60][i]));
    const blends = [];
    for (const mode of [0, 1, 5]) {
      const r = recipe(mode); r.source.constants = ['DIFFUSE', 'OPACITY']; r.source.variables = { floats: { opacity: 0.5 }, floatVectors: { diffuse: [1, 0, 0, 1] } };
      const m = new NativeActorMaterial(r, {}); materials.push(m); mesh.material = m;
      blends.push({ mode, pixel: sample() });
    }
    scene.clear(); geometry.dispose(); materials.forEach(m => m.dispose()); textures.forEach(t => t.dispose()); target.dispose(); gpu.dispose();
    return { lit, expected, face, expectedFace, blends };
  });
  for (let i = 0; i < 3; i++) { assert.ok(Math.abs(pixels.lit[i] - pixels.expected[i]) <= 2); assert.ok(Math.abs(pixels.face[i] - pixels.expectedFace[i]) <= 2); }
  for (const { mode, pixel } of pixels.blends) {
    const red = mode === 5 ? 0.1875 * 255 : 0.375 * 255, blue = mode === 1 ? 255 : 127.5;
    assert.ok(Math.abs(pixel[0] - red) <= 2 && pixel[1] === 0 && Math.abs(pixel[2] - blue) <= 2, `Native blend ${mode}: ${pixel}`);
  }
  report.checks.push({ name: 'Actual GPU output matches source diffuse/specular arithmetic, unoccluded facing, stencil-last and native blend factors', pixels });

  const isolation = await page.evaluate(async () => {
    const { library } = window.__brawl; await library.ensure(['nita']);
    const before = library.faces.diagnostics.active, menu = library.presentation('nita', 'home'), source = library.actor('nita');
    const first = root => { let found; root.traverse(n => { if (n.isMesh && !found) found = (Array.isArray(n.material) ? n.material[0] : n.material); }); return found; };
    const a = first(menu.members[0].root), b = first(source.root), texture = a.uniforms.nativeDiffuse.value;
    const result = { differentMaterials: a.uuid !== b.uuid, sharedDiffuse: texture === b.uniforms.nativeDiffuse.value, menuLight: a.uniforms.nativeLightDiffuse.value.name, sourceLight: b.uniforms.nativeLightDiffuse.value.name,
      faceTargetsIndependent: a.uniforms.nativeFace.value.uuid !== b.uniforms.nativeFace.value.uuid, suppliedMips: texture.mipmaps.length, noMipGeneration: !texture.generateMipmaps, noYFlip: !texture.flipY, rawColorSpace: texture.colorSpace === '', before };
    menu.stop(); source.stop(); result.after = library.faces.diagnostics.active; return result;
  });
  assert.equal(isolation.differentMaterials, true); assert.equal(isolation.sharedDiffuse, true); assert.equal(isolation.faceTargetsIndependent, true);
  assert.equal(isolation.menuLight, 'menu_diffuse_lightmap.sctx'); assert.equal(isolation.sourceLight, 'diffuse_lightmap.sctx');
  assert.ok(isolation.suppliedMips > 1 && isolation.noMipGeneration && isolation.noYFlip && isolation.rawColorSpace); assert.equal(isolation.after, isolation.before);
  report.checks.push({ name: 'Menu/source contexts and faces stay independent while immutable original mip textures are shared; stop releases instances', isolation });

  const open = async id => { await page.locator('[data-action=brawlers]').click(); await page.locator('#brawler-search').fill(id); await page.locator(`.native-brawler-card[data-value=${id}]`).click(); };
  const close = async () => { await page.locator('.native-notice [data-action=close]').first().click(); await page.waitForSelector('.native-home'); };
  let fail = true;
  await page.route(`**${bullTexture}`, async route => { if (fail) { fail = false; await route.fulfill({ status: 500, body: 'Injected texture failure' }); } else await route.continue(); });
  await open('bull'); await page.waitForSelector('.native-notice');
  assert.equal(await page.evaluate(() => window.__brawl.library.models.has('bull')), false); assert.equal(await page.locator('.native-brawler-detail').count(), 0);
  report.injectedFailures.push('Bull material texture HTTP 500'); await close(); await open('bull'); await page.waitForSelector('.native-brawler-detail'); await page.locator('[data-action=select-current]').click(); await page.waitForSelector('.native-home');
  const coltTexture = manifest.textures[manifest.actors.colt.materials[0].textures.diffuseTex].path;
  const raw = await readFile(new URL('../public' + coltTexture, new URL("../../", import.meta.url))); let corrupt = true;
  await page.route(`**${coltTexture}`, async route => { if (corrupt) { corrupt = false; const bytes = Buffer.from(raw); bytes[bytes.length - 1] ^= 1; await route.fulfill({ status: 200, body: bytes }); } else await route.continue(); });
  await open('colt'); await page.waitForSelector('.native-notice'); assert.match(await page.locator('.native-notice').textContent(), /texture identity changed/);
  assert.equal(await page.evaluate(() => window.__brawl.library.models.has('colt')), false); report.injectedFailures.push('Colt material texture SHA mismatch'); await close(); await open('colt'); await page.waitForSelector('.native-brawler-detail');
  report.checks.push('Failed or changed mip packages block model publication and UI commit; both ordinary retries succeed');
  await page.screenshot({ path: `${CONFIG.output}/colt-native-material.png` });
  assert.deepEqual(report.errors, []); assert.deepEqual(report.consoleErrors, []); assert.deepEqual(report.failures, []); report.status = 'passed';
} catch (error) { report.status = 'failed'; report.error = String(error); if (page) await page.screenshot({ path: `${CONFIG.output}/failure.png` }).catch(() => {}); throw error; }
finally { await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2)); await browser.close(); console.log(JSON.stringify({ status: report.status, checks: report.checks.length, errors: report.errors, consoleErrors: report.consoleErrors, failures: report.failures })); }
