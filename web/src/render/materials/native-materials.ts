import { AddEquation, CustomBlending, DataTexture, DstAlphaFactor, LessEqualDepth, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, NoBlending, NoColorSpace, Object3D, OneFactor, OneMinusSrcAlphaFactor, OneMinusSrcColorFactor, RepeatWrapping, RGBAFormat, ShaderMaterial, SrcAlphaFactor, Texture, UnsignedByteType, Vector4 } from 'three';
import { SceneTextureLibrary, type SceneTextureManifest } from '../terrain/scene-textures';

export const NATIVE_MATERIAL_BUILD = {
  version: '70.647.1', fingerprint: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2',
  manifest: '/assets/materials/manifest.json', packageMagic: 'MTX1',
  lightmapScale: [0.5, -0.5], lightmapOffset: 0.5,
  nativeShadowDirection: [0.2, 0.2, 0.6], unoccludedShadowFloor: 0.75,
  colorDepthFunction: LessEqualDepth,
} as const;

interface TextureEntry { path: string; sha256: string; sourceSha256: string; sourceFormat?: 'sctx' | 'png'; pixelType: number; levels: { width: number; height: number; offset: number; bytes: number; sha256: string }[]; bytes: number }
interface SourceMaterial { shader: string; constants: string[]; blendMode: number; variables?: { floatVectors?: Record<string, number[]>; floats?: Record<string, number>; booleans?: Record<string, boolean> } }
export interface NativeMaterialRecipe { index: number; name: string; source: SourceMaterial; textures: Record<string, string>; menuTextures: Record<string, string> }
interface MaterialActor { model: string; modelSha256: string; materials: NativeMaterialRecipe[]; passthrough?: { index: number; name: string; reasons: string[] }[] }
interface MaterialManifest extends SceneTextureManifest { actors: Record<string, MaterialActor>; textures: Record<string, TextureEntry> }
export type NativeMaterialContext = 'menu' | 'source';

