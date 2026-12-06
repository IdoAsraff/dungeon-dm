/**
 * Fetching the online sources: the Tabletop Audio and Incompetech catalogs (downloaded
 * whole, kept in localStorage and refreshed daily, then searched on this computer) and
 * Freesound's search API (live, needs the DM's own key).
 *
 * Requests go through Tauri's HTTP plugin (scoped to these URLs in
 * src-tauri/capabilities/default.json). Tests replace it with `window.__musicFetch`.
 */
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { fromFreesound, fromIncompetech, fromTabletopAudio, type Track } from "./catalog";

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

export class FreesoundError extends Error {}

/** One page of Freesound results for `q` (sounds of 8 seconds or more). */
export async function searchFreesound(q: string, key: string): Promise<Track[]> {
  const params = new URLSearchParams({
    query: q,
    fields: "id,name,tags,duration,previews,username,license,url,description",
    filter: "duration:[8 TO *]",
    page_size: "40",
    token: key,
  });
  let res: Response;
  try {
    res = await musicFetch(`https://freesound.org/apiv2/search/text/?${params}`);
  } catch {
    throw new FreesoundError("Freesound can't be reached (offline?).");
  }
  if (res.status === 401 || res.status === 403) throw new FreesoundError("Freesound didn't accept the key. Check it in ⚙ Sources & storage.");
  if (!res.ok) throw new FreesoundError(`Freesound search failed (HTTP ${res.status}).`);
  return fromFreesound(await res.json());
}
