/**
 * The DM's music library: playlists (this dungeon's in `useDoc`, global ones in prefs),
 * the saved ambiences (prefs) and music/ambience overrides. Adding a track queues its
 * download; nothing here deletes downloaded files (see "Remove unused downloads").
 */
import { usePrefs } from "../lib/prefs";
import { useDoc } from "../store/doc";
import { useUi } from "../store/ui";
import { newId } from "../lib/ids";
import type { AudioItem } from "../lib/backend";
import { toRef, type Role, type TrackRef } from "./catalog";
import { checkCached, download } from "./downloads";
import { ambiencesOf, movedTrack, roleOf, withoutTrack, withTrack, type MusicPlaylist, type PlaylistKey, type Scope } from "./playlists";

const EMPTY: MusicPlaylist[] = [];

export function playlistsIn(scope: Scope): MusicPlaylist[] {
  return scope === "dungeon" ? (useDoc.getState().dungeon?.musicPlaylists ?? EMPTY) : usePrefs.getState().globalPlaylists;
}

function setPlaylistsIn(scope: Scope, list: MusicPlaylist[]) {
  if (scope === "dungeon") useDoc.getState().setMusicPlaylists(list);
  else usePrefs.getState().update({ globalPlaylists: list });
}

export function getPlaylist(key: PlaylistKey | null): MusicPlaylist | null {
  return key ? (playlistsIn(key.scope).find((p) => p.id === key.id) ?? null) : null;
}

/** Finds a playlist by id (this dungeon's first), e.g. for a link in a note. */
export function findPlaylist(id: string): PlaylistKey | null {
  for (const scope of ["dungeon", "global"] as const) if (playlistsIn(scope).some((p) => p.id === id)) return { scope, id };
  return null;
}

function updatePlaylist(key: PlaylistKey, f: (p: MusicPlaylist) => MusicPlaylist) {
  setPlaylistsIn(
    key.scope,
    playlistsIn(key.scope).map((p) => (p.id === key.id ? f(p) : p)),
  );
}

export function createPlaylist(scope: Scope, name: string): PlaylistKey {
  const id = newId("pl");
  setPlaylistsIn(scope, [...playlistsIn(scope), { id, name: name.trim() || "New playlist", tracks: [] }]);
  return { scope, id };
}

export function renamePlaylist(key: PlaylistKey, name: string) {
  if (name.trim()) updatePlaylist(key, (p) => ({ ...p, name: name.trim() }));
}

export function deletePlaylist(key: PlaylistKey) {
  setPlaylistsIn(
    key.scope,
    playlistsIn(key.scope).filter((p) => p.id !== key.id),
  );
}

/** Reorders playlists in the sidebar: `id` goes before `beforeId` (end when null). */
export function movePlaylist(scope: Scope, id: string, beforeId: string | null) {
  const list = playlistsIn(scope);
  const p = list.find((x) => x.id === id);
  if (!p || id === beforeId) return;
  const rest = list.filter((x) => x.id !== id);
  const at = beforeId === null ? rest.length : rest.findIndex((x) => x.id === beforeId);
  rest.splice(at < 0 ? rest.length : at, 0, p);
  setPlaylistsIn(scope, rest);
}

/** Moves a playlist between "This dungeon" and "General". */
export function changeScope(key: PlaylistKey, scope: Scope): PlaylistKey {
  const p = getPlaylist(key);
  if (!p || key.scope === scope) return key;
  setPlaylistsIn(
    key.scope,
    playlistsIn(key.scope).filter((x) => x.id !== key.id),
  );
  setPlaylistsIn(scope, [...playlistsIn(scope), p]);
  return { scope, id: key.id };
}

export function roleOverrides() {
  return usePrefs.getState().roleOverrides;
}

export function trackRole(ref: { id: string; role: Role }): Role {
  return roleOf(ref, usePrefs.getState().roleOverrides);
}

/** Adds a track to a playlist and downloads it. An ambience is also saved. */
export function addToPlaylist(key: PlaylistKey, track: TrackRef) {
  const ref = toRef(track);
  const p = getPlaylist(key);
  if (!p) return;
  const already = p.tracks.some((t) => t.id === ref.id);
  updatePlaylist(key, (x) => withTrack(x, ref));
  if (trackRole(ref) === "ambience") saveAmbience(ref, { quiet: true });
  else download([ref]);
  useUi.getState().showToast(already ? `“${ref.title}” is already in ${p.name}` : `Added “${ref.title}” to ${p.name}`);
}

