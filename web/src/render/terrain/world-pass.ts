import { LessEqualDepth, type InstancedMesh, type Material, type Mesh } from 'three';

export const WORLD_DEPTH_RANGES = { 0: [.75, 1], 1: [.5, .75] } as const;

export function bindWorldDepthRange(mesh: Mesh, layer: WorldPassLayer) {
  const range = WORLD_DEPTH_RANGES[layer];
  mesh.userData.nativeWorldDepthRange = range;
  mesh.renderOrder = layer === 0 ? -2 : -1;
  if (mesh.userData.worldDepthRangeBound) return;
  mesh.userData.worldDepthRangeBound = true;
  const before = mesh.onBeforeRender, after = mesh.onAfterRender;
  mesh.onBeforeRender = function (renderer, ...args) {
    before.call(this, renderer, ...args);
    const [near, far] = this.userData.nativeWorldDepthRange as readonly [number, number];
    renderer.getContext().depthRange(near, far);
  };
  mesh.onAfterRender = function (renderer, ...args) {
    try { after.call(this, renderer, ...args); }
    finally { renderer.getContext().depthRange(0, 1); }
  };
}

export type WorldPassLayer = 0 | 1;

export function applyWorldPass(mesh: InstancedMesh, layer: WorldPassLayer): Material[] {
  if (layer === 0) return [];
  bindWorldDepthRange(mesh, layer);

  const sourceMaterials: Material[] = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const materials = sourceMaterials.map(material => material.clone());
  mesh.material = Array.isArray(mesh.material) ? materials : materials[0];
  for (const material of materials) {
    material.depthTest = true;
    material.depthFunc = LessEqualDepth;
    material.depthWrite = false;
  }
  return materials;
}