const VERTEX = `
#include <common>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
uniform vec4 nativeFaceUV;
uniform bool nativeFaceOutputFlipped;
uniform vec4 nativeClipPlane;
uniform bool nativeGroundClip;
uniform mat4 nativeInstanceMatrix;
uniform mat4 nativeInstanceInverse;
uniform bool nativeHasNormalOutline;
uniform bool nativeNormalOutline;
uniform float nativeOutlineWidth;
uniform float nativeOutlineMultiplier;
varying vec2 nativeUv;
varying vec2 nativeLightUv;
varying vec2 nativeFaceUv;
varying float nativeShadowFacing;
varying float nativeClipDistance;
varying vec3 nativeLocalPosition;
varying vec2 nativeScreenUV;
varying vec2 nativeOpacityScreenUV;
void main() {
  vec3 objectNormal = normal;
  #include <morphnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #ifdef USE_INSTANCING
    mat3 instanceNormal = mat3(instanceMatrix);
    objectNormal /= vec3(dot(instanceNormal[0], instanceNormal[0]), dot(instanceNormal[1], instanceNormal[1]), dot(instanceNormal[2], instanceNormal[2]));
    objectNormal = instanceNormal * objectNormal;
  #endif
  vec3 transformedNormal = normalMatrix * objectNormal;
  #ifdef FLIP_SIDED
    transformedNormal = -transformedNormal;
  #endif
  vec3 transformed = position;
  #include <morphtarget_vertex>
  #include <skinning_vertex>
  #ifdef USE_INSTANCING
    transformed = (instanceMatrix * vec4(transformed, 1.0)).xyz;
  #endif
  // uber.vert.shader clips the final world position, after skinning.
  // Reconstruct the source world basis [X,-Z,Y] used by presentation.ts.
  vec4 browserWorldPosition = modelMatrix * vec4(transformed, 1.0);
  vec3 browserWorldNormal = normalize(transformedNormal * mat3(viewMatrix));
  vec4 instanceLocal = nativeInstanceInverse * browserWorldPosition;
  nativeLocalPosition = vec3(instanceLocal.x, -instanceLocal.z, instanceLocal.y);
  if (nativeHasNormalOutline || nativeNormalOutline) {
    vec3 localNormal = normalize(transpose(mat3(nativeInstanceMatrix)) * browserWorldNormal);
    vec3 sourceNormal = vec3(localNormal.x, -localNormal.z, localNormal.y);
    vec3 expanded = nativeLocalPosition;
    // Original uber.vert: hasNormalOutline offsets source Y before the
    // optional inward normal extrusion of the separate outline material.
    if (nativeHasNormalOutline) expanded.y += nativeOutlineMultiplier * nativeOutlineWidth;
    if (nativeNormalOutline) expanded -= sourceNormal * nativeOutlineWidth * nativeOutlineMultiplier;
    browserWorldPosition = nativeInstanceMatrix * vec4(expanded.x, expanded.z, -expanded.y, instanceLocal.w);
  }
  vec4 sourceWorldPosition = vec4(browserWorldPosition.x, -browserWorldPosition.z, browserWorldPosition.y, browserWorldPosition.w);
  nativeClipDistance = nativeGroundClip ? sourceWorldPosition.z : dot(nativeClipPlane, sourceWorldPosition);
  nativeUv = uv;
  nativeLightUv = normalize(transformedNormal).xy * vec2(0.5, -0.5) + vec2(0.5);
  // Source menu basis [X,-Z,Y], captured in the camera factory 8D23BC.
  vec3 sourceWorldNormal = vec3(browserWorldNormal.x, -browserWorldNormal.z, browserWorldNormal.y);
  nativeShadowFacing = dot(sourceWorldNormal, vec3(0.2, 0.2, 0.6));
  nativeFaceUv = uv * nativeFaceUV.xy + nativeFaceUV.zw;
  // Source output-flipped branch for the browser's offscreen SC target.
  if (nativeFaceOutputFlipped) nativeFaceUv.y = 1.0 - nativeFaceUv.y;
  gl_Position = nativeHasNormalOutline || nativeNormalOutline ? projectionMatrix * viewMatrix * browserWorldPosition : projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
  // Source projection-based screen-space branch and output-flipped output.
  // The local-coordinate color-grading variant is not selected here.
  nativeScreenUV = vec2(gl_Position.x, gl_Position.y) / gl_Position.w * vec2(10.0, 10.0) + vec2(0.0, 1.0);
  // uber.vert.shader computes v_SSUV from the projected position, flips its
  // vertical axis, scales by ten and applies the offscreen-output flip.
  nativeOpacityScreenUV = vec2(gl_Position.x, -gl_Position.y) / gl_Position.w * 10.0;
  if (nativeFaceOutputFlipped) nativeOpacityScreenUV.y = 1.0 - nativeOpacityScreenUV.y;
}
`;
const FRAGMENT = `
uniform sampler2D nativeDiffuse;
uniform sampler2D nativeSpecular;
uniform sampler2D nativeEmission;
uniform sampler2D nativeLightDiffuse;
uniform sampler2D nativeLightSpecular;
uniform sampler2D nativeFace;
uniform sampler2D nativeColorizeTexture;
uniform sampler2D nativeOpacityTexture;
uniform vec4 nativeDiffuseColor;
uniform vec3 nativeSpecularColor;
uniform vec3 nativeAmbient;
uniform vec3 nativeEmissionColor;
uniform vec4 nativeColorize;
uniform float nativeOpacity;
uniform float nativeCutout;
uniform bool nativeHasDiffuse;
uniform bool nativeHasSpecular;
uniform bool nativeHasEmission;
uniform bool nativeHasLightDiffuse;
uniform bool nativeHasLightSpecular;
uniform bool nativeHasFace;
uniform bool nativeHasClipPlane;
uniform bool nativeHasColorizeTexture;
uniform bool nativeHasOpacityTexture;
uniform bool nativeOpacityScreenSpace;
uniform bool nativeOpacityAnimation;
uniform bool nativeHologram;
uniform bool nativeScreenColorize;
uniform bool nativeGlow;
uniform bool nativeGlowDirectional;
uniform bool nativeGlowSpherical;
uniform bool nativeSpecularAddDirectly;
uniform bool nativeNormalOutline;
uniform vec3 nativeOutlineColor;
uniform vec3 nativeGlowDirection;
uniform float nativeTime;
uniform float nativeGlowIntensity;
uniform float nativeGlowSpeed;
uniform float nativeGlowSphericalSpeed;
uniform float nativeGlowWorldScale;
uniform float nativeScreenTextureScale;
uniform float nativeScreenTextureSpeed;
varying vec2 nativeUv;
varying vec2 nativeLightUv;
varying vec2 nativeFaceUv;
varying float nativeShadowFacing;
varying float nativeClipDistance;
varying vec3 nativeLocalPosition;
varying vec2 nativeScreenUV;
varying vec2 nativeOpacityScreenUV;
vec4 nativeColorizeSample() {
  vec2 coord = nativeScreenColorize ? mod(nativeScreenUV * nativeScreenTextureScale + vec2(sin(nativeTime * 0.25), cos(nativeTime * 0.16599999368190765)) * nativeScreenTextureSpeed, vec2(1.0)) : nativeUv;
  return texture2D(nativeColorizeTexture, coord);
}
void main() {
  if (nativeHologram) {
    // Exact hologram.frag.shader path: stencil sample multiplied by colorize,
    // then emission is added to RGB. No diffuse lighting or face compositing.
    if (nativeClipDistance < 0.0) discard;
    vec4 hologram = nativeHasFace ? texture2D(nativeFace, nativeFaceUv) : vec4(0.0);
    hologram *= nativeColorize;
    hologram.rgb += nativeEmissionColor;
    gl_FragColor = hologram; return;
  }
  if (nativeHasClipPlane && nativeClipDistance < 0.0) discard;
  if (nativeNormalOutline) {
    vec4 outline = vec4(nativeOutlineColor, 1.0);
    if (nativeHasColorizeTexture && nativeScreenColorize) outline += nativeColorizeSample() * texture2D(nativeDiffuse, nativeUv);
    if (nativeGlow) outline += outline * (sin(nativeTime * 4.0 * nativeGlowSpeed) * 0.5 + 0.5) * nativeGlowIntensity;
    gl_FragColor = outline; return;
  }
  vec4 color = nativeHasDiffuse ? texture2D(nativeDiffuse, nativeUv) : nativeDiffuseColor;
  if (nativeHasLightDiffuse) color.rgb *= texture2D(nativeLightDiffuse, nativeLightUv).rgb;
  color *= nativeColorize;
  if (nativeHasColorizeTexture) color *= nativeColorizeSample();
  color.rgb += nativeAmbient;
  color.rgb += nativeEmissionColor;
  if (nativeHasEmission) color.rgb += texture2D(nativeEmission, nativeUv).rgb;
  if (nativeHasLightSpecular) {
    vec3 specular = nativeHasSpecular ? texture2D(nativeSpecular, nativeUv).rgb : nativeSpecularColor;
    color.rgb += texture2D(nativeLightSpecular, nativeLightUv).rgb * (nativeSpecularAddDirectly ? vec3(1.0) : specular);
  }
  color *= nativeOpacity;
  // uber.frag applies the texture opacity to all premultiplied channels
  // (_398 * _390), before glow, shadow and the final stencil composition.
  if (nativeHasOpacityTexture) {
    vec2 opacityUv = nativeUv;
    float textureOpacity;
    if (nativeOpacityScreenSpace) {
      opacityUv = mod(nativeOpacityScreenUV * 0.1500000059604644775390625, vec2(1.0));
      if (nativeOpacityAnimation) opacityUv -= vec2(nativeTime * 0.25);
      vec4 opacitySample = texture2D(nativeOpacityTexture, opacityUv);
      textureOpacity = clamp((opacitySample.x + opacitySample.y) * opacitySample.z, 0.0, 1.0);
    } else {
      textureOpacity = texture2D(nativeOpacityTexture, opacityUv).z;
    }
    color *= textureOpacity;
  }
  if (nativeGlow) {
    float glow = sin(nativeTime * 4.0 * nativeGlowSpeed) * 0.5 + 0.5;
    if (nativeGlowDirectional) glow *= sin(dot(nativeLocalPosition, normalize(nativeGlowDirection)) * nativeGlowWorldScale - nativeTime * 3.0 * nativeGlowSphericalSpeed) * 0.5 + 0.5;
    if (nativeGlowSpherical) glow *= smoothstep(-0.5, 1.5, sin(length(nativeLocalPosition) * nativeGlowWorldScale - nativeTime * 3.0 * nativeGlowSphericalSpeed) * 0.5 + 0.5);
    color.rgb += color.rgb * (glow * nativeGlowIntensity);
  }
  // Unoccluded source branch. Geometric shadowmap sampling remains separate.
  color.rgb *= mix(vec3(0.75), vec3(1.0), vec3(clamp(3.0 * nativeShadowFacing + 0.1, 0.0, 1.0)));
  if (nativeHasFace) {
    vec4 face = texture2D(nativeFace, nativeFaceUv);
    float inside = step(nativeFaceUv.x, 1.0) * step(nativeFaceUv.y, 1.0);
    color.rgb = color.rgb * (1.0 - face.a * inside) + face.rgb * inside;
  }
  if (color.a < nativeCutout) discard;
  // Source shader defaults gamma correction off. Linear SCTX bytes are
  // composed as sampled; do not add Three.js lighting/tone/color transforms.
  gl_FragColor = color;
}
`;

