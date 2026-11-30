import { AddEquation, Camera, Color, CustomBlending, Mesh, OneFactor, OneMinusSrcAlphaFactor, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, Vector4, WebGLRenderer, WebGLRenderTarget } from 'three';
import { IMPOSTOR_OUTLINE, IMPOSTOR_OUTLINE_OPAQUE } from '../generated/character-outline';

export const CHARACTER_COMPOSITOR_BUILD = {
  version: '70.647.1', elfSha256: 'ec549efe54b89a06c11a11e48f89bae109c954aa4871aad8611d5a850102ca74',
  menuRadius: 2, color: [0, 0, 0, 1],
} as const;
const VERTEX = `varying highp vec2 v_uv;
void main() { v_uv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const COMPOSITION = { maxSamples: 4 } as const;

export class CharacterCompositor {
  readonly material = new ShaderMaterial({
    name: 'APK impostor outline', vertexShader: VERTEX, fragmentShader: IMPOSTOR_OUTLINE,
    uniforms: {
      diffuseTex: { value: null }, u_colorMul: { value: new Vector4(1, 1, 1, 1) },
      u_colorAdd: { value: new Vector4(0, 0, 0, 0) }, u_outlineColor: { value: new Vector4(...CHARACTER_COMPOSITOR_BUILD.color) },
      u_outlineScale: { value: new Vector2() },
    },
    transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
    blending: CustomBlending, blendEquation: AddEquation, blendEquationAlpha: AddEquation,
    blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    blendSrcAlpha: OneFactor, blendDstAlpha: OneMinusSrcAlphaFactor,
  });
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera();
  private readonly geometry = new PlaneGeometry(2, 2);
  private target: WebGLRenderTarget | null = null;
  private opaque = false;
  private disposed = false;

  constructor() { const mesh = new Mesh(this.geometry, this.material); mesh.frustumCulled = false; this.scene.add(mesh); }

  setOpaque(opaque: boolean) {
    if (opaque === this.opaque) return;
    this.opaque = opaque;
    this.material.fragmentShader = opaque ? IMPOSTOR_OUTLINE_OPAQUE : IMPOSTOR_OUTLINE;
    this.material.needsUpdate = true;
  }

  render(renderer: WebGLRenderer, scene: Scene, camera: Camera, radius: number) {
    if (this.disposed) throw new Error('Character compositor is disposed');
    if (!Number.isFinite(radius) || radius < 0) throw new Error('Character outline radius is invalid');
    const output = renderer.getRenderTarget();
    if (output === this.target && this.target) throw new Error('Character compositor cannot sample its own output');
    const size = output ? new Vector2(output.width, output.height) : renderer.getDrawingBufferSize(new Vector2());
    if (size.x < 1 || size.y < 1 || size.x > renderer.capabilities.maxTextureSize || size.y > renderer.capabilities.maxTextureSize) throw new Error('Character compositor target exceeds GPU limits');
    const viewport = renderer.getViewport(new Vector4()), scissor = renderer.getScissor(new Vector4());
    const scissorTest = renderer.getScissorTest(), clear = renderer.getClearColor(new Color()), alpha = renderer.getClearAlpha(), autoClear = renderer.autoClear;
    try {
      this.target ??= new WebGLRenderTarget(size.x, size.y, { depthBuffer: true, stencilBuffer: false,
        samples: renderer.getContext().getContextAttributes()?.antialias ? Math.min(COMPOSITION.maxSamples, renderer.capabilities.maxSamples) : 0 });
      this.target.setSize(size.x, size.y);
      this.material.uniforms.diffuseTex.value = this.target.texture;
      this.material.uniforms.u_outlineScale.value.set(radius / size.x, radius / size.y);
      renderer.autoClear = false;
      renderer.setRenderTarget(this.target); renderer.setViewport(0, 0, size.x, size.y); renderer.setScissorTest(false);
      renderer.setClearColor(0, 0); renderer.clear(); renderer.render(scene, camera);
      renderer.setRenderTarget(output); renderer.setViewport(viewport); renderer.setScissor(scissor); renderer.setScissorTest(scissorTest);
      renderer.render(this.scene, this.camera);
    } finally {
      renderer.setRenderTarget(output); renderer.setViewport(viewport); renderer.setScissor(scissor); renderer.setScissorTest(scissorTest);
      renderer.setClearColor(clear, alpha); renderer.autoClear = autoClear;
    }
  }

  release() { this.target?.dispose(); this.target = null; this.material.uniforms.diffuseTex.value = null; }
  dispose() { this.release(); this.geometry.dispose(); this.material.dispose(); this.disposed = true; }
  get diagnostics() { return { allocated: !!this.target, width: this.target?.width ?? 0, height: this.target?.height ?? 0 }; }
}
