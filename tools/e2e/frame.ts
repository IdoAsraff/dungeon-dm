/**
 * Boots the real app (src/main.tsx) in an iframe with the Tauri backend mocked.
 * The dungeon folder is the in-memory `top.__fs` built by fixture.mjs; the music sources
 * are fakes (`__musicFetch`) whose audio files fixture.mjs generates. Add a `case` below when
 * the app calls a new command.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { mockConvertFileSrc, mockIPC, mockWindows } from "@tauri-apps/api/mocks";

const DIR = "/tools/e2e/fx";
const label = new URLSearchParams(location.search).get("label")!;
mockWindows(label);
mockConvertFileSrc("macos");
// Asset URLs are plain paths, so Vite serves the fixture's images.
(window as any).__TAURI_INTERNALS__.convertFileSrc = (p: string) => p;
const top = window.top as any;
const fs: { dungeon: Record<string, string>; notes: Record<string, string>; attachments: string[] } = top.__fs;

// ---- fake music sources --------------------------------------------------------------
// Catalog audio URLs are https://e2e.test/audio/<file>; the <audio> elements actually load
// the short tones fixture.mjs wrote to fx/audio/. Downloads "copy" them into top.__audioCache.
const AUDIO = "https://e2e.test/audio/";
const incompetechFile = (url: string) =>
  ({ "The%20Britons.mp3": "music-a.wav", "Crusade.mp3": "music-b.wav", "Dark%20Fog.mp3": "music-c.wav" })[url.split("/").pop()!] ?? "music-a.wav";
/** Where a source URL's audio really is (the generated tones). */
const OGA_FILES = "https://opengameart.org/sites/default/files/";
const audioUrlFor = (url: string) =>
  url.startsWith(AUDIO)
    ? `${DIR}/audio/${url.slice(AUDIO.length)}`
    : url.startsWith(OGA_FILES)
      ? `${DIR}/audio/${url.slice(OGA_FILES.length)}`
      : url.startsWith("https://incompetech.com/")
        ? `${DIR}/audio/${incompetechFile(url)}`
        : url;
