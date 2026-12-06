/** Thin typed wrappers around the Rust commands in src-tauri/src/lib.rs. */
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import type { FileMap } from "./serialize";

export interface Settings {
  recentDungeons: string[];
  dmMonitor: string | null;
  playerMonitor: string | null;
  playerFullscreen: boolean;
}

export interface MonitorInfo {
  name: string;
  width: number;
  height: number;
  x: number;
  y: number;
  scaleFactor: number;
  primary: boolean;
}

export interface NotesListing {
  /** Note path relative to notes/ -> markdown. */
  files: Record<string, string>;
  folders: string[];
  /** Non-markdown files (images, PDFs...) relative to notes/. */
  attachments: string[];
}

/** A downloaded audio file in the app's audio folder. */
export interface CachedAudio {
  path: string;
  size: number;
}

export interface AudioItem {
  id: string;
  url: string;
}

export const backend = {
  loadDungeon: (dir: string) => invoke<FileMap>("load_dungeon", { dir }),
  dungeonExists: (dir: string) => invoke<boolean>("dungeon_exists", { dir }),
  saveFiles: (dir: string, writes: FileMap, deletes: string[]) =>
    invoke<void>("save_files", { dir, writes, deletes }),
  /** Copies an image into `<dungeon>/<subdir>` (default assets/); returns its root-relative path. */
  importAsset: (dir: string, source: string, subdir?: string) =>
    invoke<string>("import_asset", { dir, source, subdir: subdir ?? null }),
  /** Stores pasted/dropped image data (base64) under `<dungeon>/<subdir>`; returns its root-relative path. */
  saveAttachment: (dir: string, subdir: string, name: string, base64: string) =>
    invoke<string>("save_attachment", { dir, subdir, name, base64 }),
  loadNotes: (dir: string) => invoke<NotesListing>("load_notes", { dir }),
  notesCreateFolder: (dir: string, path: string) => invoke<void>("notes_create_folder", { dir, path }),
  notesMove: (dir: string, from: string, to: string) => invoke<void>("notes_move", { dir, from, to }),
  /** Moves a note or folder into notes/.trash; returns its path there. */
  notesTrash: (dir: string, path: string) => invoke<string>("notes_trash", { dir, path }),
  readText: (dir: string, path: string) => invoke<string | null>("read_text", { dir, path }),
  getSettings: () => invoke<Settings>("get_settings"),
  updateSettings: (patch: Partial<Settings>) => invoke<Settings>("update_settings", { patch }),
  listMonitors: () => invoke<MonitorInfo[]>("list_monitors"),
  /** Moves a window to the named monitor and remembers the choice. */
  assignMonitor: (label: "dm" | "player", monitor: string | null) =>
    invoke<void>("assign_monitor", { label, monitor }),
  setPlayerFullscreen: (on: boolean) => invoke<void>("set_player_fullscreen", { on }),
  showPlayerWindow: () => invoke<void>("show_player_window"),
  /** Exits the app (after the DM window saved everything). */
  quitApp: () => invoke<void>("quit_app"),
  /** Which of these tracks are downloaded on this computer (id -> file). */
  audioCached: (items: AudioItem[]) => invoke<Record<string, CachedAudio>>("audio_cached", { items }),
  /** Downloads a track (progress arrives as `audio:progress` events). */
  audioDownload: (id: string, url: string) => invoke<CachedAudio>("audio_download", { id, url }),
  /** Download sizes in bytes (null when unknown). */
  audioProbe: (urls: string[]) => invoke<(number | null)[]>("audio_probe", { urls }),
  audioUsage: () => invoke<{ files: number; bytes: number }>("audio_usage"),
  /** Deletes every downloaded file except these tracks'. */
  audioPrune: (keep: AudioItem[]) => invoke<{ files: number; bytes: number }>("audio_prune", { keep }),
  /** Copies the DM's own audio files into the audio folder (not into any dungeon). */
  audioImport: (paths: string[]) =>
    invoke<{ added: { id: string; url: string; name: string; path: string; size: number }[]; errors: string[] }>("audio_import", { paths }),
  /** Deletes these tracks' files from the audio folder. */
  audioRemove: (items: AudioItem[]) => invoke<void>("audio_remove", { items }),
  /** Opens a Spotify link in the Spotify app, or the browser without it. */
  openSpotifyLink: (uri: string, url: string) => invoke<void>("open_spotify_link", { uri, url }),
};

/** URL the webview can load for a file anywhere on disk (allowed by the backend). */
export function fileUrl(path: string): string {
  return convertFileSrc(path);
}

const joinPath = (dir: string, rel: string) => `${dir.replace(/[\\/]+$/, "")}/${rel}`;

/** URL the webview can load for a root-relative dungeon asset path. */
export function assetUrl(dir: string, rel: string): string {
  if (/^([a-z][a-z0-9+.-]*:)/i.test(rel)) return rel;
  return convertFileSrc(joinPath(dir, rel));
}

/** Reverse of assetUrl for paths inside `dir`; returns null for anything else. */
export function assetUrlToPath(dir: string, url: string): string | null {
  const prefix = convertFileSrc(joinPath(dir, ""));
  if (!url.startsWith(prefix)) return null;
  return decodeURIComponent(url.slice(prefix.length));
}
