import { Group, LinearFilter, Object3D, Texture, TextureLoader, Vector3, type Camera } from 'three';
import { inheritedBillboardDegrees, projectMotionRotation } from '../core/screen-heading';
import { combatDependencies } from '../../game/combat/combat-source';
import { RULES } from '../../game/core/config';
import { nativeProjectileTrails, PROJECTILE_TRAIL_SOURCE } from '../../game/combat/projectile-trails-source';
import { BALL_POLICY } from '../../game/modes/brawl-ball';
import { attackEffectBinding, attackEffectPoint } from '../../game/combat/attack-effects';
import {sampleEffectAttachment,validateEffectDynamics} from './effect-attachment';
import type {ActorModel} from '../actors/models';
import { studioEvent, type StudioReference } from '../../platform/audio/studio-audio-source';
import { EffectShake, EffectShakeRandom, effectShakeDuration, validateEffectShake } from './effect-shake';
import type { Match } from '../../game/core/match';
import type { GameData, Row } from '../../game/core/types';
import { CombatClip, CombatGraphLibrary, type CombatGraph } from '../combat/combat-clip';
import { EffectParticles } from './effect-particles';
import { PARTICLE_SOURCE, setWorldParticleMatrix } from './particle-source';
import { PARTICLE_INHERIT, PARTICLE_ALTITUDE_SCALE, createParticleContext, nativeParticleMotionAngle, setInheritedParticleMatrix, type ParticleContext } from './particle-inherit';
import { PARTICLE_SIMULATION } from './particle-simulation';
import { PARTICLE_EMISSION } from './particle-emission';
import { nativeParticleClipWidth, nativeParticleTailDuration, PARTICLE_TAIL, setParticleTailMatrix } from './particle-tail';
import { AREA_EFFECT_FIELDS, PROJECTILE_EFFECT_FIELDS, SUMMON_EFFECT_FIELDS, validateAttackEffects, validateStatusSuperEffects, validateSummonEffects, sampleCurve, sourceReference, type EffectComponent, type EffectManifest, type NativeEffect, type NativeEmitter } from './effects-source';
import { mergeCannonRecords, type PennyCombatSources } from '../combat/penny-combat-sources';
import { loadShieldSuperEffects, mergeShieldSuperEffects } from '../combat/shield-super-effects';

const VIEW = { pixels: 1 / 50, floor: 0.045, maxEffects: 256, maxParticles: 512, maxDepth: 16, safetyLifetime: 30, milliseconds: 1000 } as const;
const PATH = '/assets/effects/manifest.json';
type Anchor = { kind: 'projectile' | 'area' | 'goal' | 'carryable' | 'pickup' | 'summon' | 'fighter'; id: number; shotOffset?: { x: number; y: number } };
type ClipComponent = Extract<EffectComponent, { type: 'MovieClip' }>;
interface ClipState { component: ClipComponent; display: CombatClip; duration: number }
interface EmitterState { component: Extract<EffectComponent, { type: 'Emitter' }>; source: NativeEmitter; simulation: EffectParticles; displays: Map<number, CombatClip>; failed?: boolean }
interface Instance { id: number; name: string; root: Group; source: NativeEffect; loop: boolean; loopOverride?: boolean; born: number; position: Vector3; angle: number; friendly: boolean; own: boolean; shakePending: boolean; depth: number; anchor?: Anchor; attachment?:{position:Vector3;scale:number}; stoppedAt?: number; clips: ClipState[]; emitters: EmitterState[]; sounds: Set<number>; nested: Set<number>; end: number }

export class EffectGraphics {
  readonly root = new Group();
  readonly unresolved = new Set<string>();
  private manifest: EffectManifest | null = null;
  private cannon: PennyCombatSources | null = null;
  private loading: Promise<void> | null = null;
  private shieldLoading: ReturnType<typeof loadShieldSuperEffects> | null = null;
  private shieldMerged = false;
  private readonly graphs = new Map<string, CombatGraphLibrary>();
  private readonly pending = new Map<string, Promise<void>>();
  private readonly textures = new Map<string, Texture>();
  private readonly instances = new Map<number, Instance>();
  private readonly anchors = new Map<string, number>();
  private readonly projectileTrailKeys = new Map<number, string[]>();
  private readonly immediateAnchors = new Set<string>();
  private readonly attackAlternates = new Map<number, number>();
  private nextId = 0;
  private lastEvent = 0;
  private pendingShake = 0;
  readonly shake: EffectShake;
  private sound: (name: string) => void = () => {};
  private studioSound: (reference: StudioReference) => void = () => { throw new Error('Studio audio handler unavailable'); };
  private readonly scratch = new Vector3();
  private readonly headingStart = new Vector3();
  private readonly headingEnd = new Vector3();
  constructor() {
    this.root.name = 'native-combat-effects';
    const random = new EffectShakeRandom(crypto.getRandomValues(new Uint32Array(1))[0]);
    this.shake = new EffectShake(() => random.next());
  }
  advanceShake(dt: number) {
    const accepted = this.shake.request(this.pendingShake); this.pendingShake = 0;
    if (!accepted) return null;
    return this.shake.update(dt);
  }
  resetShake() { this.pendingShake = 0; this.shake.reset(); }
  setSoundHandler(handler: (name: string) => void) { this.sound = handler; }
  setStudioSoundHandler(handler: (reference: StudioReference) => void) { this.studioSound = handler; }
  get requiredSounds(){return [...new Set(Object.values(this.manifest?.effects??{}).flatMap(effect=>effect.components.flatMap(part=>part.type==='Sound'&&!part.studio&&part.sound?[part.sound]:[])))];}
  get requiredStudioSounds(){return Object.values(this.manifest?.effects??{}).flatMap(effect=>effect.components.flatMap(part=>part.type==='Sound'&&part.studio?[{bank:part.bank,soundEvent:part.soundEvent,params:part.params}]:[]));}

