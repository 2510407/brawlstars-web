import { BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshToonMaterial } from 'three';
import type { Grid } from '../../game/arena/grid';
import type { Row, Vec } from '../../game/core/types';
import type { ModelLibrary } from '../actors/models';
import { decodeTileByte } from '../../game/arena/tile-decoder';
import { springBoardPose } from './spring-board-pose';
import { sourceFlag } from '../../game/combat/combat-source';
import { waterTilePose } from './water-tile';
import { applyWorldPass } from './world-pass';

export type GridTerrainTheme = { name: string; source: Row; models: Record<string, string>; specialModels?: Record<string, string> };
export type GridTerrainLibrary = Pick<ModelLibrary, 'prop'>;

const SOURCE_FIELDS: Record<string, string> = {
  M: 'Wall1Model', X: 'Wall2Model', Y: 'CrateModel', C: 'BarrelModel',
  T: 'ThemedModel', B: 'FragileModel', I: 'IndestructibleModel', F: 'Grass', R: 'Grass',
  D: 'ClutterModel', N: 'FenceModel', a: 'RopeFenceModel', W: 'WaterTileModel', V: 'WaterTileModel',
};

export function gridTileFootprint(name: string | undefined): 1 | 2 {
  return name && /^(SpringBoard|Teleport[1-4]|Healing)$/.test(name) ? 2 : 1;
}

export function buildGridTerrainBatches(
  grid: Grid,
  theme: GridTerrainTheme | undefined,
  library: GridTerrainLibrary,
  templates: Map<string, Group>,
  origin: Readonly<Vec> = { x: 0, y: 0 },
): InstancedMesh[] {
  const clusters = new Map<string, { x: number; y: number; angle?: number; elevation?: number }[]>();
  grid.cells.forEach((row, y) => row.forEach((code, x) => {
    const worldX = x + origin.x, worldY = y + origin.y;
    const definition = grid.definitions.get(code);
    if (definition?.Name === 'InvisibleIndestructible') return;
    const forest = definition?.IsForest === 'true';
    const blocked = definition?.BlocksMovement === 'true';
    const specialModel = definition && theme?.specialModels?.[definition.Name];
    const sourceModel = theme?.models[SOURCE_FIELDS[code]];
    if (!forest && !blocked && !sourceModel && !specialModel) return;
    const footprint = specialModel ? gridTileFootprint(definition?.Name) : 1;
    const water = sourceModel && SOURCE_FIELDS[code] === 'WaterTileModel'
      ? waterTilePose(grid, x, y, sourceFlag(theme!.source.Island)) : null;
    const key = specialModel ? `@special/${footprint}/${specialModel}` : water ? `@water/${sourceModel}/${water.submesh}` : sourceModel ? code : code === 'W' || code === 'V' ? 'water' : forest ? 'default_grass' : code === 'Y' || code === 'C' ? 'default_crate' : definition?.IsDestructible !== 'true' ? 'stone' : 'default_wall1';
    const points = clusters.get(key) ?? [];
    if (specialModel && definition?.Name === 'SpringBoard') {
      const decoded = decodeTileByte(code.charCodeAt(0));
      if (decoded.status !== 'resolved' || decoded.identity !== 'SpringBoard') throw new Error('SpringBoard orientation is unresolved');
      const pose = springBoardPose(decoded.orientationIndex);
      points.push({ x: worldX + pose.anchorOffset, y: worldY + pose.anchorOffset, angle: pose.angleDegrees * Math.PI / 180, elevation: pose.nativeZ / 300 });
    } else points.push({ x: worldX + footprint / 2, y: worldY + footprint / 2,
      ...(water ? { angle: water.angleDegrees * Math.PI / 180 } : {}) });
    clusters.set(key, points);
  }));

  const batches: InstancedMesh[] = [];
  for (const [key, points] of clusters) {
    const cacheKey = `${theme?.name ?? ''}:${key}`;
    let template = templates.get(cacheKey);
    if (!template) {
      if (key.startsWith('@water/')) {
        const [, modelId, submesh] = key.split('/');
        template = library.prop(modelId, submesh, false, true);
      } else if (key.startsWith('@special/')) {
        const footprint = Number(key.slice(9, 10));
        const modelId = key.slice(11);
        template = library.prop(modelId);
        if (modelId === theme?.specialModels?.Healing) {
          const active = template.getObjectByName('healing_tile_active');
          if (!active) throw new Error('Healing active submesh is unresolved');
          active.visible = false;
        }
        template.scale.multiplyScalar(footprint);
      } else if (key === 'water') {
        template = new Group();
        const water = new Mesh(new BoxGeometry(1, 0.08, 1), new MeshToonMaterial({ color: '#36add7' }));
        water.position.y = -0.02;
        template.add(water);
      } else {
        const field = SOURCE_FIELDS[key];
        template = field && theme?.models[field]
          ? library.prop(theme.models[field], theme.source[field.replace(/Model$/, 'Submesh')] || undefined)
          : library.prop(key === 'stone' ? 'default_wall1' : key);
        if (key === 'stone') template.traverse(object => { if (object instanceof Mesh) object.material = new MeshToonMaterial({ color: '#71799b' }); });
      }
      template.updateMatrixWorld(true);
      templates.set(cacheKey, template);
    }
    template.traverseVisible(node => {
      if (!(node instanceof Mesh)) return;
      const batch = new InstancedMesh(node.geometry, node.material, points.length);
      const placement = new Matrix4();
      const rotation = new Matrix4();
      points.forEach((point, index) => {
        placement.makeTranslation(point.x, point.elevation ?? 0, point.y);
        if (point.angle) placement.multiply(rotation.makeRotationY(point.angle));
        if (key === 'default_grass' || key === 'F' || key === 'R') placement.multiply(rotation.makeRotationY((point.x * 13 + point.y * 7) % 4 * Math.PI / 2));
        batch.setMatrixAt(index, placement.multiply(node.matrixWorld));
      });
      batch.userData.worldPassMaterials = applyWorldPass(batch, key.startsWith('@water/') || key === 'water' ? 1 : 0);
      batch.castShadow = key.startsWith('@special/') ? node.castShadow : key !== 'water';
      batch.receiveShadow = true;
      batch.computeBoundingSphere();
      batches.push(batch);
    });
  }
  return batches;
}

export function disposeGridTerrainBatches(batches: readonly InstancedMesh[]) {
  for (const batch of batches) {
    batch.dispose();
    for (const material of batch.userData.worldPassMaterials ?? []) material.dispose();
    delete batch.userData.worldPassMaterials;
  }
}
