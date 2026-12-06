import { describe, expect, it } from "vitest";
import { fromBbc, fromFreesound, fromIncompetech, fromJamendo, fromOpenGameArt, fromTabletopAudio, parseLength, parseRef, searchTracks, ttaRole } from "./catalog";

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

  it("reads BBC Sound Effects results as ambience with a short title", () => {
    const t = fromBbc({
      total: 290,
      results: [
        { id: "07005210", description: "Heavy rain, on turf and trees.", duration: 367922.744, tags: ["rain", "turf"], categories: [{ className: "Nature" }], additionalMetadata: { cdName: "Heavy Rain" } },
        { id: "NHU05072086", description: "Heavy shower in Silk Wood Woodland, wind increasing. Flycatcher calls as the rain eases.", duration: 117260, tags: ["rain"], additionalMetadata: { recordist: "David Tombs" } },
        { id: "../bad", description: "x" },
      ],
    });
    expect(t.map((x) => [x.id, x.title, x.artist, x.role, x.durationMs])).toEqual([
      ["bbc:07005210", "Heavy rain, on turf and trees", "", "ambience", 367923],
      ["bbc:NHU05072086", "Heavy shower in Silk Wood Woodland, wind increasing", "David Tombs", "ambience", 117260],
    ]);
    expect(t[0].url).toBe("https://sound-effects-media.bbcrewind.co.uk/mp3/07005210.mp3");
    expect(t[0].tags).toContain("Nature");
  });

  it("reads OpenGameArt's search page", () => {
    const row = (slug: string, title: string, mp3: string) =>
      `<div class="views-row views-row-1 art-previews-inline"><div class="field-item even" property="dc:title"><span class="art-preview-title"><a href="/content/${slug}">${title}</a></span></div><div class='play-button' data-ogg-url='https://opengameart.org/sites/default/files/x.ogg' data-mp3-url='${mp3}'></div></div>`;
    const html = `<html><div class="view-content">${row("the-rowdy-tavern", "The Rowdy Tavern", "https://opengameart.org/sites/default/files/The%20Rowdy%20Tavern.mp3")}${row("oves-pack", "Ove&#039;s Pack &amp; More", "https://opengameart.org/sites/default/files/audio_preview/a.ogg.mp3")}${row("no-audio", "Image", "")}</div></html>`;
    const t = fromOpenGameArt(html);
    expect(t.map((x) => [x.id, x.title, x.role])).toEqual([
      ["oga:the-rowdy-tavern", "The Rowdy Tavern", "music"],
      ["oga:oves-pack", "Ove's Pack & More", "music"],
    ]);
    expect(t[0]).toMatchObject({ url: "https://opengameart.org/sites/default/files/The%20Rowdy%20Tavern.mp3", page: "https://opengameart.org/content/the-rowdy-tavern" });
    expect(fromOpenGameArt("<html>nothing</html>")).toEqual([]);
  });

  it("reads Jamendo results as music", () => {
    const t = fromJamendo({
      headers: { status: "success" },
      results: [
        { id: "168", name: "Knights", duration: 183, artist_name: "Bard", album_name: "Quest", image: "https://img/1.jpg", audio: "https://prod-1.storage.jamendo.com/?trackid=168&format=mp32", shareurl: "https://jamendo.com/track/168", license_ccurl: "http://creativecommons.org/licenses/by-sa/3.0/", musicinfo: { tags: { genres: ["medieval"], vartags: ["epic"], instruments: ["lute"] } } },
        { id: "9", name: "No audio" },
      ],
    });
    expect(t).toEqual([
      expect.objectContaining({ id: "jamendo:168", title: "Knights", artist: "Bard", durationMs: 183_000, role: "music", license: "CC BY-SA", tags: ["medieval", "epic", "lute"] }),
    ]);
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
    // The DM's own files have a placeholder URL; other sources must be https.
    expect(parseRef({ id: "local:Liberi Fatali~14", source: "local", url: "local://audio.mp3", title: "Liberi Fatali" })?.source).toBe("local");
    expect(parseRef({ id: "tta:1", source: "tta", url: "local://audio.mp3" })).toBeNull();
    expect(parseRef({ id: "x", source: "local", url: "https://x/a.mp3" })).toBeNull();
    expect(parseRef({ id: "x", source: "tta", url: "file:///etc" })).toBeNull();
    expect(parseRef("nope")).toBeNull();
  });
});
