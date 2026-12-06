/**
 * Music in notes and room texts:
 * - `[🎵 Name](music:playlist/<id>)` plays a playlist (⌘-click opens it in Music),
 *   `[🎵 Name](music:track/<track id>)` plays one track,
 * - `[🌧 Name](ambience:<track id>)` turns a saved ambience on or off,
 * - Spotify links (`https://open.spotify.com/...`) open in the Spotify app (or the
 *   browser); a bare one shows the playlist's or song's name, looked up once.
 */
import { openUrl } from "@tauri-apps/plugin-opener";
import { backend } from "../lib/backend";
import { usePrefs } from "../lib/prefs";
import { useNotes } from "../notes/store";
import { useUi } from "../store/ui";
import { useDoc } from "../store/doc";
import { findPlaylist, getPlaylist, playlistsIn } from "./library";
import { musicFetch } from "./sources";
import { ambienceIsOn, openPlaylist, playPlaylist, playTrack, toggleAmbience, trackById, useMusic } from "./store";

// ---- our links ------------------------------------------------------------------------------

export type MusicLink = { kind: "playlist" | "track" | "ambience"; id: string };

export function parseMusicLink(href: string): MusicLink | null {
  const m = /^music:(playlist|track)\/(.+)$/.exec(href.trim()) ?? /^(ambience):(.+)$/.exec(href.trim());
  if (!m) return null;
  let id: string;
  try {
    id = decodeURIComponent(m[2]);
  } catch {
    return null;
  }
  return id ? { kind: m[1] as MusicLink["kind"], id } : null;
}

const safeName = (s: string) => s.replace(/[[\]]/g, "").trim();

export function playlistMarkdown(name: string, id: string): string {
  return `[🎵 ${safeName(name)}](music:playlist/${encodeURIComponent(id)})`;
}

export function trackMarkdown(title: string, id: string): string {
  return `[🎵 ${safeName(title)}](music:track/${encodeURIComponent(id)})`;
}

export function ambienceMarkdown(title: string, id: string): string {
  return `[🌧 ${safeName(title)}](ambience:${encodeURIComponent(id)})`;
}

// ---- Spotify links ---------------------------------------------------------------------------

export type SpotifyKind = "playlist" | "track" | "album" | "artist" | "episode" | "show";

export interface SpotifyLink {
  kind: SpotifyKind;
  id: string;
  uri: string;
  url: string;
}

const SPOTIFY_URL = /^https?:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(playlist|track|album|artist|episode|show)\/([A-Za-z0-9]{10,40})(?:[/?#].*)?$/;
const SPOTIFY_URI = /^spotify:(playlist|track|album|artist|episode|show):([A-Za-z0-9]{10,40})$/;

export function parseSpotifyLink(s: string): SpotifyLink | null {
  const t = s.trim();
  const m = SPOTIFY_URL.exec(t) ?? SPOTIFY_URI.exec(t);
  if (!m) return null;
  const kind = m[1] as SpotifyKind;
  return { kind, id: m[2], uri: `spotify:${kind}:${m[2]}`, url: `https://open.spotify.com/${kind}/${m[2]}` };
}

/** Opens it in the Spotify app if installed, else in the browser. */
export function openSpotify(href: string) {
  const link = parseSpotifyLink(href);
  if (!link) return;
  backend.openSpotifyLink(link.uri, link.url).catch(() => void openUrl(link.url));
}

const NAMES_KEY = "dungeon-dm-spotify-names";
let names: Record<string, string> | null = null;
const asked = new Set<string>();

function nameCache(): Record<string, string> {
  if (!names) {
    try {
      names = JSON.parse(localStorage.getItem(NAMES_KEY) ?? "{}") ?? {};
    } catch {
      names = {};
    }
  }
  return names!;
}

const KIND_LABEL: Record<SpotifyKind, string> = {
  playlist: "Spotify playlist",
  track: "Spotify song",
  album: "Spotify album",
  artist: "Spotify artist",
  episode: "Spotify episode",
  show: "Spotify podcast",
};

/** What a bare Spotify URL shows as: its name (looked up once, then remembered), else its kind. */
export function spotifyName(href: string): string {
  const link = parseSpotifyLink(href);
  if (!link) return "Spotify";
  const cached = nameCache()[link.uri];
  if (cached) return cached;
  if (!asked.has(link.uri)) {
    asked.add(link.uri);
    // Spotify's public embed info: no account or key needed.
    musicFetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(link.url)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { title?: unknown } | null) => {
        if (typeof d?.title !== "string" || !d.title.trim()) return;
        nameCache()[link.uri] = d.title.trim();
        try {
          localStorage.setItem(NAMES_KEY, JSON.stringify(nameCache()));
        } catch {
          // Not remembered; looked up again next time.
        }
        redrawEditors();
      })
      .catch(() => {});
  }
  return KIND_LABEL[link.kind];
}

