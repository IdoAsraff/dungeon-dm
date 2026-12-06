/**
 * Tracks from the online sources (Tabletop Audio, Incompetech, BBC Sound Effects,
 * OpenGameArt, Freesound, Jamendo): their common
 * shape, converting each source's data to it, and searching them. Pure functions.
 */

export type SourceId = "tta" | "incompetech" | "bbc" | "oga" | "freesound" | "jamendo" | "local";
export type Role = "music" | "ambience";

/** A track as saved in playlists and the saved-ambience list. */
export interface TrackRef {
  /** "<source>:<id in that source>", e.g. "tta:536". */
  id: string;
  source: SourceId;
  title: string;
  artist: string;
  /** The audio file to stream or download. */
  url: string;
  durationMs: number | null;
  image: string | null;
  /** What the source says it is (the DM can flip it: `roleOverrides` in prefs). */
  role: Role;
}

/** A search result: a TrackRef plus what is only needed for searching and credits. */
export interface Track extends TrackRef {
  tags: string[];
  description: string;
  /** The track's page on the source's site. */
  page: string | null;
  license: string;
}

export const SOURCES: Record<SourceId, { name: string; site: string; credit: string }> = {
  tta: {
    name: "Tabletop Audio",
    site: "https://tabletopaudio.com",
    credit: "Ambiences and music by Tabletop Audio (tabletopaudio.com), CC BY-NC-ND 4.0.",
  },
  incompetech: {
    name: "Incompetech",
    site: "https://incompetech.com",
    credit: "Music by Kevin MacLeod (incompetech.com), CC BY 4.0.",
  },
  bbc: {
    name: "BBC Sound Effects",
    site: "https://sound-effects.bbcrewind.co.uk",
    credit: "Sound effects © BBC (sound-effects.bbcrewind.co.uk), RemArc licence: personal, educational and research use only.",
  },
  oga: {
    name: "OpenGameArt",
    site: "https://opengameart.org",
    credit: "Music from OpenGameArt (opengameart.org) by its authors, each under the license on its page.",
  },
  freesound: {
    name: "Freesound",
    site: "https://freesound.org",
    credit: "Sounds from Freesound (freesound.org) by their authors, each under its own Creative Commons license.",
  },
  local: {
    name: "My files",
    site: "",
    credit: "",
  },
  jamendo: {
    name: "Jamendo",
    site: "https://www.jamendo.com",
    credit: "Music from Jamendo (jamendo.com) by its artists, each under its own Creative Commons license.",
  },
};

const str = (v: unknown) => (typeof v === "string" ? v : "");
const strList = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** "00:05:07" or "5:07" -> ms. */
export function parseLength(s: string): number | null {
  const parts = s.trim().split(":").map(Number);
  if (!parts.length || parts.some((n) => !Number.isFinite(n))) return null;
  const secs = parts.reduce((acc, n) => acc * 60 + n, 0);
  return secs > 0 ? secs * 1000 : null;
}

/** Tabletop Audio's types that are mostly ambience (the rest has real music in it). */
export function ttaRole(type: string): Role {
  const t = type.toLowerCase().replace(/[^a-z+ ]/g, "").replace(/\s+/g, " ").trim();
  return t === "ambience" || t === "ambience + minimal music" || t === "ambience minimal music" ? "ambience" : "music";
}

/** tabletopaudio.com/tta_data -> tracks. */
export function fromTabletopAudio(data: unknown): Track[] {
  const tracks = (data as { tracks?: unknown })?.tracks;
  if (!Array.isArray(tracks)) return [];
  const out: Track[] = [];
  for (const t of tracks) {
    const url = str(t?.link);
    const title = str(t?.track_title).trim();
    if (!url.startsWith("https://") || !title || t?.key === undefined) continue;
    const type = str(t.track_type);
    out.push({
      id: `tta:${t.key}`,
      source: "tta",
      title,
      artist: "Tabletop Audio",
      url,
      durationMs: null,
      image: str(t.small_image) || null,
      role: ttaRole(type),
      tags: [...strList(t.tags), ...strList(t.track_genre).flatMap((g) => g.split(",").map((x) => x.trim())), type].filter(Boolean),
      description: str(t.flavor_text),
      page: "https://tabletopaudio.com",
      license: "CC BY-NC-ND 4.0",
    });
  }
  // Newest first (higher keys are newer).
  return out.sort((a, b) => Number(b.id.slice(4)) - Number(a.id.slice(4)));
}

const INCOMPETECH_MP3 = "https://incompetech.com/music/royalty-free/mp3-royaltyfree/";