  private async load(data: GameData) {
    if (data.build.version !== PROJECTILE_TRAIL_SOURCE.build.version || data.build.sha !== PROJECTILE_TRAIL_SOURCE.build.sha) throw new Error('Native projectile trail build mismatch');
    if (data.build.version !== PARTICLE_SOURCE.build.version || data.build.sha !== PARTICLE_SOURCE.build.sha) throw new Error('Native particle source build mismatch');
    if (data.build.version !== PARTICLE_INHERIT.build.version || data.build.sha !== PARTICLE_INHERIT.build.sha) throw new Error('Native particle context build mismatch');
    if (data.build.version !== PARTICLE_SIMULATION.build.version || data.build.sha !== PARTICLE_SIMULATION.build.sha) throw new Error('Native particle simulation build mismatch');
    if (data.build.version !== PARTICLE_EMISSION.build.version || data.build.sha !== PARTICLE_EMISSION.build.sha) throw new Error('Native particle emission build mismatch');
    if (data.build.version !== PARTICLE_TAIL.build.version || data.build.sha !== PARTICLE_TAIL.build.sha) throw new Error('Native particle tail build mismatch');
    if (this.manifest) return;
    if (!this.loading) this.loading = (async () => {
      const response = await fetch(PATH);
      if (!response.ok) throw new Error(`Combat effects manifest: HTTP ${response.status}`);
      const manifest: EffectManifest = await response.json();
      if (manifest.build.version !== data.build.version || manifest.build.sha !== data.build.sha) throw new Error('Combat effects build mismatch');
      validateSummonEffects(manifest, data);
      validateStatusSuperEffects(manifest);
      validateAttackEffects(manifest);
      validateEffectDynamics(manifest);
      validateEffectShake(manifest);
      for(const effect of Object.values(manifest.effects))for(const part of effect.components)if(part.type==='Sound'&&part.studio)studioEvent(part);
      this.manifest = manifest;
    })().finally(() => { this.loading = null; });
    await this.loading;
  }
  private async ensureGraph(source: string) {
    if (this.graphs.has(source)) return;
    let pending = this.pending.get(source);
    if (!pending) {
      pending = (async () => {
        const entry = this.manifest!.graphs[source];
        if (!entry) throw new Error(`Combat effects graph missing: ${source}`);
        const response = await fetch(entry.path);
        if (!response.ok) throw new Error(`Combat effects graph: HTTP ${response.status}`);
        const graph: CombatGraph = await response.json();
        if (graph.source !== source || graph.sourceSha256 !== entry.sourceSha256 || graph.build?.version !== this.manifest!.build.version || graph.build.sha !== this.manifest!.build.sha) throw new Error(`Combat effects graph build/source mismatch: ${source}`);
        const textures = await Promise.all(graph.textures.map(async entry => {
          const previous = this.textures.get(entry.path);
          if (previous) return previous;
          const texture = await new TextureLoader().loadAsync(entry.path);
          texture.generateMipmaps = false; texture.minFilter = LinearFilter;
          this.textures.set(entry.path, texture); return texture;
        }));
        this.graphs.set(source, new CombatGraphLibrary(graph, textures));
      })().finally(() => this.pending.delete(source));
      this.pending.set(source, pending);
    }
    await pending;
  }
  async registerCannon(base: GameData, game: GameData, sources: PennyCombatSources) {
    await this.load(base);
    const extra = sources.data, prior = this.manifest!;
    if (extra.build.version !== game.build.version || extra.build.sha !== game.build.sha) throw new Error('Cannon effect source build mismatch');
    const next: EffectManifest = { ...prior,
      effects: mergeCannonRecords(prior.effects, extra.effects), emitters: mergeCannonRecords(prior.emitters, extra.emitters),
      areas: mergeCannonRecords(prior.areas, extra.areas), projectiles: mergeCannonRecords(prior.projectiles, extra.projectiles),
      summons: mergeCannonRecords(prior.summons ?? {}, { cannon: extra.character }) };
    validateSummonEffects(next, game); validateEffectDynamics(next);
    for (const effect of Object.values(extra.effects)) {
      effectShakeDuration(effect, true); effectShakeDuration(effect, false);
      if (![effect.hapticOwn, effect.hapticOthers].every(value => Number.isSafeInteger(value) && value >= 0)) throw new Error('Cannon haptic source is invalid');
    }
    this.manifest = next; this.cannon = sources;
  }
  async ensure(match: Pick<Match, 'fighters'> & Partial<Pick<Match, 'ball' | 'mode'>>, data: GameData) {
    await this.load(data);
    if (!this.shieldMerged && match.fighters.some(f => f.brawler.id === 'rosa')) {
      this.shieldLoading ??= loadShieldSuperEffects(data).catch(error => { this.shieldLoading = null; throw error; });
      this.manifest = mergeShieldSuperEffects(this.manifest!, await this.shieldLoading);
      this.shieldMerged = true;
    }
    const dependencies = combatDependencies(match.fighters, data), effects = new Set<string>(), emitters = new Set<string>(), sources = new Set<string>();
    const emitter = (name: string) => {
      if (emitters.has(name)) return;
      emitters.add(name);
      const row = this.manifest!.emitters[name];
      if (!row) { this.unresolved.add(`emitter:${name}:source missing`); return; }
      for (const clip of row.movieclip) sources.add(clip.swf);
      if (row.enemyVersion) emitter(sourceReference(row.enemyVersion));
    };
    const effect = (name: string) => {
      if (!name || effects.has(name)) return;
      effects.add(name);
      const row = this.manifest!.effects[name];
      if (!row) { this.unresolved.add(`effect:${name}:source missing`); return; }
      if (row.enemy) effect(sourceReference(row.enemy));
      for (const part of row.components) {
        if (part.type === 'MovieClip') sources.add(sourceReference(part.sc));
        if (part.type === 'Emitter') emitter(sourceReference(part.emitter));
        if (part.type === 'Effect') effect(sourceReference(part.effect));
      }
    };
    for (const name of dependencies.projectiles) {
      const row = this.manifest!.projectiles[name];
      if (!row) { this.unresolved.add(`projectile:${name}:skin missing`); continue; }
      for (const key of PROJECTILE_EFFECT_FIELDS) effect(row[key]);
    }
    for (const name of dependencies.areas) {
      const row = this.manifest!.areas[name];
      if (!row) { this.unresolved.add(`area:${name}:skin missing`); continue; }
      for (const key of AREA_EFFECT_FIELDS) effect(row[key]);
      if (['OwnExportName', 'BlueExportName', 'RedExportName', 'NeutralExportName', 'ExportNameTop', 'ExportNameTopRed', 'ExportNameObject'].some(key => row[key])) sources.add(row.FileName);
    }
    for (const pet of data.pets) for (const field of SUMMON_EFFECT_FIELDS) effect(this.manifest!.summons![pet.id][field]);
    for (const fighter of match.fighters) {
      for (const role of ['weapon','super'] as const) {
        const binding = attackEffectBinding(data,fighter.brawler,role);
        for (const name of [binding.primary,binding.secondary,binding.use]) effect(name);
      }
      for (const skill of [fighter.brawler.weapon,fighter.brawler.super]) {
        const row = this.manifest!.skills?.[skill.Name];
        if (row) { effect(row.UseEffect); effect(row.LoopEffect); }
      }
    }
    for (const row of Object.values(this.manifest!.statuses ?? {})) effect(row.LoopedEffect);
    if (match.ball && data.brawlBall) {
      for (const field of ['PickupEffectSelf', 'PickupEffectOther', 'ThrowEffect', 'ThrowEffectUlti', 'GlowEffect', 'GlowEffectUlti']) effect(data.brawlBall.carryable[field]);
      effect(data.brawlBall.character.DeathEffect);
    }
    const itemName = match.mode === 'GemGrab' ? 'Point' : match.mode === 'Showdown' ? 'BattleRoyaleBuff' : null;
    if (itemName) {
      const item = this.manifest!.items?.[itemName];
      if (!item || item.Name !== itemName || item.LogicItem !== itemName) throw new Error(`Pickup effect source is unresolved: ${itemName}`);
      for (const field of ['LoopingEffect', 'SpawnEffect', 'ActivateEffect', 'ItemReadyEffect']) effect(item[field]);
    }
    await Promise.all([...sources].map(source => this.ensureGraph(source)));
    for (const fighter of match.fighters) for (const role of ['weapon','super'] as const) {
      const binding = attackEffectBinding(data,fighter.brawler,role);
      for (const name of [binding.primary,binding.secondary,binding.use]) if(name)this.requireAttackResources(name);
    }
    for (const fighter of match.fighters) if (fighter.brawler.id === 'rosa') {
      const loop = this.manifest!.skills?.[fighter.brawler.super.Name]?.LoopEffect;
      if (!loop) throw new Error('Shield Super loop effect is unresolved');
      this.requireAttackResources(loop);
    }
  }
  private requireAttackResources(name: string, visited = new Set<string>()) {
    if (visited.has(name)) return;
    visited.add(name);
    const row = this.manifest?.effects[name];
    if (!row) throw new Error(`Attack effect resource missing: ${name}`);
    if (row.enemy) this.requireAttackResources(sourceReference(row.enemy),visited);
    const clip = (sc:string, name:string) => {
      if (this.graphs.get(sourceReference(sc))?.graph.exports[sourceReference(name)] === undefined) throw new Error(`Attack effect clip missing: ${sc}/${name}`);
    };
    const emitter = (name:string, seen=new Set<string>()) => {
      if(seen.has(name))return;seen.add(name);
      const source=this.manifest!.emitters[name];if(!source)throw new Error(`Attack effect emitter missing: ${name}`);
      for(const part of source.movieclip)clip(part.swf,part.name);
      if(source.enemyVersion)emitter(sourceReference(source.enemyVersion),seen);
    };
    for(const part of row.components) {
      if(part.type==='Effect')this.requireAttackResources(sourceReference(part.effect),visited);
      if(part.type==='MovieClip')clip(part.sc,part.clip);
      if(part.type==='Emitter')emitter(sourceReference(part.emitter));
    }
  }
  private clip(source: string, name: string) {
    const base = this.graphs.get(source);
    const library = base?.graph.exports[name] !== undefined ? base : this.cannon?.graph(source, name);
    if (!library || library.graph.exports[name] === undefined) { this.unresolved.add(`clip:${source}:${name}:unavailable`); return null; }
    return new CombatClip(library, name);
  }
  private duration(display: CombatClip) {
    const clip = display.library.graph.clips[display.timeline.root];
    return clip ? clip.frames.length / clip.fps : 0;
  }
  private start(name: string, born: number, position: Vector3, angle: number, friendly: boolean, anchor?: Anchor, depth = 0, loopOverride?: boolean, own = false): number | null {
    if (!name) return null;
    if (depth >= VIEW.maxDepth || this.instances.size >= VIEW.maxEffects) { this.unresolved.add('effect instance capacity/cycle'); return null; }
    let source = this.manifest?.effects[name];
    if (!source) { this.unresolved.add(`effect:${name}:not prepared`); return null; }
    if (!friendly && source.enemy) { name = sourceReference(source.enemy); source = this.manifest!.effects[name]; }
    if (!source) { this.unresolved.add(`effect:${name}:enemy source missing`); return null; }
    const root = new Group(); root.name = `source-effect:${name}`; this.root.add(root);
    const instance: Instance = { id: ++this.nextId, name, root, source, loop: loopOverride ?? source.loop, loopOverride, born, position: position.clone(), angle: source.ignoreInitialAngle ? 0 : angle, friendly, own, shakePending: true, depth, anchor, clips: [], emitters: [], sounds: new Set(), nested: new Set(), end: 0 };
    for (const component of source.components) {
      if (component.type === 'MovieClip') {
        const display = this.clip(sourceReference(component.sc), sourceReference(component.clip));
        if (!display) continue;
        root.add(display.root);
        const duration = this.duration(display);
        instance.clips.push({ component, display, duration });
        instance.end = Math.max(instance.end, component.delay / VIEW.milliseconds + duration);
        if (component.targetedAnimation) this.unresolved.add(`effect:${name}:targeted animation`);
      }
      if (component.type === 'Emitter') {
        let key = sourceReference(component.emitter), emitter = this.manifest!.emitters[key];
        if (!emitter) { this.unresolved.add(`emitter:${key}:not prepared`); continue; }
        if (!friendly && emitter.enemyVersion) { key = sourceReference(emitter.enemyVersion); emitter = this.manifest!.emitters[key]; }
        if (!emitter) { this.unresolved.add(`emitter:${key}:enemy source missing`); continue; }
        let simulation: EffectParticles;
        try { simulation = new EffectParticles(emitter,undefined,undefined,undefined,component.scale); }
        catch (error) { this.unresolved.add(`emitter:${key}:source rejected: ${error instanceof Error ? error.message : String(error)}`); continue; }
        instance.emitters.push({ component, source: emitter, simulation, displays: new Map() });
        instance.end = Math.max(instance.end, component.delay / VIEW.milliseconds + simulation.emissionDuration);
        for (const reason of simulation.unresolved) this.unresolved.add(`emitter:${key}:${reason}`);
      }
      if (component.type === 'Sound' || component.type === 'Effect') instance.end = Math.max(instance.end, component.delay / VIEW.milliseconds);
    }
    if (source.space) this.unresolved.add(`effect:${name}:space attachment ${source.space}`);
    this.instances.set(instance.id, instance);
    return instance.id;
  }
  private stop(id: number, time: number) { const instance = this.instances.get(id); if (instance && instance.stoppedAt === undefined) instance.stoppedAt = time; }
  private release(id: number) {
    const instance = this.instances.get(id); if (!instance) return;
    for (const clip of instance.clips) clip.display.dispose();
    for (const emitter of instance.emitters) for (const display of emitter.displays.values()) display.dispose();
    instance.root.removeFromParent(); this.instances.delete(id);
  }
  private areaClips(row: Row, born: number, position: Vector3, friendly: boolean, own: boolean, anchor: Anchor) {
    const main = own && row.OwnExportName || row[friendly ? 'BlueExportName' : 'RedExportName'] || row.NeutralExportName;
    const top = !friendly && row.ExportNameTopRed || row.ExportNameTop;
    const parts = [main, top, row.ExportNameObject].filter(Boolean);
    if (!parts.length) return;
    const name = `area-clip:${row.Name}:${friendly ? 'blue' : 'red'}`;
    const source: NativeEffect = { version: 0, loop: true, followParent: true, followParentAngle: false, angleToSpawnOffset: false, ignoreInitialAngle: true, shakeOwn: 0, shakeOthers: 0, hapticOwn: 0, hapticOthers: 0, effectZ: 0, useForcedZ: false, forcedZ: 0, followBone: '', space: 0, enemy: '', china: '', components: parts.map((clip, index) => ({ type: 'MovieClip', sc: row.FileName, clip, delay: 0, layer: index ? 5 : 1, scale: [Number(row.Scale || 100) / 100, Number(row.Scale || 100) / 100], groundBasis: index === 0, fakeObject3D: false, targetedAnimation: false, targetOffsetZ: 0 })) };
    this.manifest!.effects[name] = source;
    const id = this.start(name, born, position, 0, friendly, anchor, 0, undefined, own);
    if (id !== null) this.anchors.set(`${anchor.kind}:${anchor.id}:clips`, id);
  }
  update(match: Match, camera: Camera, positions: ReadonlyMap<number, Object3D>, actors?:ReadonlyMap<number,ActorModel>) {
    if (!this.manifest) return;
    let context: ParticleContext;
    try { context = createParticleContext(camera); }
    catch (error) { this.failCameraContext(error); return; }
    this.root.visible = true;
    const active = new Set<string>();
    for (const [id, shield] of match.skillShields) {
      const fighter = match.fighters.find(f => f.id === id);
      if (!fighter || fighter.hp <= 0 || shield.remaining <= 0) continue;
      const row = this.manifest.skills?.[shield.skill.Name];
      if (!row?.LoopEffect || row.LoopEffect !== shield.skill.LoopEffect) {
        this.unresolved.add(`shield:${id}:loop effect binding missing`); continue;
      }
      const key = `shield:${id}:${row.LoopEffect}`; active.add(key);
      if (!this.anchors.has(key)) {
        const point = this.scratch.set(fighter.x, 0, fighter.y);
        const effect = this.start(row.LoopEffect, match.presentationTime, point, fighter.angle,
          fighter.team === match.player.team, {kind:'fighter', id}, 0, true, id === match.player.id);
        this.anchors.set(key, effect ?? -1);
      }
      const instance = this.instances.get(this.anchors.get(key)!);
      if (instance && instance.stoppedAt === undefined) instance.position.set(fighter.x, 0, fighter.y);
    }
    for (const fighter of match.fighters) if (fighter.hp > 0) for (const status of fighter.statuses) {
      const row = this.manifest.statuses?.[status.source.Name];if (!row?.LoopedEffect || status.remaining <= 0) continue;
      const key = `status:${fighter.id}:${row.LoopedEffect}`;active.add(key);
      if (!this.anchors.has(key)) {
        const point = this.scratch.set(fighter.x,0,fighter.y);
        const id = this.start(row.LoopedEffect,match.presentationTime,point,fighter.angle,fighter.team === match.player.team,{kind:'fighter',id:fighter.id},0,true,fighter.id===match.player.id);
        this.anchors.set(key,id ?? -1);
        if (row.LoopedEffectRemoveType === 'remove') this.immediateAnchors.add(key);
      }
    }
    for (const pickup of match.pickups) {
      const name = pickup.kind === 'gem' ? 'Point' : 'BattleRoyaleBuff', row = this.manifest.items?.[name];
      if (!row) { this.unresolved.add(`pickup:${name}:source missing`); continue; }
      const key = `pickup:${pickup.id}`; active.add(key);
      if (!this.anchors.has(key)) {
        const point = positions.get(pickup.id)?.position ?? this.scratch.set(pickup.x, 0, pickup.y);
        const id = row.LoopingEffect ? this.start(row.LoopingEffect, match.presentationTime - pickup.age, point, 0, true, { kind: 'pickup', id: pickup.id }) : null;
        this.anchors.set(key, id ?? -1);
        if (row.SpawnEffect) this.start(row.SpawnEffect, match.presentationTime - pickup.age, point, 0, true);
      }
    }
    if (match.ball) {
      const ball = match.ball;
      if (ball.pauseRemaining > 0) for (const key of this.anchors.keys()) if (key.startsWith('goal:')) active.add(key);
      if (ball.pauseRemaining === 0 && ball.carrier === null && Math.hypot(ball.vx, ball.vy) > 0) {
        const key = `carryable:${ball.shotId}`; active.add(key);
        if (!this.anchors.has(key)) {
          const name = match.data.brawlBall!.carryable[ball.superShot ? 'GlowEffectUlti' : 'GlowEffect'];
          const point = positions.get(BALL_POLICY.renderId)?.position ?? this.scratch.set(ball.x, 0.2, ball.y);
          const id = this.start(name, match.presentationTime, point, Math.atan2(ball.vy, ball.vx), true, { kind: 'carryable', id: BALL_POLICY.renderId });
          this.anchors.set(key, id ?? -1);
        }
      }
    }
    const liveProjectiles = new Set<number>();
    for (const b of match.bullets) {
      const row = this.manifest.projectiles[b.source.Name];
      if (!row) { this.failProjectileSnapshot(b.id, new Error(`Projectile trail row missing: ${b.source.Name}`)); continue; }
      try {
        const trails = nativeProjectileTrails(row, b.specialTrailState);
        const point = positions.get(b.id)?.position ?? this.scratch.set(b.x, 0.65, b.y);
        if (!Number.isSafeInteger(b.id) || ![point.x, point.y, point.z, b.vx, b.vy, b.age, match.presentationTime].every(Number.isFinite) || b.age < 0) throw new Error('Invalid projectile trail pose/clock');
        let keys = this.projectileTrailKeys.get(b.id);
        if (!keys) {
          if (this.instances.size + trails.length > VIEW.maxEffects) throw new Error('Projectile trail instance capacity');
          for (const trail of trails) {
            const source = this.manifest.effects[trail.name];
            if (!source || b.team !== match.player.team && source.enemy && !this.manifest.effects[sourceReference(source.enemy)]) throw new Error(`Projectile trail source missing: ${trail.name}`);
          }
          keys = []; this.projectileTrailKeys.set(b.id, keys);
          for (const trail of trails) {
            const key = `projectile:${b.id}${trail.slot === 'special' ? ':special' : ''}`;
            const id = this.start(trail.name, match.presentationTime - b.age, point, Math.atan2(b.vy, b.vx), b.team === match.player.team, { kind: 'projectile', id: b.id },0,undefined,b.owner===match.player.id);
            if (id === null) throw new Error(`Projectile trail creation failed: ${trail.name}`);
            keys.push(key); this.anchors.set(key, id);
          }
        }
        liveProjectiles.add(b.id);
        for (const key of keys) active.add(key);
      } catch (error) { this.failProjectileSnapshot(b.id, error); }
    }
    for (const id of this.projectileTrailKeys.keys()) if (!liveProjectiles.has(id)) this.projectileTrailKeys.delete(id);
    for (const a of match.areas) {
      const row = this.manifest.areas[a.source.Name]; if (!row) continue;
      const key = `area:${a.id}`, anchor: Anchor = { kind: 'area', id: a.id };
      active.add(key); active.add(`${key}:clips`); active.add(`${key}:effect`);
      if (!this.anchors.has(key)) {
        const point = this.scratch.set(a.x, VIEW.floor, a.y);
        const id = row.LoopingEffect ? this.start(row.LoopingEffect, match.presentationTime - (a.initialDuration - a.duration), point, a.angle, a.team === match.player.team, anchor,0,undefined,a.owner===match.player.id) : null;
        this.anchors.set(key, id ?? -1);
        this.areaClips(row, match.presentationTime, point, a.team === match.player.team, a.owner === match.player.id, anchor);
      }
    }
    for (const [key, id] of this.anchors) if (!active.has(key)) {
      if (this.immediateAnchors.has(key)) this.release(id);else this.stop(id, match.presentationTime);
      this.immediateAnchors.delete(key);this.anchors.delete(key);
    }
    for (const event of match.events) {
      if (event.id <= this.lastEvent) continue;
      this.lastEvent = event.id;
      if (!event.visual) continue;
      const visual = event.visual;
      if (visual.kind === 'attack') {
        try {
          if(!['UseEffect','AttackEffect'].includes(visual.trigger) || !['weapon','super'].includes(visual.role ?? '') || ![event.x,event.y,visual.angle,event.presentationTime ?? event.time].every(Number.isFinite) || !Number.isSafeInteger(visual.entityId))throw new Error('Invalid attack event');
          const fighter=match.fighters.find(f=>f.id===visual.entityId);
          if(!fighter || fighter.brawler.id!==visual.name || fighter.team!==event.team)throw new Error('Attack actor binding changed');
          const role=visual.role!,binding=attackEffectBinding(match.data,fighter.brawler,role),source=this.manifest.attacks?.[visual.name];
          if(!source || JSON.stringify(source[role])!==JSON.stringify(binding))throw new Error('Attack manifest binding changed');
          const alternate=this.attackAlternates.get(fighter.id) ?? 0;
          const point=visual.trigger==='AttackEffect'?attackEffectPoint(event,visual.angle,fighter.brawler.character,binding,alternate):{x:event.x,y:event.y,angle:visual.angle,offset:{x:0,y:0},dual:false};
          let names=visual.trigger==='UseEffect'?[binding.use]:binding.primary?[binding.primary,binding.secondary]:[];
          if(point.dual && source.skin.AlternatingMainAttackEffect.toLowerCase()==='true' && binding.primary)names=[alternate?binding.secondary:binding.primary];
          names=names.filter(Boolean);
          for(const name of names)this.requireAttackResources(name);
          if(this.instances.size+names.length>VIEW.maxEffects)throw new Error('Attack effect capacity');
          // Capture the fired heading and muzzle offset at release. A next aim or
          // movement direction must not rotate an already-spawned shot effect.
          const shotAnchor: Anchor = {kind:'fighter',id:fighter.id,shotOffset:{x:point.x-event.x,y:point.y-event.y}};
          for(const name of names)this.start(name,event.presentationTime ?? event.time,this.scratch.set(point.x,0,point.y),point.angle,event.team===match.player.team,shotAnchor,0,false,fighter.id===match.player.id);
          if(point.dual && binding.primary)this.attackAlternates.set(fighter.id,1-alternate);
        }catch(error){this.unresolved.add(`attack:${visual.name}:snapshot rejected: ${error instanceof Error ? error.message : String(error)}`);}
        continue;
      }
      if (visual.kind === 'skill') {
        const row = this.manifest.skills?.[visual.name];
        if (!row || visual.trigger !== 'UseEffect' || visual.entityId === undefined) {this.unresolved.add(`skill:${visual.name}:invalid effect binding`);continue;}
        this.start(row.UseEffect,event.presentationTime ?? event.time,this.scratch.set(event.x,0,event.y),visual.angle,event.team === match.player.team,{kind:'fighter',id:visual.entityId},0,false,visual.entityId===match.player.id);
        continue;
      }
      if (visual.kind === 'summon') {
        if (!SUMMON_EFFECT_FIELDS.includes(visual.trigger as typeof SUMMON_EFFECT_FIELDS[number]) || ![event.x, event.y, visual.angle, event.presentationTime ?? event.time].every(Number.isFinite) || !Number.isSafeInteger(visual.entityId)) { this.unresolved.add(`summon:${visual.name}:invalid-event`); continue; }
        const row = this.manifest.summons?.[visual.name], name = row?.[visual.trigger];
        if (!row || !name) { this.unresolved.add(`summon:${visual.name}:${visual.trigger}:source-missing`); continue; }
        const source = this.manifest.effects[name];
        const anchor: Anchor | undefined = source?.followParent ? {kind: 'summon', id: visual.entityId!} : undefined;
        this.start(name, event.presentationTime ?? event.time, this.scratch.set(event.x, 0, event.y), visual.angle, event.team === match.player.team, anchor, 0, false, visual.ownerId===match.player.id);
        continue;
      }
      const row = visual.kind === 'effect' ? null : this.manifest[visual.kind === 'area' ? 'areas' : 'projectiles'][visual.name];
      const name = visual.kind === 'effect' ? visual.name : row?.[visual.trigger]; if (!name) continue;
      const anchor: Anchor | undefined = event.type === 'goal' ? { kind: 'goal', id: event.id } : visual.kind === 'area' && visual.trigger === 'Effect' && visual.entityId !== undefined && this.manifest.effects[name]?.loop ? { kind: 'area', id: visual.entityId } : undefined;
      const id = this.start(name, event.presentationTime ?? event.time, this.scratch.set(event.x, visual.kind === 'area' ? VIEW.floor : 0.65, event.y), visual.kind === 'area' ? 0 : visual.angle, event.team === match.player.team, anchor,0,undefined,visual.ownerId===match.player.id);
      if (anchor && id !== null) this.anchors.set(anchor.kind === 'goal' ? `goal:${anchor.id}` : `area:${anchor.id}:effect`, id);
    }
    let particleCount = 0;
    for (const [id, instance] of this.instances) {
      if (instance.anchor?.kind === 'fighter') {
        const fighter = match.fighters.find(f=>f.id === instance.anchor!.id);
        if (!fighter || fighter.hp <= 0) this.stop(id,match.presentationTime);
        else if (instance.stoppedAt === undefined) {
          if (instance.source.followParent) {
            const offset=instance.anchor.shotOffset;
            instance.position.set(fighter.x+(offset?.x??0),0,fighter.y+(offset?.y??0));
          }
          if (instance.source.followParentAngle && !instance.anchor.shotOffset) instance.angle = fighter.angle;
        }
      }
      if (instance.anchor?.kind === 'summon') {
        const pet = match.pets.find(p => p.id === instance.anchor!.id);
        if (!pet || pet.hp <= 0) this.stop(id, match.presentationTime);
        else if (![pet.x, pet.y, pet.angle, pet.hp, pet.maxHp].every(Number.isFinite) || pet.maxHp <= 0 || pet.hp > pet.maxHp) { instance.root.visible = false; this.stop(id, match.presentationTime); }
        else if (instance.stoppedAt === undefined) {
          if (instance.source.followParent) instance.position.set(pet.x, 0, pet.y);
          if (instance.source.followParentAngle) instance.angle = pet.angle;
        }
      }
      const age = Math.max(0, match.presentationTime - instance.born), stopped = instance.stoppedAt !== undefined;
      if (instance.anchor && instance.source.followParent && !stopped) {
        const anchor = instance.anchor;
        if (anchor.kind === 'projectile' || anchor.kind === 'carryable' || anchor.kind === 'pickup') { const object = positions.get(anchor.id); if (object) instance.position.copy(object.position); }
        else if (anchor.kind === 'area') { const area = match.areas.find(a => a.id === anchor.id); if (area) instance.position.set(area.x, VIEW.floor, area.y); }
      }
      if (instance.anchor && instance.source.followParentAngle && !stopped) {
        if (instance.anchor.kind === 'carryable' && match.ball) instance.angle = Math.atan2(match.ball.vy, match.ball.vx);
        else if (instance.anchor.kind === 'projectile') {
          const bullet = match.bullets.find(b => b.id === instance.anchor!.id);
          if (bullet) instance.angle = Math.atan2(bullet.vy, bullet.vx);
        } else if (instance.anchor.kind === 'area') {
          const area = match.areas.find(a => a.id === instance.anchor!.id);
          if (area) instance.angle = area.angle;
        }
      }
      if(instance.source.followBone&&!stopped){
        try{
          if(instance.anchor?.kind!=='fighter')throw new Error('Effect bone parent is unresolved');
          const fighter=match.fighters.find(f=>f.id===instance.anchor!.id);
          if(!fighter)throw new Error('Effect bone parent disappeared');
          instance.attachment=sampleEffectAttachment(actors?.get(fighter.id),fighter.brawler.id,instance.source);
          instance.position.copy(instance.attachment.position);
        }catch(error){this.unresolved.add(`effect:${instance.name}:attachment snapshot rejected: ${error instanceof Error?error.message:String(error)}`);this.release(id);continue;}
      }
      if (instance.shakePending) {
        instance.shakePending = false;
        if (!stopped) try { this.pendingShake = Math.max(this.pendingShake, effectShakeDuration(instance.source, instance.own)); }
        catch(error) { this.unresolved.add(`effect:${instance.name}:shake snapshot rejected: ${error instanceof Error ? error.message : String(error)}`); this.release(id); continue; }
      }
      const effectOrigin = instance.position.clone(),attachmentScale=instance.attachment?.scale??1;
      if(!instance.attachment)effectOrigin.y = instance.source.useForcedZ ? instance.source.forcedZ / RULES.unitsPerTile : instance.position.y + instance.source.effectZ / RULES.unitsPerTile;
      for (const [index, part] of instance.source.components.entries()) {
        if (age < part.delay / VIEW.milliseconds || stopped) continue;
        if (part.type === 'Sound' && !instance.sounds.has(index)) {
          instance.sounds.add(index);
          try { if (part.studio) this.studioSound(part); else if (part.sound) this.sound(part.sound); }
          catch(error) { this.unresolved.add(`sound:${part.soundEvent||part.sound}:playback rejected: ${error instanceof Error?error.message:String(error)}`); }
        }
        if (part.type === 'Effect' && !instance.nested.has(index)) {
          instance.nested.add(index);
          this.start(sourceReference(part.effect), instance.born + part.delay / VIEW.milliseconds, instance.position, instance.angle, instance.friendly, instance.anchor, instance.depth + 1, instance.loopOverride,instance.own);
        }
      }
      let visible = false;
      // The simulation angle is a ground (x,z) heading. Camera-facing movies
      // MUST use the same projected direction as moving projectile graphics.
      const billboardAngle = instance.source.ignoreInitialAngle&&!instance.source.followParentAngle ? 0 :
        projectMotionRotation(effectOrigin,Math.cos(instance.angle),0,Math.sin(instance.angle),camera,this.headingStart,this.headingEnd);
      for (const { component, display, duration } of instance.clips) {
        const time = age - component.delay / VIEW.milliseconds;
        const loop = instance.loop;
        display.root.visible = time >= 0 && !stopped && (loop || time < duration);
        if (!display.root.visible) continue;
        const clip = display.library.graph.clips[display.timeline.root], frame = clip ? Math.floor(time * clip.fps) % clip.frames.length : 0;
        display.update(time, frame, camera, VIEW.pixels, component.groundBasis ? 0 : billboardAngle, 1, { order: component.layer * 100 });
        display.root.scale.x *= component.scale[0]*attachmentScale; display.root.scale.y *= component.scale[1]*attachmentScale;
        display.root.position.copy(effectOrigin);
        if (component.groundBasis) display.root.rotation.set(-Math.PI / 2, 0, -instance.angle);
        visible = true;
      }
      for (const emitter of instance.emitters) {
        const { component, source, simulation, displays } = emitter;
        const time = age - component.delay / VIEW.milliseconds;
        if (time < 0 || emitter.failed) continue;
        try {
          simulation.advance(time, effectOrigin, instance.angle, stopped);
          if (!simulation.particles.every(p => [p.age, p.life, p.heading, p.rotation, ...p.jitterUnits, p.angleJitter, p.spinJitter, p.scaleJitter, ...p.position.toArray(), ...p.previousPosition.toArray(), ...p.velocity.toArray(), ...p.origin.toArray()].every(Number.isFinite) && p.life > 0 && Number.isSafeInteger(p.clipIndex) && p.clipIndex >= 0 && p.clipIndex < source.movieclip.length)) throw new Error('Invalid particle snapshot');
          const living = new Set<number>();
          for (const p of simulation.particles) {
            if (++particleCount > VIEW.maxParticles) { this.unresolved.add('particle display capacity'); break; }
            living.add(p.id);
            let display = displays.get(p.id);
            if (!display) {
              const sourceClip = source.movieclip[p.clipIndex];
              display = this.clip(sourceClip.swf, sourceClip.name) ?? undefined;
              if (!display) continue;
              displays.set(p.id, display); instance.root.add(display.root);
            }
            const fraction = p.age / p.life, render = source.render, clip = display.library.graph.clips[display.timeline.root];
            const total = clip?.frames.length ?? 1, elapsed = Math.floor(p.age * (clip?.fps ?? 0));
            const frame = render.loopMovieClip ? elapsed % total : Math.min(total - 1, elapsed);
            const fade = render.alphaFadeout > 0 ? Math.min(1, (p.life - p.age) / render.alphaFadeout) : 1;
            const scale = Math.max(0, sampleCurve(render.scale, fraction) + p.scaleJitter) * render.globalScale * component.scale * attachmentScale;
            const degrees = Math.fround(Math.fround(p.rotation + Math.fround(sampleCurve(render.angle, fraction))) + p.angleJitter);
            const blend = render.blendMode === 0 ? undefined : render.blendMode === 1 ? 0 : render.blendMode === 2 ? 8 : render.blendMode === 3 ? 3 : undefined;
            display.update(p.age, frame, camera, 1, 0, 1, { color: sampleCurve(render.color, fraction), alpha: Math.max(0, sampleCurve(render.alpha, fraction) * fade), blend, order: component.layer * 100 });
            display.root.visible=true;
            const follows=source.emitter.followEmitter;
            display.root.position.set((follows?0:p.origin.x) + p.position.x * component.scale, (follows?0:p.origin.y) + p.position.z * component.scale * PARTICLE_ALTITUDE_SCALE, (follows?0:p.origin.z) + p.position.y * component.scale);
            if(attachmentScale!==1)display.root.position.sub(p.origin).multiplyScalar(attachmentScale).add(p.origin);
            let orientedDegrees = degrees;
            const baseTail=sampleCurve(render.tailLength,fraction);
            if (render.orientToDirection && baseTail <= 0) {
              const dx=p.position.x-p.previousPosition.x,dz=p.position.y-p.previousPosition.y,dy=(p.position.z-p.previousPosition.z)*PARTICLE_ALTITUDE_SCALE;
              const motion = nativeParticleMotionAngle(dx, dz, p.heading, degrees);
              p.heading = motion.heading; orientedDegrees = motion.degrees;
              if (!component.groundBasis && render.billboardAlign !== 2) {
                const moving=Math.hypot(dx,dy,dz)>1e-9;
                const screenAngle=projectMotionRotation(display.root.position,moving?dx:Math.cos(p.heading),moving?dy:0,moving?dz:Math.sin(p.heading),camera,this.headingStart,this.headingEnd);
                orientedDegrees=inheritedBillboardDegrees(screenAngle,degrees+PARTICLE_INHERIT.angleOffset);
              }
            }
            if (baseTail>0 && render.billboardAlign===0) {
              let width=display.library.particleWidths.get(display.timeline.root);
              if(width===undefined){width=nativeParticleClipWidth(display.library.graph,display.timeline.root);display.library.particleWidths.set(display.timeline.root,width);}
              const duration=nativeParticleTailDuration(baseTail,sampleCurve(render.tailLengthJitter,fraction),p.jitterUnits[3]);
              display.root.visible=setParticleTailMatrix(display.root,context,[p.position.x-p.previousPosition.x,p.position.y-p.previousPosition.y,p.position.z-p.previousPosition.z],p.age,duration,width,degrees,scale,render.stretch,component.groundBasis);
            }
            else if (render.billboardAlign === 2) setWorldParticleMatrix(display.root, orientedDegrees, scale, render.stretch);
            else setInheritedParticleMatrix(display.root, context, orientedDegrees, scale, render.stretch, component.groundBasis);
            visible = true;
          }
          for (const [key, display] of displays) if (!living.has(key)) { display.root.removeFromParent(); display.dispose(); displays.delete(key); }
        } catch (error) { this.failEmitterSnapshot(emitter, error); }
        for (const reason of simulation.unresolved) this.unresolved.add(`emitter:${sourceReference(component.emitter)}:${reason}`);
      }
      if (!visible && (stopped || !instance.loop && age >= instance.end) || age > VIEW.safetyLifetime && !instance.anchor) this.release(id);
    }
  }
  private failCameraContext(error: unknown) {
    this.root.visible = false; this.resetShake();
    this.unresolved.add(`particle camera context: ${error instanceof Error ? error.message : String(error)}`);
  }
  private failProjectileSnapshot(id: number, error: unknown) {
    for (const key of this.projectileTrailKeys.get(id) ?? []) {
      const effect = this.anchors.get(key);
      if (effect !== undefined) this.release(effect);
      this.anchors.delete(key);
    }
    for (const [effect, instance] of this.instances) if (instance.anchor?.kind === 'projectile' && instance.anchor.id === id) this.release(effect);
    this.projectileTrailKeys.delete(id);
    this.unresolved.add(`projectile:${id}:trail snapshot rejected: ${error instanceof Error ? error.message : String(error)}`);
  }
  private failEmitterSnapshot(emitter: EmitterState, error: unknown) {
    emitter.failed = true;
    for (const display of emitter.displays.values()) { display.root.removeFromParent(); display.dispose(); }
    emitter.displays.clear(); emitter.simulation.particles.length = 0;
    this.unresolved.add(`emitter:${sourceReference(emitter.component.emitter)}:snapshot rejected: ${error instanceof Error ? error.message : String(error)}`);
  }
  clear() { this.resetShake(); for (const id of this.instances.keys()) this.release(id); this.anchors.clear(); this.projectileTrailKeys.clear(); this.immediateAnchors.clear(); this.attackAlternates.clear(); this.lastEvent = 0; }
  dispose() { this.clear(); for (const graph of this.graphs.values()) for (const geometry of graph.geometries.values()) geometry.dispose(); for (const texture of this.textures.values()) texture.dispose(); this.graphs.clear(); this.textures.clear(); }
  get diagnostics() { return { shake: { ...this.shake.diagnostics, pending: this.pendingShake }, instances: this.instances.size, clips: [...this.instances.values()].reduce((n, i) => n + i.clips.length, 0), particles: [...this.instances.values()].reduce((n, i) => n + i.emitters.reduce((m, e) => m + e.displays.size, 0), 0), graphParts: [...this.instances.values()].reduce((n, i) => n + i.clips.reduce((m, c) => m + c.display.lastParts.length, 0) + i.emitters.reduce((m, e) => m + [...e.displays.values()].reduce((s, d) => s + d.lastParts.length, 0), 0), 0), loadedGraphs: this.graphs.size, unresolved: [...this.unresolved] }; }
}