if (label === "dm") {
  const src = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "src")!;
  Object.defineProperty(HTMLMediaElement.prototype, "src", {
    get() {
      return src.get!.call(this);
    },
    set(v: string) {
      // Drivers can make streaming fail (like servers WebKit can't stream from).
      if (top.__failStreams && v.startsWith("https://")) v = `${DIR}/audio/missing.wav`;
      src.set!.call(this, audioUrlFor(v));
    },
  });
  top.__audioCache ??= {};
  top.__downloads ??= [];
  top.__openedSpotify ??= [];
  const tta = (key: number, title: string, type: string, tags: string[], file: string) => ({
    key,
    track_title: title,
    track_type: type,
    track_genre: ["fantasy"],
    flavor_text: `${title}.`,
    link: AUDIO + file,
    small_image: "",
    tags,
  });
  const catalogs: Record<string, unknown> = {
    "https://tabletopaudio.com/tta_data": {
      tracks: [
        tta(506, "Dragon's Hoard", "ambience + music", ["dragon", "battle", "treasure"], "music-c.wav"),
        tta(505, "Dungeon Depths", "ambience", ["dungeon", "drips", "cave"], "amb-loop.wav"),
        tta(504, "Tavern Brawl", "music + ambience", ["tavern", "fight"], "music-b.wav"),
        tta(503, "Crackling Hearth", "ambience", ["fire", "tavern", "inn"], "amb-b.wav"),
        tta(502, "Rainy Night", "ambience", ["rain", "storm", "night"], "amb-a.wav"),
        tta(501, "Goblin Warren", "ambience + minimal music", ["cave", "goblins"], "amb-c.wav"),
      ],
    },
    "https://incompetech.com/music/royalty-free/pieces.json": [
      { title: "The Britons", filename: "The Britons.mp3", length: "00:00:08", instruments: "Lute, Recorder", description: "Tavern music like from the olden days.", feel: "Medieval, Bright" },
      { title: "Crusade", filename: "Crusade.mp3", length: "00:00:08", instruments: "Drums, Brass", description: "Battle music.", feel: "Epic, Action" },
      { title: "Dark Fog", filename: "Dark Fog.mp3", length: "00:00:08", instruments: "Synth", description: "Creepy and slow.", feel: "Dark, Eerie" },
    ],
  };
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
  (window as any).__musicFetch = async (url: string, init?: RequestInit) => {
    top.__musicRequests = [...(top.__musicRequests ?? []), url];
    if (top.__offline) throw new TypeError("offline");
    const base = url.split("?")[0];
    if (catalogs[base]) {
      return json(catalogs[base]);
    }
    if (base === "https://freesound.org/apiv2/search/text/") {
      const q = new URL(url).searchParams;
      if (q.get("token") !== "good-key") return json({ detail: "Invalid token" }, 401);
      const results = [
        { id: 9001, name: "heavy_rain_on_tent.wav", username: "rainfan", duration: 30, license: "http://creativecommons.org/publicdomain/zero/1.0/", tags: ["rain", "tent"], previews: { "preview-hq-mp3": AUDIO + "amb-a.wav" } },
        { id: 9002, name: "cave drips.wav", username: "spelunker", duration: 20, license: "https://creativecommons.org/licenses/by/4.0/", tags: ["cave", "water"], previews: { "preview-hq-mp3": AUDIO + "amb-loop.wav" } },
      ].filter((r) => (q.get("query") ?? "").split(/\s+/).some((w) => r.tags.includes(w) || r.name.includes(w)));
      return json({ count: results.length, results });
    }
    if (base === "https://sound-effects-api.bbcrewind.co.uk/api/sfx/search") {
      const q = String(JSON.parse(String(init?.body ?? "{}"))?.criteria?.query ?? "");
      const all = [
        { id: "07005210", description: "Heavy rain, on turf and trees.", duration: 6000, tags: ["rain", "heavy"], additionalMetadata: {} },
        { id: "NHU0501", description: "Busy country pub. Chatter and glasses.", duration: 3000, tags: ["pub", "chatter"], additionalMetadata: { recordist: "A Recordist" } },
      ];
      const hits = all.filter((r) => !q || q.split(/\s+/).some((w) => r.tags.includes(w)));
      return json({ total: hits.length, results: hits });
    }
    if (base === "https://opengameart.org/art-search-advanced") {
      const q = new URL(url).searchParams.get("keys") ?? "";
      const row = (slug: string, title: string, file: string) =>
        `<div class="views-row"><span class="art-preview-title"><a href="/content/${slug}">${title}</a></span><div class='play-button' data-mp3-url='${OGA_FILES}${file}'></div></div>`;
      const rows = [row("the-rowdy-tavern", "The Rowdy Tavern", "music-b.wav"), row("battle-theme-a", "Battle Theme A", "music-c.wav")].filter((r) => !q || r.toLowerCase().includes(q.toLowerCase()));
      return new Response(`<html><div class="view-content">${rows.join("")}</div></html>`, { status: 200, headers: { "Content-Type": "text/html" } });
    }
    if (base === "https://api.jamendo.com/v3.0/tracks/") {
      const p = new URL(url).searchParams;
      if (p.get("client_id") !== "good-jamendo") return json({ headers: { status: "failed", code: 5, error_message: "Your credential is not authorized." }, results: [] });
      const q = (p.get("search") ?? "").toLowerCase();
      if (q === "pub") {
        // Many results, to page through (limit / offset / fullcount like the real API).
        const n = 60;
        const limit = Number(p.get("limit")), offset = Number(p.get("offset") ?? 0);
        const page = Array.from({ length: Math.max(0, Math.min(limit, n - offset)) }, (_, i) => ({ id: String(1000 + offset + i), name: `Pub Song ${offset + i + 1}`, duration: 8, artist_name: "Bard", audio: AUDIO + "music-a.wav" }));
        return json({ headers: { status: "success", results_fullcount: n }, results: page });
      }
      const all = [{ id: "168", name: "Knightly Feast", duration: 8, artist_name: "Bard Collective", audio: AUDIO + "music-a.wav", shareurl: "https://jamendo.com/track/168", license_ccurl: "http://creativecommons.org/licenses/by/3.0/", musicinfo: { tags: { genres: ["medieval"], vartags: ["feast", "tavern"] } } }];
      return json({ headers: { status: "success" }, results: all.filter((t) => !q || t.musicinfo.tags.vartags.some((v) => q.includes(v)) || t.name.toLowerCase().includes(q)) });
    }
    if (base === "https://open.spotify.com/oembed") return json({ title: "Fake Spotify Mix", type: "rich" });
    return new Response("not found", { status: 404 });
  };
}

