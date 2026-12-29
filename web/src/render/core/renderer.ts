import { ActorRotationInput } from '../../ui/collection/actor-rotation-input';
import { AmbientLight, BoxGeometry, CanvasTexture, Color, DirectionalLight, DoubleSide, Group, HemisphereLight, InstancedMesh, Mesh, MeshBasicMaterial, MeshToonMaterial, OrthographicCamera, PerspectiveCamera, PCFShadowMap, Plane, PlaneGeometry, Raycaster, RingGeometry, Scene, SphereGeometry, SRGBColorSpace, Vector2, Vector3, WebGLRenderer } from 'three';
import { BRAWLER_COLORS } from '../../game/core/config';
import { activeSuperTimerFrame } from '../../game/combat/active-super-timer';
import { BALL_POLICY } from '../../game/modes/brawl-ball';
import { clamp, distance } from '../../game/core/math';
import { sourceFlag } from '../../game/combat/combat-source';
import type { Match } from '../../game/core/match';
import type { BrawlerData, Fighter, TrainingTarget, Vec } from '../../game/core/types';
import { type ActorModel, ModelLibrary } from '../actors/models';
import type { ResultActorSlot } from '../../ui/combat/native-results';
import { ProjectileGraphics } from '../combat/projectiles';
import { EffectGraphics } from '../effects/effects';
import { PRESENTATION_BUILD, presentationCamera, profileStartPhase } from '../actors/presentation';
import { heroActorSlot, lobbyActorSlot } from '../../ui/collection/actor-layout';
import type { NativeAssets } from '../../ui/shell/native-assets';
import { viewport } from '../../ui/shell/native-assets';
import { CharacterCompositor, CHARACTER_COMPOSITOR_BUILD } from '../actors/character-compositor';
import { bindWorldDepthRange } from '../terrain/world-pass';
import { PickupGraphics } from '../combat/pickups';
import { DamageTrail, FighterLabelView, healthFrame, LABEL_BUILD, SummonLabelView } from '../../ui/combat/native-fighter-labels';
import type { NativeState } from '../../ui/core/native';
import { CombatCamera } from '../combat/combat-camera';
import { FighterFloorGraphics } from '../combat/fighter-floor';
import { CombatBody } from '../combat/combat-body';
import { CombatShadowGraphics } from '../combat/combat-shadows';
import { CombatIntroActors } from '../actors/combat-intro-actors';
import { buildGridTerrainBatches, disposeGridTerrainBatches } from '../terrain/grid-terrain';
import { batchStaticScenery } from '../terrain/static-scenery';
import type { PennyCannonLibrary } from '../combat/penny-cannon';
import type { SkinActorLibrary } from '../actors/skin-actors';
import type { TrainingTargetActorLibrary } from '../actors/training-target-actors';
import { aimPrediction } from '../combat/aim-prediction';
import { aimConeGeometry } from '../combat/aim-geometry';
import { aimConeRenderBounds, createAimConeMaterial } from '../combat/aim-material';

const VIEW = { pixelRatio: 2, maxParticles: 160 } as const;
const AIM_LAYOUT = { lineWidth: 0.12 } as const;
const GEOMETRY = { bullet: new SphereGeometry(0.12, 8, 6), cube: new BoxGeometry(0.4, 0.4, 0.4) };

const TARGET_HEALTH_CHILDREN = new Set(['hp_bar_bg', 'bar1', 'bar2', 'hpNumber']);
function nativeClipChildren(native: NonNullable<NativeAssets['fighterLabels']>['native'], id: number) {
  const clip = native.data.clips[id];
  if (!clip?.frames[0]) throw new Error(`Training target label clip is unresolved: ${id}`);
  return clip.frames[0].map(([index, matrix]) => ({ name: clip.names[index] || `@${index}`, id: clip.children[index], matrix: native.data.matrices[matrix] }));
}

class TrainingTargetLabelView {
  readonly element = document.createElement('div');
  private readonly trail = new DamageTrail();
  private key = '';
  private visible = false;
  private disposed = false;
  constructor(private readonly library: NonNullable<NativeAssets['fighterLabels']>, readonly id: number) {
    this.element.className = 'fighter-label native-summon-label native-training-target-label';
    this.element.dataset.trainingTargetId = String(id);
    this.element.hidden = true;
  }
  update(target: TrainingTarget, role: 'ally' | 'enemy', visible: boolean, dt: number, x: number, y: number, scale: number) {
    if (this.disposed) throw new Error('Training target label is disposed');
    try {
      if (target.id !== this.id || ![target.hp, target.maxHp, dt, x, y, scale].every(Number.isFinite)
        || target.maxHp <= 0 || target.hp < 0 || target.hp > target.maxHp || dt < 0 || scale <= 0) {
        throw new Error('Invalid Training target health snapshot');
      }
      if (!visible || target.hp === 0) { this.element.hidden = true; this.visible = false; this.trail.reset(); return; }
      if (!this.visible) this.trail.reset();
      const hp = Math.ceil(target.hp), maximum = Math.ceil(target.maxHp);
      const foreground = healthFrame(hp, maximum), trailing = this.trail.update(foreground, dt);
      const native = this.library.native;
      const badge = this.library.data.badges[target.character.HealthBar];
      if (!badge || !['ally', 'enemy'].includes(role)
        || !Number.isFinite(Number(target.character.HealthBarOffsetY))
        || !Number.isFinite(Number(target.character.HealthBarScale))) throw new Error('Training target health source is unresolved');
      const root = badge.roles[role].top, rootId = native.data.exports[root];
      if (!Number.isInteger(rootId)) throw new Error(`Training target label export is unresolved: ${root}`);
      const rootChildren = nativeClipChildren(native, rootId);
      const health = rootChildren.find(entry => entry.name === 'health_bar');
      if (!health) throw new Error('Training target health bar clip is missing');
      const healthChildren = nativeClipChildren(native, health.id);
      for (const name of ['bar1', 'bar2']) {
        const entry = healthChildren.find(child => child.name === name);
        if (!entry || native.data.clips[entry.id]?.frames.length !== LABEL_BUILD.healthFrames) throw new Error(`Training target health timeline changed: ${name}`);
      }
      const key = JSON.stringify([root, target.character.Name, hp, foreground, trailing]);
      if (key !== this.key) {
        const state: NativeState = { hidden: new Set(), frames: new Map(), text: new Map(), transforms: new Map(), fixedTextSize: new Set([`${root}/health_bar/hpNumber`]) };
        for (const child of rootChildren) if (child.name !== 'health_bar') state.hidden!.add(`${root}/${child.name}`);
        for (const child of healthChildren) if (!TARGET_HEALTH_CHILDREN.has(child.name)) state.hidden!.add(`${root}/health_bar/${child.name}`);
        state.frames!.set(`${root}/health_bar/bar1`, foreground);
        state.frames!.set(`${root}/health_bar/bar2`, trailing);
        state.text!.set(`${root}/health_bar/hpNumber`, String(hp));
        const healthScale = Number(target.character.HealthBarScale);
        if (healthScale >= 1) {
          const matrix = [...health.matrix] as [number, number, number, number, number, number];
          for (let index = 0; index < 4; index++) matrix[index] *= healthScale / 100;
          state.transforms!.set(`${root}/health_bar`, matrix);
        }
        this.element.innerHTML = native.render(1, 1, [{ name: root, x: 0, y: Number(target.character.HealthBarOffsetY) }], state);
        this.key = key;
      }
      this.element.hidden = false;
      Object.assign(this.element.dataset, { role, sourceExport: root, hpFrame: String(foreground), damageFrame: String(trailing), sourceOffsetY: target.character.HealthBarOffsetY, sourceScale: target.character.HealthBarScale });
      this.element.style.transform = `translate(${x}px,${y}px) scale(${scale})`;
      this.element.setAttribute('aria-label', `${target.character.Name}: ${hp}/${maximum}`);
      this.visible = true;
    } catch (error) {
      this.hide(error instanceof Error ? error.message : String(error));
    }
  }
  private hide(reason?: string) {
    this.element.hidden = true;
    if (reason) this.element.dataset.failure = reason; else delete this.element.dataset.failure;
    this.element.removeAttribute('aria-label'); this.visible = false; this.trail.reset();
  }
  dispose() { if (this.disposed) return; this.hide(); this.element.remove(); this.element.replaceChildren(); this.disposed = true; }
}