/** incompetech.com/music/royalty-free/pieces.json -> tracks. */
export function fromIncompetech(data: unknown): Track[] {
  if (!Array.isArray(data)) return [];
  const out: Track[] = [];
  const seen = new Set<string>();
  for (const p of data) {
    const file = str(p?.filename);
    const title = str(p?.title).trim();
    if (!file || !title || !/\.mp3$/i.test(file) || seen.has(file)) continue;
    seen.add(file);
    const split = (s: unknown) =>
      str(s)
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
    out.push({
      id: `incompetech:${file.replace(/\.mp3$/i, "")}`,
      source: "incompetech",
      title,
      artist: "Kevin MacLeod",
      url: INCOMPETECH_MP3 + encodeURIComponent(file),
      durationMs: parseLength(str(p.length)),
      image: null,
      role: "music",
      tags: [...split(p.feel), ...split(p.instruments)],
      description: str(p.description),
      page: p.isrc ? `https://incompetech.com/music/royalty-free/index.html?isrc=${encodeURIComponent(str(p.isrc))}` : "https://incompetech.com",
      license: "CC BY 4.0",
    });
  }
  return out;
}

/** One page of Freesound's text search -> tracks (they are ambience by default). */
export function fromFreesound(data: unknown): Track[] {
  const results = (data as { results?: unknown })?.results;
  if (!Array.isArray(results)) return [];
  const out: Track[] = [];
  for (const r of results) {
    const previews = r?.previews ?? {};
    const url = str(previews["preview-hq-mp3"]) || str(previews["preview-hq-ogg"]) || str(previews["preview-lq-mp3"]);
    if (!url.startsWith("https://") || r?.id === undefined) continue;
    const license = str(r.license);
    out.push({
      id: `freesound:${r.id}`,
      source: "freesound",
      title: str(r.name).replace(/\.(wav|mp3|ogg|flac|aiff?|m4a)$/i, "").replace(/[_]+/g, " ").trim() || `Sound ${r.id}`,
      artist: str(r.username),
      url,
      durationMs: typeof r.duration === "number" ? Math.round(r.duration * 1000) : null,
      image: null,
      role: "ambience",
      tags: strList(r.tags),
      description: str(r.description).slice(0, 300),
      page: str(r.url) || null,
      license: /publicdomain|zero/i.test(license) ? "CC0" : /by-nc/i.test(license) ? "CC BY-NC" : /by/i.test(license) ? "CC BY" : license,
    });
  }
  return out;
}

const BBC_MP3 = "https://sound-effects-media.bbcrewind.co.uk/mp3/";

/** A short title from a BBC description ("Heavy rain, on turf and trees." -> "Heavy rain, on turf and trees"). */
function bbcTitle(desc: string): string {
  const first = desc.split(/(?<=[.!?])\s/)[0].replace(/[.\s]+$/, "").trim();
  return first.length > 70 ? `${first.slice(0, 67).trimEnd()}…` : first;
}

/** BBC Sound Effects search results -> tracks (ambience by default). */
export function fromBbc(data: unknown): Track[] {
  const results = (data as { results?: unknown })?.results;
  if (!Array.isArray(results)) return [];
  const out: Track[] = [];
  for (const r of results) {
    const id = str(r?.id);
    const desc = str(r?.description).trim();
    if (!/^[A-Za-z0-9_-]+$/.test(id) || !desc) continue;
    const meta = r.additionalMetadata ?? {};
    out.push({
      id: `bbc:${id}`,
      source: "bbc",
      title: bbcTitle(desc),
      artist: str(meta.recordist),
      url: `${BBC_MP3}${id}.mp3`,
      durationMs: typeof r.duration === "number" && r.duration > 0 ? Math.round(r.duration) : null,
      image: null,
      role: "ambience",
      tags: [...strList(r.tags), ...(Array.isArray(r.categories) ? r.categories.map((c: { className?: unknown }) => str(c?.className)) : [])].filter(Boolean),
      description: desc,
      page: `https://sound-effects.bbcrewind.co.uk/search?q=${encodeURIComponent(id)}`,
      license: "BBC RemArc (personal use)",
    });
  }
  return out;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#039": "'", apos: "'", nbsp: " " };
const decodeHtml = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
    ENTITIES[e.toLowerCase()] ?? (e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : m),
  );

/**
 * OpenGameArt's music search page (HTML; there is no API) -> tracks. Each result row has
 * the title link and a play button with the MP3's URL.
 */
