import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chromium } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: 'test-results/scene-textures', timeout: 60000 };
const manifest = JSON.parse(await readFile(new URL('../../../public/assets/materials/environment.json', import.meta.url), 'utf8'));
const data = JSON.parse(await readFile(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8'));
const report = { status: 'running', checks: [], errors: [], shaderErrors: [], nativeAndroidComparison: 'unrun' };
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error' && /shader|VALIDATE_STATUS|GL_INVALID/i.test(message.text())) report.shaderErrors.push(message.text()); });
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
  const png = Buffer.from(await page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 1; const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 1, 1); return c.toDataURL('image/png').split(',')[1]; }), 'base64');
  const quad = (x0, y0, x1, y1) => [{ texture: 0, vertices: [[x0, y0, 0, 0], [x1, y0, 1, 0], [x0, y1, 0, 1], [x1, y1, 1, 1]] }];
  const graph = { build: manifest.build, source: 'fixture.sc', sourceSha256: 'fixture-input', exports: { root: 1 }, modifiers: { 90: 38, 91: 39, 92: 40 }, texts: {}, matrices: [[1, 0, 0, 1, 0, 0], [1, 0, 0, 1, 1, 0]], colors: [[255, 255, 255, 255, 0, 0, 0], [255, 0, 0, 255, 0, 0, 0]], shapes: { 2: quad(-1, -1, 0, 0), 3: quad(-1, -1, 1, 1) }, clips: { 1: { children: [90, 2, 91, 3, 92], names: ['', '', '', '', ''], blending: [0, 0, 0, 0, 0], fps: 2, labels: {}, frames: [[[0, 0, 0], [1, 0, 0], [2, 0, 0], [3, 0, 1], [4, 0, 0]], [[0, 0, 0], [1, 1, 0], [2, 0, 0], [3, 0, 1], [4, 0, 0]]] } }, textures: [{ path: '/__scene-fixture.png', sha256: sha(png), width: 1, height: 1 }] };
  const graphBytes = Buffer.from(JSON.stringify(graph));
  await page.route('**/__scene-fixture.png', route => route.fulfill({ status: 200, contentType: 'image/png', body: png }));
  await page.route('**/__scene-fixture.json', route => route.fulfill({ status: 200, contentType: 'application/json', body: graphBytes }));
  const fixtureManifest = { build: manifest.build, animatedTextures: { fixture: { source: 'fixture.sc', sourceSha256: 'fixture-input', width: 8, height: 8, export: 'root' } }, graphs: { 'fixture.sc': { path: '/__scene-fixture.json', sha256: sha(graphBytes), sourceSha256: 'fixture-input' } } };
  const fixture = await page.evaluate(async manifest => {
    const T = await import('/node_modules/three/build/three.module.js');
    const { SceneTextureLibrary } = await import('/src/render/terrain/scene-textures.ts');
    const library = new SceneTextureLibrary(); library.load(manifest); const texture = await library.ensure('fixture'); library.activate(['fixture']);
    const gpu = new T.WebGLRenderer({ antialias: false }), outer = new T.WebGLRenderTarget(4, 4), target = new T.WebGLRenderTarget(8, 8);
    gpu.setSize(8, 8); gpu.setRenderTarget(outer); gpu.setViewport(1, 1, 2, 2); gpu.setScissor(1, 1, 2, 2); gpu.setScissorTest(true); gpu.setClearColor(new T.Color(.2, .3, .4), .4); gpu.autoClear = false;
    library.render(gpu, 0);
    const restore = { target: gpu.getRenderTarget() === outer, viewport: gpu.getViewport(new T.Vector4()).toArray(), scissor: gpu.getScissor(new T.Vector4()).toArray(), test: gpu.getScissorTest(), color: gpu.getClearColor(new T.Color()).toArray(), alpha: gpu.getClearAlpha(), autoClear: gpu.autoClear };
    const scene = new T.Scene(), camera = new T.OrthographicCamera(-1, 1, 1, -1, .1, 10); camera.position.z = 1; camera.updateMatrixWorld();
    const material = new T.ShaderMaterial({ vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'uniform sampler2D map;varying vec2 v;void main(){gl_FragColor=texture2D(map,v);}', uniforms: { map: { value: texture } } });
    const geometry = new T.PlaneGeometry(2, 2); scene.add(new T.Mesh(geometry, material));
    const sample = () => { gpu.setRenderTarget(target); gpu.setViewport(0, 0, 8, 8); gpu.setScissorTest(false); gpu.setClearColor(0, 0); gpu.clear(); gpu.render(scene, camera); const bytes = new Uint8Array(256); gpu.readRenderTargetPixels(target, 0, 0, 8, 8, bytes); return [[1, 1], [6, 1], [1, 6], [6, 6]].map(([x, y]) => [...bytes.slice((y * 8 + x) * 4, (y * 8 + x + 1) * 4)]); };
    const first = sample(); library.render(gpu, .5); const second = sample();
    const before = library.diagnostics; library.activate([]); library.render(gpu, 1); const stopped = library.diagnostics;
    library.activate(['fixture']); library.render(gpu, 0); const reset = sample(), after = library.diagnostics;
    library.dispose(); const disposed = library.diagnostics;
    material.dispose(); geometry.dispose(); target.dispose(); outer.dispose(); gpu.dispose();
    return { restore, first, second, reset, before, stopped, after, disposed };
  }, fixtureManifest);
  assert.equal(fixture.restore.target, true); assert.deepEqual(fixture.restore.viewport, [1, 1, 2, 2]); assert.deepEqual(fixture.restore.scissor, [1, 1, 2, 2]); assert.equal(fixture.restore.test, true); assert.equal(fixture.restore.alpha, .4); assert.equal(fixture.restore.autoClear, false);
  assert.deepEqual(fixture.first, [[255, 0, 0, 255], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]);
  assert.deepEqual(fixture.second, [[0, 0, 0, 0], [255, 0, 0, 255], [0, 0, 0, 0], [0, 0, 0, 0]]);
  assert.deepEqual(fixture.reset, fixture.first); assert.equal(fixture.after.targets[0].maskTargets, 1);
  assert.equal(fixture.before.targets[0].time, fixture.stopped.targets[0].time); assert.equal(fixture.disposed.prepared, 0); assert.equal(fixture.disposed.active, 0);
  report.checks.push({ name: 'GPU mask coverage, native centered/reflected projection, two source frames, renderer-state restoration, inactive clock, restart and disposal', fixture });

  const [id, entry] = Object.entries(manifest.animatedTextures)[0], sourceGraph = manifest.graphs[entry.source];
  const raw = await readFile(new URL('../public' + sourceGraph.path, new URL("../../", import.meta.url)));
  await page.route(`**${sourceGraph.path}`, route => route.fulfill({ status: 200, body: Buffer.concat([raw, Buffer.from(' ')]) }));
  const identityFailure = await page.evaluate(async ({ manifest, id }) => { const { SceneTextureLibrary } = await import('/src/render/terrain/scene-textures.ts'); const library = new SceneTextureLibrary(); library.load(manifest); window.__sceneTextureAudit = library; try { await library.ensure(id); return null; } catch (error) { return { error: error.message, diagnostics: library.diagnostics }; } }, { manifest, id });
  assert.match(identityFailure.error, /identity changed/); assert.equal(identityFailure.diagnostics.prepared, 0);
  await page.unroute(`**${sourceGraph.path}`);
  const actualGraph = JSON.parse(raw), atlas = actualGraph.textures[0];
  await page.route(`**${atlas.path}`, route => route.fulfill({ status: 500, body: 'Injected source atlas failure' }));
  const atlasFailure = await page.evaluate(async id => { try { await window.__sceneTextureAudit.ensure(id); return null; } catch (error) { return { error: error.message, diagnostics: window.__sceneTextureAudit.diagnostics }; } }, id);
  assert.match(atlasFailure.error, /HTTP 500/); assert.equal(atlasFailure.diagnostics.prepared, 0);
  await page.unroute(`**${atlas.path}`);
  const actual = await page.evaluate(async ({ ids }) => {
    const T = await import('/node_modules/three/build/three.module.js'), library = window.__sceneTextureAudit;
    await Promise.all(ids.map(id => library.ensure(id))); library.activate(ids);
    const renderer = new T.WebGLRenderer({ antialias: false }); renderer.setSize(16, 16);
    for (let i = 0; i < 20; i++) library.render(renderer, i === 0 ? 0 : 1 / 30);
    const result = library.diagnostics; library.activate([]); library.dispose(); renderer.dispose(); return result;
  }, { ids: Object.keys(manifest.animatedTextures) });
  assert.equal(actual.prepared, Object.keys(manifest.animatedTextures).length);
  assert.ok(actual.targets.filter(target => target.renders > 1).length > 20);
  assert.ok(actual.targets.some(target => target.maskTargets > 0));
  report.checks.push({ name: 'Graph SHA corruption and atlas HTTP failure prevent publication; retry renders all 81 original texture references including masks and nested animation', identityFailure, atlasFailure, actual });
  let releaseGraph;
  let graphArrived;
  const arrived = new Promise(resolve => { graphArrived = resolve; });
  await page.route(`**${sourceGraph.path}`, async route => { graphArrived(); await new Promise(resolve => { releaseGraph = resolve; }); await route.fulfill({ status: 200, contentType: 'application/json', body: raw }); });
  const cancelledTask = page.evaluate(async ({ manifest, id }) => {
    const { SceneTextureLibrary } = await import('/src/render/terrain/scene-textures.ts'); const library = new SceneTextureLibrary(); library.load(manifest); window.__sceneTextureCancelled = library;
    try { await library.ensure(id); return null; } catch (error) { return { message: error.message, diagnostics: library.diagnostics }; }
  }, { manifest, id });
  await arrived; await page.evaluate(() => window.__sceneTextureCancelled.dispose()); releaseGraph();
  const cancelled = await cancelledTask; assert.match(cancelled.message, /cancelled/); assert.equal(cancelled.diagnostics.prepared, 0);
  await page.unroute(`**${sourceGraph.path}`);
  const retried = await page.evaluate(async id => { const library = window.__sceneTextureCancelled; await library.ensure(id); const diagnostics = library.diagnostics; library.dispose(); return diagnostics; }, id);
  assert.equal(retried.prepared, 1);
  report.checks.push({ name: 'Disposal during pending graph acquisition prevents stale publication; a later acquisition succeeds', cancelled, retried });

  const arenas = [];
  for (const theme of ['Arcade', 'CandyStand', 'PuzzleWorld', 'LoveSwampShowdown']) {
    const arena = data.maps.find(map => map.LocationTheme === theme);
    await page.evaluate(arena => { window.__brawl.store.value.arena = arena.Name; window.__brawl.store.value.mode = arena.GameModeVariation; }, arena);
    await page.locator('[data-action=play]').click(); await page.waitForSelector('.match-screen');
    await page.waitForTimeout(200);
    const running = await page.evaluate(() => window.__brawl.library.environmentMaterials.sceneTextures.diagnostics);
    assert.ok(running.active > 0); assert.ok(running.targets.some(target => target.renders > 0));
    await page.screenshot({ path: `${CONFIG.output}/${theme}.png` });
    await page.keyboard.press('Escape'); await page.locator('[data-action=exit]').click(); await page.waitForSelector('.native-home');
    const stopped = await page.evaluate(() => window.__brawl.library.environmentMaterials.sceneTextures.diagnostics.active);
    assert.equal(stopped, 0); arenas.push({ arena: arena.Name, theme, activeTextures: running.active, stopped });
  }
  report.checks.push({ name: 'Four actual arenas activate their original material texture animations and release the active set on exit', arenas });
  assert.deepEqual(report.errors, []); assert.deepEqual(report.shaderErrors, []); report.status = 'pass';
  report.checks.forEach(check => console.log(`PASS ${check.name}`));
} finally {
  await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2));
  await browser.close();
}
