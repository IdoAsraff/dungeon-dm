import { beforeEach, describe, expect, it, vi } from "vitest";

const downloads: string[] = [];
let failDownload = false;
vi.mock("../lib/backend", () => ({
  backend: {
    updateSettings: async () => ({}),
    getSettings: async () => ({}),
    audioCached: async () => ({}),
    audioDownload: async (id: string) => {
      downloads.push(id);
      if (failDownload) throw new Error("offline");
      return { path: `/cache/${id}.mp3`, size: 100 };
    },
  },
  fileUrl: (p: string) => `file://${p}`,
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));

import type { TrackRef } from "./catalog";
import type { AudioLike } from "./engine";
import { useDownloads } from "./downloads";
import { createPlaylist, addToPlaylist } from "./library";
import { usePrefs } from "../lib/prefs";
import { useUi } from "../store/ui";
import {
  audioEngine,
  clearAmbiences,
  flipRole,
  loadMore,
  playPlaylist,
  playTrack,
  previewAmbience,
  runSearch,
  saveAndAdopt,
  skipNext,
  toggleAmbience,
  useFakeAudio,
  useMusic,
} from "./store";

class FakeAudio implements AudioLike {
  src = "";
  currentTime = 0;
  duration = 100;
  volume = 1;
  paused = true;
  preload = "";
  handlers: Record<string, (() => void)[]> = {};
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

let els: FakeAudio[] = [];
const live = () => els.filter((e) => e.src && !e.paused).map((e) => e.src);
const ref = (id: string, role: "music" | "ambience" = "music"): TrackRef => ({ id, source: "tta", title: id, artist: "", url: `https://net/${id}.mp3`, durationMs: null, image: null, role });
const cache = (...ids: string[]) => {
  const cached = { ...useDownloads.getState().cached };
  for (const id of ids) cached[id] = { path: `/cache/${id}.mp3`, size: 1 };
  useDownloads.setState({ cached });
};
const flush = () => new Promise((r) => setTimeout(r, 0));
const toast = () => useUi.getState().toast?.text ?? "";

beforeEach(() => {
  els = [];
  downloads.length = 0;
  failDownload = false;
  useFakeAudio(
    () => {
      const a = new FakeAudio();
      els.push(a);
      return a;
    },
    () => 0,
  );
  usePrefs.setState({ globalPlaylists: [], savedAmbiences: [], roleOverrides: {}, ambienceLevels: {}, musicTransition: "cut", freesoundKey: "" });
  useDownloads.setState({ cached: {}, pending: {}, failed: {} });
  useMusic.setState({ now: null, playing: false, ambiences: [], preview: null, shuffle: false, repeat: "all", open: null, query: "", filter: null });
});

describe("music store", () => {
  it("plays a playlist's downloaded tracks in order, skipping the rest, and wraps around", () => {
    const key = createPlaylist("global", "Tavern");
    for (const id of ["a", "b", "c"]) addToPlaylist(key, ref(id));
    useDownloads.setState({ cached: {}, pending: {} });
    cache("a", "c");
    playPlaylist(key);
    expect(live()).toEqual(["file:///cache/a.mp3"]);
    els.at(-1)!.fire("ended");
    expect(useMusic.getState().now?.ref.id).toBe("c");
    skipNext();
    expect(useMusic.getState().now?.ref.id).toBe("a");
  });

  it("downloads a playlist that isn't on this computer instead of playing", () => {
    const key = createPlaylist("global", "Battle");
    addToPlaylist(key, ref("x"));
    useDownloads.setState({ cached: {}, pending: {} });
    downloads.length = 0;
    playPlaylist(key);
    expect(live()).toEqual([]);
    expect(downloads).toEqual(["x"]);
    expect(toast()).toMatch(/Downloading Battle/);
  });

  it("streams a single track, and downloads it when streaming fails", async () => {
    playTrack(ref("song"));
    expect(live()).toEqual(["https://net/song.mp3"]);
    expect(useMusic.getState().now?.streaming).toBe(true);
    els[0].fire("error");
    expect(useMusic.getState().now?.loading).toBe(true);
    await flush();
    expect(live()).toEqual(["file:///cache/song.mp3"]);
    expect(useMusic.getState().now).toMatchObject({ streaming: false, loading: false });
  });

  it("turns downloaded ambiences on and off; others are downloaded first", async () => {
    toggleAmbience(ref("rain", "ambience"));
    expect(useMusic.getState().ambiences).toEqual([]);
    expect(downloads).toEqual(["rain"]);
    await flush();
    toggleAmbience(ref("rain", "ambience"));
    expect(useMusic.getState().ambiences.map((a) => a.id)).toEqual(["rain"]);
    expect(live()).toEqual(["file:///cache/rain.mp3"]);
    toggleAmbience(ref("rain", "ambience"));
    expect(useMusic.getState().ambiences).toEqual([]);
  });

  it("plays at most 8 ambiences", () => {
    const ids = Array.from({ length: 9 }, (_, i) => `a${i}`);
    cache(...ids);
    for (const id of ids) toggleAmbience(ref(id, "ambience"));
    expect(useMusic.getState().ambiences).toHaveLength(8);
    expect(toast()).toMatch(/Up to 8/);
    clearAmbiences();
    expect(useMusic.getState().ambiences).toEqual([]);
    expect(audioEngine().ambienceKeys()).toEqual([]);
  });

  it("previews an ambience; saving it turns it into a loop that keeps playing", async () => {
    playTrack(ref("song"));
    previewAmbience(ref("wind", "ambience"));
    expect(live()).toEqual(["https://net/song.mp3", "https://net/wind.mp3"]);
    els[1].currentTime = 12;
    saveAndAdopt(ref("wind", "ambience"));
    expect(useMusic.getState().preview?.saving).toBe(true);
    expect(usePrefs.getState().savedAmbiences.map((a) => a.id)).toEqual(["wind"]);
    await flush();
    expect(useMusic.getState().preview).toBeNull();
    expect(useMusic.getState().ambiences.map((a) => a.id)).toEqual(["wind"]);
    const loop = els.find((e) => e.src === "file:///cache/wind.mp3")!;
    expect(loop.currentTime).toBe(12);
    expect(live()).toContain("https://net/song.mp3");
  });

  it("a second preview replaces the first", () => {
    previewAmbience(ref("p1", "ambience"));
    previewAmbience(ref("p2", "ambience"));
    expect(useMusic.getState().preview?.ref.id).toBe("p2");
    expect(audioEngine().previewPlayhead()?.key).toBe("p2");
  });

  it("switching an ambience that is on to music turns it off", () => {
    cache("drums");
    toggleAmbience(ref("drums", "ambience"));
    flipRole(ref("drums", "ambience"));
    expect(usePrefs.getState().roleOverrides).toEqual({ drums: "music" });
    expect(useMusic.getState().ambiences).toEqual([]);
    flipRole(ref("drums", "ambience"));
    expect(usePrefs.getState().roleOverrides).toEqual({});
  });

  it("adding an ambience to a playlist also saves it", () => {
    const key = createPlaylist("global", "Cave");
    addToPlaylist(key, ref("drip", "ambience"));
    expect(usePrefs.getState().savedAmbiences.map((a) => a.id)).toEqual(["drip"]);
    expect(downloads).toContain("drip");
  });

  it("asks for a key only for sources that need one, and only when their kind is wanted", async () => {
    usePrefs.setState({ jamendoKey: "" });
    (globalThis as { __musicFetch?: unknown }).__musicFetch = async () => new Response(JSON.stringify({ results: [] }));
    await runSearch("rain", "music", null);
    expect(useMusic.getState().live.freesound.status).toBe("idle");
    expect(useMusic.getState().live.jamendo.status).toBe("nokey");
    expect(useMusic.getState().live.oga.status).toBe("ok");
    expect(useMusic.getState().live.bbc.status).toBe("idle");
    await runSearch("rain", null, null);
    expect(useMusic.getState().live.freesound.status).toBe("nokey");
    expect(useMusic.getState().live.bbc.status).toBe("ok");
    expect(useMusic.getState().center).toBe("search");
  });

  it("loads more pages of a live source", async () => {
    const offsets: string[] = [];
    usePrefs.setState({ jamendoKey: "k" });
    (globalThis as { __musicFetch?: unknown }).__musicFetch = async (url: string) => {
      const p = new URL(url).searchParams;
      if (!url.startsWith("https://api.jamendo.com/")) return new Response(JSON.stringify({ results: [] }));
      offsets.push(p.get("offset")!);
      const offset = Number(p.get("offset"));
      const results = Array.from({ length: Math.min(50, 70 - offset) }, (_, i) => ({ id: offset + i, name: `S${offset + i}`, audio: "https://x/a.mp3" }));
      return new Response(JSON.stringify({ headers: { status: "success", results_fullcount: 70 }, results }));
    };
    await runSearch("pub", "music", "jamendo");
    expect(useMusic.getState().live.jamendo).toMatchObject({ more: true, page: 0 });
    await loadMore("jamendo");
    expect(offsets).toEqual(["0", "50"]);
    expect(useMusic.getState().live.jamendo.tracks).toHaveLength(70);
    expect(useMusic.getState().live.jamendo.more).toBe(false);
  });

  it("filters by source; picking a live source browses it even without a query", async () => {
    const calls: string[] = [];
    (globalThis as { __musicFetch?: unknown }).__musicFetch = async (url: string) => (calls.push(url), new Response("<html></html>"));
    await runSearch("", null, "oga");
    expect(useMusic.getState().center).toBe("search");
    expect(calls.some((u) => u.startsWith("https://opengameart.org/art-search-advanced?keys=&"))).toBe(true);
    expect(useMusic.getState().live.bbc.status).toBe("idle");
    expect(useMusic.getState().results).toEqual([]);
  });
});
