/**
 * The Music view's state and everything that plays: search, the open playlist, the
 * music track (from a playlist, or streamed from a search result), the ambiences and
 * the ambience preview. The sound itself comes from `AudioEngine` (engine.ts).
 */
import { create } from "zustand";
import { usePrefs } from "../lib/prefs";
import { useUi } from "../store/ui";
import { useDoc } from "../store/doc";
import { fileUrl } from "../lib/backend";
import { localTrack, searchTracks, type SourceId, type Track, type TrackRef } from "./catalog";
import { AudioEngine, MAX_AMBIENCES, type AudioLike, type Level } from "./engine";
import { download, isCached, isPending, localSrc, startDownloadProgress, whenDownloaded } from "./downloads";
import { getPlaylist, downloadPlaylist, registerDungeonTracks, saveAmbience, setRole, trackRole, roleOverrides, knownRef } from "./library";
import { musicOf, nextPlayable, shuffled, type PlaylistKey, type Repeat } from "./playlists";
import { LIVE_IDS, LIVE_SOURCES, SourceError, loadCatalog, type CatalogId, type LiveId } from "./sources";

export type Filter = "music" | "ambience" | null;

export interface NowPlaying {
  ref: TrackRef;
  /** The playlist it plays from (null: a single track from search or a link). */
  playlist: PlaylistKey | null;
  /** The tracks in play order (a snapshot taken when the playlist started). */
  queue: TrackRef[];
  index: number;
  /** Played from the internet rather than a downloaded file. */
  streaming: boolean;
  /** Streaming failed, so it is being downloaded first. */
  loading: boolean;
}

export interface Preview {
  ref: TrackRef;
  playing: boolean;
  positionMs: number;
  durationMs: number | null;
  /** Saved: waiting for the download, then it turns into a looping ambience. */
  saving: boolean;
  streaming: boolean;
}

export type LiveStatus = "idle" | "loading" | "ok" | "error" | "nokey";
export interface LiveResults {
  status: LiveStatus;
  tracks: Track[];
  message: string | null;
  /** More pages can be loaded (pages loaded so far: `page + 1`). */
  more: boolean;
  page: number;
  /** The query the source ran (for the next pages). */
  ran: string;
  loadingMore: boolean;
}
const IDLE: LiveResults = { status: "idle", tracks: [], message: null, more: false, page: 0, ran: "", loadingMore: false };
const allIdle = (): Record<LiveId, LiveResults> => ({ bbc: IDLE, oga: IDLE, freesound: IDLE, jamendo: IDLE });

interface MusicState {
  query: string;
  filter: Filter;
  /** Only this source's results (null: all). */
  source: SourceId | null;
  /** What the middle of the Music view shows. */
  center: "open" | "search";
  /** Catalog matches for the query, best first (both roles; the view splits them). */
  results: Track[];
  /** Each live source's results for the query. */
  live: Record<LiveId, LiveResults>;
  catalogs: Record<CatalogId, "loading" | "ok" | "error">;
  /** The playlist shown in the middle (and whose ambiences are highlighted). */
  open: PlaylistKey | null;
  now: NowPlaying | null;
  playing: boolean;
  positionMs: number;
  durationMs: number | null;
  shuffle: boolean;
  repeat: Repeat;
  /** Ambiences that are on, in the order they were turned on. */
  ambiences: TrackRef[];
  preview: Preview | null;
  set: (p: Partial<MusicState>) => void;
}

export const useMusic = create<MusicState>()((set) => ({
  query: "",
  filter: null,
  source: null,
  center: "open",
  results: [],
  live: allIdle(),
  catalogs: { tta: "loading", incompetech: "loading" },
  open: null,
  now: null,
  playing: false,
  positionMs: 0,
  durationMs: null,
  shuffle: false,
  repeat: "all",
  ambiences: [],
  preview: null,
  set: (p) => set(p),
}));

const get = () => useMusic.getState();
const patch = (p: Partial<MusicState>) => useMusic.getState().set(p);
const toast = (text: string) => useUi.getState().showToast(text);

// ---- the engine ------------------------------------------------------------------------------

let engine: AudioEngine | null = null;
let makeAudio: () => AudioLike = () => new Audio();
let clock: (() => number) | undefined;

