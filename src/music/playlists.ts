/**
 * Playlists: named lists of tracks (music and ambiences), either in the dungeon
 * (`dungeon.json` → musicPlaylists) or global (app settings). Pure list operations.
 */
import { parseRef, type Role, type TrackRef } from "./catalog";

export interface MusicPlaylist {
  id: string;
  name: string;
  /** Music tracks in play order, and the playlist's ambiences (by their role). */
  tracks: TrackRef[];
}

export type Scope = "dungeon" | "global";

export interface PlaylistKey {
  scope: Scope;
  id: string;
}

export type RoleOverrides = Record<string, Role>;

/** The role the DM chose for a track, or the source's. */
export function roleOf(ref: { id: string; role: Role }, overrides: RoleOverrides): Role {
  return overrides[ref.id] ?? ref.role;
}

/** Reads saved playlists tolerantly (bad entries are dropped, duplicates removed). */
export function parsePlaylists(v: unknown): MusicPlaylist[] {
  if (!Array.isArray(v)) return [];
  const out: MusicPlaylist[] = [];
  const ids = new Set<string>();
  for (const p of v) {
    if (!p || typeof p !== "object" || typeof p.id !== "string" || !p.id || ids.has(p.id)) continue;
    ids.add(p.id);
    out.push({ id: p.id, name: typeof p.name === "string" && p.name.trim() ? p.name : "Playlist", tracks: parseRefs(p.tracks) });
  }
  return out;
}

export function parseRefs(v: unknown): TrackRef[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: TrackRef[] = [];
  for (const x of v) {
    const r = parseRef(x);
    if (r && !seen.has(r.id)) (seen.add(r.id), out.push(r));
  }
  return out;
}

export function withTrack(p: MusicPlaylist, ref: TrackRef): MusicPlaylist {
  return p.tracks.some((t) => t.id === ref.id) ? p : { ...p, tracks: [...p.tracks, ref] };
}

export function withoutTrack(p: MusicPlaylist, id: string): MusicPlaylist {
  return { ...p, tracks: p.tracks.filter((t) => t.id !== id) };
}

/** Moves track `id` to just before `beforeId` (or to the end when null). */
export function movedTrack(p: MusicPlaylist, id: string, beforeId: string | null): MusicPlaylist {
  const t = p.tracks.find((x) => x.id === id);
  if (!t || id === beforeId) return p;
  const rest = p.tracks.filter((x) => x.id !== id);
  const at = beforeId === null ? rest.length : rest.findIndex((x) => x.id === beforeId);
  rest.splice(at < 0 ? rest.length : at, 0, t);
  return { ...p, tracks: rest };
}

/** The music tracks of a playlist, in order. */
export function musicOf(p: MusicPlaylist, overrides: RoleOverrides): TrackRef[] {
  return p.tracks.filter((t) => roleOf(t, overrides) === "music");
}

export function ambiencesOf(p: MusicPlaylist, overrides: RoleOverrides): TrackRef[] {
  return p.tracks.filter((t) => roleOf(t, overrides) === "ambience");
}

// ---- playing a playlist ------------------------------------------------------------------

export type Repeat = "off" | "all" | "one";

/** Fisher–Yates with an injectable random (tests). */
export function shuffled<T>(list: T[], random: () => number = Math.random): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * The next position in `order` after `index` whose track can play (`playable`),
 * or null when the playlist is over. `step` is +1 (next) or -1 (previous).
 */
export function nextPlayable(order: string[], index: number, step: 1 | -1, repeat: Repeat, playable: (id: string) => boolean): number | null {
  const n = order.length;
  if (!n) return null;
  if (repeat === "one" && index >= 0 && index < n && playable(order[index])) return index;
  for (let k = 1; k <= n; k++) {
    let i = index + step * k;
    if (i >= n || i < 0) {
      if (repeat === "off") return null;
      i = ((i % n) + n) % n;
    }
    if (playable(order[i])) return i;
  }
  return null;
}