export function lightmapUV(normal: [number, number, number]) {
  const length = Math.hypot(...normal);
  if (!Number.isFinite(length) || !length) throw new Error('Invalid native lightmap normal');
  return [normal[0] / length * 0.5 + 0.5, -normal[1] / length * 0.5 + 0.5];
}

export class NativeActorMaterial extends ShaderMaterial {
  recipe!: NativeMaterialRecipe;
  context: NativeMaterialContext = 'menu';

  constructor(recipe?: NativeMaterialRecipe, maps?: Record<string, Texture>, context: NativeMaterialContext = 'menu') {
    super({ vertexShader: VERTEX, fragmentShader: FRAGMENT, toneMapped: false, premultipliedAlpha: true });
    if (!recipe || !maps) return;
    this.recipe = recipe; this.context = context; this.name = recipe.name;
    const flags = new Set(recipe.source.constants), variables = recipe.source.variables ?? {}, vectors = variables.floatVectors ?? {}, floats = variables.floats ?? {}, booleans = variables.booleans ?? {};
    const clipPlane = vectors.clipPlane;
    if (flags.has('COLOR_GRADING') && booleans.enableSSColorize && maps.colorizeTex) throw new Error(`Native local-coordinate color-grading projection is unresolved: ${recipe.name}`);
    if (flags.has('CLIP_PLANE') && (!clipPlane || clipPlane.length !== 4 || !clipPlane.every(Number.isFinite))) throw new Error(`Native clip plane is unresolved: ${recipe.name}`);
    const vector = (key: string, fallback: number[]) => {
      const value = vectors[key] ?? fallback;
      if (value.some(v => !Number.isFinite(v))) throw new Error(`Invalid native material vector: ${recipe.name}/${key}`);
      return value;
    };
    this.uniforms = {
      nativeDiffuse: { value: maps.diffuseTex ?? null }, nativeSpecular: { value: maps.specularTex ?? null }, nativeEmission: { value: maps.emissionTex ?? null }, nativeOpacityTexture: { value: maps.opacityTex ?? null },
      nativeLightDiffuse: { value: maps.lightmapDiffuse ?? null }, nativeLightSpecular: { value: maps.lightmapSpecular ?? null }, nativeFace: { value: maps.stencilTex ?? null },
      nativeDiffuseColor: { value: vector('diffuse', [1, 1, 1, 1]) },
      nativeSpecularColor: { value: flags.has('SPECULAR') ? vector('specular', [1, 1, 1]).slice(0, 3) : [1, 1, 1] },
      nativeAmbient: { value: flags.has('AMBIENT') ? vector('ambient', [0, 0, 0]).slice(0, 3) : [0, 0, 0] },
      nativeEmissionColor: { value: flags.has('EMISSION') ? vector('emission', [0, 0, 0]).slice(0, 3) : [0, 0, 0] },
      nativeColorize: { value: flags.has('COLORIZE') ? vector('colorize', [1, 1, 1, 1]) : [1, 1, 1, 1] },
      nativeOpacity: { value: flags.has('OPACITY') ? floats.opacity ?? 1 : 1 }, nativeCutout: { value: floats.cutout ?? 0 },
      nativeHasDiffuse: { value: !!maps.diffuseTex }, nativeHasSpecular: { value: flags.has('SPECULAR') && !!maps.specularTex },
      nativeHasOpacityTexture: { value: !!maps.opacityTex }, nativeOpacityScreenSpace: { value: booleans.enableOpacityScreenSpace ?? false }, nativeOpacityAnimation: { value: booleans.enableOpacityAnimation ?? false }, nativeHologram: { value: recipe.source.shader === 'hologram' },
      nativeHasEmission: { value: flags.has('EMISSION') && !!maps.emissionTex },
      nativeHasLightDiffuse: { value: flags.has('LIGHTMAP') && !!maps.lightmapDiffuse },
      nativeHasLightSpecular: { value: !!maps.lightmapSpecular },
      nativeHasFace: { value: flags.has('STENCIL') && !!maps.stencilTex },
      nativeFaceUV: { value: new Vector4(...vector('stencilScaleOffset', [0, 0, 0, 0]) as [number, number, number, number]) },
      nativeFaceOutputFlipped: { value: !maps.stencilTex },
      nativeHasClipPlane: { value: flags.has('CLIP_PLANE') },
      nativeClipPlane: { value: new Vector4(...(clipPlane ?? [0, 0, 0, 0]) as [number, number, number, number]) },
      nativeGroundClip: { value: variables.booleans?.enableGroundClip ?? false },
      nativeInstanceMatrix: { value: new Matrix4() }, nativeInstanceInverse: { value: new Matrix4() },
      nativeHasNormalOutline: { value: booleans.hasNormalOutline ?? false }, nativeNormalOutline: { value: booleans.enableNormalOutline ?? false },
      nativeOutlineWidth: { value: floats.outlineWidth ?? 0 }, nativeOutlineMultiplier: { value: flags.has('COLOR_GRADING') ? 1 : floats.outlineIngameMul ?? 1 },
      nativeOutlineColor: { value: vector('outlineColor', [0, 0, 0]).slice(0, 3) },
      nativeHasColorizeTexture: { value: !!maps.colorizeTex }, nativeColorizeTexture: { value: maps.colorizeTex ?? null },
      nativeScreenColorize: { value: booleans.enableSSColorize ?? false }, nativeScreenTextureScale: { value: floats.screenSpaceTextureScale ?? 1 }, nativeScreenTextureSpeed: { value: floats.screenSpaceTextureSpeed ?? 0 },
      nativeGlow: { value: booleans.enableGlow ?? false }, nativeGlowDirectional: { value: booleans.enableGlowDirectional ?? false }, nativeGlowSpherical: { value: booleans.enableGlowSpherical ?? false },
      nativeGlowDirection: { value: vector('glowDir', [0, 1, 0]).slice(0, 3) }, nativeTime: { value: 0 },
      nativeGlowIntensity: { value: floats.glowIntensity ?? 1 }, nativeGlowSpeed: { value: floats.glowSpeed ?? 1 }, nativeGlowSphericalSpeed: { value: floats.glowSphericalSpeed ?? 1 }, nativeGlowWorldScale: { value: floats.glowWorldScale ?? 1 },
      nativeSpecularAddDirectly: { value: booleans.enableSpecularAddDirectly ?? false },
    };
    this.userData.SC_shader = structuredClone(recipe.source);
    this.userData.nativeActorMaterial = true;
    this.transparent = recipe.source.blendMode !== 4;
    if (![0, 1, 2, 3, 4, 5, 6].includes(recipe.source.blendMode)) throw new Error(`Native actor blend mode is unresolved: ${recipe.source.blendMode}`);
    this.blending = this.transparent ? CustomBlending : NoBlending;
    this.blendEquation = this.blendEquationAlpha = AddEquation;
    this.blendSrc = this.blendSrcAlpha = recipe.source.blendMode === 2 ? DstAlphaFactor : recipe.source.blendMode === 5 || recipe.source.blendMode === 6 ? SrcAlphaFactor : OneFactor;
    this.blendDst = this.blendDstAlpha = recipe.source.blendMode === 3 ? OneMinusSrcColorFactor : recipe.source.blendMode === 1 || recipe.source.blendMode === 6 ? OneFactor : OneMinusSrcAlphaFactor;
    this.depthTest = true; this.depthFunc = NATIVE_MATERIAL_BUILD.colorDepthFunction;
    this.depthWrite = recipe.source.blendMode === 4;
    this.forceSinglePass = true;
  }

