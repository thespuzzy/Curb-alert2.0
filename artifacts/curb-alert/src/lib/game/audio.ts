/** Client-only presentation: never consumes the simulation's deterministic RNG. */
export interface AudioSettings {
  muted: boolean;
  effects: number;
  music: number;
}
export const AUDIO_STORAGE_KEY = "tweaker_audio";
export const DEFAULT_AUDIO: AudioSettings = { muted: false, effects: 65, music: 30 };
export function sanitizeAudio(value: unknown): AudioSettings {
  const v = value && typeof value === "object" ? value as Partial<AudioSettings> : {};
  const level = (n: unknown, fallback: number) =>
    typeof n === "number" && Number.isFinite(n) ? Math.round(Math.max(0, Math.min(100, n))) : fallback;
  return { muted: v.muted === true, effects: level(v.effects, 65), music: level(v.music, 30) };
}

export interface AudioFrame {
  x: number;
  y: number;
  paused: boolean;
  vehicle: "car" | "bicycle" | null;
  speed: number;
  siren: number;
  alarm: boolean;
  health: number;
  swing: number;
}
export type SoundEffect = "click" | "good" | "bad" | "step" | "hit" | "crash" | "boom" | "glass" | "horn" | "bell" | "rustle" | "shot" | "shotgun" | "taser";
type Effect = SoundEffect;
export type AudioPlaybackStatus = "locked" | "ready" | "suspended" | "unsupported" | "blocked";

/** Small, original synthesized score/effects. No network downloads or licensed recordings. */
export class GameAudio {
  constructor(private onStatus?: (status: AudioPlaybackStatus) => void) {}
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private effects: GainNode | null = null;
  private music: GainNode | null = null;
  private engine: { oscillator: OscillatorNode; gain: GainNode } | null = null;
  private siren: { oscillator: OscillatorNode; gain: GainNode } | null = null;
  private musicVoices = new Set<OscillatorNode>();
  private voices = new Set<OscillatorNode>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private settings = { ...DEFAULT_AUDIO };
  private menu = false;
  private hidden = false;
  private disposed = false;
  private nextBeat = 0;
  private beat = 0;
  private previous: AudioFrame | null = null;
  private distance = 0;
  private cooldown = new Map<string, number>();
  private primed = false;

  /** Try autoplay without overriding an intentional mute or a silent mix.
   * Browsers may leave resume pending until the next real user gesture. */
  startAutomatically() {
    if (this.settings.muted || (!this.settings.effects && !this.settings.music)) return;
    void this.unlock();
  }