function lighting(scene: Scene) {
  scene.add(new HemisphereLight(0xe8f4ff, 0x8a7699, 2.3), new AmbientLight(0xffffff, 0.7));
  const key = new DirectionalLight(0xfff3df, 3);
  key.position.set(-8, 22, 12);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = key.shadow.camera.bottom = -24;
  key.shadow.camera.right = key.shadow.camera.top = 24;
  key.shadow.normalBias = 0.04;
  key.shadow.bias = -0.0002;
  scene.add(key, key.target);
  return key;
}

function groundTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#b76a43';
  ctx.fillRect(0, 0, 256, 256);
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

export class GameRenderer {
  private cannon: PennyCannonLibrary | null = null;
  registerCannon(library: PennyCannonLibrary) {
    if (this.cannon && this.cannon !== library) throw new Error('Cannon actor library changed during renderer lifetime');
    this.cannon = library;
  }
  private summonSource(kind: string) {
    if (kind !== 'cannon') return this.library.combatPetSource(kind);
    if (!this.cannon) throw new Error('Cannon actor library is not prepared');
    return this.cannon.source;
  }
  readonly renderer: WebGLRenderer;
  readonly lobby = new Scene();
  readonly arena = new Scene();
  readonly lobbyCamera = new PerspectiveCamera();
  readonly camera = new PerspectiveCamera();
  readonly combatCamera: CombatCamera;
  readonly world = new Group();
  readonly actors = new Map<number, ActorModel>();
  readonly fighterBodies = new Map<number, CombatBody>();
  readonly portraits = new Map<string, string>();
  readonly characterCompositor = new CharacterCompositor();
  private readonly actorRotation: ActorRotationInput;
  private lobbyActor: ActorModel | null = null;
  private resultActors: ActorModel[] = [];
  private resultLayout: { id: string; height: number; context: string; skin?: string }[] = [];
  private resultSlots: ResultActorSlot[] = [];
  private resultCameras: PerspectiveCamera[] = [];
  private selectedPresentation: { id: string; kind: 'lobby' | 'hero'; skin?: string } | null = null;
  private readonly skinActors = new Map<string, SkinActorLibrary>();
  hasSkinActor(skin: SkinActorLibrary) { return this.skinActors.get(skin.brawlerId) === skin; }
  usesSkinActor(skin: SkinActorLibrary) {
    return this.selectedPresentation?.skin === skin.id && !!this.lobbyActor
      || this.resultLayout.some(slot => slot.skin === skin.id)
      || this.match?.player.brawler.id === skin.brawlerId && this.hasSkinActor(skin);
  }
  forgetSkinActor(skin: SkinActorLibrary) {
    if (this.hasSkinActor(skin)) { this.skinActors.delete(skin.brawlerId); this.nativeAssets.setEquippedSkinTitle(skin.brawlerId, undefined); }
  }
  setSkinActor(brawlerId: string, skin: SkinActorLibrary | null) {
    if (skin && skin.brawlerId !== brawlerId) throw new Error('Equipped skin belongs to a different brawler');
    this.nativeAssets.setEquippedSkinTitle(brawlerId, skin?.heroTitleTid);
    if (skin) this.skinActors.set(brawlerId, skin); else this.skinActors.delete(brawlerId);
  }
  private renderActorFaces() {
    this.library.renderFaces(this.renderer);
    for (const skin of this.skinActors.values()) skin.renderFaces(this.renderer);
  }
  private readonly tileBatches: InstancedMesh[] = [];
  private readonly tileTemplates = new Map<string, Group>();
  private readonly dynamic = new Map<number, Mesh | Group>();
  private readonly petActors = new Map<number, ActorModel>();
  private readonly petBodies = new Map<number, { body: CombatBody; attackSequence: number; kind: string; failure: string | null }>();
  private readonly labels = new Map<number, FighterLabelView>();
  private readonly petLabels = new Map<number, SummonLabelView>();
  private readonly trainingTargetActors = new Map<number, ActorModel>();
  private readonly trainingTargetBodies = new Map<number, CombatBody>();
  private readonly trainingTargetLabels = new Map<number, TrainingTargetLabelView>();
  private trainingTargetLibrary: TrainingTargetActorLibrary | null = null;
  private readonly raycaster = new Raycaster();
  private readonly ground = new Plane(new Vector3(0, 1, 0), 0);
  private readonly key: DirectionalLight;
  private readonly aimGroup = new Group();
  private readonly particleGroup = new Group();
  private particles: { mesh: Mesh; velocity: Vector3; life: number }[] = [];
  private poison: Mesh[] = [];
  private lastEvent = 0;
  private width = 1;
  private height = 1;
  private resolutionScale = 1;
  private revision = -1;
  private match: Match | null = null;
  private readonly ownedResources: { dispose(): void }[] = [];
  private readonly resizeObserver: ResizeObserver;
  readonly projectileGraphics: ProjectileGraphics;
  readonly effectGraphics = new EffectGraphics();
  readonly pickupGraphics = new PickupGraphics();
  readonly fighterFloorGraphics = new FighterFloorGraphics();
  readonly combatShadowGraphics = new CombatShadowGraphics();
  readonly introActors:CombatIntroActors;

