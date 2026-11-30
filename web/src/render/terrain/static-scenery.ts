import { BufferGeometry, Group, Matrix4, Mesh } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { NativeActorMaterial } from '../materials/native-materials';

export function batchStaticScenery(root: Group): BufferGeometry[] {
  root.updateMatrixWorld(true);
  const inverse = new Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map<string, Mesh[]>();
  root.traverseVisible(node => {
    if (!(node instanceof Mesh) || node.children.length || node.type !== 'Mesh' || node.morphTargetInfluences || Array.isArray(node.material)) return;
    if (node.onBeforeRender !== Mesh.prototype.onBeforeRender || node.onAfterRender !== Mesh.prototype.onAfterRender || node.onBeforeShadow !== Mesh.prototype.onBeforeShadow || node.onAfterShadow !== Mesh.prototype.onAfterShadow) return;
    const material = node.material, geometry: BufferGeometry = node.geometry;
    if (!(material instanceof NativeActorMaterial) || material.transparent || !material.depthWrite || !material.depthTest) return;
    if (['nativeHasNormalOutline', 'nativeNormalOutline', 'nativeGlowDirectional', 'nativeGlowSpherical', 'nativeHasFace'].some(key => material.uniforms[key]?.value)) return;
    if (geometry.groups.length > 1 || geometry.drawRange.start !== 0 || geometry.drawRange.count !== Infinity || Object.keys(geometry.morphAttributes).length) return;
    if (geometry.groups.some(group => group.start !== 0 || group.count !== (geometry.index?.count ?? geometry.getAttribute('position').count))) return;
    const transform = new Matrix4().multiplyMatrices(inverse, node.matrixWorld);
    if (transform.determinant() <= 0) return;
    const layout = Object.entries(geometry.attributes).map(([key, value]) => `${key}:${value.itemSize}:${value.normalized}:${value.array.constructor.name}`).sort().join('|');
    const key = [material.uuid, node.castShadow, node.receiveShadow, node.renderOrder, node.layers.mask, !!geometry.index, layout].join(':');
    const bucket = buckets.get(key) ?? []; bucket.push(node); buckets.set(key, bucket);
  });
  const owned: BufferGeometry[] = [];
  for (const meshes of buckets.values()) {
    if (meshes.length < 2) continue;
    const copies = meshes.map(mesh => mesh.geometry.clone().applyMatrix4(new Matrix4().multiplyMatrices(inverse, mesh.matrixWorld)));
    let geometry: BufferGeometry | null;
    try { geometry = mergeGeometries(copies, false); }
    finally { copies.forEach(copy => copy.dispose()); }
    if (!geometry) continue;
    const first = meshes[0], batch = new Mesh(geometry, first.material);
    batch.name = `static-batch:${(first.material as NativeActorMaterial).name}`;
    batch.castShadow = first.castShadow; batch.receiveShadow = first.receiveShadow;
    batch.renderOrder = first.renderOrder; batch.layers.mask = first.layers.mask;
    batch.frustumCulled = meshes.every(mesh => mesh.frustumCulled);
    meshes.forEach(mesh => mesh.removeFromParent()); root.add(batch);
    owned.push(geometry);
  }
  return owned;
}
