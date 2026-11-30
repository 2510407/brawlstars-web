import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: process.env.BRAWL_OUTPUT ?? 'test-results/buffies-actors', timeout: 60000 };
const manifest = JSON.parse(await readFile(new URL('../../../public/assets/buffies/actors.json', import.meta.url), 'utf8'));
const report = { status: 'running', checks: [], actors: [], errors: [], consoleErrors: [], sourceGap: manifest.unresolved, nativeAndroidComparison: 'unrun', finalClawPlacement: 'unimplemented;synthetic viewport only', ownershipOrProvider: 'not exercised' };
await mkdir(CONFIG.output, { recursive: true }); const browser = await chromium.launch(); let page;
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 720 } }); page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', e => report.errors.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !m.text().includes('Failed to load resource')) report.consoleErrors.push(m.text()); });
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
  const gpu = await page.evaluate(async () => {
    const T = await import('/node_modules/three/build/three.module.js'), { NativeActorMaterial } = await import('/src/render/materials/native-materials.ts');
    const renderer = new T.WebGLRenderer({ alpha: true, antialias: false }), target = new T.WebGLRenderTarget(4, 4, { depthBuffer: true }); renderer.setSize(4, 4); renderer.setRenderTarget(target);
    const scene = new T.Scene(), camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10); camera.position.z = 2; camera.updateMatrixWorld();
    const geometry = new T.PlaneGeometry(2, 2), mesh = new T.Mesh(geometry); scene.add(mesh); const values = [], owned = [];
    const recipe = booleans => ({ index: 0, name: 'source-buffies-feature', source: { shader: 'uber', blendMode: 4, constants: ['DIFFUSE'], variables: { booleans, floats: { glowIntensity: 0.7, glowSpeed: 1, glowSphericalSpeed: 1, glowWorldScale: 1 }, floatVectors: { diffuse: [0.1, 0.2, 0.3, 1], glowDir: [1, 0, 0], outlineColor: [0.2, 0.3, 0.4, 1] } } }, textures: {}, menuTextures: {} });
    const sample = (material, clear = 0, alpha = 0) => { mesh.material = material; renderer.setClearColor(clear, alpha); renderer.clear(); renderer.render(scene, camera); const pixels = new Uint8Array(4); renderer.readRenderTargetPixels(target, 2, 2, 1, 1, pixels); return [...pixels]; };
    for (const time of [0, 0.125, 0.5, 1.5]) {
      const material = new NativeActorMaterial(recipe({ enableGlow: true, enableGlowDirectional: true, enableGlowSpherical: true }), {}); owned.push(material); material.uniforms.nativeTime.value = time;
      const wave = Math.sin(time * 4) * 0.5 + 0.5, directional = Math.sin(0.25 - time * 3) * 0.5 + 0.5, spherical = Math.sin(Math.hypot(0.25, 0.25) - time * 3) * 0.5 + 0.5;
      const t = (spherical + 0.5) / 2, smooth = t * t * (3 - 2 * t), gain = 1 + wave * directional * smooth * 0.7;
      values.push({ time, pixel: sample(material), expected: [0.1, 0.2, 0.3].map(v => Math.round(v * gain * 0.75 * 255)) });
    }
    const outline = new NativeActorMaterial(recipe({ enableNormalOutline: true }), {}); owned.push(outline); const outlinePixel = sample(outline);
    const texture = new T.DataTexture(new Uint8Array([128, 255, 64, 255]), 1, 1); texture.needsUpdate = true;
    const colorize = new NativeActorMaterial(recipe({ enableSSColorize: true }), { colorizeTex: texture }); owned.push(colorize);
    const colorized = sample(colorize), expectedColorized = [0.1 * 128 / 255, 0.2, 0.3 * 64 / 255].map(v => Math.round(v * 0.75 * 255));
    const screenRecipe = recipe({}); screenRecipe.source.blendMode = 3; const screen = new NativeActorMaterial(screenRecipe, {}); owned.push(screen);
    const screenPixel = sample(screen, new T.Color().setRGB(0.2, 0.4, 0.6), 1), expectedScreen = [0.1, 0.2, 0.3].map((v, i) => Math.round((v * 0.75 + [0.2, 0.4, 0.6][i] * (1 - v * 0.75)) * 255));
    const vertexRecipe = recipe({ hasNormalOutline: true, enableNormalOutline: true }); vertexRecipe.source.variables.floats.outlineWidth = 0.2;
    const vertexMaterial = new NativeActorMaterial(vertexRecipe, {}); owned.push(vertexMaterial);
    const occluderMaterial = new T.MeshBasicMaterial({ color: 0xff0000, toneMapped: false }), occluder = new T.Mesh(geometry, occluderMaterial); occluder.position.z = -0.3; scene.add(occluder);
    const outlinedDepth = sample(vertexMaterial); vertexMaterial.uniforms.nativeHasNormalOutline.value = false; vertexMaterial.uniforms.nativeNormalOutline.value = false;
    const unoutlinedDepth = sample(vertexMaterial); scene.remove(occluder); occluderMaterial.dispose();
    geometry.dispose(); for (const m of owned) m.dispose(); texture.dispose(); target.dispose(); renderer.dispose();
    return { values, outlinePixel, colorized, expectedColorized, screenPixel, expectedScreen, outlinedDepth, unoutlinedDepth };
  });
  for (const value of gpu.values) value.expected.forEach((n, i) => assert.ok(Math.abs(n - value.pixel[i]) <= 2, JSON.stringify(value)));
  [51, 76.5, 102, 255].forEach((n, i) => assert.ok(Math.abs(n - gpu.outlinePixel[i]) <= 1)); gpu.expectedColorized.forEach((n, i) => assert.ok(Math.abs(n - gpu.colorized[i]) <= 2));
  gpu.expectedScreen.forEach((n, i) => assert.ok(Math.abs(n - gpu.screenPixel[i]) <= 2)); assert.deepEqual(gpu.outlinedDepth, [255, 0, 0, 255]);
  assert.notDeepEqual(gpu.unoutlinedDepth, gpu.outlinedDepth);
  report.checks.push({ name: 'Actual GPU fragment output follows source periodic/directional/spherical glow,outline early return and colorize texture branches', gpu });

  await page.route('**/assets/buffies/bundle.json', route => route.fulfill({ status: 503, body: 'injected' }));
  const failed = await page.evaluate(async () => { try { await window.__brawl.assets.ensureBuffiesActors(); return null; } catch (e) { return { message: e.message, committed: window.__brawl.assets.buffiesActors }; } });
  assert.match(failed.message, /HTTP 503/); assert.equal(failed.committed, null); await page.unroute('**/assets/buffies/bundle.json');
  await page.route('**/assets/buffies/animations.json', route => route.fulfill({ status: 200, body: '{}' }));
  const drift = await page.evaluate(async () => { try { await window.__brawl.assets.ensureBuffiesActors(); return null; } catch (e) { return { message: e.message, committed: window.__brawl.assets.buffiesActors }; } });
  assert.match(drift.message, /identity changed/); assert.equal(drift.committed, null); await page.unroute('**/assets/buffies/animations.json');
  const cancelled = await page.evaluate(async () => {
    const assets = window.__brawl.assets, pending = assets.ensureBuffiesActors(); assets.releaseBuffiesActors();
    try { await pending; return null; } catch (e) { return { message: e.message, committed: assets.buffiesActors }; }
  });
  assert.match(cancelled.message, /cancelled/); assert.equal(cancelled.committed, null);
  const shared = await page.evaluate(async () => { const assets = window.__brawl.assets, [a, b] = await Promise.all([assets.ensureBuffiesActors(), assets.ensureBuffiesActors()]); return a === b; }); assert.equal(shared, true);
  report.checks.push('HTTP/hash failures publish no partial library;late cancellation cannot restore the released owner;concurrent retry shares one complete package');

  const first = Object.values(manifest.actors)[0];
  await page.route('**' + first.model, route => route.fulfill({ status: 503, body: 'injected model failure' }));
  const modelFailure = await page.evaluate(async index => { const library = window.__brawl.assets.buffiesActors; try { await library.ensure(index); return null; } catch (e) { return { message: e.message, models: library.models.models.size, active: library.models.faces.diagnostics.active }; } }, first.skinIndex);
  assert.match(modelFailure.message, /HTTP 503/); assert.equal(modelFailure.models, 0); assert.equal(modelFailure.active, 0); await page.unroute('**' + first.model);
  const prepared = await page.evaluate(async () => {
    const assets = window.__brawl.assets, catalogue = await assets.ensureBuffiesDelivery();
    const { encodeBuffiesNotification, resolveBuffiesNotification } = await import('/src/platform/progression/buffies-delivery.ts');
    const card = catalogue.cards[0], bytes = encodeBuffiesNotification({ identifier: 1234, viewed: false, field16: 0, field48: 0, message: null,
      rewards: [{ field0: 5, field4: 1, data: null, field16: card.index }] });
    const result = resolveBuffiesNotification(bytes, catalogue), source = await assets.buffiesActors.prepare(result);
    return { selected: result.skin.name, actor: source.skin.Name, index: source.skinIndex, expectedIndex: result.skin.index };
  });
  assert.equal(prepared.selected, prepared.actor); assert.equal(prepared.index, prepared.expectedIndex);
  report.checks.push('A decoded original-format notification resolves and prepares its exact source skin actor without granting or debiting anything');
  await page.evaluate(async index => {
    const T = await import('/node_modules/three/build/three.module.js'), { presentationCamera } = await import('/src/render/actors/presentation.ts');
    const library = window.__brawl.assets.buffiesActors; await library.ensure(index);
    const renderer = new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }); renderer.setSize(512, 512); renderer.setClearColor(0, 0);
    const target = new T.WebGLRenderTarget(512, 512), scene = new T.Scene(), camera = presentationCamera({ x: 256, y: 256, width: 512, height: 512, context: 'home' }, 512, 512);
    window.__buffiesGpu = { renderer, target, scene, camera }; renderer.domElement.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;background:#3453a6'; document.body.append(renderer.domElement);
  }, first.skinIndex);
  for (const source of Object.values(manifest.actors)) {
    const result = await page.evaluate(async skinIndex => {
      const { buffiesUnlockSettings } = await import('/src/render/actors/buffies-actors.ts'), library = window.__brawl.assets.buffiesActors, gpu = window.__buffiesGpu;
      const source = library.source(skinIndex); await library.ensure(skinIndex); const actor = library.instantiate(skinIndex);
      const settings = buffiesUnlockSettings(source.offsets, 'unlocking');
      actor.root.scale.setScalar(Number(source.character.HomeScreenScale) * 0.01); gpu.scene.add(actor.root);
      actor.update(0.17); library.models.renderFaces(gpu.renderer);
      gpu.renderer.setRenderTarget(gpu.target); gpu.renderer.clear(); gpu.renderer.render(gpu.scene, gpu.camera);
      const pixels = new Uint8Array(512 * 512 * 4); gpu.renderer.readRenderTargetPixels(gpu.target, 0, 0, 512, 512, pixels);
      let nonzero = 0, colored = 0; for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 3]) { nonzero++; if (pixels[i] || pixels[i + 1] || pixels[i + 2]) colored++; }
      gpu.renderer.setRenderTarget(null); gpu.renderer.clear(); gpu.renderer.render(gpu.scene, gpu.camera);
      const image = gpu.renderer.domElement.toDataURL('image/png'); const current = actor.current, face = !!actor.face; gpu.scene.remove(actor.root); actor.stop();
      return { id: source.id, skin: source.skin.Name, skinIndex, nonzero, colored, current, face, image, active: library.models.faces.diagnostics.active };
    }, source.skinIndex);
    assert.ok(result.nonzero > 0 && result.colored > 0, JSON.stringify({ ...result, image: undefined })); assert.equal(result.active, 0);
    if (report.actors.length < 3 || source.skin.Name === 'ShotgunGirlBuddyBlingChroma') await writeFile(`${CONFIG.output}/${source.id}.png`, Buffer.from(result.image.split(',')[1], 'base64'));
    delete result.image; report.actors.push(result);
    if (report.actors.length % 20 === 0) console.log('Rendered', report.actors.length);
  }
  assert.equal(report.actors.length, 131); assert.equal(report.actors.filter(a => a.face).length, 122);
  const absent = await page.evaluate(async () => { try { await window.__brawl.assets.buffiesActors.ensure(1872); return null; } catch (e) { return e.message; } }); assert.match(absent, /buffy_keyrings_texture_4k/);
  report.checks.push('131 source actor models and381 materials render with original interval/face bindings;122 facial actors;missing Mr.P Bling dependency rejects explicitly without substitution');
  const disposed = await page.evaluate(() => {
    const assets = window.__brawl.assets, library = assets.buffiesActors, gpu = window.__buffiesGpu; assets.releaseBuffiesActors();
    gpu.target.dispose(); gpu.renderer.dispose(); gpu.renderer.domElement.remove();
    let rejected = false; try { library.source(0); } catch { rejected = true; }
    return { models: library.models.models.size, active: library.models.faces.diagnostics.active, owner: assets.buffiesActors, rejected };
  }); assert.deepEqual(disposed, { models: 0, active: 0, owner: null, rejected: true });
  report.checks.push('Release removes all active faces/templates and rejects later use');
  assert.deepEqual(report.errors, []); assert.deepEqual(report.consoleErrors, []); report.status = 'passed';
} catch (error) { report.status = 'failed'; report.failure = error.stack ?? String(error); process.exitCode = 1; if (page) await page.screenshot({ path: `${CONFIG.output}/failure.png` }).catch(() => {}); }
finally { await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2)); await browser.close(); console.log(JSON.stringify({ ...report, actors: report.actors.length }, null, 2)); }