  constructor(readonly canvas: HTMLCanvasElement, readonly labelLayer: HTMLElement, readonly library: ModelLibrary, readonly nativeAssets: NativeAssets) {
    this.actorRotation = new ActorRotationInput(context => {
      if (this.match) return null;
      if (context === 'profile') return this.resultActors.find((_, index) => this.resultSlots[index]?.context === 'profile') ?? null;
      return this.selectedPresentation?.kind === (context === 'hero' ? 'hero' : 'lobby') ? this.lobbyActor : null;
    });
    this.projectileGraphics = new ProjectileGraphics(library);
    this.combatCamera = new CombatCamera(this.camera, nativeAssets.game.build);
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.introActors=new CombatIntroActors(this.renderer,library,lighting, slot => {
      const skin = slot.key === String(this.match?.player.id) ? this.skinActors.get(slot.id) : undefined;
      return skin ? skin.presentation('profile') : library.presentation(slot.id, 'profile');
    }, () => this.renderActorFaces());
    this.renderer.setPixelRatio(this.basePixelRatio());
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    lighting(this.lobby);
    this.key = lighting(this.arena);
    this.arena.add(this.world, this.aimGroup, this.particleGroup, this.effectGraphics.root);
    this.lobbyCamera.position.set(...PRESENTATION_BUILD.eye);
    this.lobbyCamera.lookAt(...PRESENTATION_BUILD.target);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();
  }

  registerTrainingTargets(library: TrainingTargetActorLibrary) {
    if (this.match) throw new Error('Training target actors must be registered before entering a match');
    if (this.trainingTargetLibrary && this.trainingTargetLibrary !== library) throw new Error('Training target actor library changed during renderer lifetime');
    this.trainingTargetLibrary = library;
  }

  private basePixelRatio() {
    return Math.min(window.devicePixelRatio || 1, window.matchMedia('(pointer: coarse)').matches ? 1.5 : VIEW.pixelRatio);
  }

  /** Resize only the GPU drawing buffer, not the CSS viewport or input coordinates. */
  setResolutionScale(scale: number) {
    if (!Number.isFinite(scale)) return;
    this.resolutionScale = Math.max(0.7, Math.min(1, scale));
    const ratio = this.basePixelRatio() * this.resolutionScale;
    if (Math.abs(this.renderer.getPixelRatio() - ratio) < 0.001) return;
    this.renderer.setPixelRatio(ratio);
    this.framebufferRevision++;
  }

  get renderPixelRatio() { return this.renderer.getPixelRatio(); }

  private resize() {
    this.framebufferRevision++;
    this.setResolutionScale(this.resolutionScale);
    this.width = this.canvas.clientWidth;
    this.height = this.canvas.clientHeight;
    this.renderer.setSize(this.width, this.height, false);
    this.combatCamera.resize(this.width, this.height);
    if (this.match && this.width > 0 && this.height > 0) this.updateCombatCamera(this.match, 0);
  }

  private framebufferRevision = 0;
  get drawingBufferRevision() { return this.framebufferRevision; }

  select(brawler: BrawlerData, presentation: 'lobby' | 'hero' = 'lobby') {
    this.clearResultActors();
    const skin = this.skinActors.get(brawler.id);
    if (this.lobbyActor && this.selectedPresentation?.id === brawler.id && this.selectedPresentation.kind === presentation && this.selectedPresentation.skin === skin?.id) return;
    const next = skin ? skin.presentation(presentation === 'hero' ? 'hero' : 'home') : this.library.presentation(brawler.id, presentation === 'hero' ? 'hero' : 'home');
    if (this.lobbyActor) { this.lobby.remove(this.lobbyActor.root); this.lobbyActor.stop(); }
    this.selectedPresentation = { id: brawler.id, kind: presentation, skin: skin?.id };
    this.lobbyActor = next;
    this.lobby.add(this.lobbyActor.root);
    const actor = this.lobbyActor;
    actor.sequence(presentation, presentation === 'hero' ? 'heroIdle' : 'idle');
  }

  private clearResultActors() {
    for (const actor of this.resultActors) { actor.stop(); this.lobby.remove(actor.root); }
    this.resultActors = [];
    this.resultLayout = [];
    this.resultSlots = []; this.resultCameras = [];
  }

