import { STUDIO_AUDIO, studioEvent, studioModulation, studioRandom, validateStudioManifest, type StudioManifest, type StudioReference } from './studio-audio-source';
import { STUDIO_POLYPHONY, studioVictims, studioReleaseWindow } from './studio-polyphony';
import { studioBusVolume, validateStudioBus } from './studio-bus';
import { createStudioPan, validateStudioPan, type StudioPanGraph } from './studio-pan';

const CONFIG = { manifest: '/assets/audio/studio/manifest.json', quantumModule: new URL('./studio-mix-quantum.worklet.js', import.meta.url).href, processor: 'source-studio-mix-quantum', probeTimeoutMs: 3000 } as const;
interface Voice { id: number; serial: number; state: number; guid: string; source: AudioBufferSourceNode; gain: GainNode; pan: StudioPanGraph; end: number; released: boolean }

export class StudioAudioPlayer {
  private manifest: StudioManifest | null = null;
  private context: AudioContext | null = null;
  private output: GainNode | null = null;
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly voices = new Set<Voice>();
  private readonly lastStart = new Map<string, number>();
  private readonly randomState = Array.from(crypto.getRandomValues(new Uint32Array(4)));
  private preparing: Promise<void> | null = null;
  private quantumModuleLoaded = false;
  private mixFrames: number | null = null;
  private cancelQuantum: ((error: Error) => void) | null = null;
  private serial = 0;
  private nextVoiceId = 0;
  private stolen = 0;
  private enabled = false;
  private volume = 0;
  private paused = false;
  private disposed = false;
  readonly errors = new Set<string>();