/** Tests: use fake audio elements and clock (call before anything plays). */
export function useFakeAudio(factory: () => AudioLike, now: () => number) {
  engine?.stopAll();
  engine = null;
  makeAudio = factory;
  clock = now;
}

export function audioEngine(): AudioEngine {
  if (!engine) {
    engine = new AudioEngine(makeAudio, { musicEnded, error: onEngineError, previewEnded }, clock);
    engine.musicVolume = usePrefs.getState().musicVolume;
    engine.ambienceVolume = usePrefs.getState().ambienceVolume;
  }
  return engine;
}

const FADE_MS = { cut: 0, short: 2000, slow: 5000 } as const;
const fadeMs = () => FADE_MS[usePrefs.getState().musicTransition];
const levelOf = (id: string): Level => usePrefs.getState().ambienceLevels[id] ?? 2;

/** Copies the engine's playheads into the store (a few times a second). */
export function syncPlayheads() {
  const e = audioEngine();
  const m = e.musicPlayhead();
  const s = get();
  const next: Partial<MusicState> = {};
  const playing = !!m && !m.paused;
  if (playing !== s.playing) next.playing = playing;
  if (m) {
    const pos = Math.round(m.position * 1000);
    if (Math.abs(pos - s.positionMs) >= 200) next.positionMs = pos;
    const dur = Number.isFinite(m.duration) ? Math.round(m.duration * 1000) : (s.now?.ref.durationMs ?? null);
    if (dur !== s.durationMs) next.durationMs = dur;
  }
  const p = e.previewPlayhead();
  if (s.preview && p && p.key === s.preview.ref.id) {
    const pos = Math.round(p.position * 1000);
    const dur = Number.isFinite(p.duration) ? Math.round(p.duration * 1000) : s.preview.durationMs;
    if (Math.abs(pos - s.preview.positionMs) >= 200 || dur !== s.preview.durationMs || p.paused === s.preview.playing)
      next.preview = { ...s.preview, positionMs: pos, durationMs: dur, playing: !p.paused };
  }
  if (Object.keys(next).length) patch(next);
}

// ---- music -------------------------------------------------------------------------------------

/** Plays one track: the downloaded file if there is one, else streamed. */
export function playTrack(ref: TrackRef) {
  const local = localSrc(ref.id);
  stopPreviewIfSame(ref.id);
  audioEngine().playMusic(ref.id, local ?? ref.url, { fadeMs: fadeMs() });
  patch({
    now: { ref, playlist: null, queue: [ref], index: 0, streaming: !local, loading: false },
    playing: true,
    positionMs: 0,
    durationMs: ref.durationMs,
  });
}

function startQueueAt(queue: TrackRef[], index: number, playlist: PlaylistKey | null) {
  const ref = queue[index];
  const src = localSrc(ref.id);
  if (!src) return;
  audioEngine().playMusic(ref.id, src, { fadeMs: fadeMs() });
  patch({ now: { ref, playlist, queue, index, streaming: false, loading: false }, playing: true, positionMs: 0, durationMs: ref.durationMs });
}

/**
 * Plays a playlist's music (downloaded tracks only; the rest is skipped until it is
 * downloaded), from `startId` or the first track.
 */
export function playPlaylist(key: PlaylistKey, opts: { startId?: string; shuffle?: boolean } = {}) {
  const p = getPlaylist(key);
  if (!p) return;
  const tracks = musicOf(p, roleOverrides());
  if (!tracks.length) return toast(`${p.name} has no music yet. Search for some and add it with ＋.`);
  const shuffle = opts.shuffle ?? get().shuffle;
  if (opts.shuffle !== undefined && opts.shuffle !== get().shuffle) patch({ shuffle: opts.shuffle });
  const start = opts.startId ? tracks.find((t) => t.id === opts.startId) : undefined;
  const queue = shuffle ? (start ? [start, ...shuffled(tracks.filter((t) => t !== start))] : shuffled(tracks)) : tracks;
  const first = start && isCached(start.id) ? queue.indexOf(start) : nextPlayable(queue.map((t) => t.id), -1, 1, "off", isCached);
  if (first === null) {
    if (start && isPending(start.id)) return toast(`“${start.title}” is still downloading.`);
    if (tracks.some((t) => isPending(t.id))) return toast(`${p.name} is still downloading. It can play as soon as one track is ready.`);
    if (tracks.every((t) => t.source === "local")) return toast(`${p.name} has your own files, which aren't on this computer. Add them again with 📁＋.`);
    downloadPlaylist(key);
    return toast(`Downloading ${p.name}… It can play as soon as one track is ready.`);
  }
  if (start && !isCached(start.id)) toast(`“${start.title}” isn't downloaded yet, playing the next one.`);
  startQueueAt(queue, first, key);
}

