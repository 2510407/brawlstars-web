import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: 'test-results/environment-materials', timeout: 60000 };
const manifest = JSON.parse(await readFile(new URL('../../../public/assets/materials/environment.json', import.meta.url), 'utf8'));
const report = { status: 'running', checks: [], errors: [], nativeAndroidComparison: 'unrun' };
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', error => report.errors.push(error.message));
  const shaderErrors = [];
  page.on('console', message => { if (message.type() === 'error' && /shader|VALIDATE_STATUS|GL_INVALID/i.test(message.text())) shaderErrors.push(message.text()); });
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
  const gpu = await page.evaluate(async () => {
    const T = await import('/node_modules/three/build/three.module.js');
    const { NativeActorMaterial } = await import('/src/render/materials/native-materials.ts');
    const renderer = new T.WebGLRenderer({ antialias: false }); renderer.setSize(64, 64);
    const target = new T.WebGLRenderTarget(64, 64), scene = new T.Scene();
    const camera = new T.OrthographicCamera(-2, 2, 2, -2, .1, 10); camera.position.z = 5; camera.updateMatrixWorld();
    const geometry = new T.PlaneGeometry(1, 1);
    const material = new NativeActorMaterial({ index: 0, name: 'scenery-instance', source: { shader: 'uber', blendMode: 4, constants: [], variables: { floatVectors: { diffuse: [.8, .4, .2, 1] } } }, textures: {}, menuTextures: {} }, {}, 'source');
    const matrices = [new T.Matrix4().compose(new T.Vector3(-.9, -.3, 0), new T.Quaternion().setFromEuler(new T.Euler(.3, .5, .2)), new T.Vector3(.8, 1.3, .7)), new T.Matrix4().compose(new T.Vector3(.9, .4, 0), new T.Quaternion().setFromEuler(new T.Euler(-.6, -.5, -.2)), new T.Vector3(1.2, .6, 1.1))];
    const instances = new T.InstancedMesh(geometry, material, matrices.length);
    matrices.forEach((matrix, i) => instances.setMatrixAt(i, matrix));
    renderer.setRenderTarget(target); renderer.setClearColor(0, 0);
    const draw = () => { const pixels = new Uint8Array(64 * 64 * 4); renderer.render(scene, camera); renderer.readRenderTargetPixels(target, 0, 0, 64, 64, pixels); return pixels; };
    scene.add(instances); const instanced = draw(); scene.remove(instances);
    matrices.forEach(matrix => { const mesh = new T.Mesh(geometry, material); mesh.matrixAutoUpdate = false; mesh.matrix.copy(matrix); scene.add(mesh); });
    const ordinary = draw(); let differences = 0, covered = 0, maximumError = 0, left = 0, right = 0;
    for (let i = 0; i < ordinary.length; i++) { const error = Math.abs(instanced[i] - ordinary[i]); maximumError = Math.max(maximumError, error); if (error > 2) differences++; }
    for (let i = 3; i < instanced.length; i += 4) if (instanced[i]) { covered++; if ((i >> 2) % 64 < 32) left++; else right++; }
    scene.clear();
    const blendGeometry = new T.PlaneGeometry(4, 4);
    const normals = blendGeometry.getAttribute('normal'); for (let i = 0; i < normals.count; i++) normals.setXYZ(i, 0, 1, 0);
    const blend = new NativeActorMaterial({ index: 0, name: 'source-mode6', source: { shader: 'uber', blendMode: 6, constants: [], variables: { floatVectors: { diffuse: [.8, .4, .2, .5] } } }, textures: {}, menuTextures: {} }, {}, 'source');
    scene.add(new T.Mesh(blendGeometry, blend)); renderer.setClearColor(0x0000ff, 1);
    const blended = draw(), mode6Pixel = [...blended.slice((32 * 64 + 32) * 4, (32 * 64 + 32) * 4 + 4)];
    instances.dispose(); geometry.dispose(); material.dispose(); blend.dispose(); blendGeometry.dispose(); target.dispose(); renderer.dispose();
    return { differences, maximumError, covered, left, right, mode6Pixel };
  });
  assert.equal(gpu.differences, 0, JSON.stringify(gpu)); assert.ok(gpu.left > 30 && gpu.right > 30);
  assert.ok(gpu.mode6Pixel.every((value, index) => Math.abs(value - [102, 51, 255, 255][index]) <= 2), `Native SRC_ALPHA/ONE mode: ${gpu.mode6Pixel}`);
  report.checks.push({ name: 'Instanced positions and normals match ordinary transformed meshes on the GPU, including nonuniform scale and rotation', gpu });

  const id = 'env_bgr_bb_arena_ground_geo', entry = manifest.actors[id];
  const texture = manifest.textures[Object.values(entry.materials[0].textures)[0]];
  let fail = true;
  await page.route(`**${texture.path}`, route => fail ? (fail = false, route.fulfill({ status: 500, body: 'Injected scenery texture failure' })) : route.continue());
  const failure = await page.evaluate(async id => { try { await window.__brawl.library.ensure([id]); return null; } catch (error) { return { message: error.message, published: window.__brawl.library.models.has(id) }; } }, id);
  assert.match(failure.message, /HTTP 500/); assert.equal(failure.published, false);
  await page.unroute(`**${texture.path}`);
  await page.evaluate(async id => window.__brawl.library.ensure([id]), id);
  report.checks.push({ name: 'Scenery texture failure rejects model publication; ordinary retry recovers', failure });

  const all = await page.evaluate(async names => {
    const { library } = window.__brawl;
    await library.ensure(names);
    return names.map(id => { const native = [], retained = []; library.models.get(id).scene.traverse(node => { if (!node.isMesh) return; for (const material of Array.isArray(node.material) ? node.material : [node.material]) { (material.userData.nativeActorMaterial ? native : retained).push(material.name); if (material.userData.nativeActorMaterial && material.context !== 'source') throw new Error('Unexpected menu lightmap on scenery'); } }); return { id, native: [...new Set(native)], retained: [...new Set(retained)] }; });
  }, Object.keys(manifest.actors));
  assert.equal(all.length, Object.keys(manifest.actors).length);
  for (const model of all) {
    const entry = manifest.actors[model.id];
    for (const name of model.native) assert.ok(entry.materials.some(material => material.name === name));
    for (const name of model.retained) assert.ok(entry.passthrough.some(material => material.name === name));
  }
  report.checks.push({ name: 'Every scenery model loads with source-context materials and only explicitly enumerated retained recipes', models: all });
  await page.locator('[data-action=play]').click(); await page.waitForSelector('.match-screen');
  await page.waitForTimeout(250); await page.screenshot({ path: `${CONFIG.output}/mine.png` });
  const batches = await page.evaluate(() => { const result = []; window.__brawl.renderer.world.traverse(node => { if (node.isInstancedMesh) result.push({ count: node.count, native: !!node.material.userData.nativeActorMaterial, name: node.material.name }); }); return result; });
  assert.ok(batches.some(batch => batch.native && batch.count > 1));
  assert.deepEqual(shaderErrors, []); assert.deepEqual(report.errors, []);
  report.checks.push({ name: 'Actual mine arena draws native instanced scenery without shader errors', batches });
  report.status = 'pass';
  for (const check of report.checks) console.log(`PASS ${check.name}`);
} finally {
  await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2));
  await browser.close();
}