  async load(build: typeof STUDIO_AUDIO.build) {
    const response = await fetch(CONFIG.manifest);
    if (!response.ok) throw new Error(`Studio audio manifest HTTP ${response.status}`);
    const manifest = await response.json() as StudioManifest;
    validateStudioManifest(manifest, build);
    validateStudioBus(manifest);
    validateStudioPan(manifest);
    if (build.version !== STUDIO_POLYPHONY.build.version || build.sha !== STUDIO_POLYPHONY.build.sha) throw new Error('Studio polyphony build mismatch');
    this.manifest = manifest;
  }
  unlock() {
    if (this.disposed) return;
    this.context ??= new AudioContext({ sampleRate: Object.values(STUDIO_AUDIO.events)[0].sampleRate });
    void this.context.resume().catch(error => this.fail('resume', error));
  }
  private async measureMixQuantum() {
    if (this.mixFrames !== null) return;
    const context = this.context!;
    if (!this.quantumModuleLoaded) { await context.audioWorklet.addModule(CONFIG.quantumModule); this.quantumModuleLoaded = true; }
    if (this.disposed) throw new Error('Studio audio disposed during mix-clock acquisition');
    this.mixFrames = await new Promise<number>((resolve, reject) => {
      const node = new AudioWorkletNode(context, CONFIG.processor, { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1] });
      const cleanup = () => { clearTimeout(timeout); node.disconnect(); node.port.close(); node.onprocessorerror = null; this.cancelQuantum = null; };
      const fail = (error: Error) => { cleanup(); reject(error); };
      const timeout = setTimeout(() => fail(new Error('Studio mix-clock acquisition timed out')), CONFIG.probeTimeoutMs);
      this.cancelQuantum = fail;
      node.onprocessorerror = () => fail(new Error('Studio mix-clock processor failed'));
      node.port.onmessage = event => {
        const { frames, sampleRate } = event.data ?? {};
        if (!Number.isSafeInteger(frames) || frames < STUDIO_POLYPHONY.rampFrames || frames > context.sampleRate || sampleRate !== context.sampleRate) { fail(new Error('Invalid Studio mix-clock snapshot')); return; }
        cleanup(); resolve(frames);
      };
      try { node.connect(context.destination); } catch (error) { fail(error instanceof Error ? error : new Error(String(error))); }
    });
  }
  async ensure(references: readonly StudioReference[]) {
    if (!this.manifest || this.disposed) throw new Error('Studio audio manifest unavailable');
    references.forEach(reference => studioEvent(reference, this.manifest!));
    if (this.buffers.size === Object.keys(this.manifest.events).length) return;
    this.unlock();
    if (!this.preparing) this.preparing = (async () => {
      await this.measureMixQuantum();
      if (this.disposed) throw new Error('Studio audio disposed during bus acquisition');
      if (!this.output) {
        let output: GainNode | null = null;
        try { output = this.context!.createGain(); output.gain.value = studioBusVolume(this.volume).gain; output.connect(this.context!.destination); }
        catch (error) { output?.disconnect(); this.fail('bus allocate/connect', error); throw error; }
        this.output = output;
      }
      const pending = await Promise.all(Object.values(this.manifest!.events).map(async event => {
        const response = await fetch(event.path);
        if (!response.ok) throw new Error(`Studio sample HTTP ${response.status}: ${event.eventGuid}`);
        const bytes = await response.arrayBuffer();
        const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(v => v.toString(16).padStart(2, '0')).join('');
        if (digest !== event.sha256) throw new Error(`Studio sample identity mismatch: ${event.eventGuid}`);
        const buffer = await this.context!.decodeAudioData(bytes);
        if (buffer.sampleRate !== event.sampleRate || buffer.numberOfChannels !== event.channels || buffer.length !== event.frames) throw new Error(`Studio decoded sample layout mismatch: ${event.eventGuid}`);
        return [event.eventGuid, buffer] as const;
      }));
      if (this.disposed) throw new Error('Studio audio disposed during acquisition');
      pending.forEach(([guid, buffer]) => this.buffers.set(guid, buffer));
    })().finally(() => { this.preparing = null; });
    await this.preparing;
  }
  configure(enabled: boolean, volume: number) {
    const output = studioBusVolume(volume);
    if (this.output) this.output.gain.value = output.gain;
    this.enabled = enabled; this.volume = volume;
    if (!enabled || volume === 0) this.stop();
  }
  play(reference: StudioReference) {
    const event = studioEvent(reference, this.manifest ?? undefined), context = this.context, buffer = this.buffers.get(event.eventGuid);
    if (!this.enabled || this.paused || this.disposed) return false;
    if (!context || !buffer || !this.output || context.state !== 'running' || this.mixFrames === null) throw new Error(`Studio audio not ready: ${event.eventGuid}`);
    const last = this.lastStart.get(event.eventGuid);
    if (last !== undefined && context.currentTime - last < event.cooldownSeconds) return false;
    const now = context.currentTime;
    for (const voice of this.voices) if (voice.end <= now) this.release(voice);
    const victims = studioVictims([...this.voices].filter(v => v.guid === event.eventGuid), event.maximumPolyphony, event.stealingEnum);
    const releaseWindow = studioReleaseWindow(now, context.sampleRate, this.mixFrames);
    if (victims.some(v => !Number.isFinite(v.gain.gain.value) || v.gain.gain.value < 0)) throw new Error('Invalid Studio voice gain snapshot');
    if (!Number.isSafeInteger(this.nextVoiceId + 1)) throw new Error('Studio voice identity overflow');
    const randomState = [...this.randomState], parameters = studioModulation(event, studioRandom(randomState).unit, studioRandom(randomState).unit);
    let source: AudioBufferSourceNode | null = null, gain: GainNode | null = null, pan: StudioPanGraph | null = null;
    try {
      source = context.createBufferSource(); gain = context.createGain();
      source.buffer = buffer; source.playbackRate.value = parameters.rate; gain.gain.value = parameters.gain;
      pan = createStudioPan(context, event.eventGuid, event.channels);
      source.connect(gain); gain.connect(pan.input); pan.output.connect(this.output);
    } catch (error) { source?.disconnect(); gain?.disconnect(); pan?.dispose(); this.fail('allocate/connect', error); throw error; }
    const voice: Voice = { id: this.nextVoiceId + 1, serial: (this.serial + 1) >>> 0, state: STUDIO_POLYPHONY.playingState, guid: event.eventGuid, source, gain, pan, end: now + buffer.duration / parameters.rate, released: false };
    source.onended = () => this.release(voice);
    try {
      source.start(now); this.voices.add(voice);
      for (const victim of victims) {
        victim.gain.gain.cancelScheduledValues(now);
        victim.gain.gain.setValueAtTime(victim.gain.gain.value, releaseWindow.begin);
        victim.gain.gain.linearRampToValueAtTime(0, releaseWindow.end);
        victim.source.stop(releaseWindow.end);
        victim.state = STUDIO_POLYPHONY.stoppingState; victim.end = releaseWindow.end; this.stolen++;
      }
      this.serial = voice.serial; this.nextVoiceId = voice.id; this.randomState.splice(0, 4, ...randomState); this.lastStart.set(event.eventGuid, now);
    } catch (error) {
      this.stop(); this.release(voice); this.fail('start/retire', error); throw error;
    }
    return true;
  }
  private fail(operation: string, error: unknown) { this.errors.add(`Studio ${operation}: ${error instanceof Error ? error.message : String(error)}`); }
  private release(voice: Voice) {
    if (voice.released) return;
    voice.released = true; voice.source.onended = null; voice.source.disconnect(); voice.gain.disconnect(); voice.pan.dispose(); this.voices.delete(voice);
  }
  private stop() {
    for (const voice of [...this.voices]) {
      voice.source.onended = null;
      try { voice.source.stop(); } catch (error) { this.fail('stop', error); }
      this.release(voice);
    }
    this.voices.clear();
  }
  pause() { this.paused = true; this.stop(); }
  resume() { this.paused = false; }
  clear() { this.stop(); this.lastStart.clear(); }
  dispose() { this.disposed = true; this.cancelQuantum?.(new Error('Studio audio disposed during mix-clock acquisition')); this.clear(); this.buffers.clear(); this.output?.disconnect(); this.output = null; if (this.context) void this.context.close().catch(error => this.fail('close', error)); }
  get diagnostics() { return { active: [...this.voices].filter(v => v.state >= STUDIO_POLYPHONY.activeStateMin && v.state <= STUDIO_POLYPHONY.activeStateMax).length, fading: [...this.voices].filter(v => v.state === STUDIO_POLYPHONY.stoppingState).length, totalNodes: this.voices.size, panNodes: [...this.voices].reduce((sum, voice) => sum + voice.pan.nodes.length, 0), stolen: this.stolen, mixFrames: this.mixFrames, polyphony: 'source-policy-2-oldest', releaseClock: STUDIO_POLYPHONY.releaseClock, ready: [...this.buffers.keys()], errors: [...this.errors], state: this.context?.state ?? 'not-created', sfxBus: 'source-controller-curve-mapping', outputGain: this.output?.gain.value ?? null, spatialMixing: 'source-default-Pan-matrix; wider-listener-updates-pending', nativeScheduler: 'pending', cooldownClock: 'browser-audio-context', seedParity: 'unproved' }; }
}