  override copy(source: this): this {
    super.copy(source); this.recipe = source.recipe; this.context = source.context;
    for (const [key, uniform] of Object.entries(source.uniforms)) if (uniform.value instanceof Texture) this.uniforms[key].value = uniform.value;
    return this;
  }

  setFace(texture: Texture | null, uv?: Vector4) {
    this.uniforms.nativeFace.value = texture; this.uniforms.nativeHasFace.value = !!texture;
    this.uniforms.nativeFaceOutputFlipped.value = true;
    if (uv) this.uniforms.nativeFaceUV.value.copy(uv);
    this.userData.nativeFaceStencil = !!texture;
  }
}

async function digest(bytes: ArrayBuffer) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(v => v.toString(16).padStart(2, '0')).join(''); }

function sameJson(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length
      && left.every((value, index) => sameJson(value, right[index]));
  }
  const a = left as Record<string, unknown>, b = right as Record<string, unknown>;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length
    && keys.every(key => Object.hasOwn(b, key) && sameJson(a[key], b[key]));
}

export class NativeMaterialLibrary {
  readonly sceneTextures = new SceneTextureLibrary();
  private manifest: MaterialManifest | null = null;
  private readonly textures = new Map<string, Promise<DataTexture>>();
  private readonly ready = new Map<string, Record<string, Texture>>();
  private readonly pending = new Map<string, Promise<void>>();
  private readonly owners = new Map<NativeMaterialRecipe, string>();

