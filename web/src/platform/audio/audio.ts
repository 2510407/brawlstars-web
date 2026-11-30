import { StudioAudioPlayer } from './studio-audio';
import { STUDIO_AUDIO, type StudioReference } from './studio-audio-source';
import { SETTINGS_SLIDER_AUDIO_BUILD } from './settings-slider-audio-build';

const AUDIO_PATH = '/assets/audio/';
interface SoundBinding { path: string; volume: number; pitch?: number }
interface NativeAudio { sounds: Record<string, SoundBinding>; voices: Record<string, Record<string, string>>; music: Record<string, SoundBinding> }

export class AudioSystem {
  readonly studio = new StudioAudioPlayer();
  private menu = new Audio(`${AUDIO_PATH}menu.ogg`);
  private battle = new Audio(`${AUDIO_PATH}battle.ogg`);
  private shots = Array.from({ length: 5 }, () => new Audio(`${AUDIO_PATH}shot.ogg`));
  private index = 0;
  private lastShot = 0;
  private state: 'menu' | 'intro' | 'battle' = 'menu';
  private readonly introEffects=new Map<string,HTMLAudioElement>();
  private unlocked = false;
  private native: NativeAudio | null = null;
  private themeVolume = 0.45;
  private menuVolume = 0.45;
  private readonly effects = new Set<HTMLAudioElement>();
  private readonly effectVolumes = new WeakMap<HTMLAudioElement, number>();
  music = true;
  sound = true;
  soundVolume = 0.35;
  musicVolume = 0.35;
  get volume() { return this.soundVolume; }
  set volume(value: number) { this.soundVolume = value; this.musicVolume = value; }

