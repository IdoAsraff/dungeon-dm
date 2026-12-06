/**
 * The offline copies of tracks on this computer: which are downloaded, the download
 * queue (two at a time) and its progress. Files live in the app's audio folder
 * (Rust: `audio_*` commands), never in a dungeon.
 */
import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import { backend, fileUrl, type CachedAudio } from "../lib/backend";
import type { TrackRef } from "./catalog";

export interface Progress {
  received: number;
  total: number | null;
}

interface DownloadsState {
  /** Downloaded tracks (id -> file). */
  cached: Record<string, CachedAudio>;
  /** Queued (null) or running downloads. */
  pending: Record<string, Progress | null>;
  /** Failed downloads (id -> message), until retried. */
  failed: Record<string, string>;
}

export const useDownloads = create<DownloadsState>()(() => ({ cached: {}, pending: {}, failed: {} }));

const get = () => useDownloads.getState();
const MAX_PARALLEL = 2;
const queue: TrackRef[] = [];
let running = 0;
const waiters = new Map<string, { resolve: (c: CachedAudio) => void; reject: (e: Error) => void }[]>();

export const isCached = (id: string) => !!get().cached[id];
export const isPending = (id: string) => id in get().pending;

/** The URL to play a downloaded track from, or null. */
export function localSrc(id: string): string | null {
  const c = get().cached[id];
  return c ? fileUrl(c.path) : null;
}

/** Looks up which of these tracks are already downloaded (e.g. after opening a dungeon). */
export async function checkCached(refs: TrackRef[]) {
  const unknown = refs.filter((r) => !get().cached[r.id]);
  if (!unknown.length) return;
  try {
    const found = await backend.audioCached(unknown.map((r) => ({ id: r.id, url: r.url })));
    if (Object.keys(found).length) useDownloads.setState({ cached: { ...get().cached, ...found } });
  } catch (e) {
    console.warn("could not check downloaded audio", e);
  }
}

/** Queues downloads for the tracks that aren't downloaded or downloading yet. */
export function download(refs: TrackRef[]) {
  const pending = { ...get().pending };
  const failed = { ...get().failed };
  let added = false;
  for (const r of refs) {
    // The DM's own files can't be downloaded: they are added again with 📁＋.
    if (get().cached[r.id] || r.id in pending || r.source === "local") continue;
    pending[r.id] = null;
    delete failed[r.id];
    queue.push(r);
    added = true;
  }
  if (!added) return;
  useDownloads.setState({ pending, failed });
  pump();
}

/** Resolves when the track is downloaded (queues it if needed). */
export function whenDownloaded(ref: TrackRef): Promise<CachedAudio> {
  const c = get().cached[ref.id];
  if (c) return Promise.resolve(c);
  if (ref.source === "local") return Promise.reject(new Error("this file isn't on this computer (add it with 📁＋)"));
  return new Promise((resolve, reject) => {
    waiters.set(ref.id, [...(waiters.get(ref.id) ?? []), { resolve, reject }]);
    download([ref]);
  });
}

function pump() {
  while (running < MAX_PARALLEL && queue.length) void run(queue.shift()!);
}

async function run(ref: TrackRef) {
  running++;
  try {
    const c = await backend.audioDownload(ref.id, ref.url);
    const { [ref.id]: _, ...pending } = get().pending;
    useDownloads.setState({ cached: { ...get().cached, [ref.id]: c }, pending });
    for (const w of waiters.get(ref.id) ?? []) w.resolve(c);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const { [ref.id]: _, ...pending } = get().pending;
    useDownloads.setState({ pending, failed: { ...get().failed, [ref.id]: msg } });
    for (const w of waiters.get(ref.id) ?? []) w.reject(new Error(msg));
  } finally {
    waiters.delete(ref.id);
    running--;
    pump();
  }
}

/** Records files that are on this computer now (e.g. the DM's own files just added). */
export function markCached(files: Record<string, CachedAudio>) {
  const failed = { ...get().failed };
  for (const id of Object.keys(files)) delete failed[id];
  useDownloads.setState({ cached: { ...get().cached, ...files }, failed });
}

/** Forgets files that were deleted (Remove unused downloads). */
export function forgetCached(keep: Set<string>) {
  const cached: Record<string, CachedAudio> = {};
  for (const [id, c] of Object.entries(get().cached)) if (keep.has(id)) cached[id] = c;
  useDownloads.setState({ cached });
}

/** 0..1 for a running download, null when unknown or not running. */
export function fraction(p: Progress | null | undefined): number | null {
  return p && p.total ? Math.min(1, p.received / p.total) : null;
}

/** Listens to the backend's progress events. Call once (DmApp). */
export function startDownloadProgress(): () => void {
  let stop: (() => void) | null = null;
  let cancelled = false;
  void listen<{ id: string; received: number; total: number | null }>("audio:progress", (e) => {
    const { id, received, total } = e.payload;
    if (!(id in get().pending)) return;
    useDownloads.setState({ pending: { ...get().pending, [id]: { received, total } } });
  }).then((un) => (cancelled ? un() : (stop = un)));
  return () => {
    cancelled = true;
    stop?.();
  };
}

export function fmtBytes(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} GB`;
  if (n >= 1e6) return `${Math.round(n / 1e6)} MB`;
  return `${Math.max(1, Math.round(n / 1e3))} KB`;
}
