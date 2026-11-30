import { AddEquation, AdditiveBlending, BufferGeometry, CustomBlending, DoubleSide, DstColorFactor, Float32BufferAttribute, Group, Mesh, NormalBlending, OneFactor, OneMinusSrcAlphaFactor, OneMinusSrcColorFactor, Quaternion, ShaderMaterial, Texture, Vector3, Vector4, ZeroFactor, type Camera } from 'three';
import { batchFaceShape } from '../actors/face-shape-batches';

export type ClipMatrix = [number, number, number, number, number, number];
export type ClipColor = [number, number, number, number, number, number, number];
type Element = [number, number, number];
interface Clip { children: number[]; names?: string[]; blending: number[]; frames: Element[][]; fps: number; labels: Record<string, number> }
interface Shape { texture: number; vertices: [number, number, number, number][] }
export interface CombatGraph {
  build?: { version: string; sha: string };
  source: string; sourceSha256: string; exports: Record<string, number>; clips: Record<number, Clip>; shapes: Record<number, Shape[]>;
  matrices: ClipMatrix[]; colors: ClipColor[]; modifiers: Record<number, number>; texts: Record<number, unknown>;
  textures: { path: string; width: number; height: number; sha256?: string }[];
}
export interface ClipPart { path: string; shape: number; matrix: ClipMatrix; color: ClipColor; blend: number; mask?: ClipPart[] }
const POLICY = { maximumDepth: 50, alphaCutoff: 0.001, renderOrder: 100 } as const;
const IDENTITY: ClipMatrix = [1, 0, 0, 1, 0, 0];
const COLOR: ClipColor = [255, 255, 255, 255, 0, 0, 0];
const Z_AXIS = new Vector3(0, 0, 1);

export function multiplyClipMatrix(p: ClipMatrix, c: ClipMatrix): ClipMatrix {
  return [p[0] * c[0] + p[2] * c[1], p[1] * c[0] + p[3] * c[1], p[0] * c[2] + p[2] * c[3], p[1] * c[2] + p[3] * c[3], p[0] * c[4] + p[2] * c[5] + p[4], p[1] * c[4] + p[3] * c[5] + p[5]];
}
export function multiplyClipColor(p: ClipColor, c: ClipColor): ClipColor {
  return [p[0] * c[0] / 255, p[1] * c[1] / 255, p[2] * c[2] / 255, p[3] * c[3] / 255, c[4] * p[0] / 255 + p[4], c[5] * p[1] / 255 + p[5], c[6] * p[2] / 255 + p[6]];
}

