import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const base = process.env.BRAWL_DEV_URL ?? 'http://127.0.0.1:5173';
const output = process.env.BRAWL_OUTPUT ? new URL(process.env.BRAWL_OUTPUT.replace(/\/?$/, '/') , new URL('../../../', import.meta.url)) : new URL('../../../test-results/skin-actor-batches/', import.meta.url);
const reportOutput = process.env.BRAWL_OUTPUT ? output : new URL('../../../../research/native/skin-actor-batch/runtime-integration/', import.meta.url);
const requested = process.env.BRAWL_SKINS?.split(',');
await mkdir(output, { recursive: true });
await mkdir(reportOutput, { recursive: true });
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const browser = await chromium.launch({ headless: true, ...(process.env.BRAWL_ANGLE ? { args: [`--use-angle=${process.env.BRAWL_ANGLE}`] } : {}) });
let page;
const errors = [], failedRequests = [], results = [];
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('requestfailed', request => {
    const error = request.failure()?.errorText;
    if (error !== 'net::ERR_ABORTED') failedRequests.push({ url: request.url(), error });
  });
  await page.goto(base);
  await page.waitForFunction(() => window.__brawl?.assets && document.querySelector('.native-home'), { timeout: 60000 });
  const transformedModels = await (await fetch(base + '/src/render/actors/models.ts')).text();
  const threeUrl = /from\s+["']([^"']*\/node_modules\/\.vite\/deps\/three\.js\?v=[^"']+)["']/.exec(transformedModels)?.[1];
  const materialsUrl = /from\s+["']([^"']*\/src\/render\/materials\/native-materials\.ts[^"']*)["']/.exec(transformedModels)?.[1];
  assert.ok(threeUrl, 'Vite must expose the production Three.js module URL');
  assert.ok(materialsUrl, 'Vite must expose the native material production module URL');
  const expectedIds = (await page.evaluate(async () => Object.keys((await import('/src/render/actors/skin-actor-packages.ts')).SKIN_ACTOR_PACKAGES))).filter(id => !requested || requested.includes(id));
  if (requested) assert.equal(expectedIds.length, requested.length, 'Requested actors must all be published');
  const result = await page.evaluate(async ({ threeUrl, materialsUrl, expectedIds }) => {
    const [{ SkinActorLibrary, SKIN_ACTOR_PACKAGES }, THREE, { NativeActorMaterial }] = await Promise.all([
      import('/src/render/actors/skin-actors.ts'), import(threeUrl), import(materialsUrl),
    ]);
    const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true, alpha: false });
    renderer.setPixelRatio(1); renderer.setSize(960, 720); renderer.setClearColor(0x182334);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(33, 960 / 720, 0.01, 1000);
    const rows = [];
    for (const id of expectedIds) {
      const lib = await SkinActorLibrary.load(id);
      const entry = { id, brawlerId: lib.brawlerId, packageSha256: SKIN_ACTOR_PACKAGES[id].sha256,
        expectedFace: SKIN_ACTOR_PACKAGES[id].faceStatus === 'source-bound', contexts: {} };
      for (const context of ['menu', 'source']) {
        const actor = lib.models.sourceActor(id, context);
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
            if (!(material instanceof NativeActorMaterial)) throw Error(`${id}/${context}: non-production actor material ${material.constructor.name}`);
            if (material.context !== context) throw Error(`${id}/${context}: material context is ${material.context}`);
            materials.add(material.name);
            for (const [uniform, binding] of Object.entries(material.uniforms)) {
              const value = binding.value;
              if (/^native(?:Diffuse|Specular|Emission|LightDiffuse|LightSpecular|Face|ColorizeTexture)$/.test(uniform) && value?.isTexture) {
                textureBindings.push({ material: material.name, uniform, image: !!value.image, width: value.image?.width ?? null, height: value.image?.height ?? null });
              }
            }
          }
        });
        if (!meshes.length) throw Error(`${id}/${context}: no meshes`);
        if (!textureBindings.length || textureBindings.some(binding => !binding.image || !binding.width || !binding.height))
          throw Error(`${id}/${context}: missing or unready source texture bindings`);
        actor.play('idle'); actor.update(1 / 60); scene.add(actor.root);
        lib.models.renderFaces(renderer); renderer.render(scene, camera);
        const face = lib.models.faces.diagnostics.instances.find(instance => instance.id === id);
        const hasFace = lib.models.faces.has(id);
        if (hasFace !== entry.expectedFace) throw Error(`${id}/${context}: face presence ${hasFace}, expected ${entry.expectedFace}`);
        if (entry.expectedFace && (!face || face.disposed || face.meshes < 1 || face.renders < 1))
          throw Error(`${id}/${context}: source face stencil did not render`);
        if (renderer.getContext().getError() !== renderer.getContext().NO_ERROR) throw Error(`${id}/${context}: WebGL error`);
        const shot = context === 'menu' ? renderer.domElement.toDataURL('image/png') : null;
        entry.contexts[context] = { meshCount: meshes.length, meshNames: meshes, materialNames: [...materials],
          materialContext: context, textureBindingCount: textureBindings.length, textureBindings,
          facePresent: hasFace, faceRendered: !!(face && face.renders > 0),
          sourceModelSha256: actor.root.userData.sourceModelSha256,
          paintedPixels: (() => { const pixels = new Uint8Array(960 * 720 * 4); renderer.readRenderTargetPixels; const gl=renderer.getContext(); gl.readPixels(0,0,960,720,gl.RGBA,gl.UNSIGNED_BYTE,pixels); let n=0; for(let i=0;i<pixels.length;i+=4) if(pixels[i]!==24||pixels[i+1]!==35||pixels[i+2]!==52)n++; return n; })() };
        if (entry.contexts[context].paintedPixels < 500) throw Error(`${id}/${context}: rendered actor has too few non-background pixels`);
        if (shot) entry.screenshot = shot;
        actor.stop(); scene.remove(actor.root);
      }
      if (['nita', 'mr.p'].includes(lib.brawlerId)) {
        entry.presentationCompanionChecks = {};
        for (const context of ['home', 'hero']) {
          try {
            const grouped = lib.presentation(context);
            for (const member of grouped.members) member.stop();
            grouped.root.removeFromParent();
            entry.presentationCompanionChecks[context] = { status: 'available', members: grouped.members.length };
          } catch (error) {
            entry.presentationCompanionChecks[context] = { status: 'throws', message: error.message };
          }
        }
      }
      lib.dispose();
      if (lib.models.faces.diagnostics.active !== 0 || lib.models.materials.diagnostics.actors !== 0)
        throw Error(`${id}: library disposal left native resources active`);
      rows.push(entry);
    }
    renderer.dispose();
    return rows;
  }, { threeUrl, materialsUrl, expectedIds });
  for (const row of result) {
    const bytes = Buffer.from(row.screenshot.split(',')[1], 'base64'); delete row.screenshot;
    const filename = `${row.id}.png`; await writeFile(new URL(filename, output), bytes);
    row.screenshot = { path: new URL(filename, output).pathname, sha256: sha256(bytes) };
    results.push(row);
  }
  assert.deepEqual(results.map(row => row.id).sort(), expectedIds.sort());
  assert.ok(requested ? results.length === requested.length : results.length >= 18);
  for (const row of results.filter(row => ['nita', 'mr.p'].includes(row.brawlerId))) {
    for (const context of ['home', 'hero']) {
      assert.equal(row.presentationCompanionChecks[context].status, 'available', `${row.id}/${context}`);
      assert.equal(row.presentationCompanionChecks[context].members, context === 'home' && row.brawlerId === 'mr.p' ? 1 : 2);
    }
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(failedRequests, []);
  const sourceFiles = ['render/actors/skin-actors.ts', 'render/actors/skin-actor-packages.ts', 'render/actors/models.ts', 'render/materials/native-materials.ts', 'render/actors/native-faces.ts', 'render/actors/native-animation.ts', 'render/actors/presentation.ts', 'render/combat/combat-body.ts', 'ui/progression/recruit-road-data.ts'];
  const sources = Object.fromEntries(await Promise.all(sourceFiles.map(async name => [name, sha256(await readFile(new URL('../src/' + name, new URL("../../", import.meta.url))))])));
  const report = { status: 'passed', kind: `DEV browser integration for all ${results.length} public SkinActorLibrary packages`, base,
    viewport: { width: 1280, height: 800 }, renderSize: { width: 960, height: 720 }, appSources: sources,
    errors, failedRequests, actors: results,
    presentationFlowDependency: { status: 'source-group-membership-passed', detail: 'Nita and Mr. P home/hero grouping includes the published companion in its source contexts. Paired rendering and acquisition-failure cleanup have a separate probe; this test alone does not establish the whole application flow.' },
    limits: ['This verifies DEV 5176 only; it does not claim compiled bundle, Android parity, or whole-app skin flow.'] };
  await writeFile(new URL('verification.json', output), JSON.stringify(report, null, 2));
  await writeFile(new URL('verification.json', reportOutput), JSON.stringify(report, null, 2));
  console.log(`Passed ${results.length} source skin packages through SkinActorLibrary.load; menu/source actors rendered sequentially.`);
} finally { await browser.close(); }
