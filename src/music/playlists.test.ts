import { describe, expect, it } from "vitest";
import type { TrackRef } from "./catalog";
import { ambiencesOf, movedTrack, musicOf, nextPlayable, parsePlaylists, roleOf, shuffled, withoutTrack, withTrack, type MusicPlaylist } from "./playlists";

const ref = (id: string, role: "music" | "ambience" = "music"): TrackRef => ({ id, source: "tta", title: id, artist: "", url: `https://x/${id}.mp3`, durationMs: null, image: null, role });
const pl = (...tracks: TrackRef[]): MusicPlaylist => ({ id: "p", name: "P", tracks });

describe("playlists", () => {
  it("parses tolerantly", () => {
    const parsed = parsePlaylists([
      { id: "a", name: "Tavern", tracks: [ref("t1"), ref("t1"), { id: "bad" }] },
      { id: "a", name: "dup" },
      { name: "no id" },
      { id: "b", name: "  ", tracks: "nope" },
    ]);
    expect(parsed).toEqual([
      { id: "a", name: "Tavern", tracks: [ref("t1")] },
      { id: "b", name: "Playlist", tracks: [] },
    ]);
    expect(parsePlaylists(undefined)).toEqual([]);
  });

  it("adds without duplicates, removes and moves", () => {
    let p = withTrack(withTrack(withTrack(pl(), ref("a")), ref("b")), ref("a"));
    p = withTrack(p, ref("c"));
    expect(p.tracks.map((t) => t.id)).toEqual(["a", "b", "c"]);
    expect(movedTrack(p, "c", "a").tracks.map((t) => t.id)).toEqual(["c", "a", "b"]);
    expect(movedTrack(p, "a", null).tracks.map((t) => t.id)).toEqual(["b", "c", "a"]);
    expect(withoutTrack(p, "b").tracks.map((t) => t.id)).toEqual(["a", "c"]);
  });

  it("splits music and ambiences by role, honoring the DM's overrides", () => {
    const p = pl(ref("song"), ref("rain", "ambience"), ref("drums"));
    const overrides = { drums: "ambience" as const };
    expect(musicOf(p, overrides).map((t) => t.id)).toEqual(["song"]);
    expect(ambiencesOf(p, overrides).map((t) => t.id)).toEqual(["rain", "drums"]);
    expect(roleOf(ref("rain", "ambience"), { rain: "music" })).toBe("music");
  });

  it("finds the next playable track, skipping ones not downloaded yet", () => {
    const order = ["a", "b", "c", "d"];
    const ready = (id: string) => id !== "b";
    expect(nextPlayable(order, 0, 1, "off", ready)).toBe(2);
    expect(nextPlayable(order, 3, 1, "off", ready)).toBeNull();
    expect(nextPlayable(order, 3, 1, "all", ready)).toBe(0);
    expect(nextPlayable(order, 2, -1, "all", ready)).toBe(0);
    expect(nextPlayable(order, 0, -1, "all", ready)).toBe(3);
    expect(nextPlayable(order, 2, 1, "one", ready)).toBe(2);
    expect(nextPlayable(order, -1, 1, "off", ready)).toBe(0);
    expect(nextPlayable(order, 0, 1, "all", () => false)).toBeNull();
  });

  it("shuffles every item exactly once", () => {
    let seed = 1;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const s = shuffled(["a", "b", "c", "d", "e"], random);
    expect([...s].sort()).toEqual(["a", "b", "c", "d", "e"]);
  });
});
