import { AmbientLight, Box3, Color, DirectionalLight, Group, Mesh, MeshToonMaterial, OrthographicCamera, PCFShadowMap, PlaneGeometry, Scene, Vector3, WebGLRenderer } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { NativeMaterialLibrary, NATIVE_MATERIAL_BUILD } from '../../../src/render/materials/native-materials';
import { batchStaticScenery } from '../../../src/render/terrain/static-scenery';

export async function compareScenery() {
  const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: false });
  renderer.setSize(640, 480); renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap;
  document.body.append(renderer.domElement);
  const library = new NativeMaterialLibrary();
  await library.load({ version: NATIVE_MATERIAL_BUILD.version, sha: NATIVE_MATERIAL_BUILD.fingerprint }, '/assets/materials/environment.json');
  const results = [];
  for (const id of ['env_bgr_mine_geo', 'env_bgr_mine_ground_geo']) {
    const identity = library.modelIdentity(id)!;
    const gltf = await new GLTFLoader().loadAsync(identity.model);
    await library.ensure(id); library.apply(id, gltf.scene, identity.modelSha256, 'source');
    const root = new Group(); root.add(gltf.scene); gltf.scene.rotation.x = -Math.PI / 2;
    root.traverse(node => { if (node instanceof Mesh) { node.castShadow = true; node.receiveShadow = true; node.frustumCulled = false; } });
    const box = new Box3().setFromObject(root), center = box.getCenter(new Vector3()), size = box.getSize(new Vector3()), extent = Math.max(size.x, size.y, size.z);
    const scene = new Scene(); scene.background = new Color('#482647'); scene.add(root, new AmbientLight(0xffffff, .7));
    const light = new DirectionalLight(0xffffff, 2); light.position.copy(center).add(new Vector3(-extent, extent * 2, extent)); light.target.position.copy(center);
    light.castShadow = true; light.shadow.mapSize.set(1024, 1024); light.shadow.camera.left = light.shadow.camera.bottom = -extent; light.shadow.camera.right = light.shadow.camera.top = extent; light.shadow.camera.far = extent * 6;
    scene.add(light, light.target);
    const floor = new Mesh(new PlaneGeometry(extent * 3, extent * 3), new MeshToonMaterial({ color: '#b57b66' })); floor.rotation.x = -Math.PI / 2; floor.position.set(center.x, box.min.y - .1, center.z); floor.receiveShadow = true; scene.add(floor);
    const camera = new OrthographicCamera(-extent * .7, extent * .7, extent * .525, -extent * .525, .01, extent * 10);
    camera.position.copy(center).add(new Vector3(extent * .25, extent, extent)); camera.lookAt(center);
    const read = () => { renderer.render(scene, camera); const gl = renderer.getContext(), pixels = new Uint8Array(640 * 480 * 4); gl.readPixels(0, 0, 640, 480, gl.RGBA, gl.UNSIGNED_BYTE, pixels); return { pixels, calls: renderer.info.render.calls }; };
    const before = read(), owned = batchStaticScenery(root), after = read();
    let changed = 0, maxDifference = 0, sum = 0;
    for (let i = 0; i < before.pixels.length; i += 4) { let difference = 0; for (let channel = 0; channel < 3; channel++) { const delta = Math.abs(before.pixels[i + channel] - after.pixels[i + channel]); difference = Math.max(difference, delta); sum += delta; } if (difference > 3) changed++; maxDifference = Math.max(maxDifference, difference); }
    results.push({ id, beforeCalls: before.calls, afterCalls: after.calls, mergedGeometries: owned.length, pixelsAboveTolerance: changed, fractionAboveTolerance: changed / (640 * 480), maxDifference, meanChannelDifference: sum / (640 * 480 * 3) });
    owned.forEach(g => g.dispose()); floor.geometry.dispose(); floor.material.dispose(); light.shadow.dispose();
  }
  library.dispose(); renderer.dispose(); return results;
}