  showResults(slots: ResultActorSlot[]) {
    this.resize();
    const skins = slots.map(slot => slot.isLocalPlayer || slot.context === 'profile' ? this.skinActors.get(slot.id) : undefined);
    const reuse = slots.length === this.resultActors.length && slots.every((slot, index) => this.resultLayout[index]?.id === slot.id && this.resultLayout[index]?.context === slot.context && this.resultLayout[index]?.skin === skins[index]?.id);
    if (!reuse) this.clearResultActors();
    if (this.lobbyActor) { this.lobbyActor.stop(); this.lobby.remove(this.lobbyActor.root); this.lobbyActor = null; }
    this.resultSlots = slots;
    for (const [index, slot] of slots.entries()) {
      const actor = reuse ? this.resultActors[index] : skins[index]?.presentation(slot.context) ?? this.library.presentation(slot.id, slot.context);
      this.resultCameras[index] ??= new PerspectiveCamera();
      presentationCamera(slot, this.width, this.height, this.resultCameras[index]);
      const animation = slot.animation;
      if (!reuse) {
        if (slot.context === 'profile') {
          actor.play(actor.actions.has('lobbyLoop') ? 'lobbyLoop' : 'idle');
          actor.members[0].update(profileStartPhase());
        }
        else if (animation !== 'idle') actor.sequence(animation);
      }
      if (!reuse) { this.lobby.add(actor.root); this.resultActors.push(actor); }
      this.resultLayout[index] = { id: slot.id, height: slot.height, context: slot.context, skin: skins[index]?.id };
    }
  }

  makePortraits(brawlers: BrawlerData[]) {
    for (const brawler of brawlers) this.portraits.set(brawler.id, `/assets/portraits/${brawler.id}.png`);
  }

  renderPortraits(brawlers: BrawlerData[]) {
    const scene = new Scene();
    lighting(scene);
    const camera = new OrthographicCamera(-1.35, 1.35, 1.35, -1.35, 0.1, 50);
    camera.position.set(0, 1.4, 8);
    camera.lookAt(0, 1.4, 0);
    const oldSize = this.renderer.getSize(new Vector2());
    const oldRatio = this.renderer.getPixelRatio();
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(256, 256, false);
    for (const brawler of brawlers) {
      const actor = this.library.actor(brawler.id, 2.7);
      actor.root.rotation.y = -0.12;
      actor.root.position.y = -0.15;
      scene.add(actor.root);
      this.renderActorFaces();
      this.renderer.setClearColor(new Color(BRAWLER_COLORS[brawler.id]), 1);
      this.renderer.render(scene, camera);
      this.portraits.set(brawler.id, this.canvas.toDataURL('image/webp', 0.9));
      scene.remove(actor.root);
      actor.stop();
    }
    this.renderer.setPixelRatio(oldRatio);
    this.renderer.setSize(oldSize.x, oldSize.y, false);
    this.renderer.setClearColor(0x000000, 0);
  }