  async unlock() {
    if (this.disposed || this.hidden) return false;
    try {
    if (!this.ctx) {
      const Audio = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Audio) { this.onStatus?.("unsupported"); return false; }
      const ctx = this.ctx = new Audio();
      ctx.onstatechange = () => {
        if (!this.disposed) this.onStatus?.(ctx.state === "running" ? "ready" : "suspended");
      };
      this.master = ctx.createGain();
      this.effects = ctx.createGain();
      this.music = ctx.createGain();
      this.effects.connect(this.master);
      this.music.connect(this.master);
      // Keep conservative headroom even when several effects coincide.
      const limiter = ctx.createDynamicsCompressor();
      this.master.connect(limiter);
      limiter.connect(ctx.destination);
      this.engine = this.loopVoice("sawtooth", 38);
      this.siren = this.loopVoice("sine", 650);
      this.applyLevels();
      this.timer = setInterval(() => this.scheduleMusic(), 100);
    }
    // A short silent buffer started inside the gesture primes older mobile
    // WebKit audio paths. All subsequent audio still respects the user's mix.
    if (!this.primed && this.ctx.createBufferSource && this.ctx.createBuffer) {
      const source = this.ctx.createBufferSource();
      source.buffer = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
      source.connect(this.master!);
      source.onended = () => source.disconnect();
      source.start();
      this.primed = true;
    }
    // Invoke resume synchronously in pointer-up/touch-end/click, before awaiting.
    if (this.ctx.state !== "running") await this.ctx.resume();
    const ready = this.ctx.state === "running";
    if (!this.disposed) this.onStatus?.(ready ? "ready" : "blocked");
    this.scheduleMusic();
    return ready;
    } catch {
      if (!this.disposed) this.onStatus?.("blocked");
      return false;
    }
  }

  configure(value: AudioSettings) {
    this.settings = sanitizeAudio(value);
    this.applyLevels();
    if (this.settings.muted || this.settings.music === 0) this.stopMusic();
    if (this.settings.muted || this.settings.effects === 0) this.quietLoops();
  }
  setMenu(open: boolean) {
    if (this.menu === open) return;
    this.menu = open;
    this.previous = null;
    this.distance = 0;
    this.quietLoops();
    if (!open) this.stopMusic();
    else this.scheduleMusic();
  }
  setHidden(hidden: boolean) {
    this.hidden = hidden;
    this.previous = null;
    this.quietLoops();
    this.stopMusic();
    this.applyLevels();
    // Mobile browsers require a fresh gesture to resume after interruptions.
    if (hidden && this.ctx?.state === "running") void this.ctx.suspend().catch(() => {});
  }
  private applyLevels() {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.effects || !this.music) return;
    this.master.gain.setTargetAtTime(this.settings.muted || this.hidden ? 0 : 0.65, ctx.currentTime, 0.02);
    this.effects.gain.setTargetAtTime(this.settings.effects / 100, ctx.currentTime, 0.02);
    this.music.gain.setTargetAtTime(this.settings.music / 100, ctx.currentTime, 0.02);
  }
  private loopVoice(type: OscillatorType, frequency: number) {
    const ctx = this.ctx!;
    const oscillator = ctx.createOscillator(), gain = ctx.createGain();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    gain.gain.value = 0;
    oscillator.connect(gain);
    gain.connect(this.effects!);
    oscillator.start();
    return { oscillator, gain };
  }
  private quietLoops() {
    if (!this.ctx) return;
    this.engine?.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.025);
    this.siren?.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.025);
  }
  private tone(frequency: number, duration: number, volume: number, type: OscillatorType,
    bus: "music" | "effects" = "effects", at = this.ctx?.currentTime ?? 0, endFrequency?: number) {
    const ctx = this.ctx;
    if (!ctx || this.voices.size >= 48) return;
    const oscillator = ctx.createOscillator(), gain = ctx.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, at);
    if (endFrequency) oscillator.frequency.exponentialRampToValueAtTime(endFrequency, at + duration);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(volume, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    oscillator.connect(gain);
    gain.connect(bus === "music" ? this.music! : this.effects!);
    this.voices.add(oscillator);
    if (bus === "music") this.musicVoices.add(oscillator);
    oscillator.onended = () => {
      this.voices.delete(oscillator);
      this.musicVoices.delete(oscillator);
      oscillator.disconnect();
      gain.disconnect();
    };
    oscillator.start(at);
    oscillator.stop(at + duration + 0.02);
  }
  play(effect: Effect) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running" || this.hidden || this.settings.muted || this.settings.effects === 0) return;
    const now = ctx.currentTime;
    const gap = effect === "step" ? 0.22 : effect === "click" ? 0.06 : effect === "shot" ? 0.08 : 0.18;
    if (now - (this.cooldown.get(effect) ?? -10) < gap) return;
    this.cooldown.set(effect, now);
    switch (effect) {
      case "click": this.tone(620, 0.055, 0.07, "sine", "effects", now, 450); break;
      case "good":
        [440, 554.37, 659.25].forEach((n, i) => this.tone(n, 0.22, 0.12, "sine", "effects", now + i * 0.075)); break;
      case "bad": this.tone(185, 0.24, 0.1, "triangle", "effects", now, 90); break;
      case "step": this.tone(95, 0.07, 0.12, "triangle", "effects", now, 38); break;
      case "hit": this.tone(150, 0.15, 0.16, "triangle", "effects", now, 35); break;
      case "crash": this.tone(180, 0.3, 0.12, "sawtooth", "effects", now, 30); break;
      case "boom": this.tone(80, 0.8, 0.24, "sawtooth", "effects", now, 20); break;
      case "glass":
        [1700, 2300, 3100].forEach(n => this.tone(n, 0.18, 0.035, "triangle", "effects", now, 600)); break;
      case "horn":
        [220, 277.18].forEach(n => this.tone(n, 0.35, 0.085, "sawtooth")); break;
      case "bell": this.tone(1760, 0.55, 0.15, "sine"); break;
      case "rustle":
        [320, 490, 710].forEach(n => this.tone(n, 0.12, 0.025, "triangle")); break;
      case "shot":
        this.tone(520, 0.09, 0.18, "sawtooth", "effects", now, 65);
        this.tone(140, 0.14, 0.2, "triangle", "effects", now, 38);
        break;
      case "shotgun":
        this.tone(240, 0.24, 0.24, "sawtooth", "effects", now, 32);
        this.tone(95, 0.28, 0.24, "triangle", "effects", now, 22);
        break;
      case "taser":
        [1420, 1890, 1280, 2150].forEach((n, i) => this.tone(n, 0.055, 0.09, "sawtooth", "effects", now + i * 0.038));
        break;
    }
  }
  update(frame: AudioFrame) {
    const prev = this.previous;
    this.previous = { ...frame };
    if (!this.ctx || this.ctx.state !== "running" || this.menu || this.hidden || frame.paused ||
        this.settings.muted || this.settings.effects === 0) {
      this.distance = 0;
      this.quietLoops();
      return;
    }
    const t = this.ctx.currentTime;
    if (prev && !prev.paused) {
      const moved = Math.hypot(frame.x - prev.x, frame.y - prev.y);
      if (!frame.vehicle && moved < 40) {
        this.distance += moved;
        if (this.distance > 22) { this.play("step"); this.distance %= 22; }
      }
      if (frame.health < prev.health) this.play("hit");
      if (frame.swing > prev.swing) this.play("rustle");
    }
    const speed = Math.min(1, Math.abs(frame.speed) / 420);
    this.engine!.oscillator.frequency.setTargetAtTime(36 + speed * 94, t, 0.12);
    this.engine!.gain.gain.setTargetAtTime(frame.vehicle === "car" ? 0.025 + speed * 0.035 : 0, t, 0.08);
    this.siren!.oscillator.frequency.setTargetAtTime(frame.alarm ? (Math.sin(t * 12) > 0 ? 860 : 640)
      : 670 + Math.sin(t * 5) * 220, t, 0.03);
    this.siren!.gain.gain.setTargetAtTime(frame.alarm ? 0.045 : frame.siren * 0.055, t, 0.06);
  }
  private stopMusic() {
    for (const voice of this.musicVoices) { try { voice.stop(); } catch { /* already ended */ } }
    this.musicVoices.clear();
    this.nextBeat = 0;
    this.beat = 0;
  }
  private scheduleMusic() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running" || !this.menu || this.hidden || this.settings.muted || !this.settings.music) return;
    if (this.nextBeat < ctx.currentTime) this.nextBeat = ctx.currentTime + 0.03;
    // Original relaxed 88-BPM instrumental: warm chords, bass, soft plucked motif.
    const chords = [[57, 60, 64, 67], [53, 57, 60, 64], [48, 52, 55, 59], [55, 59, 62, 65]];
    const melody = [76, 0, 72, 74, 0, 71, 69, 0, 72, 0, 76, 79, 0, 74, 71, 0];
    const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);
    while (this.nextBeat < ctx.currentTime + 0.18) {
      const chord = chords[Math.floor(this.beat / 16) % chords.length];
      if (this.beat % 8 === 0) {
        chord.forEach(n => this.tone(hz(n), 2.35, 0.035, "sine", "music", this.nextBeat));
        this.tone(hz(chord[0] - 12), 0.7, 0.09, "triangle", "music", this.nextBeat);
      }
      const note = melody[this.beat % melody.length];
      if (note) this.tone(hz(note), 0.4, 0.045, "sine", "music", this.nextBeat);
      this.beat++;
      this.nextBeat += 60 / 88 / 2;
    }
  }
  dispose() {
    this.disposed = true;
    if (this.ctx) this.ctx.onstatechange = null;
    if (this.timer) clearInterval(this.timer);
    this.stopMusic();
    for (const voice of this.voices) { try { voice.stop(); } catch { /* already ended */ } }
    this.engine?.oscillator.stop();
    this.siren?.oscillator.stop();
    if (this.ctx && this.ctx.state !== "closed") void this.ctx.close().catch(() => {});
  }
}
