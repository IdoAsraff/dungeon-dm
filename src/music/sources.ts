/**
 * Fetching the online sources: the Tabletop Audio and Incompetech catalogs (downloaded
 * whole, kept in localStorage and refreshed daily, then searched on this computer) and
 * the live searches: BBC Sound Effects, OpenGameArt (its search page; no API), Freesound
 * and Jamendo (these two need the DM's own key).
 *
 * Requests go through Tauri's HTTP plugin (scoped to these URLs in
 * src-tauri/capabilities/default.json). Tests replace it with `window.__musicFetch`.
 */
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { fromBbc, fromFreesound, fromIncompetech, fromJamendo, fromOpenGameArt, fromTabletopAudio, type Role, type Track } from "./catalog";

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

export function musicFetch(url: string, init?: RequestInit): Promise<Response> {
  const override = (globalThis as unknown as { __musicFetch?: Fetcher }).__musicFetch;
  return (override ?? (tauriFetch as Fetcher))(url, init);
}

export type CatalogId = "tta" | "incompetech";

const CATALOGS: Record<CatalogId, { url: string; parse: (data: unknown) => Track[] }> = {
  tta: { url: "https://tabletopaudio.com/tta_data", parse: fromTabletopAudio },
  incompetech: { url: "https://incompetech.com/music/royalty-free/pieces.json", parse: fromIncompetech },
};

const STORE_KEY = (id: CatalogId) => `dungeon-dm-catalog-v1-${id}`;
const MAX_AGE_MS = 24 * 3600_000;

interface Stored {
  at: number;
  tracks: Track[];
}

function readStored(id: CatalogId): Stored | null {
  try {
    const raw = localStorage.getItem(STORE_KEY(id));
    const s = raw ? (JSON.parse(raw) as Stored) : null;
    return s && Array.isArray(s.tracks) && typeof s.at === "number" ? s : null;
  } catch {
    return null;
  }
}

function writeStored(id: CatalogId, tracks: Track[]) {
  try {
    localStorage.setItem(STORE_KEY(id), JSON.stringify({ at: Date.now(), tracks }));
  } catch {
    // Storage full or blocked: the catalog is simply downloaded again next time.
  }
}

export interface CatalogResult {
  tracks: Track[];
  /** Where the tracks came from; "error" means none could be loaded. */
  status: "fresh" | "stored" | "error";
}

/**
 * A catalog: the stored copy right away if it is recent, else downloaded (falling back
 * to an old stored copy when offline).
 */
