import type { NativeData } from './native';

type Matrix = readonly [number, number, number, number, number, number];
type BlendMode = 0 | 128 | 256 | 384 | 512 | 640 | 768;
type DrawRange = { first: number; count: number; texture: number; mode: BlendMode; stencilTestMask: number; stencilWriteBit: number };
type Operation = DrawRange | { mask: 'begin' | 'clip' | 'end'; bit: number };
type MaskFrame = { bit: number; phase: 'capture' | 'clip' };
type Bounds = readonly [number, number, number, number];
type SliceAxis = { source: [number, number, number, number]; dest: [number, number, number, number] };
type PointTransform = { affine: Matrix } | { grid: { x: SliceAxis; y: SliceAxis } };
type GridVertex = [number, number, number, number];
export interface NativeBackgroundStageOptions {
  transparent?: boolean;
  clearColor?: readonly [number, number, number, number];
}

const ATTRIBUTE_STRIDE = 17;
const MAX_MASK_DEPTH = 8;
const ROOT_COLOR = [255, 255, 255, 255, 0, 0, 0] as const;
const LOCAL_MODES: Readonly<Record<number, BlendMode | undefined>> = {
  0: 0, 1: 0, 2: 0, 3: 256, 4: 384, 5: 0, 6: 0, 7: 0,
  8: 128, 9: 0, 10: 0, 11: 0, 12: 512, 13: 0, 14: 0, 15: 512,
};

const VERTEX_SHADER = `#version 300 es
precision highp float;
layout(location=0) in vec4 vertex;
layout(location=1) in vec4 basis;
layout(location=2) in vec2 translation;
layout(location=3) in vec4 multiplier;
layout(location=4) in vec3 addition;
uniform vec2 viewport;
out vec2 uv;
out vec4 color;
out vec3 additive;
void main() {
  vec2 p = mat2(basis) * vertex.xy + translation;
  gl_Position = vec4(p / viewport * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
  uv = vertex.zw / 65535.0;
  color = vec4(multiplier.rgb, 1.0) * multiplier.a;
  additive = addition * multiplier.a;
}`;

const FRAGMENT_SHADER = `#version 300 es
precision mediump float;
uniform sampler2D atlas;
uniform highp vec4 atlasRegion;
in vec2 uv;
in vec4 color;
in vec3 additive;
out vec4 outputColor;
void main() {
  highp vec2 sampledUV = uv * atlasRegion.xy + atlasRegion.zw;
  vec4 texel = texture(atlas, sampledUV);
  outputColor = texel * color + vec4(additive * texel.a, 0.0);
}`;

function multiplyMatrix(parent: Matrix, child: Matrix): [number, number, number, number, number, number] {
  return [
    parent[0] * child[0] + parent[2] * child[1],
    parent[1] * child[0] + parent[3] * child[1],
    parent[0] * child[2] + parent[2] * child[3],
    parent[1] * child[2] + parent[3] * child[3],
    parent[0] * child[4] + parent[2] * child[5] + parent[4],
    parent[1] * child[4] + parent[3] * child[5] + parent[5],
  ];
}

function multiplyColor(parent: readonly number[], child: readonly number[]): number[] {
  return [
    Math.floor(child[0] * parent[0] / 255), Math.floor(child[1] * parent[1] / 255),
    Math.floor(child[2] * parent[2] / 255), Math.floor(child[3] * parent[3] / 255),
    Math.min(255, child[4] + parent[4]), Math.min(255, child[5] + parent[5]), Math.min(255, child[6] + parent[6]),
  ];
}

function sliceAxis(min: number, a: number, b: number, max: number, scale: number): SliceAxis {
  a = Math.max(min, Math.min(a, max)); b = Math.max(a, Math.min(b, max));
  const edge = a - min + max - b;
  const factor = edge > 0 ? Math.min(1, (max - min) * scale / edge) : 1;
  return {
    source: [min, a, b, max],
    dest: [min * scale, min * scale + (a - min) * factor, max * scale - (max - b) * factor, max * scale],
  };
}

