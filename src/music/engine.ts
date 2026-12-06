/**
 * Plays audio in the DM window: one music track (crossfading when it changes), up to
 * MAX_AMBIENCES looping ambience layers, and one ambience preview. Each sound is an
 * <audio> element; volumes and fades are set on the elements (no WebAudio, so files
 * streamed from other sites play too). Loops overlap the end of a file with its start
 * on a second element, so there is no gap at the seam.
 *
 * Elements come from a factory so tests can use fakes; `tick()` advances fades and loops
 * and runs on a timer in the app.
 */

export const MAX_AMBIENCES = 8;
export type Level = 1 | 2 | 3;
/** Ambience volume for I / II / III (about -12, -6 and 0 dB). */
export const LEVEL_GAIN: Record<Level, number> = { 1: 0.25, 2: 0.5, 3: 1 };
export const AMBIENCE_FADE_MS = 2000;
const PAUSE_FADE_MS = 250;

/** The parts of HTMLAudioElement the engine uses. */
export interface AudioLike {
  src: string;
  currentTime: number;
  readonly duration: number;
  volume: number;
  readonly paused: boolean;
  preload: string;
  play(): Promise<void>;
  pause(): void;
  addEventListener(type: "ended" | "error", fn: () => void): void;
}

export interface EngineEvents {
  /** The music track played to its end. */
  musicEnded(key: string): void;
  /** A source could not be played (bad file, offline...). */
  error(channel: "music" | "ambience" | "preview", key: string): void;
  previewEnded(key: string): void;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

class Voice {
  gain = 0;
  private fadeFrom = 0;
  private fadeTo = 0;
  private fadeStart = 0;
  private fadeMs = 0;
  private onDone: (() => void) | null = null;
  disposed = false;

  constructor(readonly el: AudioLike) {}

  fade(to: number, ms: number, now: number, onDone: (() => void) | null = null) {
    this.fadeFrom = this.gain;
    this.fadeTo = to;
    this.fadeStart = now;
    this.fadeMs = ms;
    this.onDone = onDone;
    if (ms <= 0) this.step(now);
  }

  /** Advances the fade; returns true while it is still running. */
  step(now: number): boolean {
    if (this.fadeMs <= 0 || now - this.fadeStart >= this.fadeMs) {
      this.gain = this.fadeTo;
      const done = this.onDone;
      this.onDone = null;
      done?.();
      return false;
    }
    const t = (now - this.fadeStart) / this.fadeMs;
    this.gain = this.fadeFrom + (this.fadeTo - this.fadeFrom) * t;
    return true;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.el.pause();
    this.el.src = "";
  }
}

interface Layer {
  key: string;
  src: string;
  level: Level;
  current: Voice;
  /** Older voices fading out (the loop seam, or the whole layer when stopping). */
  fading: Voice[];
  stopping: boolean;
}

export interface Playhead {
  key: string;
  /** Seconds. */
  position: number;
  /** Seconds, NaN until known. */
  duration: number;
  paused: boolean;
}

export class AudioEngine {
  /** 0..1, set by the volume sliders. */
  musicVolume = 0.8;
  ambienceVolume = 0.8;

  private music: { key: string; voice: Voice; paused: boolean } | null = null;
  private musicFading: Voice[] = [];
  private layers = new Map<string, Layer>();
  private preview: { key: string; voice: Voice; paused: boolean } | null = null;
  private previewFading: Voice[] = [];

  constructor(
    private readonly make: () => AudioLike,
    private readonly events: EngineEvents,
    private readonly now: () => number = () => performance.now(),
  ) {}

  private voice(src: string, startAt: number, onEnded: (v: Voice) => void, onError: () => void): Voice {
    const el = this.make();
    el.preload = "auto";
    el.volume = 0;
    el.src = src;
    if (startAt > 0) el.currentTime = startAt;
    const v = new Voice(el);
    el.addEventListener("ended", () => !v.disposed && onEnded(v));
    el.addEventListener("error", () => !v.disposed && onError());
    el.play().catch((e) => {
      if (!v.disposed && (e as Error)?.name !== "AbortError") onError();
    });
    return v;
  }

  // ---- music -------------------------------------------------------------------------