function step(direction: 1 | -1, auto: boolean) {
  const now = get().now;
  if (!now) return;
  const repeat = get().repeat;
  if (!now.playlist) {
    // A single track: it repeats with "one"/"all", else stops at its end.
    if (auto && repeat === "off") return stopAtEnd();
    return playTrack(now.ref);
  }
  const rep = auto ? repeat : repeat === "off" ? "off" : "all";
  const i = nextPlayable(
    now.queue.map((t) => t.id),
    now.index,
    direction,
    rep,
    isCached,
  );
  if (i === null) return auto ? stopAtEnd() : undefined;
  startQueueAt(now.queue, i, now.playlist);
}

function stopAtEnd() {
  audioEngine().stopMusic(0);
  patch({ playing: false, positionMs: 0 });
}

export const skipNext = () => step(1, false);

/** Back to the start of the track, or the previous track when near its start. */
export function skipPrevious() {
  const now = get().now;
  if (!now) return;
  if (get().positionMs > 3000 || !now.playlist) return seekMusic(0);
  step(-1, false);
}

export function togglePlay() {
  const s = get();
  const e = audioEngine();
  const m = e.musicPlayhead();
  if (!s.now) {
    if (s.open) playPlaylist(s.open);
    return;
  }
  if (!m) {
    // It played to the end: start it again.
    if (s.now.playlist) startQueueAt(s.now.queue, s.now.index, s.now.playlist);
    else playTrack(s.now.ref);
    return;
  }
  if (m.paused) e.resumeMusic();
  else e.pauseMusic();
  patch({ playing: m.paused });
}

export function seekMusic(ms: number) {
  audioEngine().seekMusic(ms / 1000);
  patch({ positionMs: ms });
}

export function toggleShuffle() {
  const s = get();
  const shuffle = !s.shuffle;
  patch({ shuffle });
  const now = s.now;
  const p = now?.playlist ? getPlaylist(now.playlist) : null;
  if (!now || !p) return;
  const tracks = musicOf(p, roleOverrides());
  const queue = shuffle ? [now.ref, ...shuffled(tracks.filter((t) => t.id !== now.ref.id))] : tracks;
  const index = Math.max(0, queue.findIndex((t) => t.id === now.ref.id));
  patch({ now: { ...now, queue, index } });
}

export function cycleRepeat() {
  const order: Repeat[] = ["off", "all", "one"];
  patch({ repeat: order[(order.indexOf(get().repeat) + 1) % order.length] });
}

let saveVolumes: ReturnType<typeof setTimeout> | null = null;

/** Volume sliders: heard at once, saved in the settings once the hand stops. */
export function setVolume(which: "music" | "ambience", v: number) {
  const e = audioEngine();
  if (which === "music") e.musicVolume = v;
  else e.ambienceVolume = v;
  e.tick();
  usePrefs.setState(which === "music" ? { musicVolume: v } : { ambienceVolume: v });
  if (saveVolumes) clearTimeout(saveVolumes);
  saveVolumes = setTimeout(() => {
    const { musicVolume, ambienceVolume } = usePrefs.getState();
    usePrefs.getState().update({ musicVolume, ambienceVolume });
  }, 500);
}

function musicEnded(key: string) {
  if (get().now?.ref.id === key) step(1, true);
}

// ---- ambiences ---------------------------------------------------------------------------------

export const ambienceIsOn = (id: string) => get().ambiences.some((a) => a.id === id);

/** Turns an ambience on (it must be downloaded) or off. */
export function toggleAmbience(ref: TrackRef) {
  if (ambienceIsOn(ref.id)) return turnOff(ref.id);
  turnOn(ref, { quiet: false });
}