export class CombatTimeline {
  private readonly clocks = new Map<string, { id: number; born: number }>();
  private started = false;
  private previousTime = 0;
  readonly rootStart: number;
  readonly rootFrozen: boolean;
  readonly grouped: boolean;
  private readonly childStarts = new Map<string, { frame: number; frozen: boolean }>();
  constructor(readonly graph: CombatGraph, readonly root: number, randomMode = 0, random = Math.random, private readonly allowMasks = false) {
    const clip = graph.clips[root], names = clip?.names ?? [];
    this.grouped = !!clip && (clip.frames.length === 2 || clip.frames.length === 3) && names.includes('normal') && names.includes('special');
    this.rootFrozen = this.grouped || randomMode === 2;
    const pick = (count: number) => randomMode === 1 || randomMode === 2 ? Math.min(count - 1, Math.floor(random() * count)) : 0;
    this.rootStart = this.grouped ? 0 : pick(clip?.frames.length ?? 1);
    if (this.grouped) for (const name of ['normal', 'special', 'special2']) {
      const index = names.indexOf(name), child = index >= 0 ? graph.clips[clip.children[index]] : null;
      if (child) this.childStarts.set(`root/${index}`, { frame: pick(child.frames.length), frozen: randomMode === 2 });
    }
  }
  sample(time: number, rootFrame: number): ClipPart[] {
    if (!Number.isFinite(time) || time < 0) throw new Error('Invalid combat clip time');
    if (time < this.previousTime) { this.clocks.clear(); this.started = false; }
    this.previousTime = time;
    const parts: ClipPart[] = [], visited = new Set<string>();
    const walk = (id: number, path: string, matrix: ClipMatrix, color: ClipColor, blend: number, ancestors: Set<number>, destination: ClipPart[], inheritedMask?: ClipPart[]) => {
      if (ancestors.has(id) || ancestors.size > POLICY.maximumDepth) throw new Error(`Cyclic combat display graph: ${path}`);
      if (this.graph.modifiers[id] !== undefined || this.graph.texts[id] !== undefined) throw new Error(`Unsupported combat display object: ${id}`);
      if (this.graph.shapes[id]) destination.push({ path, shape: id, matrix, color, blend, ...(inheritedMask ? { mask: inheritedMask } : {}) });
      const clip = this.graph.clips[id];
      if (!clip) {
        if (!this.graph.shapes[id]) throw new Error(`Combat display object missing: ${id}`);
        return;
      }
      let clock = this.clocks.get(path);
      if (!clock || clock.id !== id) { clock = { id, born: this.started ? time : 0 }; this.clocks.set(path, clock); }
      visited.add(path);
      const start = this.childStarts.get(path);
      const frame = path === 'root' ? rootFrame : ((start?.frame ?? 0) + (start?.frozen ? 0 : Math.floor((time - clock.born) * clip.fps + 1e-7))) % clip.frames.length;
      if (!Number.isInteger(frame) || frame < 0 || frame >= clip.frames.length) throw new Error(`Combat frame outside clip: ${id}/${frame}`);
      const next = new Set(ancestors).add(id);
      let activeMask = inheritedMask, captured: ClipPart[] | undefined, captureNext = false;
      for (const [child, matrixIndex, colorIndex] of clip.frames[frame]) {
        const modifier = this.graph.modifiers[clip.children[child]];
        if (modifier !== undefined && this.allowMasks) {
          if (modifier === 38) { captured = []; captureNext = true; continue; }
          if (modifier === 39 && captured && !captureNext) { activeMask = captured; captured = undefined; continue; }
          if (modifier === 40) { activeMask = inheritedMask; continue; }
          throw new Error(`Invalid native mask sequence: ${id}/${child}/${modifier}`);
        }
        const placement = this.graph.matrices[matrixIndex], tint = this.graph.colors[colorIndex];
        if (!placement || !tint || clip.children[child] === undefined) throw new Error(`Combat placement unresolved: ${id}/${child}`);
        walk(clip.children[child], `${path}/${child}`, multiplyClipMatrix(matrix, placement), multiplyClipColor(color, tint), clip.blending[child] || blend, next, captureNext ? captured! : destination, activeMask);
        captureNext = false;
      }
    };
    walk(this.root, 'root', IDENTITY, COLOR, 0, new Set(), parts);
    for (const path of this.clocks.keys()) if (!visited.has(path)) this.clocks.delete(path);
    this.started = true;
    return parts;
  }
}

interface DrawCommand { texture: number; geometryKey: string; commandCount: number }
export type TextureSampleWindow = readonly [number, number, number, number];

