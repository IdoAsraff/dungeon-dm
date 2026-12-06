import { describe, expect, it } from "vitest";
import { fromFreesound, fromIncompetech, fromTabletopAudio, parseLength, parseRef, searchTracks, ttaRole } from "./catalog";

// Excerpts in the shape the real sources return.
const TTA = {
  tracks: [
    {
      key: 536,
      track_title: "Battle Cleric",
      track_type: "ambience + music",
      track_genre: ["music", "fantasy"],
      flavor_text: "A few well-chosen prayers can turn an army deadly.",
      link: "https://sounds.tabletopaudio.com/536_Battle_Cleric.mp3",
      small_image: "https://images.tabletopaudio.com/battle-cleric.jpg",
      tags: ["priest", "army", "battle"],
    },
    { key: 12, track_title: "Spider's Den", track_type: "ambience + minimal music", track_genre: ["fantasy"], flavor_text: "Webs.", link: "https://sounds.tabletopaudio.com/12_Spiders_Den.mp3", tags: ["cave", "spiders"] },
    { key: 7, track_title: "Bad link", track_type: "ambience", link: "http://insecure.mp3" },
  ],
};
const INCOMPETECH = [
  { title: "The Britons", filename: "The Britons.mp3", length: "00:05:07", instruments: "Lute, Recorder", description: "Tavern music like from the olden days.", feel: "Ren Faire, Medieval", isrc: "USUAN2600004" },
  { title: "Dark Fog", filename: "Dark Fog.mp3", length: "3:00", instruments: "Synth", description: "Creepy.", feel: "Dark, Eerie" },
  { title: "Dup", filename: "The Britons.mp3" },
];

describe("catalogs", () => {
  it("reads Tabletop Audio, newest first, with ambience-heavy types as ambience", () => {
    const t = fromTabletopAudio(TTA);
    expect(t.map((x) => [x.id, x.role])).toEqual([
      ["tta:536", "music"],
      ["tta:12", "ambience"],
    ]);
    expect(t[0].tags).toEqual(expect.arrayContaining(["army", "fantasy"]));
    expect(ttaRole("ambience")).toBe("ambience");
    expect(ttaRole("ambience, + minimal music")).toBe("ambience");
    expect(ttaRole("music + minimal ambience")).toBe("music");
    expect(fromTabletopAudio({ nope: 1 })).toEqual([]);
  });

  it("reads Incompetech with encoded file URLs and durations", () => {
    const t = fromIncompetech(INCOMPETECH);
    expect(t).toHaveLength(2);
    expect(t[0]).toMatchObject({
      id: "incompetech:The Britons",
      url: "https://incompetech.com/music/royalty-free/mp3-royaltyfree/The%20Britons.mp3",
      durationMs: 307_000,
      role: "music",
      artist: "Kevin MacLeod",
    });
    expect(parseLength("1:00:00")).toBe(3_600_000);
    expect(parseLength("x")).toBeNull();
  });

  it("reads Freesound results as ambience", () => {
    const t = fromFreesound({
      results: [
        { id: 42, name: "rain_on_roof.wav", username: "someone", duration: 61.5, license: "http://creativecommons.org/publicdomain/zero/1.0/", tags: ["rain"], previews: { "preview-hq-mp3": "https://cdn.freesound.org/previews/0/42-hq.mp3" } },
        { id: 43, name: "no preview" },
      ],
    });
    expect(t).toEqual([expect.objectContaining({ id: "freesound:42", title: "rain on roof", durationMs: 61_500, role: "ambience", license: "CC0" })]);
  });

  it("searches titles first, then tags, then descriptions; every word must match", () => {
    const all = [...fromTabletopAudio(TTA), ...fromIncompetech(INCOMPETECH)];
    expect(searchTracks(all, "tavern").map((t) => t.title)).toEqual(["The Britons"]);
    expect(searchTracks(all, "medieval lute").map((t) => t.title)).toEqual(["The Britons"]);
    expect(searchTracks(all, "spider").map((t) => t.title)).toEqual(["Spider's Den"]);
    expect(searchTracks(all, "dark").map((t) => t.title)).toEqual(["Dark Fog"]);
    expect(searchTracks(all, "battle army").map((t) => t.title)).toEqual(["Battle Cleric"]);
    expect(searchTracks(all, "battle dragons")).toEqual([]);
    expect(searchTracks(all, "  ")).toHaveLength(4);
  });

  it("reads saved track references tolerantly", () => {
    expect(parseRef({ id: "tta:1", source: "tta", url: "https://x/1.mp3", title: "One", role: "ambience", durationMs: -5 })).toEqual({
      id: "tta:1",
      source: "tta",
      title: "One",
      artist: "",
      url: "https://x/1.mp3",
      durationMs: null,
      image: null,
      role: "ambience",
    });
    expect(parseRef({ id: "x", source: "spotify", url: "https://x" })).toBeNull();
    expect(parseRef({ id: "x", source: "tta", url: "file:///etc" })).toBeNull();
    expect(parseRef("nope")).toBeNull();
  });
});
