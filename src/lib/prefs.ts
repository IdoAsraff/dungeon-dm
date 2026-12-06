/**
 * App-wide preferences (not tied to a dungeon), stored in the app settings on this
 * computer: sound effects, music volumes and transition, the global playlists, saved
 * ambiences and the Freesound and Jamendo keys.
 */
import { create } from "zustand";
import { backend, type AudioItem } from "./backend";
import type { TrackRef } from "../music/catalog";
import { parsePlaylists, parseRefs, type MusicPlaylist, type RoleOverrides } from "../music/playlists";
import type { Level } from "../music/engine";

export type Transition = "cut" | "short" | "slow";

export interface Prefs {
  sfxEnabled: boolean;
  sfxVolume: number;
  musicTransition: Transition;
  /** 0..1 */
  musicVolume: number;
  /** 0..1, applied on top of each ambience's I / II / III. */
  ambienceVolume: number;
  /** Playlists available in every dungeon ("General"). */
  globalPlaylists: MusicPlaylist[];
  /** The saved ambiences (one list for all dungeons), in the order shown. */
  savedAmbiences: TrackRef[];
  /** I / II / III per ambience id (II when missing). */
  ambienceLevels: Record<string, Level>;
  /** Tracks the DM switched between music and ambience. */
  roleOverrides: RoleOverrides;
  /** Personal Freesound API key (typed in Music → ⚙). Never stored elsewhere. */
  freesoundKey: string;
  /** Personal Jamendo client id (Music → ⚙). Never stored elsewhere. */
  jamendoKey: string;
  /** The DM's own audio files added on this computer (📁 My files). */
  localTracks: TrackRef[];
  /** The tracks of each dungeon opened on this computer, so "Remove unused downloads" keeps them. */
  dungeonTracks: Record<string, AudioItem[]>;
}

export const DEFAULT_PREFS: Prefs = {
  sfxEnabled: true,
  sfxVolume: 0.7,
  musicTransition: "short",
  musicVolume: 0.8,
  ambienceVolume: 0.8,
  globalPlaylists: [],
  savedAmbiences: [],
  ambienceLevels: {},
  roleOverrides: {},
  freesoundKey: "",
  jamendoKey: "",
  localTracks: [],
  dungeonTracks: {},
};

interface PrefsState extends Prefs {
  loaded: boolean;
  load: () => Promise<void>;
  update: (patch: Partial<Prefs>) => void;
}

const unit = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : d);

function record<T>(v: unknown, ok: (x: unknown) => x is T): Record<string, T> {
  const out: Record<string, T> = {};
  if (v && typeof v === "object" && !Array.isArray(v)) for (const [k, x] of Object.entries(v)) if (ok(x)) out[k] = x;
  return out;
}

const isLevel = (x: unknown): x is Level => x === 1 || x === 2 || x === 3;
const isRole = (x: unknown): x is "music" | "ambience" => x === "music" || x === "ambience";
const isItems = (x: unknown): x is AudioItem[] => Array.isArray(x) && x.every((i) => i && typeof i.id === "string" && typeof i.url === "string");

export const usePrefs = create<PrefsState>()((set) => ({
  ...DEFAULT_PREFS,
  loaded: false,
  load: async () => {
    try {
      const s = (await backend.getSettings()) as unknown as Record<string, unknown>;
      set({
        sfxEnabled: typeof s.sfxEnabled === "boolean" ? s.sfxEnabled : DEFAULT_PREFS.sfxEnabled,
        sfxVolume: unit(s.sfxVolume, DEFAULT_PREFS.sfxVolume),
        musicTransition: ["cut", "short", "slow"].includes(s.musicTransition as string) ? (s.musicTransition as Transition) : "short",
        musicVolume: unit(s.musicVolume, DEFAULT_PREFS.musicVolume),
        ambienceVolume: unit(s.ambienceVolume, DEFAULT_PREFS.ambienceVolume),
        globalPlaylists: parsePlaylists(s.globalPlaylists),
        savedAmbiences: parseRefs(s.savedAmbiences),
        ambienceLevels: record(s.ambienceLevels, isLevel),
        roleOverrides: record(s.roleOverrides, isRole),
        freesoundKey: typeof s.freesoundKey === "string" ? s.freesoundKey : "",
        jamendoKey: typeof s.jamendoKey === "string" ? s.jamendoKey : "",
        localTracks: parseRefs(s.localTracks),
        dungeonTracks: record(s.dungeonTracks, isItems),
        loaded: true,
      });
      // The old Spotify login and pinned Spotify playlists are no longer used: forget them.
      if (s.spotify || s.generalPlaylists) void backend.updateSettings({ spotify: null, generalPlaylists: null } as never).catch(() => {});
    } catch {
      set({ loaded: true });
    }
  },
  update: (patch) => {
    set(patch);
    void backend.updateSettings(patch as never).catch((e) => console.error("could not save preferences", e));
  },
}));
