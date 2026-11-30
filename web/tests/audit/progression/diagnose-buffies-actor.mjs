import { chromium } from '@playwright/test';
const browser = await chromium.launch(), page = await browser.newPage();
try {
  await page.goto('http://127.0.0.1:5173'); await page.waitForSelector('.native-home');
  console.log(JSON.stringify(await page.evaluate(async () => {
    const T = await import('/node_modules/three/build/three.module.js'), { presentationCamera } = await import('/src/render/actors/presentation.ts');
    const library = await window.__brawl.assets.ensureBuffiesActors(); await library.ensure(1556); const actor = library.instantiate(1556);
    const renderer = new T.WebGLRenderer({ alpha: true }), target = new T.WebGLRenderTarget(512, 512); renderer.setSize(512, 512); renderer.setRenderTarget(target);
    const scene = new T.Scene(), camera = presentationCamera({ x: 256, y: 256, width: 512, height: 512, context: 'home' }, 512, 512); scene.add(actor.root);
    const sample = label => {
      actor.root.updateMatrixWorld(true); const bounds = new T.Box3(), point = new T.Vector3(), materials = [];
      actor.root.traverse(n => { if (!n.isMesh) return; for (let i = 0; i < n.geometry.getAttribute('position').count; ++i) { n.getVertexPosition(i, point).applyMatrix4(n.matrixWorld); bounds.expandByPoint(point); } for (const m of Array.isArray(n.material) ? n.material : [n.material]) materials.push({ name: m.name, clip: m.uniforms?.nativeClipPlane.value.toArray(), hasClip: m.uniforms?.nativeHasClipPlane.value }); });
      library.models.renderFaces(renderer); renderer.clear(); renderer.render(scene, camera); const pixels = new Uint8Array(512 * 512 * 4); renderer.readRenderTargetPixels(target, 0, 0, 512, 512, pixels);
      let alpha = 0; for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) alpha++;
      return { label, alpha, min: bounds.min.toArray(), max: bounds.max.toArray(), materials };
    };
    const samples = [sample('idleRaw')]; actor.root.scale.setScalar(9.75); samples.push(sample('idleScaled')); actor.play('win', true); actor.update(0.17); samples.push(sample('winScaled'));
    actor.root.traverse(n => { if (n.isMesh) for (const m of Array.isArray(n.material) ? n.material : [n.material]) m.uniforms.nativeHasClipPlane.value = false; }); samples.push(sample('winWithoutClip'));
    actor.stop(); library.dispose(); target.dispose(); renderer.dispose(); return { samples, source: library.data.actors.buffies_1556, animation: await (await fetch('/assets/buffies/animations.json')).json().then(d => d.actors.buffies_1556) };
  }), null, 2));
} finally { await browser.close(); }