  /** Starts a track, crossfading from the current one over `fadeMs`. */
  playMusic(key: string, src: string, opts: { fadeMs?: number; startAt?: number } = {}) {
    const fadeMs = opts.fadeMs ?? 0;
    const now = this.now();
    const old = this.music;
    if (old) {
      if (fadeMs > 0 && !old.paused) {
        old.voice.fade(0, fadeMs, now, () => old.voice.dispose());
        this.musicFading.push(old.voice);
      } else old.voice.dispose();
    }
    const v = this.voice(
      src,
      opts.startAt ?? 0,
      () => this.music?.voice === v && this.events.musicEnded(key),
      () => this.music?.voice === v && this.events.error("music", key),
    );
    v.fade(1, old && !old.paused ? fadeMs : Math.min(fadeMs, 600), now);
    this.music = { key, voice: v, paused: false };
    this.apply();
  }

  pauseMusic() {
    const m = this.music;
    if (!m || m.paused) return;
    m.paused = true;
    m.voice.fade(0, PAUSE_FADE_MS, this.now(), () => m.paused && m.voice.el.pause());
  }

  resumeMusic() {
    const m = this.music;
    if (!m || !m.paused) return;
    m.paused = false;
    m.voice.el.play().catch(() => this.events.error("music", m.key));
    m.voice.fade(1, PAUSE_FADE_MS, this.now());
  }

  stopMusic(fadeMs = 0) {
    const m = this.music;
    if (!m) return;
    this.music = null;
    if (fadeMs > 0 && !m.paused) {
      m.voice.fade(0, fadeMs, this.now(), () => m.voice.dispose());
      this.musicFading.push(m.voice);
    } else m.voice.dispose();
  }

  seekMusic(seconds: number) {
    if (this.music) this.music.voice.el.currentTime = Math.max(0, seconds);
  }

  musicPlayhead(): Playhead | null {
    const m = this.music;
    return m ? { key: m.key, position: m.voice.el.currentTime, duration: m.voice.el.duration, paused: m.paused } : null;
  }

  // ---- ambiences -----------------------------------------------------------------------

  ambienceKeys(): string[] {
    return [...this.layers.values()].filter((l) => !l.stopping).map((l) => l.key);
  }

  /** Starts a looping ambience (fading in). Returns false when MAX_AMBIENCES already play. */
  startAmbience(key: string, src: string, level: Level, opts: { startAt?: number; fadeMs?: number } = {}): boolean {
    const existing = this.layers.get(key);
    if (existing && !existing.stopping) return true;
    if (!existing && this.ambienceKeys().length >= MAX_AMBIENCES) return false;
    const now = this.now();
    const layer: Layer = existing ?? { key, src, level, current: null as unknown as Voice, fading: [], stopping: false };
    if (existing) {
      // Turned back on while fading out: fade the old sound away and start fresh.
      const old = existing.current;
      old.fade(0, 300, now, () => old.dispose());
      existing.fading.push(old);
      existing.stopping = false;
      existing.level = level;
      existing.src = src;
    }
    layer.current = this.loopVoice(layer, opts.startAt ?? 0);
    layer.current.fade(1, opts.fadeMs ?? AMBIENCE_FADE_MS, now);
    this.layers.set(key, layer);
    this.apply();
    return true;
  }

  private loopVoice(layer: Layer, startAt: number): Voice {
    const v = this.voice(
      layer.src,
      startAt,
      (ended) => {
        // The seam crossfade didn't happen in time (e.g. timers were throttled): restart now.
        if (layer.current === ended && this.layers.get(layer.key) === layer && !layer.stopping) {
          ended.dispose();
          layer.current = this.loopVoice(layer, 0);
          layer.current.fade(1, 0, this.now());
          this.apply();
        }
      },
      () => {
        if (this.layers.get(layer.key) !== layer) return;
        this.disposeLayer(layer);
        this.events.error("ambience", layer.key);
      },
    );
    return v;
  }

  stopAmbience(key: string, fadeMs = AMBIENCE_FADE_MS) {
    const layer = this.layers.get(key);
    if (!layer || layer.stopping) return;
    layer.stopping = true;
    const now = this.now();
    for (const v of [layer.current, ...layer.fading]) v.fade(0, fadeMs, now, () => v.dispose());
    if (fadeMs <= 0) this.layers.delete(key);
  }

  stopAllAmbiences(fadeMs = AMBIENCE_FADE_MS) {
    for (const key of this.ambienceKeys()) this.stopAmbience(key, fadeMs);
  }

  setAmbienceLevel(key: string, level: Level) {
    const layer = this.layers.get(key);
    if (layer) layer.level = level;
    this.apply();
  }

  private disposeLayer(layer: Layer) {
    for (const v of [layer.current, ...layer.fading]) v.dispose();
    this.layers.delete(layer.key);
  }

  // ---- preview -------------------------------------------------------------------------