export function fromOpenGameArt(html: string): Track[] {
  const out: Track[] = [];
  const seen = new Set<string>();
  for (const row of html.split(/<div class="views-row\b/).slice(1)) {
    const title = /art-preview-title"><a href="\/content\/([^"]+)">([^<]+)<\/a>/.exec(row);
    const mp3 = /data-mp3-url='(https:\/\/opengameart\.org\/[^']+)'/.exec(row);
    if (!title || !mp3 || seen.has(title[1])) continue;
    seen.add(title[1]);
    out.push({
      id: `oga:${title[1]}`,
      source: "oga",
      title: decodeHtml(title[2]).replace(/\s+/g, " ").trim(),
      artist: "",
      url: decodeHtml(mp3[1]),
      durationMs: null,
      image: null,
      role: "music",
      tags: [],
      description: "",
      page: `https://opengameart.org/content/${title[1]}`,
      license: "see its page",
    });
  }
  return out;
}

/** Jamendo's track search -> tracks (music by default). */
export function fromJamendo(data: unknown): Track[] {
  const results = (data as { results?: unknown })?.results;
  if (!Array.isArray(results)) return [];
  const out: Track[] = [];
  for (const r of results) {
    const url = str(r?.audio);
    if (!url.startsWith("https://") || r?.id === undefined) continue;
    const tags = r.musicinfo?.tags ?? {};
    const lic = str(r.license_ccurl);
    out.push({
      id: `jamendo:${r.id}`,
      source: "jamendo",
      title: str(r.name).trim() || `Track ${r.id}`,
      artist: str(r.artist_name),
      url,
      durationMs: typeof r.duration === "number" && r.duration > 0 ? r.duration * 1000 : null,
      image: str(r.image) || str(r.album_image) || null,
      role: "music",
      tags: [...strList(tags.genres), ...strList(tags.vartags), ...strList(tags.instruments)],
      description: str(r.album_name),
      page: str(r.shareurl) || null,
      license: /by-nc/i.test(lic) ? "CC BY-NC" : /by-sa/i.test(lic) ? "CC BY-SA" : /by/i.test(lic) ? "CC BY" : lic || "CC",
    });
  }
  return out;
}

/** One of the DM's own files (added with 📁＋) as a searchable track. */
export function localTrack(ref: TrackRef): Track {
  return { ...ref, tags: [], description: "", page: null, license: "your file" };
}

export function toRef(t: TrackRef): TrackRef {
  return { id: t.id, source: t.source, title: t.title, artist: t.artist, url: t.url, durationMs: t.durationMs, image: t.image, role: t.role };
}

/** Reads a saved TrackRef, or null if it is unusable. */
export function parseRef(v: unknown): TrackRef | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const id = str(o.id);
  const url = str(o.url);
  const source = str(o.source) as SourceId;
  // The DM's own files have no download URL (`local://audio.<ext>`): they are added per computer.
  const urlOk = source === "local" ? url.startsWith("local://") && id.startsWith("local:") : url.startsWith("https://");
  if (!id || !urlOk || !(source in SOURCES)) return null;
  return {
    id,
    source,
    title: str(o.title) || id,
    artist: str(o.artist),
    url,
    durationMs: typeof o.durationMs === "number" && o.durationMs > 0 ? o.durationMs : null,
    image: str(o.image) || null,
    role: o.role === "ambience" ? "ambience" : "music",
  };
}

// ---- search ------------------------------------------------------------------------------

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

export function searchTerms(q: string): string[] {
  return norm(q)
    .split(/[^\p{L}\p{N}']+/u)
    .filter(Boolean);
}

/**
 * How well a track matches all the terms (0 = not every term matches). Title matches count
 * most, then tags (mood, instruments, places), then the description.
 */
export function matchScore(t: Track, terms: string[]): number {
  if (!terms.length) return 1;
  const title = norm(t.title);
  const titleWords = title.split(/[^\p{L}\p{N}']+/u);
  const tags = t.tags.map(norm);
  const desc = norm(`${t.description} ${t.artist}`);
  let score = 0;
  for (const term of terms) {
    let s = 0;
    if (titleWords.includes(term)) s = 12;
    else if (titleWords.some((w) => w.startsWith(term))) s = 9;
    else if (title.includes(term)) s = 6;
    if (tags.includes(term)) s = Math.max(s, 7);
    else if (tags.some((g) => g.split(/\s+/).some((w) => w.startsWith(term)))) s = Math.max(s, 5);
    if (!s && desc.includes(term)) s = 2;
    if (!s) return 0;
    score += s;
  }
  return score;
}

/** Tracks matching `q`, best first (an empty query keeps the catalog's order). */
export function searchTracks(tracks: Track[], q: string): Track[] {
  const terms = searchTerms(q);
  if (!terms.length) return tracks;
  return tracks
    .map((t, i) => ({ t, i, s: matchScore(t, terms) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.t);
}