  async load(build: { version: string; sha: string }, manifestPath: string = NATIVE_MATERIAL_BUILD.manifest, expectedSha256?: string, extend = false) {
    const response = await fetch(manifestPath);
    if (!response.ok) throw new Error(`Native material manifest: HTTP ${response.status}`);
    const bytes = await response.arrayBuffer();
    if (expectedSha256 && await digest(bytes) !== expectedSha256) throw new Error('Native material manifest identity changed');
    const manifest: MaterialManifest = JSON.parse(new TextDecoder().decode(bytes));
    if (manifest.build.version !== build.version || manifest.build.sha !== build.sha || build.version !== NATIVE_MATERIAL_BUILD.version || build.sha !== NATIVE_MATERIAL_BUILD.fingerprint) throw new Error('Native materials belong to a different APK build');
    if (extend && this.manifest) {
      for (const key of ['actors', 'textures', 'graphs', 'animatedTextures'] as const) {
        const prior = this.manifest[key] ?? {}, next = manifest[key] ?? {};
        for (const [id, value] of Object.entries(prior)) {
          if (!sameJson(next[id as keyof typeof next], value)) throw new Error(`Environment extension changed existing ${key}: ${id}`);
        }
      }
      manifest.actors = { ...manifest.actors, ...this.manifest.actors };
    }
    this.manifest = manifest;
    this.sceneTextures.load(manifest);
    if (!extend) this.owners.clear();
    for (const [id, actor] of Object.entries(manifest.actors)) for (const recipe of actor.materials) this.owners.set(recipe, id);
  }

