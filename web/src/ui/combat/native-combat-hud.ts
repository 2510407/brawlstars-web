import { RULES } from '../../game/core/config';
import type { Match } from '../../game/core/match';
import type { GameData, KillRecord, Mode, Row } from '../../game/core/types';
import { NativeUI, type NativeData, type NativeState } from '../core/native';
import { viewport } from '../shell/native-assets';

export const HUD_BUILD = {
  version: '70.647.1', fingerprint: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2',
  source: '5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812',
  portraits: '88773865ee4e26947de886eb49cc5c18ed1a85d4fdc81829f9409124a07fcf3d',
  centralOffsetY: -70, respawnOffsetY: -90, respawnHiddenSeconds: 2,
  notificationSeconds: 3.299999952316284, notificationEntryRate: 4,
  notificationDistance: 300, notificationFade: .5, notificationShorten: 1.8,
  scorePhase: 3.1415927410125732, scoreRate: 10, scoreAmplitude: .3,
  clockPulseSeconds: 1, clockPulseAmplitude: 1.2,
} as const;
const DIRECTORIES = { hud: '/assets/native/combat_hud/', portraits: '/assets/native/combat_portraits/' } as const;
const HUD_POLICY = { overtimeBannerSeconds: 2 } as const;
const MODES: Mode[] = ['GemGrab', 'Showdown', 'Bounty', 'BrawlBall'];
const TOP = 'ingame_hud_top';
const CLOCK = `${TOP}/countdown_cont`;
const CENTRAL = `${TOP}/ingame_countdown`;
const CENTRAL_TIMER = `${CENTRAL}/countdown_timer_container/timer_container`;
type Matrix = [number, number, number, number, number, number];
type Color = [number, number, number, number, number, number, number];
interface PackageData {
  build: GameData['build']; source: string; sourceSha256: string; graphSha256: string;
  exports: string[]; sprites: Record<string, { sha256: string; width: number; height: number }>;
}
export interface CombatHudData extends PackageData { modes: Record<Mode, { variation: number; source: Row }> }
export interface CombatPortraitData extends PackageData {
  bindings: Record<string, { export: string; IconSWF: string; IconExportName: string }>;
  palettes: Record<'TEAM_HUD_COLOR_BLUE' | 'TEAM_HUD_COLOR_RED', Row>;
}
const flag = (value: string) => value?.toLowerCase() === 'true';
const clamp = (value: number, low = 0, high = 1) => Math.max(low, Math.min(high, value));
export const hudExpoIn = (value: number) => value === 0 ? 0 : 2 ** (10 * value - 10);
export const hudBackOut = (value: number) => 1 + (value - 1) ** 2 * (2.7016 * (value - 1) + 1.7016);

