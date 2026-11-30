import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: 'test-results/starr-drop', viewport: { width: 960, height: 720 } };
const report = { status: 'running', checks: [], errors: [], consoleErrors: [], failures: [], injectedFailures: [], nativeAndroidComparison: 'unrun', projection: 'Fixture uses the supplied perspective descriptor; exact source camera type is unresolved. No production opening UI or reward grant is claimed.' };
const manifest = JSON.parse(await readFile(new URL('../../../public/assets/starr-drop/manifest.json', import.meta.url), 'utf8'));
const browser = await chromium.launch({ headless: true });
await mkdir(CONFIG.output, { recursive: true });
let page;
try {
  page = await browser.newPage({ viewport: CONFIG.viewport }); page.setDefaultTimeout(60000);
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error' && !message.text().includes('500 (Internal Server Error)')) report.consoleErrors.push(message.text()); });
  page.on('response', response => { if (response.status() >= 400 && !(response.status() === 500 && response.url().endsWith(manifest.model.model))) report.failures.push(`${response.status()} ${response.url()}`); });
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
  const fixture = await page.evaluate(async () => {
    const T = await import('/node_modules/three/build/three.module.js'), module = await import('/src/render/actors/starr-drop.ts');
    const [library, concurrent] = await Promise.all([window.__brawl.assets.ensureStarrDrop(), window.__brawl.assets.ensureStarrDrop()]);
    if (library !== concurrent) throw new Error('Concurrent native asset requests did not share their prepared library');
    const a = library.create('RareStar'), b = library.create('EpicStar');
    const source = await fetch(module.STARR_DROP_BUILD.manifest).then(response => response.json());
    const descriptor = source.sourceCameras[0].perspective, camera = new T.PerspectiveCamera(descriptor.yfov * 180 / Math.PI, 960 / 720, descriptor.znear, descriptor.zfar);
    camera.position.fromArray(source.sourceCameraNodes[0].translation); camera.updateMatrixWorld(true);
    const gpu = new T.WebGLRenderer({ antialias: true, alpha: true }); gpu.setSize(960, 720); gpu.setClearColor(0x0055aa, 1);
    gpu.domElement.id = 'starr-drop-fixture'; Object.assign(gpu.domElement.style, { position: 'fixed', inset: '0', zIndex: '100000' }); document.body.append(gpu.domElement);
    const scene = new T.Scene(); scene.add(a.root);
    const target = new T.WebGLRenderTarget(256, 256), pixels = new Uint8Array(256 * 256 * 4);
    const sample = instance => {
      instance.renderFace(gpu); gpu.setRenderTarget(target); gpu.setClearColor(0, 0); gpu.clear(); gpu.render(scene, camera); gpu.readRenderTargetPixels(target, 0, 0, 256, 256, pixels); gpu.setRenderTarget(null); gpu.setClearColor(0x0055aa, 1); gpu.render(scene, camera);
      let opaque = 0, black = 0, hash = 2166136261;
      for (let i = 0; i < pixels.length; i += 4) { if (pixels[i + 3]) opaque++; if (pixels[i + 3] && pixels[i] < 20 && pixels[i + 1] < 20 && pixels[i + 2] < 20) black++; }
      for (const value of pixels) hash = Math.imul(hash ^ value, 16777619) >>> 0;
      return { opaque, black, hash };
    };
    const material = instance => { let result; instance.root.traverse(node => { if (node.isMesh) result = node.material; }); return result; };
    const isolation = { distinctRoots: a.root.uuid !== b.root.uuid, distinctBones: a.root.getObjectByName('DEF-STAR-TOP').uuid !== b.root.getObjectByName('DEF-STAR-TOP').uuid,
      distinctMaterials: material(a).uuid !== material(b).uuid, distinctFaces: a.faceTarget.texture.uuid !== b.faceTarget.texture.uuid, sharedMipTextures: material(a).uniforms.nativeDiffuse.value === material(b).uniforms.nativeDiffuse.value };
    a.update(0.4); const idle = sample(a), idleState = a.diagnostics;
    a.play('miss'); a.update(0.1); const miss = sample(a), missState = a.diagnostics;
    a.update(0.3); const afterMiss = a.diagnostics;
    a.play('upgrade', 'EpicStar'); a.update(0.1); const upgrade = sample(a), upgradeState = a.diagnostics;
    a.update(0.3); const independent = a.diagnostics;
    for (let i = 0; i < 14; i++) a.update(0.1); const faceReturned = a.diagnostics;
    a.play('open'); a.update(0.4); const open = sample(a), openState = a.diagnostics;
    for (let i = 0; i < 25; i++) a.update(0.1); const stopped = a.diagnostics;
    a.play('intro'); a.update(0.4); const restarted = sample(a);
    let invalid = ''; const before = JSON.stringify(a.diagnostics);
    try { a.play('upgrade', 'AbsentStar'); } catch (error) { invalid = error.message; }
    const unchanged = JSON.stringify(a.diagnostics) === before;
    const originalTarget = new T.WebGLRenderTarget(32, 32); gpu.setRenderTarget(originalTarget); gpu.setViewport(1, 2, 16, 17); gpu.setScissor(3, 4, 10, 11); gpu.setScissorTest(true); gpu.setClearColor(0x123456, 0.6); gpu.autoClear = false;
    a.play('upgrade'); a.renderFace(gpu);
    const stateRestored = { target: gpu.getRenderTarget() === originalTarget, viewport: gpu.getViewport(new T.Vector4()).toArray(), scissor: gpu.getScissor(new T.Vector4()).toArray(), scissorTest: gpu.getScissorTest(), alpha: gpu.getClearAlpha(), color: gpu.getClearColor(new T.Color()).getHex(), autoClear: gpu.autoClear };
    gpu.setRenderTarget(null); gpu.setScissorTest(false); gpu.setViewport(0, 0, 960, 720); gpu.autoClear = true; gpu.setClearColor(0x0055aa, 1); a.play('idle'); sample(a);
    window.__starrFixture = { library, a, b, gpu, scene, camera, target, originalTarget, sample };
    return { isolation, idle, idleState, miss, missState, afterMiss, upgrade, upgradeState, independent, faceReturned, open, openState, stopped, restarted, invalid, unchanged, stateRestored };
  });
  assert.ok(Object.values(fixture.isolation).every(Boolean));
  assert.equal(fixture.idleState.phase, 'idle'); assert.equal(fixture.missState.phase, 'miss'); assert.equal(fixture.afterMiss.phase, 'idle');
  assert.equal(fixture.upgradeState.container, 'EpicStar'); assert.equal(fixture.independent.phase, 'idle'); assert.equal(fixture.independent.face, 'starr_01_change'); assert.equal(fixture.faceReturned.face, 'starr_01_idle');
  assert.equal(fixture.openState.phase, 'open'); assert.equal(fixture.stopped.phase, 'open'); assert.equal(fixture.stopped.frame, 157); assert.equal(fixture.stopped.face, 'starr_01_idle');
  for (const pixels of [fixture.idle, fixture.miss, fixture.upgrade, fixture.open]) assert.ok(pixels.opaque > 100, JSON.stringify(pixels));
  assert.ok(fixture.idle.black > 10, 'Source face must actually reach the GPU'); assert.notEqual(fixture.idle.hash, fixture.miss.hash); assert.notEqual(fixture.upgrade.hash, fixture.open.hash); assert.equal(fixture.restarted.hash, fixture.idle.hash);
  assert.match(fixture.invalid, /container is unresolved/); assert.equal(fixture.unchanged, true);
  assert.deepEqual(fixture.stateRestored, { target: true, viewport: [1, 2, 16, 17], scissor: [3, 4, 10, 11], scissorTest: true, alpha: 0.6, color: 0x123456, autoClear: false });
  report.checks.push({ name: 'Actual source model and stencil GPU output; independent body/face clocks, phase completion/restart, instance isolation, invalid event rejection and render-state restoration', fixture });
  await page.screenshot({ path: `${CONFIG.output}/rare-idle.png` });
  const rarities = [];
  for (const name of Object.keys(manifest.containers)) {
    const state = await page.evaluate(name => { const f = window.__starrFixture; f.a.play('upgrade', name); f.a.update(0.1); return { state: f.a.diagnostics, pixels: f.sample(f.a) }; }, name);
    rarities.push(state); await page.screenshot({ path: `${CONFIG.output}/${name}.png` });
  }
  assert.equal(new Set(rarities.map(item => item.state.rarity)).size, 5);
  report.checks.push({ name: 'All five source container identities select their original phase/face bindings', rarities });
  assert.ok(rarities.find(item => item.state.container === 'LegendaryStar').state.frame > 85);
  const cleanup = await page.evaluate(() => { const f = window.__starrFixture; f.b.dispose(); f.b.dispose(); const afterOne = f.library.diagnostics; window.__brawl.assets.releaseStarrDrop(); window.__brawl.assets.releaseStarrDrop(); const afterAll = f.library.diagnostics; let error = ''; try { f.library.create('RareStar'); } catch (e) { error = e.message; } f.target.dispose(); f.originalTarget.dispose(); f.gpu.dispose(); f.gpu.domElement.remove(); return { afterOne, afterAll, error }; });
  assert.equal(cleanup.afterOne.active, 1); assert.equal(cleanup.afterAll.active, 0); assert.equal(cleanup.afterAll.ready, false); assert.match(cleanup.error, /not ready/);
  report.checks.push({ name: 'Idempotent instance/library cleanup and rejection after disposal', cleanup });
  const modelRaw = await readFile(new URL('../public' + manifest.model.model, new URL("../../", import.meta.url))); let mode = 'http';
  await page.route(`**${manifest.model.model}`, async route => {
    if (mode === 'http') { await route.fulfill({ status: 500, body: 'Injected model failure' }); return; }
    if (mode === 'hash') { const raw = Buffer.from(modelRaw); raw[raw.length - 1] ^= 1; await route.fulfill({ status: 200, body: raw }); return; }
    await route.continue();
  });
  const load = () => page.evaluate(async () => { const { StarrDropLibrary, STARR_DROP_BUILD } = await import('/src/render/actors/starr-drop.ts'); try { const library = await StarrDropLibrary.load({ version: STARR_DROP_BUILD.version, sha: STARR_DROP_BUILD.fingerprint }); const ready = library.diagnostics.ready; library.dispose(); return { ready }; } catch (e) { return { error: e.message }; } });
  assert.match((await load()).error, /HTTP 500/); report.injectedFailures.push('Model HTTP 500'); mode = 'hash'; assert.match((await load()).error, /identity changed/); report.injectedFailures.push('Corrupted model SHA'); mode = 'ok'; assert.equal((await load()).ready, true);
  const graphRaw = await readFile(new URL('../public' + manifest.faces.path, new URL("../../", import.meta.url))); let graphFail = true;
  await page.route(`**${manifest.faces.path}`, async route => { if (graphFail) { const raw = Buffer.from(graphRaw); raw[raw.length - 1] ^= 1; await route.fulfill({ status: 200, body: raw }); } else await route.continue(); });
  assert.match((await load()).error, /identity changed/); report.injectedFailures.push('Corrupted face graph SHA'); graphFail = false; assert.equal((await load()).ready, true);
  const materials = JSON.parse(await readFile(new URL('../public' + manifest.materials, new URL("../../", import.meta.url)), 'utf8'));
  const texturePath = Object.values(materials.textures)[0].path, textureRaw = await readFile(new URL('../public' + texturePath, new URL("../../", import.meta.url)));
  let textureFail = true;
  await page.route(`**${texturePath}`, async route => { if (textureFail) { const raw = Buffer.from(textureRaw); raw[raw.length - 1] ^= 1; await route.fulfill({ status: 200, body: raw }); } else await route.continue(); });
  assert.match((await load()).error, /texture identity changed/); report.injectedFailures.push('Corrupted original mip package SHA'); textureFail = false; assert.equal((await load()).ready, true);
  report.checks.push('Failed model/face acquisitions never publish a ready library; clean retries succeed');
  const cancellation = await page.evaluate(async () => {
    const assets = window.__brawl.assets;
    const task = assets.ensureStarrDrop().then(() => 'unexpected success', error => error.message);
    assets.releaseStarrDrop(); const cancelled = await task;
    const ready = await assets.ensureStarrDrop(); const afterRetry = ready.diagnostics; assets.releaseStarrDrop();
    return { cancelled, afterRetry, empty: assets.starrDrop === null };
  });
  assert.match(cancellation.cancelled, /cancelled/); assert.equal(cancellation.afterRetry.ready, true); assert.equal(cancellation.empty, true);
  report.checks.push({ name: 'NativeAssets cancels an in-flight acquisition and a subsequent request prepares a clean library', cancellation });
  const buildMismatch = await page.evaluate(async () => { const { StarrDropLibrary } = await import('/src/render/actors/starr-drop.ts'); try { await StarrDropLibrary.load({ version: 'different', sha: 'different' }); } catch (e) { return e.message; } });
  assert.match(buildMismatch, /different APK build/);
  assert.deepEqual(report.errors, []); assert.deepEqual(report.consoleErrors, []); assert.deepEqual(report.failures, []); report.status = 'passed';
} catch (error) { report.status = 'failed'; report.error = String(error); if (page) await page.screenshot({ path: `${CONFIG.output}/failure.png` }).catch(() => {}); throw error; }
finally { await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2)); await browser.close(); console.log(JSON.stringify({ status: report.status, checks: report.checks.length, errors: report.errors, consoleErrors: report.consoleErrors, failures: report.failures })); }