  require(id: string) { if (!this.manifest?.actors[id]) throw new Error(`Native actor materials are unresolved: ${id}`); }

  modelIdentity(id: string) { return this.manifest?.actors[id]; }
  sourceTexture(id: string) { return this.manifest?.textures[id]; }

  private async texture(id: string): Promise<Texture> {
    if (this.sceneTextures.has(id)) return this.sceneTextures.ensure(id);
    let task = this.textures.get(id);
    if (!task) {
      task = (async () => {
        const entry = this.manifest?.textures[id];
        if (!entry) throw new Error(`Native texture is unresolved: ${id}`);
        const response = await fetch(entry.path);
        if (!response.ok) throw new Error(`Native texture ${id}: HTTP ${response.status}`);
        const bytes = await response.arrayBuffer();
        if (await digest(bytes) !== entry.sha256) throw new Error(`Native texture identity changed: ${id}`);
        const headerSize = new DataView(bytes).getUint32(4, true);
        if (new TextDecoder().decode(bytes.slice(0, 4)) !== NATIVE_MATERIAL_BUILD.packageMagic || headerSize < 1 || 8 + headerSize >= bytes.byteLength) throw new Error(`Invalid native texture package: ${id}`);
        const header = JSON.parse(new TextDecoder().decode(bytes.slice(8, 8 + headerSize)));
        const sourceFormat = entry.sourceFormat ?? 'sctx';
        if (!['sctx', 'png'].includes(sourceFormat) || header.sourceSha256 !== entry.sourceSha256 || (header.sourceFormat ?? 'sctx') !== sourceFormat || header.bytes !== entry.bytes || !sameJson(header.levels, entry.levels)) throw new Error(`Native texture schema changed: ${id}`);
        const stream = new Blob([bytes.slice(8 + headerSize)]).stream().pipeThrough(new DecompressionStream('deflate'));
        const pixels = new Uint8Array(await new Response(stream).arrayBuffer());
        if (pixels.byteLength !== entry.bytes) throw new Error(`Partial native texture: ${id}`);
        const levels = entry.levels.map((level, i) => {
          if (level.bytes !== level.width * level.height * 4 || level.offset < 0 || level.offset + level.bytes > pixels.length || i && (level.width !== Math.max(1, entry.levels[i - 1].width >> 1) || level.height !== Math.max(1, entry.levels[i - 1].height >> 1))) throw new Error(`Invalid native mip chain: ${id}`);
          return { data: pixels.subarray(level.offset, level.offset + level.bytes), width: level.width, height: level.height };
        });
        if (!levels.length) throw new Error(`Empty native texture: ${id}`);
        const texture = new DataTexture(levels[0].data, levels[0].width, levels[0].height, RGBAFormat, UnsignedByteType);
        texture.name = id; texture.mipmaps = sourceFormat === 'png' ? [] : levels; texture.generateMipmaps = sourceFormat === 'png';
        texture.colorSpace = NoColorSpace; texture.flipY = false; texture.wrapS = texture.wrapT = RepeatWrapping;
        texture.minFilter = levels.length > 1 || sourceFormat === 'png' ? LinearMipmapLinearFilter : LinearFilter; texture.magFilter = LinearFilter;
        texture.needsUpdate = true; return texture;
      })().catch(error => { this.textures.delete(id); throw error; });
      this.textures.set(id, task);
    }
    return task;
  }