const listeners = new Map<string, number[]>();
(window as any).__deliver = (event: string, payload: unknown) => {
  for (const h of listeners.get(event) ?? []) (window as any).__TAURI_INTERNALS__.runCallback(h, { event, id: h, payload });
};
top.__settings ??= {
  recentDungeons: [DIR],
  dmMonitor: null,
  playerMonitor: null,
  playerFullscreen: false,
};

const folders = () => [...new Set(Object.keys(fs.notes).flatMap((p) => p.split("/").slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join("/"))))];

mockIPC(async (cmd, args: any) => {
  top.__calls.push(cmd);
  switch (cmd) {
    case "plugin:event|listen":
      listeners.set(args.event, [...(listeners.get(args.event) ?? []), args.handler]);
      return args.handler;
    case "plugin:event|emit":
      top.__bus(args.event, args.payload);
      return null;
    case "load_dungeon":
      return { ...fs.dungeon };
    case "dungeon_exists":
      return true;
    case "load_notes":
      return { files: { ...fs.notes }, folders: folders(), attachments: fs.attachments };
    case "read_text":
      return fs.dungeon[args.path] ?? null;
    case "save_files":
      // Drivers can make saving slow (e.g. to test quitting while a save is running).
      if (top.__saveDelayMs) await new Promise((r) => setTimeout(r, top.__saveDelayMs));
      top.__saved.push(args.writes);
      for (const [p, c] of Object.entries(args.writes as Record<string, string>)) {
        fs.dungeon[p] = c;
        if (p.startsWith("notes/")) fs.notes[p.slice(6)] = c;
      }
      for (const p of (args.deletes ?? []) as string[]) {
        delete fs.dungeon[p];
        if (p.startsWith("notes/")) delete fs.notes[p.slice(6)];
      }
      return null;
    case "get_settings":
      return top.__settings;
    case "update_settings":
      Object.assign(top.__settings, args.patch);
      return top.__settings;
    case "quit_app":
      top.__quit = (top.__quit ?? 0) + 1;
      return null;
    case "open_spotify_link":
      top.__openedSpotify.push(args.uri);
      return null;
    case "audio_cached": {
      const out: Record<string, unknown> = {};
      for (const i of args.items) if (top.__audioCache[i.id]) out[i.id] = top.__audioCache[i.id];
      return out;
    }
    case "audio_download": {
      top.__downloads.push(args.id);
      if (top.__audioCache[args.id]) return top.__audioCache[args.id];
      // Progress events over `__downloadMs` (default 600ms), like the real backend.
      const ms = top.__downloadMs ?? 600;
      const total = 1_500_000;
      for (let i = 1; i <= 4; i++) {
        await new Promise((r) => setTimeout(r, ms / 4));
        if (top.__downloadsFail) throw "download failed: offline";
        (window as any).__deliver("audio:progress", { id: args.id, received: (total * i) / 4, total });
      }
      return (top.__audioCache[args.id] = { path: audioUrlFor(args.url), size: total });
    }
    case "plugin:dialog|open":
      // The file picker: drivers set the paths it "picks".
      return top.__pickFiles ?? null;
    case "audio_import": {
      const added = [];
      const errors = [];
      for (const p of args.paths as string[]) {
        const file = p.split("/").pop()!;
        const m = /^(.*)\.(mp3|wav|m4a|flac|ogg)$/i.exec(file);
        if (!m) {
          errors.push(`${file} is not an audio file this app can play`);
          continue;
        }
        const size = 128044;
        const a = { id: `local:${m[1]}~${size}`, url: `local://audio.${m[2].toLowerCase()}`, name: m[1], path: `${DIR}/audio/music-c.wav`, size };
        top.__audioCache[a.id] = { path: a.path, size };
        added.push(a);
      }
      return { added, errors };
    }
    case "audio_remove":
      for (const i of args.items) delete top.__audioCache[i.id];
      return null;
    case "audio_probe":
      return args.urls.map(() => 1_500_000);
    case "audio_usage": {
      const files = Object.values(top.__audioCache) as { size: number }[];
      return { files: files.length, bytes: files.reduce((a, f) => a + f.size, 0) };
    }
    case "audio_prune": {
      const keep = new Set(args.keep.map((i: { id: string }) => i.id));
      let files = 0;
      let bytes = 0;
      for (const [id, f] of Object.entries(top.__audioCache) as [string, { size: number }][])
        if (!keep.has(id)) (files++, (bytes += f.size), delete top.__audioCache[id]);
      return { files, bytes };
    }
    default:
      // list_monitors, show_player_window, notes_move/trash, import_asset, ... are no-ops here.
      return null;
  }
});

await import("../../src/main.tsx");