export async function loadCatalog(id: CatalogId, opts: { force?: boolean } = {}): Promise<CatalogResult> {
  const stored = readStored(id);
  if (stored && !opts.force && Date.now() - stored.at < MAX_AGE_MS) return { tracks: stored.tracks, status: "stored" };
  try {
    const res = await musicFetch(CATALOGS[id].url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const tracks = CATALOGS[id].parse(await res.json());
    if (!tracks.length) throw new Error("empty catalog");
    writeStored(id, tracks);
    return { tracks, status: "fresh" };
  } catch (e) {
    console.warn(`could not load the ${id} catalog`, e);
    return stored ? { tracks: stored.tracks, status: "stored" } : { tracks: [], status: "error" };
  }
}

/** A live source's search failed; the message is shown under its results. */
export class SourceError extends Error {}

export type LiveId = "bbc" | "oga" | "freesound" | "jamendo";

/** Sources searched online for every query (the catalogs are searched on this computer). */
/** One page of a live source's results. */
export interface LivePage {
  tracks: Track[];
  /** The source has more results (the "More" button). */
  more: boolean;
  /** The query the source really ran (BBC may use its own wording); later pages reuse it. */
  query: string;
}

export const LIVE_SOURCES: Record<LiveId, { role: Role; key?: "freesoundKey" | "jamendoKey"; search: (q: string, key: string, page: number) => Promise<LivePage> }> = {
  bbc: { role: "ambience", search: (q, _key, page) => searchBbc(q, page) },
  oga: { role: "music", search: (q, _key, page) => searchOpenGameArt(q, page) },
  freesound: { role: "ambience", key: "freesoundKey", search: searchFreesound },
  jamendo: { role: "music", key: "jamendoKey", search: searchJamendo },
};
export const LIVE_IDS = Object.keys(LIVE_SOURCES) as LiveId[];

async function get(url: string, init: RequestInit | undefined, name: string): Promise<Response> {
  try {
    return await musicFetch(url, init);
  } catch {
    throw new SourceError(`${name} can't be reached (offline?).`);
  }
}

const PAGE = 50;

/** Freesound (needs the DM's key): sounds of 8 seconds or more. `page` counts from 0. */
export async function searchFreesound(q: string, key: string, page = 0): Promise<LivePage> {
  const params = new URLSearchParams({
    query: q,
    fields: "id,name,tags,duration,previews,username,license,url,description",
    filter: "duration:[8 TO *]",
    page_size: String(PAGE),
    page: String(page + 1),
    token: key,
  });
  const res = await get(`https://freesound.org/apiv2/search/text/?${params}`, undefined, "Freesound");
  if (res.status === 401 || res.status === 403) throw new SourceError("Freesound didn't accept the key. Check it in ⚙.");
  if (res.status === 404 && page > 0) return { tracks: [], more: false, query: q };
  if (!res.ok) throw new SourceError(`Freesound search failed (HTTP ${res.status}).`);
  const data = await res.json();
  return { tracks: fromFreesound(data), more: !!data?.next, query: q };
}

/** BBC words for what D&D players call things (its descriptions are British and literal). */
const BBC_SYNONYMS: Record<string, string> = { tavern: "pub", inn: "pub", taverns: "pub", dungeon: "cave", forest: "woodland", campfire: "fire", battle: "battle crowd", market: "market crowd" };

/**
 * BBC Sound Effects (no key): 33,000 recordings, best for ambience. If nothing matches, the
 * first page tries BBC wording ("tavern" -> "pub"); later pages reuse the query that worked.
 */
export async function searchBbc(q: string, page = 0): Promise<LivePage> {
  const run = async (query: string): Promise<LivePage> => {
    const res = await get(
      "https://sound-effects-api.bbcrewind.co.uk/api/sfx/search",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ criteria: { from: page, size: PAGE, query } }) },
      "BBC Sound Effects",
    ); // ("from" is a page number, not an offset)
    if (!res.ok) throw new SourceError(`BBC Sound Effects search failed (HTTP ${res.status}).`);
    const data = await res.json();
    const total = typeof data?.total === "number" ? data.total : 0;
    return { tracks: fromBbc(data), more: (page + 1) * PAGE < total, query };
  };
  const first = await run(q);
  if (first.tracks.length || page > 0) return first;
  const alt = q
    .toLowerCase()
    .split(/\s+/)
    .map((w) => BBC_SYNONYMS[w] ?? w)
    .join(" ");
  return alt !== q.toLowerCase() ? run(alt) : first;
}

/** OpenGameArt's music (no key; read from its search page, most favorited first; 24 a page). */
export async function searchOpenGameArt(q: string, page = 0): Promise<LivePage> {
  const params = new URLSearchParams({ keys: q, "field_art_type_tid[]": "12", sort_by: "count", sort_order: "DESC" });
  if (page > 0) params.set("page", String(page));
  const res = await get(`https://opengameart.org/art-search-advanced?${params}`, undefined, "OpenGameArt");
  if (!res.ok) throw new SourceError(`OpenGameArt search failed (HTTP ${res.status}).`);
  const html = await res.text();
  return { tracks: fromOpenGameArt(html), more: /class="pager-next/.test(html), query: q };
}

/** Jamendo (needs the DM's free client id). */
export async function searchJamendo(q: string, key: string, page = 0): Promise<LivePage> {
  const params = new URLSearchParams({ client_id: key, format: "json", limit: String(PAGE), offset: String(page * PAGE), include: "musicinfo", audioformat: "mp32", fullcount: "true" });
  if (q.trim()) params.set("search", q);
  else (params.set("fuzzytags", "fantasy+medieval+epic"), params.set("order", "popularity_total"));
  const res = await get(`https://api.jamendo.com/v3.0/tracks/?${params}`, undefined, "Jamendo");
  if (!res.ok) throw new SourceError(`Jamendo search failed (HTTP ${res.status}).`);
  const data = await res.json();
  const head = data?.headers;
  if (head?.status === "failed") throw new SourceError(head.code === 5 ? "Jamendo didn't accept the key. Check it in ⚙." : `Jamendo: ${head.error_message || "search failed"}`);
  const tracks = fromJamendo(data);
  const full = typeof head?.results_fullcount === "number" ? head.results_fullcount : null;
  return { tracks, more: full !== null ? (page + 1) * PAGE < full : tracks.length >= PAGE, query: q };
}