  async ensure(id: string) {
    const actor = this.manifest?.actors[id];
    if (!actor || this.ready.has(id)) return;
    let task = this.pending.get(id);
    if (!task) {
      task = (async () => {
        const ids = [...new Set(actor.materials.flatMap(m => [...Object.values(m.textures), ...Object.values(m.menuTextures)]))];
        const results = await Promise.allSettled(ids.map(async name => [name, await this.texture(name)] as const));
        const failure = results.find(result => result.status === 'rejected');
        if (failure?.status === 'rejected') throw failure.reason;
        this.ready.set(id, Object.fromEntries(results.map(result => (result as PromiseFulfilledResult<readonly [string, Texture]>).value)));
      })().finally(() => this.pending.delete(id));
      this.pending.set(id, task);
    }
    await task;
  }

  apply(id: string, object: Object3D, modelSha256?: string, context: NativeMaterialContext = 'menu') {
    const actor = this.manifest?.actors[id];
    if (!actor) return false;
    if (actor.modelSha256 !== modelSha256) throw new Error(`Native material model identity changed: ${id}`);
    const textures = this.ready.get(id);
    if (!textures) throw new Error(`Native materials are not prepared: ${id}`);
    const materials = new Map<string, NativeActorMaterial>();
    object.traverse(node => {
      if (!(node instanceof Mesh)) return;
      const replace = (source: import('three').Material) => {
        const recipe = actor.materials.find(m => m.name === source.name);
        if (!recipe && actor.passthrough?.some(m => m.name === source.name)) return source;
        if (!recipe || !node.geometry.hasAttribute('normal') || !node.geometry.hasAttribute('uv')) throw new Error(`Native material geometry is unresolved: ${id}/${source.name}`);
        let material = materials.get(recipe.name);
        if (!material) {
          material = new NativeActorMaterial(recipe, Object.fromEntries(Object.entries(context === 'menu' ? recipe.menuTextures : recipe.textures).map(([slot, name]) => [slot, textures[name]])), context);
          material.side = source.side; materials.set(recipe.name, material);
        }
        return material;
      };
      node.material = Array.isArray(node.material) ? node.material.map(replace) : replace(node.material);
    });
    return true;
  }