function turnOn(ref: TrackRef, opts: { quiet: boolean }): boolean {
  const src = localSrc(ref.id);
  if (!src) {
    if (!opts.quiet) toast(isPending(ref.id) ? `“${ref.title}” is still downloading.` : `Downloading “${ref.title}”…`);
    download([ref]);
    return false;
  }
  stopPreviewIfSame(ref.id);
  if (!audioEngine().startAmbience(ref.id, src, levelOf(ref.id))) {
    if (!opts.quiet) toast(`Up to ${MAX_AMBIENCES} ambiences can play at once. Turn one off first.`);
    return false;
  }
  patch({ ambiences: [...get().ambiences.filter((a) => a.id !== ref.id), ref] });
  return true;
}

function turnOff(id: string) {
  audioEngine().stopAmbience(id);
  patch({ ambiences: get().ambiences.filter((a) => a.id !== id) });
}

export function clearAmbiences() {
  audioEngine().stopAllAmbiences();
  patch({ ambiences: [] });
}

/** "Turn on these ambiences" for a playlist: the downloaded ones, up to the maximum. */
export function turnOnAmbiences(refs: TrackRef[]) {
  let missing = 0;
  let full = false;
  for (const r of refs) {
    if (ambienceIsOn(r.id)) continue;
    if (!isCached(r.id)) {
      missing++;
      download([r]);
      continue;
    }
    if (get().ambiences.length >= MAX_AMBIENCES) {
      full = true;
      break;
    }
    turnOn(r, { quiet: true });
  }
  if (full) toast(`Up to ${MAX_AMBIENCES} ambiences can play at once.`);
  else if (missing) toast(`${missing} of them ${missing === 1 ? "is" : "are"} still downloading.`);
}

export function setAmbienceLevel(id: string, level: Level) {
  usePrefs.getState().update({ ambienceLevels: { ...usePrefs.getState().ambienceLevels, [id]: level } });
  audioEngine().setAmbienceLevel(id, level);
}

// ---- preview -------------------------------------------------------------------------------------

/** Previews an ambience once (pauses/resumes it if it is already the preview). */
export function previewAmbience(ref: TrackRef) {
  const p = get().preview;
  const e = audioEngine();
  if (p?.ref.id === ref.id) {
    if (p.playing) e.pausePreview();
    else e.resumePreview();
    return patch({ preview: { ...p, playing: !p.playing } });
  }
  const local = localSrc(ref.id);
  e.playPreview(ref.id, local ?? ref.url);
  patch({ preview: { ref, playing: true, positionMs: 0, durationMs: ref.durationMs, saving: false, streaming: !local } });
}

export function stopPreview() {
  audioEngine().stopPreview();
  patch({ preview: null });
}

function stopPreviewIfSame(id: string) {
  if (get().preview?.ref.id === id) stopPreview();
}

export function seekPreview(ms: number) {
  audioEngine().seekPreview(ms / 1000);
  const p = get().preview;
  if (p) patch({ preview: { ...p, positionMs: ms } });
}

/**
 * Saves an ambience. If it is the one being previewed, it turns into a looping ambience
 * once downloaded, continuing from where the preview is.
 */
export function saveAndAdopt(ref: TrackRef) {
  saveAmbience(ref, { quiet: get().preview?.ref.id === ref.id });
  const p = get().preview;
  if (p?.ref.id !== ref.id) return;
  patch({ preview: { ...p, saving: true } });
  whenDownloaded(ref)
    .then((c) => {
      const now = get().preview;
      if (now?.ref.id !== ref.id) return;
      if (get().ambiences.length >= MAX_AMBIENCES) {
        stopPreview();
        return toast(`Saved. Up to ${MAX_AMBIENCES} ambiences can play at once, so it wasn't turned on.`);
      }
      const started = audioEngine().adoptPreview(ref.id, fileUrl(c.path), levelOf(ref.id));
      patch({ preview: null, ambiences: started ? [...get().ambiences.filter((a) => a.id !== ref.id), ref] : get().ambiences });
    })
    .catch((e: Error) => {
      const now = get().preview;
      if (now?.ref.id === ref.id) patch({ preview: { ...now, saving: false } });
      toast(`Couldn't download “${ref.title}”: ${e.message}`);
    });
}

function previewEnded(key: string) {
  if (get().preview?.ref.id === key && !get().preview?.saving) patch({ preview: null });
}

// ---- errors ---------------------------------------------------------------------------------------