export class CombatGraphLibrary {
  readonly geometries = new Map<string, BufferGeometry>();
  readonly particleWidths = new Map<number, number>();
  private readonly commands = new Map<number, DrawCommand[]>();
  private readonly windows?: ReadonlyMap<number, TextureSampleWindow>;
  constructor(readonly graph: CombatGraph, readonly textures: Texture[], readonly allowMasks = false,
    batching: 'none' | 'isolated-face-target' = 'none', textureWindows?: ReadonlyMap<number, TextureSampleWindow>) {
    if (batching === 'isolated-face-target' && allowMasks) throw new Error('Isolated facial batching does not support masks');
    if ((!allowMasks && Object.keys(graph.modifiers).length) || Object.keys(graph.texts).length) throw new Error(`Combat graph has unsupported masks/text: ${graph.source}`);
    if (textureWindows?.size) {
      const windows = new Map<number, TextureSampleWindow>();
      for (const [index, value] of textureWindows) {
        const [sx, sy, ox, oy] = value;
        if (!Number.isInteger(index) || index < 0 || !textures[index] || !graph.textures[index] ||
            value.length !== 4 || !value.every(Number.isFinite) ||
            ![sx, sy].every(scale => scale >= 1 && Number.isInteger(Math.log2(scale))) || ox !== 0 || oy !== 1 - sy) throw new Error('Unsupported source texture window');
        windows.set(index, Object.freeze([...value]) as TextureSampleWindow);
      }
      this.windows = windows;
    }
    try {
      for (const [id, sourceCommands] of Object.entries(graph.shapes)) {
        const commands: DrawCommand[] = []; this.commands.set(Number(id), commands);
        const add = (first: number, count: number, texture: number, positions: number[], uvs: number[], indices: number[]) => {
          const geometryKey = `${id}/${first}`, geometry = new BufferGeometry();
          this.geometries.set(geometryKey, geometry);
          geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
          geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
          geometry.setIndex(indices);
          commands.push({ texture, geometryKey, commandCount: count });
        };
        if (batching === 'isolated-face-target') {
          for (const batch of batchFaceShape(sourceCommands)) {
            add(batch.firstCommandIndex, batch.commandCount, batch.texture, batch.positions, batch.uvs, batch.indices);
          }
        } else {
          sourceCommands.forEach((command, index) => add(index, 1, command.texture,
            command.vertices.flatMap(v => [v[0], -v[1], 0]), command.vertices.flatMap(v => [v[2], v[3]]),
            Array.from({ length: Math.max(0, command.vertices.length - 2) }, (_, i) => [i, i + 1, i + 2]).flat()));
        }
      }
    } catch (error) { this.dispose(); throw error; }
  }
  commandsFor(shape: number): readonly DrawCommand[] {
    const commands = this.commands.get(shape);
    if (!commands) throw new Error(`Combat shape commands are missing: ${shape}`);
    return commands;
  }
  textureWindowFor(texture: number) { return this.windows?.get(texture); }
  dispose() { for (const geometry of this.geometries.values()) geometry.dispose(); this.geometries.clear(); this.commands.clear(); }
}