  /** Plays an ambience once (no loop), without touching the music or the ambience layers. */
  playPreview(key: string, src: string) {
    this.stopPreview(150);
    const v = this.voice(
      src,
      0,
      () => {
        if (this.preview?.voice !== v) return;
        this.preview = null;
        v.dispose();
        this.events.previewEnded(key);
      },
      () => this.preview?.voice === v && this.events.error("preview", key),
    );
    v.fade(1, 400, this.now());
    this.preview = { key, voice: v, paused: false };
    this.apply();
  }

  pausePreview() {
    const p = this.preview;
    if (!p || p.paused) return;
    p.paused = true;
    p.voice.fade(0, PAUSE_FADE_MS, this.now(), () => p.paused && p.voice.el.pause());
  }

  resumePreview() {
    const p = this.preview;
    if (!p || !p.paused) return;
    p.paused = false;
    p.voice.el.play().catch(() => this.events.error("preview", p.key));
    p.voice.fade(1, PAUSE_FADE_MS, this.now());
  }

  seekPreview(seconds: number) {
    if (this.preview) this.preview.voice.el.currentTime = Math.max(0, seconds);
  }

  stopPreview(fadeMs = 300) {
    const p = this.preview;
    if (!p) return;
    this.preview = null;
    if (fadeMs > 0 && !p.paused) {
      p.voice.fade(0, fadeMs, this.now(), () => p.voice.dispose());
      this.previewFading.push(p.voice);
    } else p.voice.dispose();
  }

  previewPlayhead(): Playhead | null {
    const p = this.preview;
    return p ? { key: p.key, position: p.voice.el.currentTime, duration: p.voice.el.duration, paused: p.paused } : null;
  }

  /**
   * The previewed ambience was saved: it becomes a looping layer playing `src` (the
   * downloaded file) from where the preview is now, and the preview fades out.
   */
  adoptPreview(key: string, src: string, level: Level): boolean {
    const p = this.preview;
    const at = p?.key === key ? p.voice.el.currentTime : 0;
    const paused = p?.key === key && p.paused;
    if (p?.key === key) this.stopPreview(700);
    if (paused) return false;
    return this.startAmbience(key, src, level, { startAt: at, fadeMs: 700 });
  }

  // ---- every frame -----------------------------------------------------------------------

  /** Advances fades and loop seams and sets the elements' volumes. */
  tick() {
    const now = this.now();
    this.music?.voice.step(now);
    this.musicFading = this.musicFading.filter((v) => (v.step(now), !v.disposed));
    this.preview?.voice.step(now);
    this.previewFading = this.previewFading.filter((v) => (v.step(now), !v.disposed));
    for (const layer of [...this.layers.values()]) {
      layer.current.step(now);
      layer.fading = layer.fading.filter((v) => (v.step(now), !v.disposed));
      if (layer.stopping) {
        if (layer.current.disposed && layer.fading.length === 0) this.layers.delete(layer.key);
        continue;
      }
      const el = layer.current.el;
      const d = el.duration;
      if (Number.isFinite(d) && d > 1 && !el.paused) {
        const overlap = Math.min(3, Math.max(0.3, d * 0.2));
        if (el.currentTime >= d - overlap) {
          const old = layer.current;
          layer.current = this.loopVoice(layer, 0);
          layer.current.fade(1, overlap * 1000, now);
          old.fade(0, overlap * 1000, now, () => old.dispose());
          layer.fading.push(old);
        }
      }
    }
    this.apply();
  }

  /** Sets every element's volume from the masters, levels and fades. */
  private apply() {
    // Squared, so the sliders feel even (loudness is roughly logarithmic).
    const mv = this.musicVolume ** 2;
    const av = this.ambienceVolume ** 2;
    if (this.music) this.music.voice.el.volume = clamp01(mv * this.music.voice.gain);
    for (const v of this.musicFading) v.el.volume = clamp01(mv * v.gain);
    const pv = av * LEVEL_GAIN[2];
    if (this.preview) this.preview.voice.el.volume = clamp01(pv * this.preview.voice.gain);
    for (const v of this.previewFading) v.el.volume = clamp01(pv * v.gain);
    for (const layer of this.layers.values()) {
      const g = av * LEVEL_GAIN[layer.level];
      for (const v of [layer.current, ...layer.fading]) if (!v.disposed) v.el.volume = clamp01(g * v.gain);
    }
  }

  /** Stops everything at once (tests, closing a dungeon). */
  stopAll() {
    this.stopMusic(0);
    this.stopPreview(0);
    for (const layer of [...this.layers.values()]) this.disposeLayer(layer);
    for (const v of [...this.musicFading, ...this.previewFading]) v.dispose();
    this.musicFading = [];
    this.previewFading = [];
  }
}