function onEngineError(channel: "music" | "ambience" | "preview", key: string) {
  if (channel === "ambience") {
    const ref = get().ambiences.find((a) => a.id === key);
    patch({ ambiences: get().ambiences.filter((a) => a.id !== key) });
    return toast(`Couldn't play the ambience “${ref?.title ?? key}”.`);
  }
  if (channel === "preview") {
    const p = get().preview;
    if (!p || p.ref.id !== key) return;
    if (!p.streaming) return (stopPreview(), toast(`Couldn't play “${p.ref.title}”.`));
    // Some servers can't be streamed here: download it, then preview the file.
    patch({ preview: { ...p, streaming: false, playing: false } });
    toast(`Loading “${p.ref.title}”…`);
    whenDownloaded(p.ref)
      .then((c) => {
        if (get().preview?.ref.id !== key) return;
        audioEngine().playPreview(key, fileUrl(c.path));
        patch({ preview: { ...get().preview!, playing: true } });
      })
      .catch(() => get().preview?.ref.id === key && (stopPreview(), toast(`Couldn't play “${p.ref.title}” (offline?).`)));
    return;
  }
  const now = get().now;
  if (!now || now.ref.id !== key) return;
  if (now.streaming && !now.loading) {
    patch({ now: { ...now, loading: true }, playing: false });
    whenDownloaded(now.ref)
      .then((c) => {
        const cur = get().now;
        if (cur?.ref.id !== key || !cur.loading) return;
        audioEngine().playMusic(key, fileUrl(c.path), { fadeMs: 0 });
        patch({ now: { ...cur, streaming: false, loading: false }, playing: true });
      })
      .catch(() => {
        if (get().now?.ref.id !== key) return;
        audioEngine().stopMusic(0);
        patch({ now: { ...get().now!, loading: false }, playing: false });
        toast(`Couldn't play “${now.ref.title}” (offline?).`);
      });
    return;
  }
  toast(`Couldn't play “${now.ref.title}”.`);
  if (now.playlist) step(1, true);
  else stopAtEnd();
}

// ---- switching music / ambience -------------------------------------------------------------------

export function flipRole(ref: TrackRef) {
  const role = trackRole(ref) === "music" ? "ambience" : "music";
  setRole(ref, role);
  if (role === "music") {
    if (ambienceIsOn(ref.id)) turnOff(ref.id);
    stopPreviewIfSame(ref.id);
  }
  toast(`“${ref.title}” is now ${role === "music" ? "music" : "an ambience"}.`);
}

// ---- search ----------------------------------------------------------------------------------------

const catalog: Record<CatalogId, Track[]> = { tta: [], incompetech: [] };
/** Freesound results seen this session (links in notes can point at them). */
const seen = new Map<string, Track>();

/** Everything searched on this computer: the DM's own files, then the two catalogs. */
export function catalogTracks(): Track[] {
  return [...usePrefs.getState().localTracks.map(localTrack), ...catalog.tta, ...catalog.incompetech];
}

/** Any track by id: in a playlist or saved, a catalog, or a Freesound result seen. */
export function trackById(id: string): TrackRef | null {
  return knownRef(id) ?? catalogTracks().find((t) => t.id === id) ?? seen.get(id) ?? null;
}

let searchSeq = 0;

/** Runs the search for the current query and filters. */
export async function runSearch(query = get().query, filter = get().filter, source = get().source) {
  const q = query.trim();
  const active = !!q || filter !== null || source !== null;
  const local = active ? searchTracks(catalogTracks(), q) : [];
  patch({
    query,
    filter,
    source,
    center: active ? "search" : get().center === "search" ? "open" : get().center,
    results: source ? local.filter((t) => t.source === source) : local,
  });
  const seq = ++searchSeq;
  const prefs = usePrefs.getState();
  // Live sources: searched when there is a query (or browsed when picked as the source),
  // skipped when the role filter excludes what they offer.
  const wanted = LIVE_IDS.filter((id) => (source ? source === id : !!q) && (!filter || filter === LIVE_SOURCES[id].role));
  const next = allIdle();
  for (const id of wanted) {
    const key = LIVE_SOURCES[id].key;
    next[id] = key && !prefs[key].trim() ? { ...IDLE, status: "nokey" } : { ...IDLE, status: "loading", tracks: get().live[id].tracks };
  }
  patch({ live: next });
  await Promise.all(
    wanted
      .filter((id) => next[id].status === "loading")
      .map(async (id) => {
        const key = LIVE_SOURCES[id].key;
        let r: LiveResults;
        try {
          const p = await LIVE_SOURCES[id].search(q, key ? prefs[key].trim() : "", 0);
          for (const t of p.tracks) seen.set(t.id, t);
          r = { ...IDLE, status: "ok", tracks: p.tracks, more: p.more, ran: p.query };
        } catch (e) {
          r = { ...IDLE, status: "error", message: e instanceof SourceError ? e.message : String(e) };
        }
        if (seq === searchSeq) patch({ live: { ...get().live, [id]: r } });
      }),
  );
}