  constructor() { this.menu.loop = this.battle.loop = true; }
  async load(build = STUDIO_AUDIO.build) {
    const response = await fetch(`${AUDIO_PATH}native/manifest.json`);
    if (!response.ok) throw new Error(`Native audio bindings returned HTTP ${response.status}`);
    const bindings = await response.json() as NativeAudio;
    const tick = SETTINGS_SLIDER_AUDIO_BUILD;
    const existing = bindings.sounds?.[tick.name];
    if (existing && (existing.path !== tick.file.path || existing.volume !== tick.reference.volume || (existing.pitch ?? 1) !== tick.reference.pitch)) throw new Error('Settings slider sound identity changed');
    this.native = { ...bindings, sounds: { ...bindings.sounds, [tick.name]: {
      path: tick.file.path, volume: tick.reference.volume, pitch: tick.reference.pitch,
    } } };
    await this.studio.load(build);
  }
  ensureStudioEffects(references: readonly StudioReference[]) { return this.studio.ensure(references); }
  registerCannonSounds(sounds: Record<string, { path: string; volume: number }>) {
    if (!this.native) throw new Error('Native audio is not initialized');
    for (const [name, entry] of Object.entries(sounds)) {
      if (!['Penny_turret_spawn', 'Wiz_barley_fireball_hit'].includes(name) || !entry.path.startsWith('/assets/native/penny_cannon/audio/') || !Number.isFinite(entry.volume) || entry.volume < 0 || entry.volume > 1) throw new Error('Cannon sound binding is invalid');
      const prior = this.native.sounds[name];
      if (prior && (prior.path !== entry.path || prior.volume !== entry.volume)) throw new Error('Cannon sound binding changed');
    }
    this.native = { ...this.native, sounds: { ...this.native.sounds, ...Object.fromEntries(Object.entries(sounds).map(([name, entry]) => [name, { path: entry.path, volume: entry.volume }])) } };
  }
  requireEffects(names: readonly string[]) {
    for(const name of names){
      const binding=this.native?.sounds[name];
      if(!binding||!binding.path||!Number.isFinite(binding.volume)||binding.volume<0||binding.volume>1)throw new Error(`Native combat sound missing or invalid: ${name}`);
    }
  }
  setTheme(name: string) {
    const binding = this.native?.music[name];
    if (!binding) throw new Error(`Native theme music is missing: ${name}`);
    if (this.battle.getAttribute('src') !== binding.path) { this.battle.pause(); this.battle.src = binding.path; }
    this.themeVolume = binding.volume;
  }
  setMenuMusic(binding: { path: string; volume: number; loop: boolean }) {
    if (!binding.path.startsWith('/assets/') || !Number.isFinite(binding.volume) || binding.volume < 0 || binding.volume > 1 || typeof binding.loop !== 'boolean') throw new Error('Menu music binding is invalid');
    if (this.menu.getAttribute('src') !== binding.path) { this.menu.pause(); this.menu.src = binding.path; }
    this.menuVolume = binding.volume;
    this.menu.loop = binding.loop;
    this.apply();
  }
  effect(name: string) {
    const binding = this.native?.sounds[name];
    if (!binding || !this.sound || !this.unlocked) return;
    const audio = new Audio(binding.path);
    audio.volume = Math.min(1, this.soundVolume * binding.volume);
    this.effectVolumes.set(audio, binding.volume);
    if (binding.pitch !== undefined) audio.playbackRate = binding.pitch;
    this.effects.add(audio);
    const done = () => this.effects.delete(audio);
    audio.addEventListener('ended', done, { once: true });
    audio.addEventListener('error', done, { once: true });
    void audio.play().catch(done);
    return audio;
  }
  stopEffect(audio: HTMLAudioElement | undefined) { if (audio) { audio.pause(); this.effects.delete(audio); } }
  intro(name:string){
    if(name==='Slugfest_go'){const first=this.introEffects.get('Brawl_intro');first?.pause();if(first)this.effects.delete(first);this.introEffects.delete('Brawl_intro');}
    const audio=this.effect(name);if(!audio)return;
    this.introEffects.set(name,audio);
    const done=()=>{if(this.introEffects.get(name)===audio)this.introEffects.delete(name);};
    audio.addEventListener('ended',done,{once:true});audio.addEventListener('error',done,{once:true});
  }
  voice(brawler: string, field: string) {
    const name = this.native?.voices[brawler]?.[field];
    if (name) this.effect(name);
  }
  unlock() { this.studio.unlock();if(this.unlocked)return;this.unlocked = true; this.apply(); }
  setState(state: 'menu' | 'intro' | 'battle') {
    if(state!==this.state)this.studio.clear();
    if(state!==this.state&&state!=='intro'){
      for(const [name,audio] of this.introEffects)if(state==='menu'||name==='Brawl_intro'){audio.pause();this.effects.delete(audio);}
      this.introEffects.clear();
    }
    this.state = state; this.apply();
  }
  apply() {
    this.studio.configure(this.sound&&this.unlocked,this.soundVolume);this.studio.resume();
    const muted = !this.sound || !this.unlocked || this.soundVolume === 0;
    for (const effect of new Set([...this.effects, ...this.introEffects.values()])) {
      effect.volume = Math.min(1, this.soundVolume * (this.effectVolumes.get(effect) ?? 1));
      if (muted) effect.pause();
    }
    for (const shot of this.shots) {
      shot.volume = this.soundVolume * 0.5;
      if (muted) shot.pause();
    }
    if (muted) this.effects.clear();
    this.menu.volume = this.musicVolume * this.menuVolume;
    this.battle.volume = this.musicVolume * this.themeVolume;
    if(this.state==='intro'){
      this.menu.pause();this.battle.pause();
      if(!muted)for(const audio of this.introEffects.values())void audio.play().catch(()=>{});
      return;
    }
    const active = this.state === 'menu' ? this.menu : this.battle;
    const inactive = this.state === 'menu' ? this.battle : this.menu;
    inactive.pause();
    if (this.music && this.unlocked) void active.play().catch(() => undefined);
    else active.pause();
  }
  shot() {
    if (!this.sound || !this.unlocked || performance.now() - this.lastShot < 80) return;
    this.lastShot = performance.now();
    const audio = this.shots[this.index++ % this.shots.length];
    audio.currentTime = 0;
    audio.volume = this.soundVolume * 0.5;
    void audio.play().catch(() => undefined);
  }
  pause() {
    this.studio.pause(); this.menu.pause(); this.battle.pause();
    for (const effect of new Set([...this.effects, ...this.introEffects.values(), ...this.shots])) effect.pause();
    this.effects.clear();
  }
  dispose() { this.pause();this.studio.dispose();this.introEffects.clear(); this.shots.forEach(audio => audio.pause()); }
}