function affinePoint(point: GridVertex, matrix: Matrix): GridVertex {
  return [matrix[0] * point[0] + matrix[2] * point[1] + matrix[4], matrix[1] * point[0] + matrix[3] * point[1] + matrix[5], point[2], point[3]];
}

function clipPolygon(polygon: GridVertex[], axis: 0 | 1, edge: number, keepGreater: boolean): GridVertex[] {
  if (!polygon.length) return [];
  const result: GridVertex[] = [];
  let previous = polygon.at(-1)!;
  let previousInside = keepGreater ? previous[axis] >= edge : previous[axis] <= edge;
  for (const current of polygon) {
    const currentInside = keepGreater ? current[axis] >= edge : current[axis] <= edge;
    if (currentInside !== previousInside) {
      const amount = (edge - previous[axis]) / (current[axis] - previous[axis]);
      result.push([
        previous[0] + (current[0] - previous[0]) * amount,
        previous[1] + (current[1] - previous[1]) * amount,
        previous[2] + (current[2] - previous[2]) * amount,
        previous[3] + (current[3] - previous[3]) * amount,
      ]);
    }
    if (currentInside) result.push(current);
    previous = current; previousInside = currentInside;
  }
  return result;
}

function mapSlice(value: number, axis: SliceAxis): number {
  for (let section = 0; section < 3; section++) {
    const from = axis.source[section], to = axis.source[section + 1];
    if (value <= to || section === 2) {
      const width = to - from;
      return width > 0 ? axis.dest[section] + (value - from) * (axis.dest[section + 1] - axis.dest[section]) / width : axis.dest[section];
    }
  }
  return axis.dest[3];
}

function splitAtGrid(triangle: GridVertex[], grid: { x: SliceAxis; y: SliceAxis }): GridVertex[][] {
  const result: GridVertex[][] = [];
  for (let row = 0; row < 3; row++) for (let column = 0; column < 3; column++) {
    if (!(grid.x.source[column + 1] > grid.x.source[column] && grid.y.source[row + 1] > grid.y.source[row]
      && grid.x.dest[column + 1] > grid.x.dest[column] && grid.y.dest[row + 1] > grid.y.dest[row])) continue;
    let polygon = triangle;
    polygon = clipPolygon(polygon, 0, grid.x.source[column], true);
    polygon = clipPolygon(polygon, 0, grid.x.source[column + 1], false);
    polygon = clipPolygon(polygon, 1, grid.y.source[row], true);
    polygon = clipPolygon(polygon, 1, grid.y.source[row + 1], false);
    if (polygon.length < 3) continue;
    const mapped = polygon.map(point => [mapSlice(point[0], grid.x), mapSlice(point[1], grid.y), point[2], point[3]] as GridVertex);
    for (let index = 1; index + 1 < mapped.length; index++) result.push([mapped[0], mapped[index], mapped[index + 1]]);
  }
  return result;
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Native background WebGL shader allocation failed');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const message = gl.getShaderInfoLog(shader) || 'unknown shader compile error';
    gl.deleteShader(shader);
    throw new Error(`Native background WebGL shader failed: ${message}`);
  }
  return shader;
}