async function acquire(path: string, expected?: string) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Combat HUD: HTTP ${response.status} ${path}`);
  const raw = await response.arrayBuffer();
  if (expected) {
    const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', raw))].map(value => value.toString(16).padStart(2, '0')).join('');
    if (digest !== expected) throw new Error(`Combat HUD resource identity changed: ${path}`);
  }
  return raw;
}

export async function loadPackage<T extends PackageData>(game: GameData, directory: string, source: string, digest: string) {
  const data = JSON.parse(new TextDecoder().decode(await acquire(directory + 'data.json'))) as T;
  if (game.build.version !== HUD_BUILD.version || game.build.sha !== HUD_BUILD.fingerprint || data.build.version !== game.build.version || data.build.sha !== game.build.sha || data.source !== source || data.sourceSha256 !== digest || !/^[a-f0-9]{64}$/.test(data.graphSha256)) throw new Error('Combat HUD package belongs to a different APK build');
  const graph = JSON.parse(new TextDecoder().decode(await acquire(directory + 'ui.json', data.graphSha256))) as NativeData;
  if (graph.source.sourceSha256 !== digest || graph.source.unresolved.length || !graph.sprites || data.exports.some(name => graph.exports[name] === undefined) || Object.keys(graph.shapes).some(key => !graph.sprites![Number(key)])) throw new Error('Combat HUD display graph is unresolved');
  const urls = new Map<string, string>();
  try {
    const results = await Promise.allSettled(Object.entries(data.sprites).map(async ([path, entry]) => {
      if (!path.startsWith(directory + 'shapes/') || !/^[a-f0-9]{64}$/.test(entry.sha256) || ![entry.width, entry.height].every(value => Number.isInteger(value) && value > 0)) throw new Error('Combat HUD raster metadata is invalid');
      const url = URL.createObjectURL(new Blob([await acquire(path, entry.sha256)], { type: 'image/webp' })); urls.set(path, url);
      const image = new Image(); image.src = url; await image.decode();
      if (image.naturalWidth !== entry.width || image.naturalHeight !== entry.height) throw new Error(`Combat HUD raster dimensions changed: ${path}`);
    }));
    const failure = results.find(result => result.status === 'rejected');
    if (failure?.status === 'rejected') throw failure.reason;
    for (const sprite of Object.values(graph.sprites ?? {})) for (const tile of sprite.tiles ?? [sprite]) {
      const url = tile.path && urls.get(tile.path);
      if (!url) throw new Error('Combat HUD raster is unresolved');
      tile.path = url;
    }
    return { native: new NativeUI(graph), data, dispose() { for (const url of urls.values()) URL.revokeObjectURL(url); urls.clear(); } };
  } catch (error) { for (const url of urls.values()) URL.revokeObjectURL(url); throw error; }
}

const entries = new WeakMap<NativeUI, Map<string, { id: number; matrix: Matrix }>>();
function entry(native: NativeUI, path: string) {
  let cache = entries.get(native);
  if (!cache) { cache = new Map(); entries.set(native, cache); }
  const known = cache.get(path); if (known) return known;
  const parts = path.split('/'); let id = native.data.exports[parts[0]], matrix: Matrix = [1, 0, 0, 1, 0, 0];
  if (id === undefined) throw new Error(`Combat HUD export is unresolved: ${path}`);
  for (const name of parts.slice(1)) {
    const clip = native.data.clips[id], index = /^@\d+$/.test(name) ? Number(name.slice(1)) : clip?.names.indexOf(name) ?? -1;
    const element = clip?.frames.find(frame => frame.some(element => element[0] === index))?.find(element => element[0] === index);
    if (!clip || index < 0 || !element) throw new Error(`Combat HUD child is unresolved: ${path}`);
    id = clip.children[index]; matrix = native.data.matrices[element[1]];
  }
  const value = { id, matrix }; cache.set(path, value); return value;
}
function state(): NativeState { return { hidden: new Set(), frames: new Map(), text: new Map(), transforms: new Map(), fragments: new Map(), colorTransforms: new Map() }; }
function keep(native: NativeUI, root: string, names: string[], target: NativeState) {
  const clip = native.data.clips[entry(native, root).id];
  clip.children.forEach((_, index) => { const name = clip.names[index] || `@${index}`; if (!names.includes(name)) target.hidden!.add(`${root}/${name}`); });
}
function scaled(matrix: Matrix, scale: number, dx = 0): Matrix { return [matrix[0] * scale, matrix[1] * scale, matrix[2] * scale, matrix[3] * scale, matrix[4] + dx, matrix[5]]; }
function tint(rgb: number): Color { return [rgb >>> 16 & 255, rgb >>> 8 & 255, rgb & 255, 255, 0, 0, 0]; }
function setColor(root: HTMLElement, path: string, color: Color) {
  const field = root.querySelector(`[data-native-path="${path}"]`)?.parentElement;
  const id = field?.getAttribute('filter')?.slice(5, -1);
  const matrix = id && root.querySelector(`[id="${id}"] feColorMatrix`);
  if (!matrix) throw new Error(`Combat HUD color target is unresolved: ${path}`);
  matrix.setAttribute('values', `${color[0] / 255} 0 0 0 ${color[4] / 255} 0 ${color[1] / 255} 0 0 ${color[5] / 255} 0 0 ${color[2] / 255} 0 ${color[6] / 255} 0 0 0 ${color[3] / 255} 0`);
}
function sampleCountdownHalo(native: NativeUI, path: string, elapsed: number, target: NativeState, frames: number[], stack = new Set<number>()) {
  const id = entry(native, path).id, clip = native.data.clips[id];
  if (!clip) return;
  if (stack.has(id)) throw new Error('Combat HUD halo graph is cyclic');
  const frame = Math.floor(elapsed * clip.fps) % clip.frames.length;
  if (clip.frames.length > 1) { target.frames!.set(path, frame); frames.push(frame); }
  const next = new Set(stack).add(id);
  for (const [index] of clip.frames[frame]) {
    const child = clip.children[index];
    if (native.data.clips[child]) sampleCountdownHalo(native, `${path}/${clip.names[index] || `@${index}`}`, elapsed, target, frames, next);
  }
}

export class CombatHudLibrary {
  private constructor(readonly hud: Awaited<ReturnType<typeof loadPackage<CombatHudData>>>, readonly portraits: Awaited<ReturnType<typeof loadPackage<CombatPortraitData>>>) {}
  static async load(game: GameData) {
    const results = await Promise.allSettled([
      loadPackage<CombatHudData>(game, DIRECTORIES.hud, 'assets/sc/ui.sc', HUD_BUILD.source),
      loadPackage<CombatPortraitData>(game, DIRECTORIES.portraits, 'assets/sc/hero_portraits.sc', HUD_BUILD.portraits),
    ] as const);
    const failure = results.find(result => result.status === 'rejected');
    if (failure?.status === 'rejected') { for (const result of results) if (result.status === 'fulfilled') result.value.dispose(); throw failure.reason; }
    const hud = (results[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof loadPackage<CombatHudData>>>>).value;
    const portraits = (results[1] as PromiseFulfilledResult<Awaited<ReturnType<typeof loadPackage<CombatPortraitData>>>>).value;
    try {
      for (const mode of MODES) {
        const row = hud.data.modes[mode]?.source;
        if (!row || row.Name !== mode || mode === 'BrawlBall' && Object.entries(row).some(([field, value]) => game.brawlBall?.mode[field] !== value)) throw new Error(`Combat HUD mode binding changed: ${mode}`);
      }
      for (const brawler of game.roster) {
        const binding = portraits.data.bindings[brawler.id];
        if (!binding || binding.IconSWF !== brawler.character.IconSWF || binding.IconExportName !== brawler.character.IconExportName || binding.export !== binding.IconExportName + '_small' || portraits.native.data.exports[binding.export] === undefined || brawler.skinConf?.SmallHeroIconOverrideSWF || brawler.skinConf?.SmallHeroIconOverrideExportName || brawler.skin?.IconOverrideExportName) throw new Error(`Combat HUD portrait binding is unresolved: ${brawler.id}`);
      }
      for (const row of Object.values(portraits.data.palettes)) if (!/^0x[0-9a-f]{6}$/i.test(row.TextValue)) throw new Error('Combat HUD team palette is invalid');
      for (const path of [CLOCK, CENTRAL, `${CENTRAL_TIMER}/timer`, 'laser_target_effect/target_banner/target_info', 'battle_intro/brawl/eng']) entry(hud.native, path);
      if (hud.native.data.clips[hud.native.data.exports.battle_intro].labels.brawl_sound === undefined) throw new Error('Combat HUD BRAWL interval is unresolved');
      return new CombatHudLibrary(hud, portraits);
    } catch (error) { hud.dispose(); portraits.dispose(); throw error; }
  }
  dispose() { this.hud.dispose(); this.portraits.dispose(); }
}

export class HudGauge {
  private frame = 0;
  private target = 0;
  set(score: number, maximum: number, count: number) {
    if (![score, maximum].every(Number.isFinite) || !Number.isInteger(score) || score < 0 || maximum <= 0 || !Number.isInteger(count) || count < 2) throw new Error('Combat HUD score snapshot is invalid');
    this.target = Math.trunc((count - 1) * Math.min(score, maximum) / maximum);
    if (this.target < this.frame) this.frame = this.target;
  }
  update(dt: number, fps: number) { if (!Number.isFinite(dt) || dt < 0 || !Number.isFinite(fps) || fps <= 0) throw new Error('Combat HUD gauge clock is invalid'); this.frame = Math.min(this.target, this.frame + dt * fps); return Math.trunc(this.frame); }
  clear() { this.frame = this.target = 0; }
}
interface Notification { record: KillRecord; remaining: number; entrance: number; shortened: boolean }
export class HudNotificationQueue {
  readonly pending: Notification[] = [];
  push(record: KillRecord) { this.pending.push({ record: { ...record }, remaining: HUD_BUILD.notificationSeconds, entrance: 0, shortened: false }); }
  update(dt: number) {
    if (!Number.isFinite(dt) || dt < 0) throw new Error('Combat HUD notification clock is invalid');
    const current = this.pending[0]; if (!current) return null;
    current.remaining -= dt;
    if (this.pending.length > 1 && current.entrance >= .99 && current.remaining > .501 && !current.shortened) {
      current.shortened = true; current.remaining = Math.max(.5, current.remaining - HUD_BUILD.notificationShorten);
    }
    if (current.remaining <= 0) { this.pending.shift(); return null; }
    current.entrance = Math.min(1, current.entrance + dt * HUD_BUILD.notificationEntryRate);
    return current;
  }
  clear() { this.pending.length = 0; }
}

export class CombatHudView {
  private readonly scores: HTMLElement;
  private readonly clock: HTMLElement;
  private readonly countdown: HTMLElement;
  private readonly banner: HTMLElement;
  private readonly respawn: HTMLElement;
  private readonly feed: HTMLElement;
  private readonly caches = new Map<HTMLElement, string>();
  private readonly gauges = [new HudGauge(), new HudGauge()];
  private readonly phases = [0, 0];
  private readonly previousScores = [0, 0];
  private readonly notifications = [new HudNotificationQueue(), new HudNotificationQueue()];
  private readonly notificationNodes = new Map<number, { transform: SVGElement; matrix: Matrix }>();
  private previousTime: number | null = null;
  private lastKill = 0;
  private previousClock = -1;
  private clockPulse = 0;
  private disposed = false;
  constructor(readonly root: HTMLElement, readonly library: CombatHudLibrary, readonly texts: Record<string, string>) {
    for (const key of ['TID_COUNTDOWN', 'TID_OWN_TEAM', 'TID_ENEMY_TEAM', 'TID_RESPAWNING', 'TID_PLAYER_KILLED_SOMEONE', 'TID_PLAYERS_LEFT', 'TID_GOAL', 'TID_GOAL_MATCH_OVER', 'TID_OVERTIME']) if (!texts[key]) throw new Error(`Combat HUD localization is unresolved: ${key}`);
    root.innerHTML = '<div class="native-match-scores native-hud-layer"></div><div class="native-match-timer native-hud-layer"></div><div id="countdown" class="native-hud-layer" hidden></div><div id="match-banner" class="native-hud-layer" hidden></div><div id="respawn" class="native-hud-layer" hidden></div><div id="kill-feed" class="native-hud-layer"></div>';
    this.scores = root.querySelector('.native-match-scores')!; this.clock = root.querySelector('.native-match-timer')!;
    this.countdown = root.querySelector('#countdown')!; this.banner = root.querySelector('#match-banner')!;
    this.respawn = root.querySelector('#respawn')!; this.feed = root.querySelector('#kill-feed')!;
  }
  private render(element: HTMLElement, key: unknown, layers: { name: string; x: number; y: number; scale?: number }[], target: NativeState) {
    const encoded = JSON.stringify(key);
    if (this.caches.get(element) === encoded) return false;
    const { width, height } = viewport();
    element.innerHTML = this.library.hud.native.renderViewport(width, height, layers, target);
    this.caches.set(element, encoded); return true;
  }
  private invalidate(reason: string) {
    this.root.hidden = true; this.root.dataset.failure = reason;
    for (const element of [this.scores, this.clock, this.countdown, this.banner, this.respawn, this.feed]) element.replaceChildren();
    this.caches.clear(); this.notificationNodes.clear(); this.notifications.forEach(queue => queue.clear());
    this.previousTime = null; this.lastKill = 0; this.previousClock = -1; this.clockPulse = 0;
    this.gauges.forEach(gauge => gauge.clear()); this.phases.fill(0); this.previousScores.fill(0);
  }
  update(match: Match, paused: boolean) {
    if (this.disposed) throw new Error('Combat HUD view is disposed');
    if (match.mode === 'Training') {
      if (this.root.dataset.failure !== 'Training Grounds uses its own HUD') this.invalidate('Training Grounds uses its own HUD');
      return;
    }
    try {
      const { width, height } = viewport(), native = this.library.hud.native, row = this.library.hud.data.modes[match.mode]?.source;
      if (!row || ![match.time, match.presentationTime, match.timeLimit, match.countdown, match.player.hp, match.player.respawn].every(Number.isFinite) || match.time < 0 || match.timeLimit <= 0 || match.score.length !== 2 || !match.score.every(value => Number.isInteger(value) && value >= 0) || ![0, 1].includes(match.player.team) || !Number.isInteger(match.countdownTeam) || match.countdownTeam < -1 || match.countdownTeam > 1) throw new Error('Combat HUD snapshot is invalid');
      const dt = paused || this.previousTime === null || match.presentationTime < this.previousTime ? 0 : match.presentationTime - this.previousTime;
      this.previousTime = match.presentationTime;
      this.root.hidden = false; delete this.root.dataset.failure;
      const compact = flag(row.HasCornerScoreNumbers), left = match.mode === 'Showdown' ? 'survival' : compact ? 'score_1_bh' : 'score_1';
      const right = match.mode === 'Showdown' ? '' : compact ? 'score_2_bh' : 'score_2';
      const target = state(), scoreFrames: number[] = [];
      for (const [side, component] of [left, right].entries()) {
        const root = side === 0 ? 'ingame_hud_top_left' : 'ingame_hud_top_right';
        keep(native, root, component ? [component] : [], target);
        if (!component) continue;
        const path = `${root}/${component}`, score = match.mode === 'Showdown' ? match.alive.length : match.score[side === 0 ? match.player.team : 1 - match.player.team];
        const points = `${path}/${compact ? 'points_gfx_container/points_container' : 'points_container'}`;
        target.text!.set(`${points}/points`, match.mode === 'Showdown' ? this.texts.TID_PLAYERS_LEFT.replace('<num>', String(score)) : match.mode === 'Bounty' ? `${score}/${row.MaxScore}` : String(score));
        target.colorTransforms!.set(points, [255, 255, 255, 255, 0, 0, 0]);
        if (compact) {
          target.hidden!.add(`${path}/notification`); target.hidden!.add(`${path}/points_gfx_container_uno`);
          target.hidden!.add(`${path}/points_gfx_container/wanted_blue_star`);
          target.frames!.set(`${path}/points_gfx_container/icon`, Number(row.ScorePanelIconFrame || 0));
        } else if (match.mode !== 'Showdown') {
          const bar = `${path}/score_bar`, clip = native.data.clips[entry(native, bar).id];
          this.gauges[side].set(score, RULES.gemsToWin, clip.frames.length);
          const frame = this.gauges[side].update(dt, clip.fps); scoreFrames.push(frame);
          target.frames!.set(bar, frame); target.hidden!.add(`${path}/score_bar_20`); target.hidden!.add(`${path}/bar_countdown_overlay`);
          target.colorTransforms!.set(bar, [255, 255, 255, 255, 0, 0, 0]);
          if (match.countdownTeam !== (side === 0 ? match.player.team : 1 - match.player.team)) target.hidden!.add(`${path}/bar_countdown`);
          else sampleCountdownHalo(native, `${path}/bar_countdown`, Math.max(0, RULES.countdownSeconds - match.countdown), target, scoreFrames);
        }
        if (score > this.previousScores[side]) this.phases[side] = HUD_BUILD.scorePhase;
        else if (score < this.previousScores[side]) this.phases[side] = 0;
        this.previousScores[side] = score;
      }
      this.render(this.scores, [match.mode, match.player.team, match.score, match.alive.length, scoreFrames, match.countdownTeam, width, height], [{ name: 'ingame_hud_top_left', x: 0, y: 0 }, { name: 'ingame_hud_top_right', x: width, y: 0 }], target);
      for (let side = 0; side < 2; side++) {
        this.phases[side] = Math.max(0, this.phases[side] - dt * (compact ? 4 : HUD_BUILD.scoreRate));
        const component = side ? right : left; if (!component) continue;
        const path = `${side ? 'ingame_hud_top_right' : 'ingame_hud_top_left'}/${component}/${compact ? 'points_gfx_container/points_container' : 'points_container'}`;
        const node = this.scores.querySelector<SVGGElement>(`[data-native-path="${path}"]`);
        const pulse = compact ? 2 * hudExpoIn(clamp(this.phases[side] / HUD_BUILD.scorePhase)) : Math.sin(this.phases[side]) * HUD_BUILD.scoreAmplitude;
        node?.parentElement?.setAttribute('transform', `matrix(${scaled(entry(native, path).matrix, 1 + pulse).join(' ')})`);
        const brightness = Math.max(0, Math.min(255, Math.trunc(compact ? pulse * 130 : Math.sin(this.phases[side]) * 200)));
        const color: Color = [255, 255, 255, 255, brightness, brightness, brightness];
        setColor(this.scores, path, color);
        if (!compact && match.mode !== 'Showdown') setColor(this.scores, path.replace('/points_container', '/score_bar'), color);
      }
      this.updateClock(match, row, dt, width, height);
      this.updateCenter(match, width, height);
      this.updateRespawn(match, width, height);
      this.updateNotifications(match, dt, width, height);
    } catch (error) { this.invalidate(error instanceof Error ? error.message : String(error)); }
  }
  private updateClock(match: Match, row: Row, dt: number, width: number, height: number) {
    const native = this.library.hud.native, seconds = Math.max(0, Math.ceil(match.timeLimit - match.time));
    this.clock.hidden = !flag(row.HasDownwardsTickingClock);
    if (this.clock.hidden) return;
    if (seconds <= 30 && this.previousClock === seconds + 1) this.clockPulse = HUD_BUILD.clockPulseSeconds;
    this.previousClock = seconds; this.clockPulse = Math.max(0, this.clockPulse - dt);
    const target = state(); keep(native, TOP, ['countdown_cont'], target);
    const text = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    target.text!.set(`${CLOCK}/countdown_text`, text);
    target.colorTransforms!.set(`${CLOCK}/countdown_text`, [255, 255, 255, 255, 0, 0, 0]);
    this.render(this.clock, [width, height], [{ name: TOP, x: width / 2, y: 0 }], target);
    const field = this.clock.querySelector(`[data-native-path="${CLOCK}/countdown_text"] tspan`);
    if (!field) throw new Error('Combat clock text field is unresolved');
    if (field.textContent !== text) field.textContent = text;
    const elapsed = clamp(1 - this.clockPulse, 0, .5), scale = 1 + hudExpoIn(1 - elapsed * 2) * (seconds <= 10 ? HUD_BUILD.clockPulseAmplitude : .7);
    this.clock.querySelector(`[data-native-path="${CLOCK}"]`)!.parentElement!.setAttribute('transform', `matrix(${scaled(entry(native, CLOCK).matrix, scale).join(' ')})`);
    const value = this.clockPulse > .5 && this.clockPulse <= 1 ? Math.max(0, Math.trunc(Math.sin(this.clockPulse * 6.2832 - 3.1416) * 150)) : 0;
    const color: Color = [255, seconds <= 10 ? 255 - value : 255, 255 - value, 255, value, seconds <= 10 ? 0 : value, 0];
    setColor(this.clock, `${CLOCK}/countdown_text`, color);
    this.clock.dataset.seconds = String(seconds);
  }
  private updateCenter(match: Match, width: number, height: number) {
    const native = this.library.hud.native, ball = match.ball, goal = ball?.pauseRemaining ? ball.lastGoal : null;
    const overtime = ball?.overtimeAt !== null && ball?.overtimeAt !== undefined && match.time - ball.overtimeAt < HUD_POLICY.overtimeBannerSeconds;
    const intro = native.data.clips[native.data.exports.battle_intro], first = intro.labels.brawl_sound;
    const startFrame = first + Math.floor(match.presentationTime * intro.fps), brawl = !match.introPresented && startFrame < intro.frames.length;
    this.banner.hidden = !goal && !overtime && !brawl;
    if (goal || overtime) {
      const target = state(); keep(native, TOP, ['ingame_countdown'], target);
      const text = goal ? (this.library.hud.data.modes.BrawlBall.source[(Math.max(...match.score) >= ball!.maxScore || ball!.overtime) ? 'ScoreTextEnd' : 'ScoreText']) : 'TID_OVERTIME';
      const scorer = goal ? match.fighters.find(fighter => fighter.id === goal.scorer)?.name ?? '' : '';
      const message = (this.texts[text] ?? '').replace('<name>', scorer).replace(/\\n/g, '\n');
      if (!message) throw new Error(`Combat HUD message is unresolved: ${text}`);
      target.frames!.set(CENTRAL, native.data.clips[entry(native, CENTRAL).id].frames.length - 1);
      target.text!.set(`${CENTRAL_TIMER}/timer`, message); target.hidden!.add(`${CENTRAL}/text_container`);
      const placement = entry(native, CENTRAL).matrix;
      target.transforms!.set(CENTRAL, [...placement.slice(0, 5), placement[5] + HUD_BUILD.centralOffsetY] as Matrix);
      this.render(this.banner, [text, message, width, height], [{ name: TOP, x: width / 2, y: 0 }], target);
    } else if (brawl) {
      const target = state(); keep(native, 'battle_intro', ['brawl', 'glow_brawl'], target);
      keep(native, 'battle_intro/brawl', ['eng'], target);
      target.frames!.set('battle_intro', startFrame);
      const glow = native.data.clips[entry(native, 'battle_intro/glow_brawl').id];
      target.frames!.set('battle_intro/glow_brawl', Math.min(glow.frames.length - 1, Math.floor(match.presentationTime * glow.fps)));
      this.render(this.banner, [startFrame, width, height], [{ name: 'battle_intro', x: width / 2, y: height / 2 }], target);
    }
    this.banner.dataset.state = goal ? 'goal' : overtime ? 'overtime' : brawl ? 'brawl' : 'hidden';
    this.countdown.hidden = match.countdownTeam < 0 || !!goal || !!overtime || brawl;
    if (this.countdown.hidden) return;
    const target = state(), elapsed = Math.max(0, RULES.countdownSeconds - match.countdown), seconds = Math.max(0, Math.ceil(match.countdown));
    keep(native, TOP, ['ingame_countdown'], target);
    const clip = native.data.clips[entry(native, CENTRAL).id], frame = Math.min(clip.frames.length - 1, Math.floor(elapsed * clip.fps));
    target.frames!.set(CENTRAL, frame); target.hidden!.add(`${CENTRAL}/text_container`);
    const placement = entry(native, CENTRAL).matrix;
    target.transforms!.set(CENTRAL, [...placement.slice(0, 5), placement[5] + HUD_BUILD.centralOffsetY] as Matrix);
    target.text!.set(`${CENTRAL}/countdown_container/countdown_text`, this.texts.TID_COUNTDOWN);
    target.text!.set(`${CENTRAL}/countdown_container/team_text`, this.texts[match.countdownTeam === match.player.team ? 'TID_OWN_TEAM' : 'TID_ENEMY_TEAM']);
    const rgb = match.countdownTeam === match.player.team ? 0x37e3f7 : 0xff0000;
    target.colorTransforms!.set(`${CENTRAL}/countdown_container/team_text`, tint(rgb));
    target.text!.set(`${CENTRAL_TIMER}/timer`, String(seconds));
    const pulse = 1 - Math.min(.5, elapsed % 1) * 2;
    target.transforms!.set(CENTRAL_TIMER, scaled(entry(native, CENTRAL_TIMER).matrix, 1.38 + hudExpoIn(pulse)));
    this.render(this.countdown, [frame, seconds, pulse, match.countdownTeam, width, height], [{ name: TOP, x: width / 2, y: 0 }], target);
    this.countdown.dataset.seconds = String(seconds); this.countdown.dataset.team = String(match.countdownTeam);
  }
  private updateRespawn(match: Match, width: number, height: number) {
    if (match.mode === 'Training') { this.respawn.hidden = true; return; }
    const seconds = Math.ceil(Math.max(0, match.player.respawn)) - HUD_BUILD.respawnHiddenSeconds;
    this.respawn.hidden = match.player.hp > 0 || seconds < 1 || match.mode === 'Showdown';
    if (this.respawn.hidden) return;
    const target = state(), path = 'laser_target_effect/target_banner/target_info';
    target.hidden!.add('laser_target_effect/target_banner/target_skill');
    target.text!.set(path, this.texts.TID_RESPAWNING.replace('<n1>', String(seconds)).replace(/\\n/g, '\n'));
    const duration = Number(this.library.hud.data.modes[match.mode].source.RespawnSeconds);
    if (!Number.isFinite(duration) || duration <= 0) throw new Error('Combat HUD respawn duration is unresolved');
    const phase = 1 - clamp(duration - match.player.respawn, 0, .5) * 2;
    this.render(this.respawn, [seconds, phase, width, height], [{ name: 'laser_target_effect', x: width / 2, y: height / 2 + HUD_BUILD.respawnOffsetY, scale: 1 + hudExpoIn(phase) }], target);
    this.respawn.dataset.seconds = String(seconds);
  }
  private updateNotifications(match: Match, dt: number, width: number, height: number) {
    const native = this.library.hud.native;
    for (const record of [...match.kills].sort((a, b) => a.id - b.id)) {
      if (record.id <= this.lastKill) continue;
      if (!Number.isInteger(record.id) || record.id < 1 || !Number.isInteger(record.killerId) || !Number.isInteger(record.victimId) || typeof record.killer !== 'string' || typeof record.victim !== 'string' || !Number.isInteger(record.team) || !Number.isInteger(record.victimTeam) || ![record.time, record.score].every(Number.isFinite) || record.time > match.time || record.score < 0 || !this.library.portraits.data.bindings[record.killerBrawler] || !this.library.portraits.data.bindings[record.victimBrawler]) throw new Error('Combat HUD elimination snapshot is invalid');
      this.lastKill = record.id;
      if (match.time - record.time <= HUD_BUILD.notificationSeconds) this.notifications[record.team === match.player.team ? 0 : 1].push(record);
    }
    const active = this.notifications.map(queue => queue.update(dt)), target = state();
    const key = [active.map(current => current?.record.id ?? null), width, height];
    const changed = this.caches.get(this.feed) !== JSON.stringify(key);
    for (let side = 0; changed && side < 2; side++) {
      const root = side ? 'ingame_hud_top_right' : 'ingame_hud_top_left', panel = side ? 'score_2_bh' : 'score_1_bh', path = `${root}/${panel}/notification`, current = active[side];
      keep(native, root, current ? [panel] : [], target);
      if (!current) continue;
      keep(native, `${root}/${panel}`, ['notification'], target);
      const record = current.record;
      target.text!.set(`${path}/killer`, this.texts.TID_PLAYER_KILLED_SOMEONE.replace('<name>', record.killer)); target.text!.set(`${path}/killed`, record.victim);
      target.hidden!.add(`${path}/notification_bg_blue`); target.hidden!.add(`${path}/notification_bg_red`);
      target.hidden!.add(`${path}/notification_bg_split`);
      target.hidden!.add(`${path}/${record.score > 0 ? 'skull' : 'star'}`);
      target.text!.set(`${path}/score`, record.score > 0 ? String(record.score) : '');
      for (const [part, id, own] of [['killer_char', record.killerBrawler, record.team === match.player.team], ['killed_char', record.victimBrawler, record.victimTeam === match.player.team]] as const) {
        const binding = this.library.portraits.data.bindings[id];
        target.fragments!.set(`${path}/${part}/char`, this.library.portraits.native.fragment(binding.export));
        const palette = this.library.portraits.data.palettes[own ? 'TEAM_HUD_COLOR_BLUE' : 'TEAM_HUD_COLOR_RED'];
        target.colorTransforms!.set(`${path}/${part}/kill_bg`, tint(Number(palette.TextValue)));
      }
    }
    if (changed && this.render(this.feed, key, [{ name: 'ingame_hud_top_left', x: 0, y: 0 }, { name: 'ingame_hud_top_right', x: width, y: 0 }], target)) {
      this.notificationNodes.clear();
      for (let side = 0; side < 2; side++) if (active[side]) {
        const path = `${side ? 'ingame_hud_top_right/score_2_bh' : 'ingame_hud_top_left/score_1_bh'}/notification`;
        this.notificationNodes.set(side, { transform: this.feed.querySelector(`[data-native-path="${path}"]`)!.parentElement as unknown as SVGElement, matrix: entry(native, path).matrix });
      }
    }
    active.forEach((current, side) => {
      const node = this.notificationNodes.get(side); if (!current || !node) return;
      const distance = side ? HUD_BUILD.notificationDistance : -HUD_BUILD.notificationDistance;
      const shift = distance * (1 - Math.max(.001, hudBackOut(current.entrance)));
      node.transform.setAttribute('transform', `matrix(${scaled(node.matrix, 1, shift).join(' ')})`);
      node.transform.style.opacity = String(Math.min(1, current.remaining / HUD_BUILD.notificationFade));
    });
    this.feed.dataset.pending = this.notifications.map(queue => queue.pending.length).join(',');
  }
  dispose() { if (this.disposed) return; this.disposed = true; this.root.replaceChildren(); this.notifications.forEach(queue => queue.clear()); this.notificationNodes.clear(); this.caches.clear(); }
}
