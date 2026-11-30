import {
  AmbientLight, CanvasTexture, Color, DirectionalLight, Group, InstancedMesh, Mesh, MeshToonMaterial,
  OrthographicCamera, PlaneGeometry, Scene, SRGBColorSpace, WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { Grid } from '../../game/arena/grid';
import type { Arena, GameData, Vec } from '../../game/core/types';
import { buildGridTerrainBatches, disposeGridTerrainBatches, gridTileFootprint } from './grid-terrain';
import type { ModelLibrary } from '../actors/models';

export const MAPMAKER_PREVIEW_CONFIG = {
  initialPadding: 1.08,
  minimumViewHeight: 2,
  zoomMinimum: 0.2,
  zoomMaximum: 8,
  defaultBackground: '#482647',
  floorColor: '#b57b66',
  floorPadding: 4,
  cameraHeight: 100,
  near: 0.1,
  far: 200,
  ambientIntensity: 1.8,
  keyIntensity: 2.4,
  thumbnailSize: 96,
  thumbnailHalfExtent: 0.9,
  thumbnailFar: 30,
  thumbnailEye: [2.5, 3.5, 3.5] as const,
  thumbnailTarget: [0.5, 0.3, 0.5] as const,
} as const;

export type MapMakerProjection = { width: number; height: number; centerX: number; centerY: number; viewHeight: number };

export function mapMakerClientToWorld(point: Vec, rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>, view: MapMakerProjection): Vec | null {
  if (![point.x, point.y, rect.left, rect.top, rect.width, rect.height, view.width, view.height, view.centerX, view.centerY, view.viewHeight].every(Number.isFinite)
      || rect.width <= 0 || rect.height <= 0 || view.width <= 0 || view.height <= 0 || view.viewHeight <= 0) return null;
  const aspect = view.width / view.height;
  return {
    x: view.centerX + ((point.x - rect.left) / rect.width - 0.5) * view.viewHeight * aspect,
    y: view.centerY + ((point.y - rect.top) / rect.height - 0.5) * view.viewHeight,
  };
}

export function mapMakerWorldToClient(point: Vec, rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>, view: MapMakerProjection): Vec | null {
  if (![point.x, point.y, rect.left, rect.top, rect.width, rect.height, view.width, view.height, view.centerX, view.centerY, view.viewHeight].every(Number.isFinite)
      || rect.width <= 0 || rect.height <= 0 || view.width <= 0 || view.height <= 0 || view.viewHeight <= 0) return null;
  const aspect = view.width / view.height;
  return {
    x: rect.left + (0.5 + (point.x - view.centerX) / (view.viewHeight * aspect)) * rect.width,
    y: rect.top + (0.5 + (point.y - view.centerY) / view.viewHeight) * rect.height,
  };
}

export function mapMakerBoundedPoint(point: Vec | null, width: number, height: number): Vec | null {
  if (!point || ![point.x, point.y, width, height].every(Number.isFinite)
      || width <= 0 || height <= 0 || point.x < 0 || point.y < 0 || point.x >= width || point.y >= height) return null;
  return point;
}

function makeGroundTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Map preview ground texture requires a 2D canvas');
  ctx.fillStyle = '#b76a43'; ctx.fillRect(0, 0, 256, 256);
  let seed = 24;
  for (let i = 0; i < 550; i++) {
    seed = Math.imul(seed, 1664525) + 1013904223 | 0;
    const x = (seed >>> 8) % 256;
    seed = Math.imul(seed, 1664525) + 1013904223 | 0;
    const y = (seed >>> 8) % 256;
    ctx.fillStyle = i % 2 ? '#c67b4b' : '#a65e3d';
    ctx.fillRect(x, y, i % 4 + 2, i % 3 + 1);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export class MapMakerPreview {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new OrthographicCamera(-1, 1, 1, -1, MAPMAKER_PREVIEW_CONFIG.near, MAPMAKER_PREVIEW_CONFIG.far);
  private readonly world = new Group();
  private readonly moving = new Group();
  private readonly movingBatches: InstancedMesh[] = [];
  private readonly templates = new Map<string, Group>();
  private readonly batches: InstancedMesh[] = [];
  private readonly owned: { dispose(): void }[] = [];
  private arena: Arena | null = null;
  private width = 0;
  private height = 0;
  private centerX = 0;
  private centerY = 0;
  private viewHeight: number = MAPMAKER_PREVIEW_CONFIG.minimumViewHeight;
  private disposed = false;

  constructor(readonly canvas: HTMLCanvasElement, readonly library: ModelLibrary, readonly data: GameData) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.scene.add(this.world, this.moving, new AmbientLight(0xffffff, MAPMAKER_PREVIEW_CONFIG.ambientIntensity));
    const key = new DirectionalLight(0xfff3df, MAPMAKER_PREVIEW_CONFIG.keyIntensity);
    key.position.set(-8, 22, 12);
    this.scene.add(key);
    this.resize();
  }

  setArena(arena: Arena) {
    this.assertActive();
    const theme = this.data.themes.find(candidate => candidate.source.Name === arena.LocationTheme);
    if (!theme) throw new Error(`Map preview environment is unavailable: ${arena.LocationTheme}`);
    for (const id of Object.values(theme.models)) if (!this.library.models.has(id)) throw new Error(`Map preview model is not prepared: ${id}`);
    for (const id of Object.values(this.data.specialTileModels ?? {})) if (!this.library.models.has(id)) throw new Error(`Map preview special model is not prepared: ${id}`);
    if (!arena.rows.length || !arena.rows[0].length) throw new Error('Map preview has no cells');
    const retainView = this.arena?.Name === arena.Name && this.arena.LocationTheme === arena.LocationTheme && this.arena.rows.length === arena.rows.length && this.arena.rows[0]?.length === arena.rows[0]?.length;
    this.clearArena();
    this.arena = arena;
    if (!retainView) this.library.environmentMaterials.activateModels([...Object.values(theme.models), ...Object.values(this.data.specialTileModels ?? {})]);
    const grid = new Grid(arena.rows, this.data.tiles);
    this.scene.background = theme
      ? new Color(`rgb(${theme.source.MapPreviewBGColorRed},${theme.source.MapPreviewBGColorGreen},${theme.source.MapPreviewBGColorBlue})`)
      : new Color(MAPMAKER_PREVIEW_CONFIG.defaultBackground);

    const floorGeometry = new PlaneGeometry(grid.width + MAPMAKER_PREVIEW_CONFIG.floorPadding, grid.height + MAPMAKER_PREVIEW_CONFIG.floorPadding);
    const floorMaterial = new MeshToonMaterial({ color: MAPMAKER_PREVIEW_CONFIG.floorColor, map: makeGroundTexture() });
    const floor = new Mesh(floorGeometry, floorMaterial);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(grid.width / 2, -0.06, grid.height / 2);
    floor.receiveShadow = true;
    this.owned.push(floorGeometry, floorMaterial, floorMaterial.map!);
    this.world.add(floor);
    if (theme?.models.GroundModel) {
      floor.position.y = -0.25;
      this.world.add(this.library.prop(theme.models.GroundModel, undefined, false));
    }
    if (theme?.models.EnvironmentModel) this.world.add(this.library.prop(theme.models.EnvironmentModel, undefined, false));

    this.batches.push(...buildGridTerrainBatches(grid,
      { name: arena.LocationTheme, source: theme?.source ?? {}, models: theme?.models ?? {}, specialModels: this.data.specialTileModels },
      this.library, this.templates));
    this.batches.forEach(batch => this.world.add(batch));
    if (!retainView) {
      this.centerX = grid.width / 2;
      this.centerY = grid.height / 2;
      this.viewHeight = Math.max(MAPMAKER_PREVIEW_CONFIG.minimumViewHeight,
        grid.height, grid.width / Math.max(this.width / Math.max(this.height, 1), 0.01)) * MAPMAKER_PREVIEW_CONFIG.initialPadding;
    }
    this.updateCamera();
  }

  thumbnail(code: string, size: number = MAPMAKER_PREVIEW_CONFIG.thumbnailSize): string | null {
    this.assertActive();
    if (!this.arena || code.length !== 1 || !Number.isInteger(size) || size < 1) return null;
    this.library.environmentMaterials.sceneTextures.render(this.renderer, 0);
    const theme = this.data.themes.find(row => row.source.Name === this.arena!.LocationTheme)!;
    const grid = new Grid([code], this.data.tiles);
    const batches = buildGridTerrainBatches(grid, { name: this.arena.LocationTheme, ...theme, specialModels: this.data.specialTileModels }, this.library, this.templates);
    if (!batches.length) return null;
    const footprint = this.data.specialTileModels?.[grid.tile(0, 0)?.Name ?? ''] ? gridTileFootprint(grid.tile(0, 0)?.Name) : 1;
    const extent = MAPMAKER_PREVIEW_CONFIG.thumbnailHalfExtent * footprint;
    const scene = new Scene(), camera = new OrthographicCamera(-extent, extent, extent, -extent, MAPMAKER_PREVIEW_CONFIG.near, MAPMAKER_PREVIEW_CONFIG.thumbnailFar);
    scene.add(new AmbientLight(0xffffff, MAPMAKER_PREVIEW_CONFIG.ambientIntensity));
    const light = new DirectionalLight(0xfff3df, MAPMAKER_PREVIEW_CONFIG.keyIntensity); light.position.set(-8, 22, 12); scene.add(light, ...batches);
    camera.position.set(...MAPMAKER_PREVIEW_CONFIG.thumbnailEye); camera.position.multiplyScalar(footprint);
    camera.lookAt(...MAPMAKER_PREVIEW_CONFIG.thumbnailTarget.map(value => value * footprint) as [number, number, number]); camera.updateMatrixWorld();
    const target = new WebGLRenderTarget(size, size), previous = this.renderer.getRenderTarget();
    target.texture.colorSpace = SRGBColorSpace;
    try {
      this.renderer.setRenderTarget(target); this.renderer.clear(); this.renderer.render(scene, camera);
      const pixels = new Uint8Array(size * size * 4); this.renderer.readRenderTargetPixels(target, 0, 0, size, size, pixels);
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
      const context = canvas.getContext('2d'); if (!context) throw new Error('Map palette image cannot be created');
      const image = context.createImageData(size, size);
      for (let y = 0; y < size; y++) image.data.set(pixels.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
      context.putImageData(image, 0, 0); return canvas.toDataURL('image/png');
    } finally { this.renderer.setRenderTarget(previous); target.dispose(); disposeGridTerrainBatches(batches); }
  }

  project(x: number, y: number): Vec | null { return mapMakerWorldToClient({ x, y }, this.canvas.getBoundingClientRect(), this.projection()); }

  resize() {
    this.assertActive();
    const rect = this.canvas.getBoundingClientRect();
    this.width = rect.width;
    this.height = rect.height;
    this.renderer.setSize(Math.max(1, Math.round(this.width)), Math.max(1, Math.round(this.height)), false);
    this.updateCamera();
  }

  get animated() { return this.library.environmentMaterials.sceneTextures.diagnostics.active > 0; }

  render(dt = 0) {
    this.assertActive();
    if (this.width <= 0 || this.height <= 0) return;
    this.library.environmentMaterials.sceneTextures.render(this.renderer, dt);
    this.renderer.render(this.scene, this.camera);
  }

  pick(clientX: number, clientY: number, bounded = true): Vec | null {
    if (!this.arena || ![clientX, clientY].every(Number.isFinite)) return null;
    const rect = this.canvas.getBoundingClientRect();
    const point = mapMakerClientToWorld({ x: clientX, y: clientY }, rect, this.projection());
    if (!point) return null;
    return bounded ? mapMakerBoundedPoint(point, this.arena.rows[0]?.length ?? 0, this.arena.rows.length) : point;
  }

  setObjectPreview(points: readonly ({ x: number; y: number; code: string } | null)[]) {
    this.assertActive(); this.clearObjectPreview();
    if (!this.arena) return;
    const theme = this.data.themes.find(row => row.source.Name === this.arena!.LocationTheme)!;
    for (const point of points) {
      if (!point) continue;
      const grid = new Grid([point.code], this.data.tiles);
      const batches = buildGridTerrainBatches(grid, { name: this.arena.LocationTheme, ...theme, specialModels: this.data.specialTileModels }, this.library, this.templates, point);
      for (const batch of batches) { this.moving.add(batch); this.movingBatches.push(batch); }
    }
  }

  private clearObjectPreview() {
    this.moving.clear(); disposeGridTerrainBatches(this.movingBatches); this.movingBatches.length = 0;
  }

  pan(deltaX: number, deltaY: number) {
    this.assertActive();
    if (![deltaX, deltaY].every(Number.isFinite) || this.width <= 0 || this.height <= 0) return;
    this.centerX -= deltaX / this.width * this.viewHeight * this.width / this.height;
    this.centerY -= deltaY / this.height * this.viewHeight;
    this.updateCamera();
  }

  zoom(factor: number, clientX?: number, clientY?: number) {
    this.assertActive();
    if (!Number.isFinite(factor) || factor <= 0) return;
    const rect = this.canvas.getBoundingClientRect();
    const anchor = clientX === undefined || clientY === undefined ? null
      : mapMakerClientToWorld({ x: clientX, y: clientY }, rect, this.projection());
    const next = Math.min(this.fitHeight() * MAPMAKER_PREVIEW_CONFIG.zoomMaximum,
      Math.max(this.fitHeight() / MAPMAKER_PREVIEW_CONFIG.zoomMaximum, this.viewHeight / factor));
    this.viewHeight = next;
    if (anchor) {
      const after = mapMakerClientToWorld({ x: clientX!, y: clientY! }, rect, this.projection());
      if (after) { this.centerX += anchor.x - after.x; this.centerY += anchor.y - after.y; }
    }
    this.updateCamera();
  }

  dispose() {
    if (this.disposed) return;
    this.clearObjectPreview();
    this.clearArena();
    for (const [key, template] of this.templates) {
      if (key.endsWith(':water')) template.traverse(object => {
        if (object instanceof Mesh) { object.geometry.dispose(); (Array.isArray(object.material) ? object.material : [object.material]).forEach(material => material.dispose()); }
      });
      if (key.endsWith(':stone')) template.traverse(object => {
        if (object instanceof Mesh) (Array.isArray(object.material) ? object.material : [object.material]).forEach(material => material.dispose());
      });
    }
    this.templates.clear();
    this.scene.clear();
    this.renderer.dispose();
    this.disposed = true;
  }

  private clearArena() {
    for (const batch of this.batches) this.world.remove(batch);
    disposeGridTerrainBatches(this.batches);
    this.batches.length = 0;
    this.world.clear();
    this.owned.splice(0).forEach(resource => resource.dispose());
  }

  private fitHeight() {
    if (!this.arena) return MAPMAKER_PREVIEW_CONFIG.minimumViewHeight;
    return Math.max(MAPMAKER_PREVIEW_CONFIG.minimumViewHeight, this.arena.rows.length,
      (this.arena.rows[0]?.length ?? 0) / Math.max(this.width / Math.max(this.height, 1), 0.01)) * MAPMAKER_PREVIEW_CONFIG.initialPadding;
  }

  private projection(): MapMakerProjection {
    return { width: this.width, height: this.height, centerX: this.centerX, centerY: this.centerY, viewHeight: this.viewHeight };
  }

  private updateCamera() {
    if (this.height <= 0) return;
    const aspect = this.width / this.height;
    this.camera.left = -this.viewHeight * aspect / 2;
    this.camera.right = this.viewHeight * aspect / 2;
    this.camera.top = this.viewHeight / 2;
    this.camera.bottom = -this.viewHeight / 2;
    this.camera.position.set(this.centerX, MAPMAKER_PREVIEW_CONFIG.cameraHeight, this.centerY);
    this.camera.up.set(0, 0, -1);
    this.camera.lookAt(this.centerX, 0, this.centerY);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld(true);
  }

  private assertActive() { if (this.disposed) throw new Error('MapMakerPreview has been disposed'); }
}