export class NativeBackgroundStage {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly buffer: WebGLBuffer;
  private readonly vao: WebGLVertexArrayObject;
  private readonly textures = new Map<number, WebGLTexture>();
  private readonly viewportLocation: WebGLUniformLocation;
  private readonly atlasRegionLocation: WebGLUniformLocation;
  private readonly atlasRegions = new Map<number, readonly [number, number, number, number]>();
  private vertexData: Float32Array;
  private readonly rootId: number;
  private readonly ranges: Operation[] = [];
  private readonly boundsCache = new Map<number, Bounds | null>();
  private vertexCount = 0;
  private disposed = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly data: NativeData,
    rootExport: string | number,
    bitmaps: ReadonlyMap<number, ImageBitmap>,
    private readonly options: NativeBackgroundStageOptions = {},
  ) {
    const rootId = typeof rootExport === 'number' ? rootExport : data.exports[rootExport];
    if (rootId === undefined || (!data.clips[rootId] && !data.shapes[rootId])) throw new Error(`Native background root is missing: ${rootExport}`);
    this.rootId = rootId;
    if (options.clearColor && (options.clearColor.length !== 4
      || options.clearColor.some(value => !Number.isFinite(value) || value < 0 || value > 1)))
      throw new Error('Native background clear color is invalid');
    const gl = canvas.getContext('webgl2', {
      alpha: options.transparent ?? false, stencil: true, antialias: true, preserveDrawingBuffer: true,
    });
    if (!gl) throw new Error('WebGL2 unavailable for native background');
    this.gl = gl;
    const stencilBits = gl.getParameter(gl.STENCIL_BITS) as number;
    if (!Number.isInteger(stencilBits) || stencilBits < MAX_MASK_DEPTH) {
      throw new Error(`Native background needs at least ${MAX_MASK_DEPTH} stencil bits; available: ${stencilBits}`);
    }

    let vertex: WebGLShader | undefined;
    let fragment: WebGLShader | undefined;
    let program: WebGLProgram | undefined;
    let buffer: WebGLBuffer | undefined;
    let vao: WebGLVertexArrayObject | undefined;
    const createdTextures: WebGLTexture[] = [];
    try {
      vertex = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
      fragment = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
      program = gl.createProgram() ?? undefined;
      if (!program) throw new Error('Native background WebGL program allocation failed');
      gl.attachShader(program, vertex);
      gl.attachShader(program, fragment);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        throw new Error(`Native background WebGL program failed: ${gl.getProgramInfoLog(program) || 'unknown link error'}`);
      }
      gl.deleteShader(vertex); vertex = undefined;
      gl.deleteShader(fragment); fragment = undefined;
      buffer = gl.createBuffer() ?? undefined;
      vao = gl.createVertexArray() ?? undefined;
      if (!buffer || !vao) throw new Error('Native background WebGL geometry allocation failed');
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      const widths = [4, 4, 2, 4, 3];
      let offset = 0;
      for (let index = 0; index < widths.length; index++) {
        gl.enableVertexAttribArray(index);
        gl.vertexAttribPointer(index, widths[index], gl.FLOAT, false, ATTRIBUTE_STRIDE * 4, offset * 4);
        offset += widths[index];
      }

      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      for (const [index, bitmap] of bitmaps) {
        if (!Number.isInteger(index) || index < 0 || !data.textures[index]) throw new Error(`Native background texture index is invalid: ${index}`);
        const entry = data.textures[index], region = entry.sourceRegion;
        if (region && (![region.width, region.height, region.x, region.y, entry.width, entry.height].every(Number.isInteger)
          || region.width <= 0 || region.height <= 0 || entry.width <= 0 || entry.height <= 0
          || region.x < 0 || region.y < 0 || region.x + entry.width > region.width || region.y + entry.height > region.height))
          throw new Error(`Native background atlas region is invalid: ${index}`);
        this.atlasRegions.set(index, region ? [region.width / entry.width, region.height / entry.height,
          -region.x / entry.width, -region.y / entry.height] : [1, 1, 0, 0]);
        const texture = gl.createTexture();
        if (!texture) throw new Error(`Native background texture allocation failed: ${index}`);
        createdTextures.push(texture);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
        const uploadError = gl.getError();
        if (uploadError !== gl.NO_ERROR) throw new Error(`Native background texture upload failed (${uploadError}): ${index}`);
        this.textures.set(index, texture);
      }
      const viewportLocation = gl.getUniformLocation(program, 'viewport');
      if (!viewportLocation) throw new Error('Native background viewport uniform is missing');
      const atlasRegionLocation = gl.getUniformLocation(program, 'atlasRegion');
      if (!atlasRegionLocation) throw new Error('Native background atlas region uniform is missing');

      this.program = program;
      this.buffer = buffer;
      this.vao = vao;
      this.viewportLocation = viewportLocation;
      this.atlasRegionLocation = atlasRegionLocation;
      this.vertexData = new Float32Array(this.maximumExpandedVertices(rootId) * ATTRIBUTE_STRIDE);
      gl.useProgram(program);
      gl.enable(gl.BLEND);
      gl.disable(gl.CULL_FACE);
      gl.disable(gl.DEPTH_TEST);
    } catch (error) {
      if (vertex) gl.deleteShader(vertex);
      if (fragment) gl.deleteShader(fragment);
      for (const texture of createdTextures) gl.deleteTexture(texture);
      if (buffer) gl.deleteBuffer(buffer);
      if (vao) gl.deleteVertexArray(vao);
      if (program) gl.deleteProgram(program);
      throw error;
    }
  }

  render(timeSeconds: number, rootMatrix: Matrix): void {
    if (this.disposed) throw new Error('Native background stage has been disposed');
    if (!Number.isFinite(timeSeconds) || timeSeconds < 0) throw new Error('Invalid native background clock');
    if (rootMatrix.length !== 6 || !rootMatrix.every(Number.isFinite)) throw new Error('Invalid native background root matrix');
    const gl = this.gl;
    if (gl.isContextLost()) return;
    this.vertexCount = 0;
    this.ranges.length = 0;
    let activeTexture = -1;
    let activeMode: BlendMode = 0;
    const maskStack: MaskFrame[] = [];
    let stencilTestMask = 0;
    let stencilWriteBit = 0;
    let batchStart = 0;
    const flush = () => {
      const count = this.vertexCount - batchStart;
      if (count > 0) this.ranges.push({ first: batchStart, count, texture: activeTexture, mode: activeMode, stencilTestMask, stencilWriteBit });
      batchStart = this.vertexCount;
    };
    const setBatch = (texture: number, mode: BlendMode) => {
      if (texture !== activeTexture || mode !== activeMode) {
        flush(); activeTexture = texture; activeMode = mode;
      }
    };
    const updateStencilMask = () => {
      stencilTestMask = 0;
      stencilWriteBit = 0;
      for (const frame of maskStack) {
        if (frame.phase === 'clip') stencilTestMask |= frame.bit;
        else stencilWriteBit = frame.bit;
      }
    };
    const appendVertex = (point: readonly number[], matrix: Matrix, color: readonly number[]) => {
      this.ensureVertexCapacity(this.vertexCount + 1);
      const offset = this.vertexCount++ * ATTRIBUTE_STRIDE, target = this.vertexData;
      target[offset] = point[0]; target[offset + 1] = point[1]; target[offset + 2] = point[2]; target[offset + 3] = point[3];
      target[offset + 4] = matrix[0]; target[offset + 5] = matrix[1]; target[offset + 6] = matrix[2]; target[offset + 7] = matrix[3];
      target[offset + 8] = matrix[4]; target[offset + 9] = matrix[5];
      target[offset + 10] = color[0] / 255; target[offset + 11] = color[1] / 255; target[offset + 12] = color[2] / 255;
      target[offset + 13] = color[3] / 255; target[offset + 14] = color[4] / 255; target[offset + 15] = color[5] / 255; target[offset + 16] = color[6] / 255;
    };
    const walk = (id: number, matrix: Matrix, pipeline: readonly PointTransform[] | null, color: readonly number[], mode: BlendMode, ancestors: number[]) => {
      if (ancestors.includes(id)) throw new Error(`Cyclic native background graph: ${id}`);
      if (ancestors.length > 64) throw new Error(`Native background graph is too deep: ${id}`);
      const text = this.data.texts[id];
      if (text) {
        if (text.text !== '') throw new Error(`Native background text is unsupported: ${id}`);
        return;
      }
      const commands = this.data.shapes[id];
      if (commands) {
        for (const command of commands) {
          const texture = this.textures.get(command.texture);
          if (!texture) throw new Error(`Native background texture is not loaded: ${command.texture}`);
          setBatch(command.texture, mode);
          const vertices = command.vertices;
          for (let i = 0; i + 2 < vertices.length; i++) {
            const a = i & 1 ? i + 1 : i, b = i & 1 ? i : i + 1, c = i + 2;
            if (!pipeline) {
              appendVertex(vertices[a], matrix, color);
              appendVertex(vertices[b], matrix, color);
              appendVertex(vertices[c], matrix, color);
              continue;
            }
            let triangles: GridVertex[][] = [[vertices[a], vertices[b], vertices[c]]];
            for (const transform of pipeline) {
              if ('affine' in transform) triangles = triangles.map(triangle => triangle.map(point => affinePoint(point, transform.affine)));
              else triangles = triangles.flatMap(triangle => splitAtGrid(triangle, transform.grid));
            }
            for (const triangle of triangles) for (const point of triangle) appendVertex(point, [1, 0, 0, 1, 0, 0], color);
          }
        }
        return;
      }
      const clip = this.data.clips[id];
      if (!clip) throw new Error(`Native background display object is unresolved: ${id}`);
      if (!clip.frames.length || !Number.isFinite(clip.fps) || clip.fps < 0) throw new Error(`Native background clip is invalid: ${id}`);
      const next = [...ancestors, id];
      const frame = clip.frames[Math.floor(timeSeconds * clip.fps) % clip.frames.length];
      for (const [childIndex, matrixIndex, colorIndex] of frame) {
        const child = clip.children[childIndex];
        const modifier = this.data.modifiers[child];
        if (modifier === 38 || modifier === 39 || modifier === 40) {
          flush();
          if (modifier === 38) {
            if (maskStack.length >= MAX_MASK_DEPTH) throw new Error(`Native background mask nesting exceeds ${MAX_MASK_DEPTH} stencil bits`);
            const bit = 1 << maskStack.length;
            this.ranges.push({ mask: 'begin', bit });
            maskStack.push({ bit, phase: 'capture' });
          } else if (modifier === 39) {
            const frame = maskStack.at(-1);
            if (!frame || frame.phase !== 'capture') throw new Error('Invalid native background mask capture/clip transition');
            this.ranges.push({ mask: 'clip', bit: frame.bit });
            frame.phase = 'clip';
          } else {
            const frame = maskStack.at(-1);
            if (!frame || frame.phase !== 'clip') throw new Error('Invalid native background mask clip/end transition');
            this.ranges.push({ mask: 'end', bit: frame.bit });
            maskStack.pop();
          }
          updateStencilMask();
          continue;
        }
        if (modifier !== undefined) throw new Error(`Native background modifier is unsupported: ${modifier}`);
        const raw = clip.blending[childIndex] ?? 0;
        if (raw & 64) continue;
        const local = LOCAL_MODES[raw & 63];
        if (local === undefined) throw new Error(`Native background blend byte is unsupported: ${raw}`);
        const childMatrix = this.data.matrices[matrixIndex], childColor = this.data.colors[colorIndex];
        if (!childMatrix || !childColor) throw new Error(`Native background placement is unresolved: ${id}/${childIndex}`);
        const combinedMode = (mode | local) as number;
        if ((combinedMode & 127) !== 0 || combinedMode > 768) throw new Error(`Native background blend mode is unsupported: ${combinedMode}`);
        const grid = this.data.clips[child]?.scalingGrid;
        if (grid && childMatrix) {
          if (![grid.left, grid.top, grid.right, grid.bottom].every(Number.isFinite)) throw new Error(`Native background scaling grid is invalid: ${child}`);
          const sx = Math.hypot(childMatrix[0], childMatrix[1]);
          const sy = Math.hypot(childMatrix[2], childMatrix[3]);
          const bounds = this.bounds(child);
          if (bounds && sx > 0 && sy > 0 && (Math.abs(sx - 1) > 0.001 || Math.abs(sy - 1) > 0.001)) {
            const placement: Matrix = [childMatrix[0] / sx, childMatrix[1] / sx, childMatrix[2] / sy, childMatrix[3] / sy, childMatrix[4], childMatrix[5]];
            const slice = {
              x: sliceAxis(bounds[0], grid.left, grid.right, bounds[2], sx),
              y: sliceAxis(bounds[1], grid.top, grid.bottom, bounds[3], sy),
            };
            const outer = pipeline ?? [{ affine: matrix } as const];
            walk(child, [1, 0, 0, 1, 0, 0], [{ grid: slice }, { affine: placement }, ...outer], multiplyColor(color, childColor), combinedMode as BlendMode, next);
          } else if (pipeline) {
            walk(child, [1, 0, 0, 1, 0, 0], [{ affine: childMatrix }, ...pipeline], multiplyColor(color, childColor), combinedMode as BlendMode, next);
          } else {
            walk(child, multiplyMatrix(matrix, childMatrix), null, multiplyColor(color, childColor), combinedMode as BlendMode, next);
          }
        } else if (pipeline) {
          walk(child, [1, 0, 0, 1, 0, 0], [{ affine: childMatrix }, ...pipeline], multiplyColor(color, childColor), combinedMode as BlendMode, next);
        } else {
          walk(child, multiplyMatrix(matrix, childMatrix), null, multiplyColor(color, childColor), combinedMode as BlendMode, next);
        }
      }
    };

    walk(this.rootId, rootMatrix, null, ROOT_COLOR, 0, []);
    flush();
    if (maskStack.length) throw new Error('Unclosed native background mask');

    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.useProgram(this.program);
    gl.bufferData(gl.ARRAY_BUFFER, this.vertexData.subarray(0, this.vertexCount * ATTRIBUTE_STRIDE), gl.STREAM_DRAW);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.uniform2f(this.viewportLocation, this.canvas.width, this.canvas.height);
    gl.disable(gl.STENCIL_TEST);
    gl.colorMask(true, true, true, true);
    gl.stencilMask(255);
    const clear = this.options.clearColor;
    gl.clearColor(clear?.[0] ?? 0, clear?.[1] ?? 0, clear?.[2] ?? 0, clear?.[3] ?? (this.options.transparent ? 0 : 1));
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.blendEquation(gl.FUNC_ADD);
    for (const operation of this.ranges) {
      if ('mask' in operation) {
        if (operation.mask === 'begin') {
          gl.disable(gl.STENCIL_TEST);
          gl.stencilMask(operation.bit);
          gl.clearStencil(0);
          gl.clear(gl.STENCIL_BUFFER_BIT);
        }
        continue;
      }
      if (operation.stencilWriteBit) {
        gl.enable(gl.STENCIL_TEST);
        gl.colorMask(false, false, false, false);
        gl.stencilMask(operation.stencilWriteBit);
        gl.stencilFunc(operation.stencilTestMask ? gl.EQUAL : gl.ALWAYS,
          operation.stencilTestMask | operation.stencilWriteBit, operation.stencilTestMask);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
      } else if (operation.stencilTestMask) {
        gl.enable(gl.STENCIL_TEST);
        gl.colorMask(true, true, true, true);
        gl.stencilMask(0);
        gl.stencilFunc(gl.EQUAL, operation.stencilTestMask, operation.stencilTestMask);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
      } else {
        gl.disable(gl.STENCIL_TEST);
        gl.colorMask(true, true, true, true);
        gl.stencilMask(0);
      }
      if (operation.mode === 128) gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
      else if (operation.mode === 256) gl.blendFunc(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA);
      else if (operation.mode === 384) gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_COLOR, gl.ONE, gl.ONE_MINUS_SRC_COLOR);
      else if (operation.mode === 640) gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      else if (operation.mode === 768) gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const texture = this.textures.get(operation.texture)!;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform4f(this.atlasRegionLocation, ...this.atlasRegions.get(operation.texture)!);
      gl.drawArrays(gl.TRIANGLES, operation.first, operation.count);
    }
    gl.disable(gl.STENCIL_TEST);
    gl.colorMask(true, true, true, true);
    gl.stencilMask(255);
    const error = gl.getError();
    if (error !== gl.NO_ERROR && error !== gl.CONTEXT_LOST_WEBGL) throw new Error(`Native background WebGL render failed: ${error}`);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const gl = this.gl;
    for (const texture of this.textures.values()) gl.deleteTexture(texture);
    this.textures.clear();
    this.atlasRegions.clear();
    gl.deleteBuffer(this.buffer);
    gl.deleteVertexArray(this.vao);
    gl.deleteProgram(this.program);
  }

  private ensureVertexCapacity(required: number): void {
    const capacity = this.vertexData.length / ATTRIBUTE_STRIDE;
    if (required <= capacity) return;
    let next = Math.max(1, capacity);
    while (next < required) next = Math.max(required, next * 2);
    const expanded = new Float32Array(next * ATTRIBUTE_STRIDE);
    expanded.set(this.vertexData);
    this.vertexData = expanded;
  }

  private bounds(id: number, ancestors: number[] = []): Bounds | null {
    if (ancestors.includes(id)) throw new Error(`Cyclic native background bounds graph: ${id}`);
    if (this.boundsCache.has(id)) return this.boundsCache.get(id)!;
    const points: [number, number][] = (this.data.shapes[id] ?? []).flatMap(command => command.vertices.map(vertex => [vertex[0], vertex[1]] as [number, number]));
    const clip = this.data.clips[id];
    const next = [...ancestors, id];
    for (const [childIndex, matrixIndex, colorIndex] of clip?.frames[0] ?? []) {
      const child = clip!.children[childIndex];
      const color = this.data.colors[colorIndex];
      const matrix = this.data.matrices[matrixIndex];
      if (!color || !matrix) throw new Error(`Native background bounds placement is unresolved: ${id}/${childIndex}`);
      if (color[3] === 0) continue;
      const bounds = this.bounds(child, next);
      if (!bounds) continue;
      for (const x of [bounds[0], bounds[2]]) for (const y of [bounds[1], bounds[3]]) {
        points.push([matrix[0] * x + matrix[2] * y + matrix[4], matrix[1] * x + matrix[3] * y + matrix[5]]);
      }
    }
    const result: Bounds | null = points.length ? [
      Math.min(...points.map(point => point[0])), Math.min(...points.map(point => point[1])),
      Math.max(...points.map(point => point[0])), Math.max(...points.map(point => point[1])),
    ] : null;
    this.boundsCache.set(id, result);
    return result;
  }

  private maximumExpandedVertices(root: number): number {
    const memo = new Map<number, number>();
    const measure = (id: number, ancestors: number[]): number => {
      if (ancestors.includes(id)) throw new Error(`Cyclic native background graph: ${id}`);
      const cached = memo.get(id);
      if (cached !== undefined) return cached;
      const commands = this.data.shapes[id];
      if (commands) {
        const count = commands.reduce((sum, command) => sum + Math.max(0, command.vertices.length - 2) * 3, 0);
        memo.set(id, count);
        return count;
      }
      const clip = this.data.clips[id];
      if (!clip) return 0;
      const next = [...ancestors, id];
      let maximum = 0;
      for (const frame of clip.frames) {
        let frameCount = 0;
        for (const [childIndex] of frame) {
          const child = clip.children[childIndex];
          if (child === undefined) continue;
          if ((clip.blending[childIndex] ?? 0) & 64) continue;
          if ([38, 39, 40].includes(this.data.modifiers[child])) continue;
          frameCount += measure(child, next);
        }
        maximum = Math.max(maximum, frameCount);
      }
      memo.set(id, maximum);
      return maximum;
    };
    const count = measure(root, []);
    if (!count) throw new Error('Native background graph contains no drawable geometry');
    return count;
  }
}
