import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';

const base = process.env.BRAWL_DEV_URL ?? 'http://127.0.0.1:5173';
const output = new URL('../../../test-results/skin-actors/', import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [], requests = [], mediaCancellations = [];
page.on('pageerror', e => errors.push(e.message));
page.on('requestfailed', r => {
  const failure = r.failure()?.errorText;
  if (r.resourceType() === 'media' && failure === 'net::ERR_ABORTED') mediaCancellations.push(new URL(r.url()).pathname);
  else errors.push(r.url() + ': ' + failure);
});
page.on('response', r => { if (r.status() >= 400) errors.push(r.url() + ': ' + r.status()); });
page.on('request', r => { if (r.url().includes('/assets/')) requests.push(new URL(r.url()).pathname); });
try {
  await page.addInitScript(() => localStorage.setItem('brawlstars.dev.profile.v1',
    JSON.stringify({ version: 1, selected: 'shelly', music: false, sound: false })));
  await page.goto(base);
  await page.waitForFunction(() => window.__brawl?.assets && document.querySelector('.native-home'), { timeout: 60000 });
  const transformed = await (await fetch(base + '/src/render/actors/models.ts')).text();
  const threeUrl = /from\s+["']([^"']*\/node_modules\/.vite\/deps\/three\.js\?v=[^"']+)["']/.exec(transformed)?.[1];
  assert.ok(threeUrl);
  const result = await page.evaluate(async threeUrl => {
    const [{ SkinActorLibrary }, { presentationCamera }, { lobbyActorSlot, heroActorSlot }, THREE] = await Promise.all([import('/src/render/actors/skin-actors.ts'), import('/src/render/actors/presentation.ts'), import('/src/ui/collection/actor-layout.ts'), import(threeUrl)]);
    const assets = window.__brawl.assets;
    const homeSlot = lobbyActorSlot(assets);
    await assets.ensureBrawlerDetails();
    const heroSlot = heroActorSlot(assets);
    const canvas = document.createElement('canvas'); canvas.id = 'stage';
    canvas.style.cssText = 'position:fixed;inset:0;z-index:99999'; document.body.append(canvas);
    const lib = await SkinActorLibrary.load('BullGuyFootbull');
    const renderer = new THREE.WebGLRenderer({ canvas: document.querySelector('#stage'), antialias: false, preserveDrawingBuffer: true });
    renderer.setSize(1600, 900); renderer.setClearColor(0x182334);
    const scene = new THREE.Scene(), gl = renderer.getContext(), shots = [], checks = [];
    const camera = presentationCamera(homeSlot, 1600, 900);
    for (const context of ['home', 'hero', 'combat']) {
      const actor = context === 'combat' ? lib.combatActor() : lib.presentation(context);
      presentationCamera(context === 'hero' ? heroSlot : homeSlot, 1600, 900, camera);
      const scale = actor.root.scale.toArray(), position = actor.root.position.toArray();
      const materialContexts = new Set();
      actor.root.traverse(node => { if (node instanceof THREE.Mesh) for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        if (material.constructor.name !== 'NativeActorMaterial') throw Error('Skin uses a fallback material');
        materialContexts.add(material.context);
      } });
      if (materialContexts.size !== 1 || !materialContexts.has(context === 'combat' ? 'source' : 'menu')) throw Error('Wrong skin material context');
      const actions = context === 'combat' ? ['idle', 'walk', 'attack', 'attackRecoil', 'super', 'superRecoil'] : [context === 'home' ? 'lobby' : 'hero'];
      scene.add(actor.root);
      for (const action of actions) {
        actor.play(action); actor.update(1 / 60);
        lib.models.renderFaces(renderer); renderer.render(scene, camera);
        const face = lib.models.faces.diagnostics.instances.find(instance => instance.id === lib.id);
        if (!face || face.disposed || face.meshes < 1 || face.renders < 1) throw Error('Skin facial stencil did not render');
        if (gl.getError() !== gl.NO_ERROR) throw Error('Skin WebGL error');
        if (!actor.actions.has(action) || actor.current !== action) throw Error('Skin action missing: ' + action);
      }
      if (context !== 'combat') {
        const pixels = new Uint8Array(1600 * 900 * 4); gl.readPixels(0, 0, 1600, 900, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        let painted = 0; for (let i = 0; i < pixels.length; i += 4) if (pixels[i] !== 24 || pixels[i + 1] !== 35 || pixels[i + 2] !== 52) painted++;
        if (painted < 1000) throw Error('Skin presentation has no meaningful pixels');
        shots.push({ context, painted, data: renderer.domElement.toDataURL('image/png') });
      }
      checks.push({ context, slot: context === 'hero' ? heroSlot : homeSlot, scale, position, actions, materialContexts: [...materialContexts] });
      actor.stop(); scene.remove(actor.root);
    }
    lib.dispose(); lib.dispose();
    let disposedRejected = false; try { lib.combatActor(); } catch { disposedRejected = true; }
    if (!disposedRejected || lib.models.faces.diagnostics.active !== 0 || lib.models.materials.diagnostics.actors !== 0) throw Error('Skin disposal incomplete');
    renderer.dispose();
    return { checks, shots, disposedRejected, faces: lib.models.faces.diagnostics, materials: lib.models.materials.diagnostics };
  }, threeUrl);
  for (const shot of result.shots) {
    const bytes = Buffer.from(shot.data.split(',')[1], 'base64');
    await writeFile(new URL(shot.context + '.png', output), bytes);
    shot.sha256 = createHash('sha256').update(bytes).digest('hex'); delete shot.data;
  }
  assert.deepEqual(errors, []);
  assert.ok(requests.every(url => !url.includes('/combat-extension/')));
  const sources = {};
  for (const name of ['skin-actors.ts', 'models.ts']) sources[name] = createHash('sha256').update(await readFile(new URL('../src/render/' + name, new URL("../../", import.meta.url)))).digest('hex');
  await writeFile(new URL('verification.json', output), JSON.stringify({ status: 'passed', kind: 'development standalone published-package probe; not full application, audio or native parity', base, sources, requests, mediaCancellations, errors, ...result }, null, 2));
  console.log('Published skin: home/hero pixels, native combat actions, material contexts and disposal passed.');
} finally { await browser.close(); }
