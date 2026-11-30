import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const base = process.env.BRAWL_DEV_URL ?? 'http://127.0.0.1:5173';
const stagedRoot = path.resolve(process.env.BRAWL_STAGED_ROOT ?? '');
if (!process.env.BRAWL_STAGED_ROOT) throw new Error('BRAWL_STAGED_ROOT must point at one immutable staged publication.');
const releaseId = path.basename(stagedRoot);
const skins = (process.env.BRAWL_SKINS ?? 'BlackHoleStreetNinja,BlackHoleStreetNinja_remake').split(',');
const output = path.resolve(process.env.BRAWL_OUTPUT ?? path.join(stagedRoot, 'render-results'));
await mkdir(output, { recursive: true });
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const packages = await Promise.all(skins.map(async id => {
  const raw = await readFile(path.join(stagedRoot, 'actors', id, 'package.json'));
  return { id, packageSha256: sha256(raw), data: JSON.parse(raw.toString('utf8')) };
}));
const errors = [], failedRequests = [];
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
let page;
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('requestfailed', request => {
    const error = request.failure()?.errorText;
    if (error !== 'net::ERR_ABORTED') failedRequests.push({ url: request.url(), error });
  });
  const prefix = `/__skin_actor_batch__/${releaseId}/`;
  await page.route('**/__skin_actor_batch__/**', async route => {
    const pathname = new URL(route.request().url()).pathname;
    if (!pathname.startsWith(prefix)) return route.fulfill({ status: 404, body: 'Unexpected staged release id' });
    const filename = path.resolve(stagedRoot, pathname.slice(prefix.length));
    if (!filename.startsWith(stagedRoot + path.sep)) return route.fulfill({ status: 400, body: 'Invalid staged asset path' });
    try { await route.fulfill({ path: filename }); }
    catch { await route.fulfill({ status: 404, body: 'Staged asset is missing' }); }
  });
  await page.goto(base);
  await page.waitForFunction(() => document.querySelector('.native-home'), { timeout: 60000 });
  const transformedModels = await (await fetch(base + '/src/render/actors/models.ts')).text();
  const threeUrl = /from\s+["']([^"']*\/node_modules\/\.vite\/deps\/three\.js\?v=[^"']+)["']/.exec(transformedModels)?.[1];
  assert.ok(threeUrl, 'Vite must expose its production Three.js module URL');
  const result = await page.evaluate(async ({ threeUrl, packages }) => {
    const [{ ModelLibrary }, THREE] = await Promise.all([import('/src/render/actors/models.ts'), import(threeUrl)]);
    const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true, alpha: false });
    renderer.setPixelRatio(1); renderer.setSize(960, 720); renderer.setClearColor(0x182334);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(33, 960 / 720, 0.01, 1000);
    const rows = [];
    for (const { id, packageSha256, data } of packages) {
      const models = new ModelLibrary();
      try {
        await models.loadStandalone(
          await (await fetch(data.manifests['standalone-manifest.json'].path)).json(),
          await (await fetch(data.manifests['native-animation-manifest.json'].path)).json(),
          data.manifests['native-face-manifest.json'], data.manifests['native-material-manifest.json']);
        await models.ensure([id]);
        const expectedFace = data.faces.status === 'source-bound';
        const entry = { id, brawlerId: data.brawlerId, packageSha256, releaseId: data.manifests['standalone-manifest.json'].path.split('/')[2], expectedFace, contexts: {} };
        for (const context of ['menu', 'source']) {
          const actor = models.sourceActor(id, context);
          const box = new THREE.Box3().setFromObject(actor.root);
          if (box.isEmpty()) throw Error(`${id}/${context}: actor bounds are empty`);
          const center = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
          const extent = Math.max(size.x, size.y, size.z, 0.1);
          camera.position.set(center.x + extent * 0.08, center.y + extent * 0.12, center.z + extent * 3.6);
          camera.near = Math.max(0.001, extent * 0.005); camera.far = extent * 12; camera.lookAt(center); camera.updateProjectionMatrix();
          const meshes = [], materials = new Set(), textureBindings = [];
          actor.root.traverse(node => {
            if (!(node instanceof THREE.Mesh)) return;
            meshes.push(node.name);
            for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
              if (!material.userData.nativeActorMaterial) throw Error(`${id}/${context}: non-native material ${material.constructor.name}`);
              if (material.context !== context) throw Error(`${id}/${context}: material context is ${material.context}`);
              materials.add(material.name);
              for (const [uniform, binding] of Object.entries(material.uniforms)) {
                const value = binding.value;
                if (/^native(?:Diffuse|Specular|Emission|LightDiffuse|LightSpecular|Face|ColorizeTexture|OpacityTexture)$/.test(uniform) && value?.isTexture)
                  textureBindings.push({ material: material.name, uniform, width: value.image?.width ?? null, height: value.image?.height ?? null, sourceFormat: value.generateMipmaps ? 'png-mip-generation' : 'authored-mips' });
              }
            }
          });
          if (!meshes.length || !textureBindings.length || textureBindings.some(binding => !binding.width || !binding.height))
            throw Error(`${id}/${context}: missing meshes or ready native texture bindings`);
          actor.play('idle'); actor.update(1 / 60); scene.add(actor.root);
          models.renderFaces(renderer); renderer.render(scene, camera);
          const face = models.faces.diagnostics.instances.find(instance => instance.id === id);
          const hasFace = models.faces.has(id);
          if (hasFace !== expectedFace) throw Error(`${id}/${context}: face availability ${hasFace}, expected ${expectedFace}`);
          if (expectedFace && (!face || face.disposed || face.meshes < 1 || face.renders < 1)) throw Error(`${id}/${context}: face stencil did not render`);
          const gl = renderer.getContext();
          if (gl.getError() !== gl.NO_ERROR) throw Error(`${id}/${context}: WebGL error ${gl.getError()}`);
          const pixels = new Uint8Array(960 * 720 * 4); gl.readPixels(0, 0, 960, 720, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
          let paintedPixels = 0;
          for (let index = 0; index < pixels.length; index += 4) if (pixels[index] !== 24 || pixels[index + 1] !== 35 || pixels[index + 2] !== 52) paintedPixels++;
          if (paintedPixels < 500) throw Error(`${id}/${context}: actor output has only ${paintedPixels} non-background pixels`);
          const screenshot = context === 'menu' ? renderer.domElement.toDataURL('image/png') : null;
          entry.contexts[context] = { meshCount: meshes.length, materialNames: [...materials], textureBindings,
            faceRendered: !!(face && face.renders > 0), paintedPixels, screenshot };
          actor.stop(); scene.remove(actor.root);
        }
        models.dispose();
        if (models.faces.diagnostics.active !== 0 || models.materials.diagnostics.actors !== 0) throw Error(`${id}: native resource leak after disposal`);
        rows.push(entry);
      } catch (error) { models.dispose(); throw error; }
    }
    renderer.dispose();
    return rows;
  }, { threeUrl, packages });
  for (const row of result) {
    const bytes = Buffer.from(row.contexts.menu.screenshot.split(',')[1], 'base64');
    delete row.contexts.menu.screenshot;
    const filename = `${row.id}.png`; await writeFile(path.join(output, filename), bytes);
    row.contexts.menu.screenshot = { path: path.join(output, filename), sha256: sha256(bytes) };
  }
  assert.deepEqual(errors, []); assert.deepEqual(failedRequests, []);
  const sourceFiles = ['render/actors/models.ts', 'render/materials/native-materials.ts', 'render/actors/native-faces.ts', 'render/actors/native-animation.ts'];
  const appSources = Object.fromEntries(await Promise.all(sourceFiles.map(async name => [
    name, sha256(await readFile(new URL('../src/' + name, new URL("../../", import.meta.url)))),
  ])));
  const report = { status: 'passed', kind: 'isolated staged ModelLibrary browser render', base,
    releaseId, releaseRoot: stagedRoot, viewport: { width: 1280, height: 800 }, renderSize: { width: 960, height: 720 },
    appSources, packages: result, errors, failedRequests,
    limits: ['Staged packages and current DEV source only; no production skin registry or compiled build was changed.'] };
  await writeFile(path.join(output, 'verification.json'), JSON.stringify(report, null, 2));
  console.log(`Passed ${result.length} isolated staged actors through ModelLibrary in menu and source contexts.`);
} catch (error) {
  if (page) await page.screenshot({ path: path.join(output, 'failure.png') }).catch(() => {});
  throw error;
} finally { await browser.close(); }