// ---- in the editor -------------------------------------------------------------------------------

export interface MusicLinkInfo {
  kind: "spotify" | "playlist" | "track" | "ambience";
  /** For a bare URL: the text to show. */
  label: string;
  title: string;
  /** An ambience that is playing. */
  on: boolean;
  /** Points at a playlist or track this computer doesn't know. */
  missing: boolean;
}

/** How a link is shown in text, or null if it isn't a music link. */
export function musicLinkInfo(href: string): MusicLinkInfo | null {
  if (parseSpotifyLink(href)) {
    return { kind: "spotify", label: `🎵 ${spotifyName(href)}`, title: "Open in Spotify", on: false, missing: false };
  }
  const link = parseMusicLink(href);
  if (!link) return null;
  if (link.kind === "playlist") {
    const key = findPlaylist(link.id);
    const name = getPlaylist(key)?.name ?? "";
    return {
      kind: "playlist",
      label: `🎵 ${name || "Playlist"}`,
      title: key ? `Play ${name} · ⌘-click to open it in Music` : "This playlist isn't in this dungeon or your General playlists",
      on: false,
      missing: !key,
    };
  }
  const ref = trackById(link.id);
  if (link.kind === "track")
    return { kind: "track", label: `🎵 ${ref?.title ?? "Track"}`, title: ref ? `Play “${ref.title}”` : "Unknown track", on: false, missing: !ref };
  const on = ambienceIsOn(link.id);
  return {
    kind: "ambience",
    label: `🌧 ${ref?.title ?? "Ambience"}`,
    title: ref ? `${on ? "Turn off" : "Turn on"} “${ref.title}” · ⌘-click to show it in Music` : "Unknown ambience",
    on,
    missing: !ref,
  };
}

/** Clicking a music link in text. `open` (⌘-click) shows it in the Music view instead. */
export function followMusicLink(href: string, opts: { open: boolean }) {
  if (parseSpotifyLink(href)) return openSpotify(href);
  const link = parseMusicLink(href);
  if (!link) return;
  const toast = (t: string) => useUi.getState().showToast(t);
  if (link.kind === "playlist") {
    const key = findPlaylist(link.id);
    if (!key) return toast("This playlist isn't in this dungeon or your General playlists.");
    if (opts.open) {
      useNotes.getState().set({ mainView: "music" });
      return openPlaylist(key);
    }
    return playPlaylist(key);
  }
  const ref = trackById(link.id);
  if (!ref) return toast("This track isn't in any of your playlists or saved ambiences on this computer.");
  if (opts.open) {
    useNotes.getState().set({ mainView: "music" });
    return;
  }
  if (link.kind === "track") playTrack(ref);
  else toggleAmbience(ref);
}

/** `[[` suggestions: playlists (this dungeon's first) and saved ambiences. */
export function musicCompletions(): { name: string; icon: string; markdown: string; detail: string }[] {
  const out: { name: string; icon: string; markdown: string; detail: string }[] = [];
  for (const p of playlistsIn("dungeon")) out.push({ name: p.name, icon: "🎵", markdown: playlistMarkdown(p.name, p.id), detail: "Playlist · this dungeon" });
  for (const p of playlistsIn("global")) out.push({ name: p.name, icon: "🎵", markdown: playlistMarkdown(p.name, p.id), detail: "Playlist · general" });
  for (const a of usePrefs.getState().savedAmbiences) out.push({ name: a.title, icon: "🌧", markdown: ambienceMarkdown(a.title, a.id), detail: "Ambience" });
  return out;
}

// ---- redrawing ------------------------------------------------------------------------------------

let redrawTimer: ReturnType<typeof setTimeout> | null = null;

/** Editors re-render their decorations (names looked up, ambiences turned on/off). */
export function redrawEditors() {
  if (redrawTimer) return;
  redrawTimer = setTimeout(() => {
    redrawTimer = null;
    useNotes.getState().set({ indexVersion: useNotes.getState().indexVersion + 1 });
  }, 120);
}

/** Keeps links in text in sync with what plays and what exists. Call once (DmApp). */
export function startLinkSync(): () => void {
  const a = useMusic.subscribe((s, p) => s.ambiences !== p.ambiences && redrawEditors());
  const b = usePrefs.subscribe((s, p) => (s.globalPlaylists !== p.globalPlaylists || s.savedAmbiences !== p.savedAmbiences) && redrawEditors());
  const c = useDoc.subscribe((s, p) => s.dungeon?.musicPlaylists !== p.dungeon?.musicPlaylists && redrawEditors());
  return () => (a(), b(), c());
}
