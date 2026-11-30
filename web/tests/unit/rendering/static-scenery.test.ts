import assert from 'node:assert/strict';
import test from 'node:test';
import { BoxGeometry, Group, Mesh, Vector3 } from 'three';
import { NativeActorMaterial } from '../../../src/render/materials/native-materials';
import { batchStaticScenery } from '../../../src/render/terrain/static-scenery';

test('opaque scenery preserves transformed vertices, UVs, normals, indices and shadow state without owning source resources', () => {
  const root = new Group(), parent = new Group(), material = new NativeActorMaterial();
  root.position.set(7, 8, 9); parent.rotation.x = -.7; root.add(parent);
  const source = new BoxGeometry(), original = source.getAttribute('position').array.slice();
  const meshes = [new Mesh(source, material), new Mesh(source, material)];
  meshes[0].position.set(1, 2, 3); meshes[1].position.set(4, 5, 6); meshes[1].scale.set(2, 3, 4);
  source.clearGroups();
  for (const mesh of meshes) { mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh); }
  root.updateMatrixWorld(true);
  const expected = meshes.flatMap(mesh => Array.from({ length: source.getAttribute('position').count }, (_, i) => new Vector3().fromBufferAttribute(source.getAttribute('position'), i).applyMatrix4(mesh.matrixWorld).toArray()));
  let sourceDisposed = false; source.addEventListener('dispose', () => { sourceDisposed = true; });
  const owned = batchStaticScenery(root);
  assert.equal(owned.length, 1);
  const batch = root.children.find(node => node instanceof Mesh) as Mesh;
  assert.equal(batch.material, material); assert.equal(batch.castShadow, true); assert.equal(batch.receiveShadow, true);
  root.updateMatrixWorld(true);
  const position = batch.geometry.getAttribute('position');
  expected.forEach((point, i) => new Vector3().fromBufferAttribute(position, i).applyMatrix4(batch.matrixWorld).toArray().forEach((value, axis) => assert.ok(Math.abs(value - point[axis]) < 1e-5)));
  assert.deepEqual(Array.from(batch.geometry.getAttribute('uv').array), [...source.getAttribute('uv').array, ...source.getAttribute('uv').array]);
  const normals = meshes.map(mesh => source.clone().applyMatrix4(root.matrixWorld.clone().invert().multiply(mesh.matrixWorld)));
  assert.deepEqual(Array.from(batch.geometry.getAttribute('normal').array), normals.flatMap(g => Array.from(g.getAttribute('normal').array)));
  assert.equal(batch.geometry.index!.count, source.index!.count * 2);
  owned.forEach(g => g.dispose()); normals.forEach(g => g.dispose());
  assert.equal(sourceDisposed, false); assert.deepEqual(source.getAttribute('position').array, original);
});

test('blending, instance-local effects, reflections and material identities remain separate', () => {
  for (const kind of ['transparent', 'outline', 'reflection', 'material']) {
    const root = new Group(), material = new NativeActorMaterial(), geometry = new BoxGeometry(); geometry.clearGroups();
    if (kind === 'transparent') material.transparent = true;
    if (kind === 'outline') material.uniforms.nativeNormalOutline = { value: true };
    const a = new Mesh(geometry, material), b = new Mesh(geometry, kind === 'material' ? new NativeActorMaterial() : material);
    if (kind === 'reflection') b.scale.x = -1;
    root.add(a, b); assert.equal(batchStaticScenery(root).length, 0); assert.equal(root.children.length, 2);
  }
});

test('render and shadow callbacks remain attached to their original meshes', () => {
  for (const key of ['onBeforeRender', 'onAfterRender', 'onBeforeShadow', 'onAfterShadow'] as const) {
    const root = new Group(), material = new NativeActorMaterial(), geometry = new BoxGeometry(); geometry.clearGroups();
    const a = new Mesh(geometry, material), b = new Mesh(geometry, material), callback = () => {};
    a[key] = callback; root.add(a, b);
    assert.equal(batchStaticScenery(root).length, 0); assert.equal(a[key], callback); assert.equal(a.parent, root);
  }
});