const VERTEX = `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;
const FRAGMENT = `uniform sampler2D map; uniform vec4 multiply; uniform vec3 addition; uniform int blendMode; uniform sampler2D clipMask; uniform bool hasClipMask; uniform vec2 clipMaskSize; varying vec2 vUv;
void main(){ vec4 pixel=texture2D(map,vUv); pixel=vec4(clamp(pixel.rgb*multiply.rgb+addition,0.0,1.0),pixel.a*multiply.a); if(hasClipMask)pixel.a*=texture2D(clipMask,gl_FragCoord.xy/clipMaskSize).a; if(pixel.a<${POLICY.alphaCutoff}) discard; if(blendMode==3)pixel.rgb=mix(vec3(1.0),pixel.rgb,pixel.a); if(blendMode==4)pixel.rgb*=pixel.a; gl_FragColor=pixel; }`;
const WINDOW_FRAGMENT = 'uniform vec4 sourceWindow;\n' + FRAGMENT.replace('texture2D(map,vUv)', 'texture2D(map,vUv*sourceWindow.xy+sourceWindow.zw)');

export class CombatClip {
  readonly root = new Group();
  readonly timeline: CombatTimeline;
  private readonly meshes = new Map<string, Mesh<BufferGeometry, ShaderMaterial>>();
  private readonly rotation = new Quaternion();
  lastParts: ClipPart[] = [];
  constructor(readonly library: CombatGraphLibrary, exportName: string, randomMode = 0, private readonly maskTarget?: { width: number; height: number; resolve(parts: ClipPart[]): Texture }) {
    const id = library.graph.exports[exportName];
    if (id === undefined) throw new Error(`Combat export missing: ${exportName}`);
    this.timeline = new CombatTimeline(library.graph, id, randomMode, Math.random, library.allowMasks);
    this.root.name = `native-clip:${exportName}`;
  }
  update(time: number, frame: number, camera: Camera, scale: number, angle: number, verticalSign: number, appearance?: { color?: [number, number, number]; alpha?: number; blend?: number; order?: number }) {
    this.setParts(this.timeline.sample(time, frame), camera, scale, angle, verticalSign, appearance);
  }
  setParts(parts: ClipPart[], camera: Camera, scale: number, angle: number, verticalSign: number, appearance?: { color?: [number, number, number]; alpha?: number; blend?: number; order?: number }) {
    this.lastParts = parts;
    this.root.quaternion.copy(camera.quaternion).multiply(this.rotation.setFromAxisAngle(Z_AXIS, angle));
    this.root.scale.set(scale, scale * verticalSign, scale);
    for (const mesh of this.meshes.values()) mesh.visible = false;
    let order = 0;
    for (const part of this.lastParts) this.library.commandsFor(part.shape).forEach(command => {
      const key = `${part.path}/${command.geometryKey}`;
      let mesh = this.meshes.get(key);
      if (!mesh) {
        const window = this.library.textureWindowFor(command.texture);
        const material = new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: window ? WINDOW_FRAGMENT : FRAGMENT, uniforms: { ...(window ? { sourceWindow: { value: new Vector4(...window) } } : {}), map: { value: this.library.textures[command.texture] }, multiply: { value: new Vector4() }, addition: { value: new Vector3() }, blendMode: { value: 0 }, clipMask: { value: null }, hasClipMask: { value: false }, clipMaskSize: { value: [this.maskTarget?.width ?? 1, this.maskTarget?.height ?? 1] } }, transparent: true, depthWrite: false, side: DoubleSide, toneMapped: false });
        mesh = new Mesh(this.library.geometries.get(command.geometryKey)!, material);
        mesh.matrixAutoUpdate = false; mesh.frustumCulled = false;
        this.root.add(mesh); this.meshes.set(key, mesh);
      }
      const [a, b, c, d, x, y] = part.matrix;
      mesh.matrix.set(a, -c, 0, x, -b, d, 0, -y, 0, 0, 1, 0, 0, 0, 0, 1);
      mesh.matrixWorldNeedsUpdate = true;
      if (part.mask && !this.maskTarget) throw new Error('Native mask render target is missing');
      mesh.material.uniforms.hasClipMask.value = !!part.mask;
      mesh.material.uniforms.clipMask.value = part.mask ? this.maskTarget!.resolve(part.mask) : null;
      const color = part.color;
      mesh.material.uniforms.multiply.value.set(color[0] / 255 * (appearance?.color?.[0] ?? 1), color[1] / 255 * (appearance?.color?.[1] ?? 1), color[2] / 255 * (appearance?.color?.[2] ?? 1), color[3] / 255 * (appearance?.alpha ?? 1));
      mesh.material.uniforms.addition.value.set(color[4] / 255, color[5] / 255, color[6] / 255);
      const blend = appearance?.blend ?? part.blend;
      if (![0, 3, 4, 8].includes(blend)) throw new Error(`Unsupported combat blend mode: ${blend}`);
      mesh.material.uniforms.blendMode.value = blend;
      const blending = blend === 8 ? AdditiveBlending : blend === 3 || blend === 4 ? CustomBlending : NormalBlending;
      if (mesh.material.blending !== blending) { mesh.material.blending = blending; mesh.material.needsUpdate = true; }
      if (blending === CustomBlending) {
        mesh.material.blendEquation = AddEquation;
        mesh.material.blendSrc = blend === 3 ? DstColorFactor : OneFactor;
        mesh.material.blendDst = blend === 3 ? ZeroFactor : OneMinusSrcColorFactor;
        mesh.material.blendSrcAlpha = OneFactor; mesh.material.blendDstAlpha = OneMinusSrcAlphaFactor;
      }
      mesh.renderOrder = (appearance?.order ?? POLICY.renderOrder) + order;
      order += command.commandCount;
      mesh.visible = color[3] > 0;
    });
  }
  dispose() { for (const mesh of this.meshes.values()) mesh.material.dispose(); this.meshes.clear(); this.root.clear(); }
}