/** "More": the next page of a live source's results, added below the ones shown. */
export async function loadMore(id: LiveId) {
  const cur = get().live[id];
  if (cur.status !== "ok" || !cur.more || cur.loadingMore) return;
  const seq = searchSeq;
  const set = (r: Partial<LiveResults>) => seq === searchSeq && patch({ live: { ...get().live, [id]: { ...get().live[id], ...r } } });
  set({ loadingMore: true });
  const key = LIVE_SOURCES[id].key;
  try {
    const p = await LIVE_SOURCES[id].search(cur.ran, key ? usePrefs.getState()[key].trim() : "", cur.page + 1);
    for (const t of p.tracks) seen.set(t.id, t);
    const have = new Set(cur.tracks.map((t) => t.id));
    set({ tracks: [...cur.tracks, ...p.tracks.filter((t) => !have.has(t.id))], more: p.more && p.tracks.length > 0, page: cur.page + 1, loadingMore: false });
  } catch (e) {
    set({ loadingMore: false });
    toast(e instanceof SourceError ? e.message : `Couldn't load more: ${String(e)}`);
  }
}

/** Picking a source in the menu (null: every source). */
export function setSourceFilter(source: SourceId | null) {
  void runSearch(get().query, get().filter, source);
}

/** Clicking Music/Ambience: filters by it; clicking the active one turns the filter off. */
export function toggleFilter(f: "music" | "ambience") {
  void runSearch(get().query, get().filter === f ? null : f);
}

export function clearSearch() {
  searchSeq++;
  patch({ query: "", filter: null, source: null, results: [], center: "open", live: allIdle() });
}

export function openPlaylist(key: PlaylistKey | null) {
  patch({ open: key, center: "open" });
}

export async function loadCatalogs(opts: { force?: boolean } = {}) {
  await Promise.all(
    (["tta", "incompetech"] as const).map(async (id) => {
      patch({ catalogs: { ...get().catalogs, [id]: "loading" } });
      const r = await loadCatalog(id, opts);
      catalog[id] = r.tracks;
      patch({ catalogs: { ...get().catalogs, [id]: r.status === "error" ? "error" : "ok" } });
    }),
  );
  if (get().center === "search") void runSearch();
}

// ---- lifecycle -------------------------------------------------------------------------------------

/** Starts the music system (DmApp): catalogs, download progress, the engine's clock. */
export function startMusic(): () => void {
  void loadCatalogs();
  const stopProgress = startDownloadProgress();
  let n = 0;
  const timer = setInterval(() => {
    audioEngine().tick();
    if (++n % 5 === 0) syncPlayheads();
  }, 50);
  registerDungeonTracks();
  const unsubDoc = useDoc.subscribe((s, p) => {
    if (s.dungeon?.musicPlaylists !== p.dungeon?.musicPlaylists) registerDungeonTracks();
  });
  const unsubUi = useUi.subscribe((s, p) => {
    if (s.dungeonDir !== p.dungeonDir) {
      registerDungeonTracks();
      if (get().open?.scope === "dungeon") patch({ open: null });
    }
  });
  const unsubPrefs = usePrefs.subscribe((s, p) => {
    // Files added or removed: search results include them.
    if (s.localTracks !== p.localTracks && get().center === "search") void runSearch();
    if (s.loaded && !p.loaded) {
      audioEngine().musicVolume = s.musicVolume;
      audioEngine().ambienceVolume = s.ambienceVolume;
      registerDungeonTracks();
    }
  });
  return () => {
    clearInterval(timer);
    stopProgress();
    unsubDoc();
    unsubUi();
    unsubPrefs();
  };
}
