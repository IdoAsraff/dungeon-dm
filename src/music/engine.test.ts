import { describe, expect, it } from "vitest";
import { AudioEngine, LEVEL_GAIN, MAX_AMBIENCES, type AudioLike } from "./engine";

class FakeAudio implements AudioLike {
  src = "";
  currentTime = 0;
  duration = NaN;
  volume = 1;
  paused = true;
  preload = "";
  private handlers: Record<string, (() => void)[]> = {};
  play() {
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
  addEventListener(type: string, fn: () => void) {
    (this.handlers[type] ??= []).push(fn);
  }
  fire(type: string) {
    for (const f of this.handlers[type] ?? []) f();
  }
}

function setup() {
  let now = 0;
  const els: FakeAudio[] = [];
  const log: string[] = [];
  const engine = new AudioEngine(
    () => {
      const a = new FakeAudio();
      els.push(a);
      return a;
    },
    {
      musicEnded: (k) => log.push(`ended:${k}`),
      error: (c, k) => log.push(`error:${c}:${k}`),
      previewEnded: (k) => log.push(`previewEnded:${k}`),
    },
    () => now,
  );
  engine.musicVolume = 1;
  engine.ambienceVolume = 1;
  /** Moves time forward in 50ms ticks, playing every element that isn't paused. */
  const advance = (ms: number) => {
    for (let t = 0; t < ms; t += 50) {
      now += 50;
      for (const el of [...els]) {
        if (el.paused || !el.src) continue;
        el.currentTime += 0.05;
        if (Number.isFinite(el.duration) && el.currentTime >= el.duration) {
          el.currentTime = el.duration;
          el.paused = true;
          el.fire("ended");
        }
      }
      engine.tick();
    }
  };
  const live = () => els.filter((e) => e.src && !e.paused);
  return { engine, els, log, advance, live };
}

describe("audio engine", () => {
  it("crossfades between music tracks", () => {
    const { engine, els, advance, live } = setup();
    engine.playMusic("a", "a.mp3", { fadeMs: 1000 });
    advance(1000);
    expect(els[0].volume).toBeCloseTo(1);
    engine.playMusic("b", "b.mp3", { fadeMs: 2000 });
    advance(1000);
    expect(els[0].volume).toBeCloseTo(0.5, 1);
    expect(els[1].volume).toBeCloseTo(0.5, 1);
    advance(1100);
    expect(live().map((e) => e.src)).toEqual(["b.mp3"]);
    expect(engine.musicPlayhead()?.key).toBe("b");
  });

  it("reports the end of a music track and pauses with a short fade", () => {
    const { engine, els, log, advance } = setup();
    engine.playMusic("a", "a.mp3");
    els[0].duration = 1;
    advance(1100);
    expect(log).toEqual(["ended:a"]);
    engine.playMusic("b", "b.mp3");
    advance(100);
    engine.pauseMusic();
    advance(300);
    expect(els[1].paused).toBe(true);
    expect(engine.musicPlayhead()?.paused).toBe(true);
    engine.resumeMusic();
    advance(300);
    expect(els[1].paused).toBe(false);
    expect(els[1].volume).toBeCloseTo(1);
  });

  it("loops an ambience by overlapping its end with its start", () => {
    const { engine, els, advance, live } = setup();
    engine.startAmbience("rain", "rain.mp3", 3);
    els[0].duration = 10;
    advance(8500);
    expect(live()).toHaveLength(2); // the seam: end and start overlap
    advance(2000);
    expect(live()).toHaveLength(1);
    expect(els[1].currentTime).toBeGreaterThan(1);
    expect(els[1].volume).toBeCloseTo(LEVEL_GAIN[3]);
    advance(20_000);
    expect(live()).toHaveLength(1);
    expect(engine.ambienceKeys()).toEqual(["rain"]);
  });

  it("restarts a loop at once if the seam was missed", () => {
    const { engine, els } = setup();
    engine.startAmbience("rain", "rain.mp3", 2);
    els[0].fire("ended");
    expect(els).toHaveLength(2);
    expect(els[1].paused).toBe(false);
  });

  it("mixes several ambiences with their own levels, up to the maximum", () => {
    const { engine, els, advance } = setup();
    engine.ambienceVolume = 0.5;
    engine.startAmbience("rain", "rain.mp3", 1);
    engine.startAmbience("fire", "fire.mp3", 3);
    advance(2100);
    expect(els[0].volume).toBeCloseTo(0.25 * LEVEL_GAIN[1]);
    expect(els[1].volume).toBeCloseTo(0.25 * LEVEL_GAIN[3]);
    engine.setAmbienceLevel("rain", 3);
    engine.tick();
    expect(els[0].volume).toBeCloseTo(0.25);
    for (let i = 2; i < MAX_AMBIENCES; i++) expect(engine.startAmbience(`a${i}`, "x.mp3", 2)).toBe(true);
    expect(engine.startAmbience("one-too-many", "x.mp3", 2)).toBe(false);
  });

  it("fades an ambience out when stopped, and can turn it back on meanwhile", () => {
    const { engine, advance, live } = setup();
    engine.startAmbience("rain", "rain.mp3", 2);
    advance(2000);
    engine.stopAmbience("rain");
    expect(engine.ambienceKeys()).toEqual([]);
    advance(1000);
    engine.startAmbience("rain", "rain.mp3", 2);
    expect(engine.ambienceKeys()).toEqual(["rain"]);
    advance(2100);
    expect(live()).toHaveLength(1);
    engine.stopAllAmbiences();
    advance(2100);
    expect(live()).toHaveLength(0);
    expect(engine.ambienceKeys()).toEqual([]);
  });

  it("previews one ambience at a time, without looping and without touching the music", () => {
    const { engine, els, log, advance, live } = setup();
    engine.playMusic("song", "song.mp3");
    engine.playPreview("p1", "p1.mp3");
    engine.playPreview("p2", "p2.mp3");
    advance(500);
    expect(live().map((e) => e.src)).toEqual(["song.mp3", "p2.mp3"]);
    els[2].duration = 1;
    advance(700);
    expect(log).toContain("previewEnded:p2");
    expect(engine.previewPlayhead()).toBeNull();
    expect(live().map((e) => e.src)).toEqual(["song.mp3"]);
  });

  it("turns a saved preview into a loop that continues where the preview was", () => {
    const { engine, advance, live } = setup();
    engine.playPreview("rain", "https://x/rain.mp3");
    advance(3000);
    engine.adoptPreview("rain", "file:///rain.mp3", 2);
    expect(engine.previewPlayhead()).toBeNull();
    expect(engine.ambienceKeys()).toEqual(["rain"]);
    const loop = live().find((e) => e.src === "file:///rain.mp3")!;
    expect(loop.currentTime).toBeCloseTo(3, 1);
    advance(800);
    expect(live().map((e) => e.src)).toEqual(["file:///rain.mp3"]);
  });

  it("reports errors per channel", () => {
    const { engine, els, log } = setup();
    engine.playMusic("m", "m.mp3");
    engine.startAmbience("a", "a.mp3", 2);
    els[0].fire("error");
    els[1].fire("error");
    expect(log).toEqual(["error:music:m", "error:ambience:a"]);
    expect(engine.ambienceKeys()).toEqual([]);
  });
});