export function removeFromPlaylist(key: PlaylistKey, id: string) {
  updatePlaylist(key, (p) => withoutTrack(p, id));
}

export function moveInPlaylist(key: PlaylistKey, id: string, beforeId: string | null) {
  updatePlaylist(key, (p) => movedTrack(p, id, beforeId));
}

/** Downloads everything a playlist needs on this computer; its ambiences are saved too. */
export function downloadPlaylist(key: PlaylistKey) {
  const p = getPlaylist(key);
  if (!p) return;
  for (const a of ambiencesOf(p, roleOverrides())) saveAmbience(a, { quiet: true });
  download(p.tracks);
}

// ---- saved ambiences ---------------------------------------------------------------------

export function isSaved(id: string): boolean {
  return usePrefs.getState().savedAmbiences.some((a) => a.id === id);
}

/** Saves an ambience (one list for every dungeon) and downloads it. */
export function saveAmbience(track: TrackRef, opts: { quiet?: boolean } = {}) {
  const ref = toRef(track);
  const saved = usePrefs.getState().savedAmbiences;
  if (!saved.some((a) => a.id === ref.id)) usePrefs.getState().update({ savedAmbiences: [...saved, ref] });
  download([ref]);
  if (!opts.quiet) useUi.getState().showToast(`Saved “${ref.title}” to your ambiences`);
}

/** Removes an ambience from the saved list (its file stays until "Remove unused downloads"). */
export function unsaveAmbience(id: string) {
  usePrefs.getState().update({ savedAmbiences: usePrefs.getState().savedAmbiences.filter((a) => a.id !== id) });
}

export function moveSavedAmbience(id: string, beforeId: string | null) {
  const list = usePrefs.getState().savedAmbiences;
  const a = list.find((x) => x.id === id);
  if (!a || id === beforeId) return;
  const rest = list.filter((x) => x.id !== id);
  const at = beforeId === null ? rest.length : rest.findIndex((x) => x.id === beforeId);
  rest.splice(at < 0 ? rest.length : at, 0, a);
  usePrefs.getState().update({ savedAmbiences: rest });
}

/** Switches a track between music and ambience (back to the source's choice clears the override). */
export function setRole(ref: { id: string; role: Role }, role: Role) {
  const { [ref.id]: _, ...rest } = usePrefs.getState().roleOverrides;
  usePrefs.getState().update({ roleOverrides: role === ref.role ? rest : { ...rest, [ref.id]: role } });
}

/** A track this computer knows about by id: in a playlist or saved. */
export function knownRef(id: string): TrackRef | null {
  for (const scope of ["dungeon", "global"] as const)
    for (const p of playlistsIn(scope)) {
      const t = p.tracks.find((x) => x.id === id);
      if (t) return t;
    }
  return usePrefs.getState().savedAmbiences.find((a) => a.id === id) ?? null;
}

/** Which playlists (both lists) contain a track. */
export function playlistsWith(id: string): MusicPlaylist[] {
  return [...playlistsIn("dungeon"), ...playlistsIn("global")].filter((p) => p.tracks.some((t) => t.id === id));
}

// ---- what this computer must keep ------------------------------------------------------------

const items = (refs: TrackRef[]): AudioItem[] => refs.map((r) => ({ id: r.id, url: r.url }));

/**
 * Remembers the open dungeon's tracks (for "Remove unused downloads", which also keeps
 * other dungeons opened here) and checks which are downloaded.
 */
export function registerDungeonTracks() {
  const dir = useUi.getState().dungeonDir;
  const tracks = playlistsIn("dungeon").flatMap((p) => p.tracks);
  void checkCached([...tracks, ...playlistsIn("global").flatMap((p) => p.tracks), ...usePrefs.getState().savedAmbiences]);
  if (!dir) return;
  const now = items(tracks);
  const before = usePrefs.getState().dungeonTracks[dir] ?? [];
  if (JSON.stringify(before) === JSON.stringify(now)) return;
  usePrefs.getState().update({ dungeonTracks: { ...usePrefs.getState().dungeonTracks, [dir]: now } });
}

/** Every track some playlist or saved list on this computer uses. */
export function tracksToKeep(): AudioItem[] {
  const prefs = usePrefs.getState();
  return [
    ...items(prefs.globalPlaylists.flatMap((p) => p.tracks)),
    ...items(prefs.savedAmbiences),
    ...items(playlistsIn("dungeon").flatMap((p) => p.tracks)),
    ...Object.values(prefs.dungeonTracks).flat(),
  ];
}