  setContext(material: NativeActorMaterial, context: NativeMaterialContext) {
    material.context = context;
    material.uniforms.nativeOutlineMultiplier.value = material.recipe.source.constants.includes('COLOR_GRADING') ? 1 : material.recipe.source.variables?.floats?.outlineIngameMul ?? 1;
    const owner = this.owners.get(material.recipe), textures = owner && this.ready.get(owner);
    if (!textures) throw new Error('Native material recipe identity is unresolved');
    for (const slot of ['lightmapDiffuse', 'lightmapSpecular']) {
      const id = (context === 'menu' ? material.recipe.menuTextures : material.recipe.textures)[slot];
      if (id) material.uniforms[slot === 'lightmapDiffuse' ? 'nativeLightDiffuse' : 'nativeLightSpecular'].value = textures[id];
    }
  }

  get diagnostics() { return { actors: this.ready.size, textures: this.textures.size }; }
  activateModels(ids: string[]) { this.sceneTextures.activate([...new Set(ids.flatMap(id => this.manifest?.actors[id]?.materials.flatMap(recipe => Object.values(recipe.textures)) ?? []))]); }
  dispose() { this.sceneTextures.dispose(); for (const texture of this.textures.values()) void texture.then(t => t.dispose(), () => {}); this.textures.clear(); this.ready.clear(); this.owners.clear(); }
}