  enterMatch(match: Match) {
    if (!this.nativeAssets.fighterLabels) throw new Error('Fighter labels have not been acquired');
    if (match.trainingTargets.length && !this.trainingTargetLibrary) throw new Error('Training target actor library has not been registered');
    this.characterCompositor.release();
    this.clearResultActors();
    this.leaveMatch();
    this.match = match;
    const { grid } = match;
    const theme = match.data.themes.find(t => t.source.Name === match.arena.LocationTheme);
    this.library.environmentMaterials.activateModels([...Object.values(theme?.models ?? {}), ...Object.values(match.data.specialTileModels ?? {})]);
    this.arena.background = theme ? new Color(`rgb(${theme.source.MapPreviewBGColorRed},${theme.source.MapPreviewBGColorGreen},${theme.source.MapPreviewBGColorBlue})`) : new Color('#482647');
    const floor = new Mesh(new PlaneGeometry(grid.width + 4, grid.height + 4), new MeshToonMaterial({ color: '#b57b66', map: groundTexture() }));
    this.ownedResources.push(floor.geometry, floor.material, floor.material.map!);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(grid.width / 2, -0.06, grid.height / 2);
    floor.receiveShadow = true;
    if (theme?.models.GroundModel) {
      floor.position.y = -0.25;
      const ground = this.library.prop(theme.models.GroundModel, undefined, false);
      this.ownedResources.push(...batchStaticScenery(ground));
      ground.traverse(node => { if (node instanceof Mesh) bindWorldDepthRange(node, 0); });
      bindWorldDepthRange(floor, 0);
      this.world.add(ground);
    }
    if (theme?.models.EnvironmentModel) {
      const environment = this.library.prop(theme.models.EnvironmentModel, undefined, false);
      this.ownedResources.push(...batchStaticScenery(environment));
      this.world.add(environment);
    }
    this.world.add(floor);
    for (const f of match.fighters) {
      const skin = f.id === match.player.id ? this.skinActors.get(f.brawler.id) : undefined;
      const actor = skin ? skin.combatActor() : this.library.combatActor(f.brawler.id);
      this.fighterBodies.set(f.id, new CombatBody(actor.root, f.brawler, match.data.build));
      this.actors.set(f.id, actor);
      this.world.add(actor.root);
      this.world.add(this.combatShadowGraphics.create(f.id, f.brawler.id));
      const role = f.id === match.player.id ? 'self' : f.team === match.player.team && match.mode !== 'Showdown' ? 'ally' : 'enemy';
      this.world.add(this.fighterFloorGraphics.create(f, role));
      const label = new FighterLabelView(this.nativeAssets.fighterLabels, f.id);
      this.labelLayer.append(label.element);
      this.labels.set(f.id, label);
    }
    for (const target of match.trainingTargets) {
      const actor = this.trainingTargetLibrary!.instantiate(target);
      actor.root.name = `training-target:${target.characterId}:${target.nativeObjectId}`;
      this.trainingTargetActors.set(target.id, actor);
      this.trainingTargetBodies.set(target.id, new CombatBody(actor.root, { id: target.characterId, character: target.character }, match.data.build));
      this.world.add(actor.root);
      this.world.add(this.fighterFloorGraphics.createTrainingTarget(target, target.team === match.player.team ? 'ally' : 'enemy'));
      const label = new TrainingTargetLabelView(this.nativeAssets.fighterLabels, target.id);
      this.trainingTargetLabels.set(target.id, label);
      this.labelLayer.append(label.element);
    }
    if (match.mode === 'GemGrab') {
      const mine = this.library.prop(theme?.models.MineGemSpawnModelOverride ?? 'default_gem_spawn');
      mine.position.set(grid.width / 2, 0, grid.height / 2);
      this.world.add(mine);
    }
    if (match.mode === 'Showdown') for (let i = 0; i < 4; i++) {
      const cloud = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ color: '#8bd338', transparent: true, opacity: 0.65, side: DoubleSide, depthWrite: false }));
      cloud.rotation.x = -Math.PI / 2;
      cloud.position.y = 0.2;
      this.poison.push(cloud);
      this.ownedResources.push(cloud.geometry, cloud.material);
      this.world.add(cloud);
    }
    this.updateTiles(match);
    this.combatCamera.reset();
    if (!this.updateCombatCamera(match, 0)) throw new Error(this.combatCamera.diagnostics.failure ?? 'Combat camera could not initialize');
    this.lastEvent = match.events.at(-1)?.id ?? 0;
  }

  private updateTiles(match: Match) {
    if (this.revision === match.grid.revision) return;
    for (const batch of this.tileBatches) this.world.remove(batch);
    disposeGridTerrainBatches(this.tileBatches);
    this.tileBatches.length = 0;
    const theme = match.data.themes.find(t => t.source.Name === match.arena.LocationTheme);
    this.tileBatches.push(...buildGridTerrainBatches(match.grid, { name: match.arena.LocationTheme, source: theme?.source ?? {}, models: theme?.models ?? {}, specialModels: match.data.specialTileModels }, this.library, this.tileTemplates));
    this.tileBatches.forEach(batch => this.world.add(batch));
    this.revision = match.grid.revision;
  }

  private updateCombatCamera(match: Match, dt: number, shake: Vec = {x:0,y:0}) {
    this.combatCamera.recover();
    const valid = this.width > 0 && this.height > 0 && this.combatCamera.update({ point: match.player, mapWidth: match.grid.width, mapHeight: match.grid.height }, dt, shake);
    if (!valid) {
      this.effectGraphics.resetShake();
      this.canvas.dataset.cameraFailure = this.combatCamera.diagnostics.failure ?? 'Combat camera canvas has no valid viewport';
      this.combatShadowGraphics.hideAll(this.canvas.dataset.cameraFailure);
      this.petLabels.forEach(label => label.hide(this.canvas.dataset.cameraFailure));
      this.labelLayer.hidden = true; this.renderer.clear(); return false;
    }
    delete this.canvas.dataset.cameraFailure; return true;
  }

  screenToWorld(x: number, y: number): Vec | null {
    if (!this.match || this.canvas.dataset.cameraFailure || ![x, y].every(Number.isFinite) || this.width <= 0 || this.height <= 0) return null;
    this.raycaster.setFromCamera(new Vector2(x / this.width * 2 - 1, -(y / this.height) * 2 + 1), this.camera);
    const result = this.raycaster.ray.intersectPlane(this.ground, new Vector3());
    return result ? { x: result.x, y: result.z } : null;
  }

  render(dt: number, match: Match | null, aim: Vec | null, showAim: boolean, superAim: boolean) {
    if (!match) {
      this.lobbyActor?.update(dt);
      if (this.lobbyActor) this.actorRotation.update(this.lobbyActor, dt);
      for (const actor of this.resultActors) { actor.update(dt); this.actorRotation.update(actor, dt); }
      this.renderActorFaces();
      this.renderer.setClearColor(0x000000, 0);
      const autoClear = this.renderer.autoClear; this.renderer.autoClear = false; this.renderer.clear();
      if (this.lobbyActor && this.selectedPresentation) {
        const slot = this.selectedPresentation.kind === 'hero' ? heroActorSlot(this.nativeAssets) : lobbyActorSlot(this.nativeAssets);
        presentationCamera(slot, this.width, this.height, this.lobbyCamera);
        this.characterCompositor.render(this.renderer, this.lobby, this.lobbyCamera, CHARACTER_COMPOSITOR_BUILD.menuRadius * viewport().scale * this.renderer.getPixelRatio());
      } else {
        for (const actor of this.resultActors) actor.root.visible = false;
        for (const [index, slot] of this.resultSlots.entries()) {
          this.resultActors[index].root.visible = true; this.renderer.clearDepth();
          presentationCamera(slot, this.width, this.height, this.resultCameras[index]);
          if (slot.context === 'profile') this.renderer.render(this.lobby, this.resultCameras[index]);
          else this.characterCompositor.render(this.renderer, this.lobby, this.resultCameras[index], CHARACTER_COMPOSITOR_BUILD.menuRadius * viewport().scale * this.renderer.getPixelRatio());
          this.resultActors[index].root.visible = false;
        }
        for (const actor of this.resultActors) actor.root.visible = true;
      }
      this.renderer.autoClear = autoClear;
      this.labelLayer.hidden = true;
      return;
    }
    this.labelLayer.hidden = false;
    this.updateTiles(match);
    const shake = this.effectGraphics.advanceShake(dt);
    if (!shake) { this.canvas.dataset.cameraFailure = this.effectGraphics.shake.diagnostics.failure ?? 'Invalid effect shake'; this.labelLayer.hidden = true; this.renderer.clear(); return; }
    if (!this.updateCombatCamera(match, dt, shake)) return;
    const focus = this.combatCamera.target;
    this.key.position.set(focus.x - 8, 22, focus.z + 12);
    this.key.target.position.set(focus.x, 0, focus.z);
    this.key.target.updateMatrixWorld();
    for (const fighter of match.fighters) this.updateFighter(match, fighter, dt, superAim && fighter.id === match.player.id);
    for (const target of match.trainingTargets) this.updateTrainingTarget(match, target, dt);
    this.updateDynamic(match, dt);
    this.effectGraphics.update(match, this.camera, this.dynamic, this.actors);
    this.updateAim(match, aim, showAim, superAim);
    this.updateParticles(match, dt);
    if (this.poison.length) {
      const inset = match.poisonInset;
      const w = match.grid.width;
      const h = match.grid.height;
      const shapes = [[inset / 2, h / 2, inset, h], [w - inset / 2, h / 2, inset, h], [w / 2, inset / 2, w - inset * 2, inset], [w / 2, h - inset / 2, w - inset * 2, inset]];
      this.poison.forEach((mesh, i) => { const [x, y, width, height] = shapes[i]; mesh.position.set(x, 0.23, y); mesh.scale.set(Math.max(0.001, width), Math.max(0.001, height), 1); });
    }
    this.renderActorFaces();
    this.library.environmentMaterials.sceneTextures.render(this.renderer, dt);
    this.renderer.render(this.arena, this.camera);
  }

  private updateFighter(match: Match, fighter: Fighter, dt: number, aimingSuper: boolean) {
    const actor = this.actors.get(fighter.id)!;
    const jump = fighter.dash?.jump ? Math.sin(clamp(distance(fighter, fighter.dash.origin) / 6, 0, 1) * Math.PI) * 3 : 0;
    const acquired = this.fighterBodies.get(fighter.id)!.update({ x: fighter.x, y: fighter.y, height: jump, angle: fighter.angle }, fighter.hp > 0 && match.visible(match.player, fighter));
    const visible = acquired && actor.root.visible;
    this.combatShadowGraphics.update(fighter, fighter.brawler.id, fighter.brawler.character, visible, this.camera);
    this.fighterFloorGraphics.update(fighter, visible, aimingSuper, dt, this.camera);
    const label = this.labels.get(fighter.id)!;
    const projected = acquired ? actor.root.position.clone().project(this.camera) : new Vector3();
    label.update(fighter, fighter.id === match.player.id ? 'self' : fighter.team === match.player.team && match.mode !== 'Showdown' ? 'ally' : 'enemy', match.mode, visible, dt,
      (projected.x * .5 + .5) * this.width, (-projected.y * .5 + .5) * this.height, viewport().scale,
      activeSuperTimerFrame(match.data, fighter, match.skillShields.get(fighter.id) ?? match.skillInvisibility.get(fighter.id)));
    if (!visible) return;
    actor.play(match.time - fighter.attackTime < 0.25 && actor.actions.has('attack') ? 'attack' : fighter.moving ? 'walk' : 'idle');
    actor.update(dt);
  }

  private updateTrainingTarget(match: Match, target: TrainingTarget, dt: number) {
    const actor = this.trainingTargetActors.get(target.id), body = this.trainingTargetBodies.get(target.id), label = this.trainingTargetLabels.get(target.id);
    if (!actor || !body || !label) throw new Error(`Training target visual instance is unresolved: ${target.id}`);
    const acquired = body.update({ x: target.x, y: target.y, height: 0, angle: 0 }, target.hp > 0);
    const visible = acquired && actor.root.visible;
    this.fighterFloorGraphics.updateTrainingTarget(target, visible, dt, this.camera);
    const projected = visible ? actor.root.position.clone().project(this.camera) : new Vector3();
    label.update(target, target.team === match.player.team ? 'ally' : 'enemy', visible, dt,
      (projected.x * .5 + .5) * this.width, (-projected.y * .5 + .5) * this.height, viewport().scale);
    if (!visible) return;
    actor.play('idle');
    actor.update(dt);
  }

  private updateDynamic(match: Match, dt: number) {
    const active = new Set<number>();
    if (match.ball) {
      const ball = match.ball;
      active.add(BALL_POLICY.renderId);
      let mesh = this.dynamic.get(BALL_POLICY.renderId);
      if (!mesh) {
        const source = match.data.themes.find(t => t.source.Name === match.arena.LocationTheme)?.models.CarryableModel;
        if (!source) throw new Error(`Source ball model is missing: ${match.arena.LocationTheme}`);
        mesh = new Group();
        const model = this.library.prop(source);
        model.scale.multiplyScalar(ball.radius * 2);
        mesh.add(model); this.dynamic.set(BALL_POLICY.renderId, mesh); this.world.add(mesh);
      }
      mesh.position.set(ball.x, 0.2, ball.y);
      mesh.rotation.set(Math.sin(Math.atan2(ball.vy, ball.vx)) * ball.rotation, 0, -Math.cos(Math.atan2(ball.vy, ball.vx)) * ball.rotation);
    }
    for (const b of match.bullets) {
      active.add(b.id);
      let mesh = this.dynamic.get(b.id);
      if (!mesh) {
        mesh = this.projectileGraphics.create(b, b.team === match.player.team) ?? new Mesh(GEOMETRY.bullet, new MeshBasicMaterial({ color: b.team === match.player.team ? '#72d8ff' : '#ff6658' }));
        this.dynamic.set(b.id, mesh);
        this.world.add(mesh);
      }
      const progress = clamp(b.traveled / b.maxDistance, 0, 1);
      mesh.position.set(b.x, b.landed ? 0.1 : sourceFlag(b.source.Indirect) ? 0.5 + Math.sin(progress * Math.PI) * 3 : b.originHeight ?? 0.65, b.y);
      this.projectileGraphics.update(b, this.camera);
    }
    for (const p of match.pickups) {
      active.add(p.id);
      let mesh = this.dynamic.get(p.id);
      if (!mesh) {
        mesh = this.pickupGraphics.create(p, match.arena.LocationTheme);
        this.dynamic.set(p.id, mesh);
        this.world.add(mesh);
      }
      this.pickupGraphics.update(p, this.camera);
    }
    for (const c of match.crates.filter(c => c.hp > 0)) {
      active.add(c.id);
      let mesh = this.dynamic.get(c.id);
      if (!mesh) { mesh = this.library.prop('crate_renamed_powerup'); this.dynamic.set(c.id, mesh); this.world.add(mesh); }
      mesh.position.set(c.x, 0, c.y);
    }
    for (const [id, object] of this.dynamic) if (!active.has(id)) {
      this.world.remove(object);
      if (object instanceof Mesh && !this.library.models.has(object.name)) {
        if (Array.isArray(object.material)) object.material.forEach(m => m.dispose()); else object.material.dispose();
      }
      this.dynamic.delete(id);
      this.projectileGraphics.release(id);
      this.pickupGraphics.release(id);
    }
    const activePets = new Set<number>();
    for (const pet of match.pets) {
      if (pet.hp <= 0) continue;
      activePets.add(pet.id);
      let actor = this.petActors.get(pet.id);
      const source = this.summonSource(pet.kind);
      if (!actor) {
        actor = pet.kind === 'cannon' ? this.cannon!.instantiate() : this.library.summonedActor(pet.kind); this.petActors.set(pet.id, actor); this.world.add(actor.root);
        if (pet.kind === 'cannon') actor.sequence('spawn', 'idle');
        this.petBodies.set(pet.id, { body: new CombatBody(actor.root, { id: pet.kind, character: source.character }, match.data.build), attackSequence: 0, kind: pet.kind, failure: null });
        this.world.add(this.combatShadowGraphics.create(pet.id, pet.kind));
        const label = new SummonLabelView(this.nativeAssets.fighterLabels!, pet.id, pet.kind);
        this.petLabels.set(pet.id, label); this.labelLayer.append(label.element);
      }
      if (actor) {
        const state = this.petBodies.get(pet.id)!;
        if (state.kind !== pet.kind || !Number.isSafeInteger(pet.attackSequence) || pet.attackSequence < 0 || typeof pet.moving !== 'boolean') {
          state.failure = 'Summoned character snapshot or binding is invalid'; actor.root.visible = false;
          this.petLabels.get(pet.id)!.hide(state.failure);
          this.combatShadowGraphics.update(pet, state.kind, this.summonSource(state.kind).character, false, this.camera); continue;
        }
        state.failure = null;
        const valid = state.body.update({ x: pet.x, y: pet.y, height: 0, angle: pet.angle }, Number.isFinite(pet.hp) && Number.isFinite(pet.maxHp) && pet.hp > 0 && pet.hp <= pet.maxHp);
        this.combatShadowGraphics.update(pet, pet.kind, source.character, valid && actor.root.visible, this.camera);
        const projected = valid ? actor.root.position.clone().project(this.camera) : new Vector3();
        const label = this.petLabels.get(pet.id)!;
        label.update(pet, source.character, pet.team === match.player.team ? 'ally' : 'enemy', valid && actor.root.visible, dt,
          (projected.x * .5 + .5) * this.width, (-projected.y * .5 + .5) * this.height, viewport().scale);
        if (label.element.dataset.failure) {
          state.failure = label.element.dataset.failure; actor.root.visible = false;
          this.combatShadowGraphics.update(pet, pet.kind, source.character, false, this.camera);
        }
        if (!valid || !actor.root.visible) continue;
        if (state.attackSequence !== pet.attackSequence) {
          if (actor.current === 'attack') actor.actions.get('attack')?.reset();
          actor.sequence('attack', pet.moving ? 'walk' : 'idle'); state.attackSequence = pet.attackSequence;
        } else if (actor.current !== 'attack' && actor.current !== 'spawn') actor.play(pet.moving ? 'walk' : 'idle');
        actor.update(dt);
      }
    }
    for (const [id, actor] of this.petActors) if (!activePets.has(id)) {
      actor.stop(); actor.root.removeFromParent(); this.petActors.delete(id); this.petBodies.delete(id); this.combatShadowGraphics.releaseInstance(id);
      this.petLabels.get(id)?.dispose(); this.petLabels.delete(id);
    }
  }

  private updateAim(match: Match, aim: Vec | null, show: boolean, ultimate: boolean) {
    this.aimGroup.visible = show && !!aim && match.player.hp > 0;
    if (!this.aimGroup.visible || !aim) return;
    const player = match.player;
    const conePrediction = !match.ball?.heldBy(player) ? aimPrediction(match, aim, ultimate) : null;
    const coneKey = conePrediction?.form === 'cone' ? `${conePrediction.range}:${conePrediction.halfAngle}:${ultimate}` : null;
    const existingCone = this.aimGroup.children.length === 1 ? this.aimGroup.children[0] : null;
    if (coneKey && existingCone?.userData.aimConeKey === coneKey) {
      existingCone.rotation.y = Math.PI / 2 - conePrediction!.angle;
      existingCone.position.set(player.x, 0.09, player.y);
      return;
    }
    const lineKey = conePrediction?.form === 'line' ? `${conePrediction.range}:${ultimate}` : null;
    if (lineKey && existingCone?.userData.aimLineKey === lineKey) {
      const angle = conePrediction!.angle, range = conePrediction!.range;
      existingCone.rotation.y = Math.PI / 2 - angle;
      existingCone.position.set(player.x + Math.cos(angle) * range / 2, 0.09, player.y + Math.sin(angle) * range / 2);
      return;
    }
    while (this.aimGroup.children.length) {
      const child = this.aimGroup.children[0] as Mesh;
      this.aimGroup.remove(child);
      child.geometry.dispose();
      (child.material as MeshBasicMaterial).dispose();
    }
    if (match.ball?.heldBy(player)) {
      const points = match.ball.preview(player, aim, ultimate);
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i], length = distance(a, b);
        if (length < 0.001) continue;
        const geometry = new PlaneGeometry(0.13, length);
        geometry.rotateX(Math.PI / 2);
        geometry.rotateY(Math.PI / 2 - Math.atan2(b.y - a.y, b.x - a.x));
        const lane = new Mesh(geometry, new MeshBasicMaterial({ color: ultimate ? '#ffe352' : '#ffffff', transparent: true, opacity: 0.55, side: DoubleSide, depthWrite: false }));
        lane.position.set((a.x + b.x) / 2, 0.1, (a.y + b.y) / 2); this.aimGroup.add(lane);
      }
      return;
    }
    const prediction = conePrediction!;
    if (prediction.form === 'none') return;
    const color = ultimate ? '#ffe352' : '#ffffff';
    const angle = prediction.angle;
    if (prediction.form === 'cone') {
      const bounds = aimConeRenderBounds(prediction.range, prediction.halfAngle);
      const geometry = aimConeGeometry(bounds.range, bounds.halfAngle);
      geometry.setAttribute('aimLocalPosition', geometry.getAttribute('position').clone());
      geometry.rotateX(Math.PI / 2);
      const cone = new Mesh(geometry, createAimConeMaterial(prediction.range, prediction.halfAngle, color));
      cone.rotation.y = Math.PI / 2 - angle;
      cone.userData.aimConeKey = coneKey;
      cone.position.set(player.x, 0.09, player.y);
      this.aimGroup.add(cone);
      return;
    }
    if (prediction.form === 'line' || prediction.form === 'charge' || prediction.form === 'lob') {
      const laneLength = prediction.form === 'line' ? prediction.range : prediction.length;
      const pathWidth = prediction.form === 'charge' && prediction.impactRadius > 0 ? prediction.impactRadius * 2 : AIM_LAYOUT.lineWidth;
      const dashed = prediction.form === 'lob';
      const segments = dashed ? Math.max(1, Math.ceil(laneLength / 0.7)) : 1;
      for (let i = 0; i < segments; i++) {
        if (dashed && i % 2) continue;
        const start = laneLength * i / segments, end = laneLength * (i + 1) / segments;
        const segmentLength = end - start;
        const geometry = new PlaneGeometry(pathWidth, segmentLength);
        geometry.rotateX(Math.PI / 2);
        if (prediction.form !== 'line') geometry.rotateY(Math.PI / 2 - angle);
        const lane = new Mesh(geometry, new MeshBasicMaterial({ color, transparent: true, opacity: dashed ? 0.48 : 0.24, side: DoubleSide, depthWrite: false }));
        if (prediction.form === 'line') { lane.rotation.y = Math.PI / 2 - angle; lane.userData.aimLineKey = lineKey; }
        lane.position.set(player.x + Math.cos(angle) * (start + segmentLength / 2), 0.09, player.y + Math.sin(angle) * (start + segmentLength / 2));
        this.aimGroup.add(lane);
      }
      if (prediction.impactRadius > 0 && prediction.form !== 'line') {
        const marker = new Mesh(new RingGeometry(Math.max(0, prediction.impactRadius - 0.1), prediction.impactRadius, 48), new MeshBasicMaterial({ color, transparent: true, opacity: 0.6, side: DoubleSide }));
        marker.rotation.x = -Math.PI / 2;
        marker.position.set(player.x + Math.cos(angle) * laneLength, 0.1, player.y + Math.sin(angle) * laneLength);
        this.aimGroup.add(marker);
      }
    }
  }

  private updateParticles(match: Match, dt: number) {
    for (const event of match.events) {
      if (event.id <= this.lastEvent) continue;
      this.lastEvent = event.id;
      if (!['death', 'wall'].includes(event.type)) continue;
      const count = event.type === 'death' ? 16 : 7;
      for (let i = 0; i < count && this.particles.length < VIEW.maxParticles; i++) {
        const angle = i / count * Math.PI * 2;
        const mesh = new Mesh(GEOMETRY.cube, new MeshBasicMaterial({ color: event.team === match.player.team ? '#9ceaff' : '#ffaf6c', transparent: true }));
        mesh.scale.setScalar(0.3);
        mesh.position.set(event.x, 0.7, event.y);
        this.particleGroup.add(mesh);
        this.particles.push({ mesh, velocity: new Vector3(Math.cos(angle) * 2.5, 3 + i % 3, Math.sin(angle) * 2.5), life: 0.7 });
      }
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      p.velocity.y -= 12 * dt;
      p.mesh.position.addScaledVector(p.velocity, dt);
      (p.mesh.material as MeshBasicMaterial).opacity = Math.max(0, p.life / 0.7);
      if (p.life <= 0) { this.particleGroup.remove(p.mesh); (p.mesh.material as MeshBasicMaterial).dispose(); this.particles.splice(i, 1); }
    }
  }

  leaveMatch() {
    this.actorRotation.cancel();
    this.introActors.clear();
    this.library.environmentMaterials.activateModels([]);
    this.projectileGraphics.clear();
    this.pickupGraphics.clear();
    this.fighterFloorGraphics.clear();
    this.combatShadowGraphics.clear();
    this.effectGraphics.clear();
    this.actors.forEach(a => a.stop());
    this.petActors.forEach(a => a.stop());
    this.trainingTargetActors.forEach(a => a.stop());
    for (const object of this.dynamic.values()) if (object instanceof Mesh) {
      if (Array.isArray(object.material)) object.material.forEach(m => m.dispose()); else object.material.dispose();
    }
    for (const particle of this.particles) (particle.mesh.material as MeshBasicMaterial).dispose();
    for (const object of this.aimGroup.children) if (object instanceof Mesh) { object.geometry.dispose(); (object.material as MeshBasicMaterial).dispose(); }
    this.ownedResources.forEach(resource => resource.dispose()); this.ownedResources.length = 0;
    this.world.clear();
    this.aimGroup.clear();
    this.particleGroup.clear();
    disposeGridTerrainBatches(this.tileBatches); this.tileBatches.length = 0;
    this.actors.clear(); this.fighterBodies.clear(); this.petActors.clear(); this.petBodies.clear(); this.dynamic.clear();
    this.labels.forEach(label => label.dispose()); this.labels.clear();
    this.petLabels.forEach(label => label.dispose()); this.petLabels.clear();
    this.trainingTargetActors.clear(); this.trainingTargetBodies.clear();
    this.trainingTargetLabels.forEach(label => label.dispose()); this.trainingTargetLabels.clear();
    this.particles = []; this.poison = []; this.revision = -1;
    this.combatCamera.reset(); delete this.canvas.dataset.cameraFailure;
    this.match = null;
  }

  dispose() { this.actorRotation.dispose(); this.leaveMatch(); this.characterCompositor.dispose(); this.pickupGraphics.dispose(); this.fighterFloorGraphics.dispose(); this.combatShadowGraphics.dispose(); this.effectGraphics.dispose(); this.clearResultActors(); this.lobbyActor?.stop(); this.library.faces.dispose(); this.library.materials.dispose(); this.library.environmentMaterials.dispose(); this.resizeObserver.disconnect(); this.renderer.dispose(); }
  get diagnostics() { return { drawCalls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles, geometries: this.renderer.info.memory.geometries, textures: this.renderer.info.memory.textures, inMatch: !!this.match,
    presentationActor: this.lobbyActor?.members[0]?.root.userData.sourceActorId ?? null,
    resultActors: this.resultActors.map((actor, index) => ({ id: this.resultSlots[index].id, isLocalPlayer: this.resultSlots[index].isLocalPlayer, sourceActorId: actor.members[0]?.root.userData.sourceActorId })),
    fighterActors: [...this.actors].map(([id, actor]) => ({ id, sourceActorId: actor.root.userData.sourceActorId })),
    trainingTargetActors: [...this.trainingTargetActors].map(([id, actor]) => ({ id, sourceActorId: actor.root.userData.sourceActorId, visible: actor.root.visible })) }; }
}
