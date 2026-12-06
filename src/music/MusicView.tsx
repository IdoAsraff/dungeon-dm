/**
 * The Music view (⌘3): playlists on the left, search or the open playlist in the middle,
 * ambiences on the right, and at the bottom the ambience preview (while previewing) and
 * the now-playing bar.
 */
import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { usePrefs, type Transition } from "../lib/prefs";
import { useDoc } from "../store/doc";
import { useUi } from "../store/ui";
import { backend } from "../lib/backend";
import { Dropdown, Modal, confirmAsync } from "../components/ui";
import { sfx } from "../audio/triggers";
import { SOURCES, type TrackRef } from "./catalog";
import { forgetCached, fmtBytes, fraction, useDownloads } from "./downloads";
import {
  changeScope,
  createPlaylist,
  deletePlaylist,
  downloadPlaylist,
  getPlaylist,
  movePlaylist,
  moveInPlaylist,
  removeFromPlaylist,
  renamePlaylist,
  tracksToKeep,
} from "./library";
import { playlistMarkdown, trackMarkdown } from "./links";
import { ambiencesOf, musicOf, type MusicPlaylist, type PlaylistKey, type Scope } from "./playlists";
import { AddToPlaylist, Bars, Cover, DownloadBadge, LiveRange, RoleChip, copyLink, fmtTime, sourceName } from "./parts";
import { AmbiencePanel } from "./AmbiencePanel";
import { SearchBar, SearchResults } from "./MusicSearch";
import {
  cycleRepeat,
  loadCatalogs,
  openPlaylist,
  playPlaylist,
  saveAndAdopt,
  seekMusic,
  seekPreview,
  setVolume,
  skipNext,
  skipPrevious,
  stopPreview,
  togglePlay,
  previewAmbience,
  toggleShuffle,
  useMusic,
} from "./store";

const EMPTY: MusicPlaylist[] = [];

/** How much of a playlist is on this computer. */
function usePlaylistFiles(p: MusicPlaylist | null) {
  const cached = useDownloads((s) => s.cached);
  const pending = useDownloads((s) => s.pending);
  const tracks = p?.tracks ?? [];
  const missing = tracks.filter((t) => !cached[t.id]);
  const downloading = missing.filter((t) => t.id in pending);
  let got = 0;
  let total = 0;
  for (const t of downloading) {
    const pr = pending[t.id];
    if (pr?.total) (got += pr.received), (total += pr.total);
  }
  return { missing, downloading, progress: total ? got / total : null };
}

// ---- sidebar ----------------------------------------------------------------------------------

function PlaylistRow({ p, scope, onDrop }: { p: MusicPlaylist; scope: Scope; onDrop: (id: string) => void }) {
  const open = useMusic((s) => s.open);
  const nowList = useMusic((s) => s.now?.playlist);
  const playing = useMusic((s) => s.playing);
  const overrides = usePrefs((s) => s.roleOverrides);
  const files = usePlaylistFiles(p);
  const [over, setOver] = useState(false);
  const key = { scope, id: p.id };
  const selected = open?.scope === scope && open.id === p.id;
  const current = nowList?.scope === scope && nowList.id === p.id;
  const music = musicOf(p, overrides).length;
  const amb = ambiencesOf(p, overrides).length;
  return (
    <div
      className={`music-row playlist-row ${selected ? "selected" : ""} ${current ? "current" : ""} ${over ? "drop" : ""}`}
      onClick={() => openPlaylist(key)}
      draggable
      onDragStart={(e) => e.dataTransfer.setData(`text/x-playlist-${scope}`, p.id)}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(`text/x-playlist-${scope}`)) (e.preventDefault(), setOver(true));
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const id = e.dataTransfer.getData(`text/x-playlist-${scope}`);
        if (id) onDrop(id);
      }}
      title={p.name}
    >
      <span className="playlist-icon">{current && playing ? <Bars /> : "🎵"}</span>
      <span className="music-row-name">
        <span className="ellipsis" dir="auto">
          {p.name}
        </span>
        <span className="music-row-meta">
          {music} {music === 1 ? "track" : "tracks"}
          {amb > 0 && ` · ${amb} 🌧`}
          {files.downloading.length > 0 ? (
            <span className="dl-inline"> · ⬇ {files.progress === null ? "…" : `${Math.round(files.progress * 100)}%`}</span>
          ) : (
            files.missing.length > 0 && <span className="dl-inline warn"> · {files.missing.length} not downloaded</span>
          )}
        </span>
      </span>
      <span className="music-row-actions" onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn music-play" title={`Play ${p.name}`} onClick={() => (current && playing ? togglePlay() : playPlaylist(key))}>
          {current && playing ? "⏸" : "▶"}
        </button>
      </span>
    </div>
  );
}

function NewPlaylist({ scope, onDone }: { scope: Scope; onDone: () => void }) {
  const [name, setName] = useState("");
  const done = (save: boolean) => {
    if (save && name.trim()) openPlaylist(createPlaylist(scope, name));
    onDone();
  };
  return (
    <input
      className="new-playlist"
      autoFocus
      dir="auto"
      placeholder="Playlist name, then ⏎"
      value={name}
      onChange={(e) => setName(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") done(true);
        if (e.key === "Escape") done(false);
      }}
      onBlur={() => done(true)}
    />
  );
}

function PlaylistSection({ scope, title, list, empty }: { scope: Scope; title: string; list: MusicPlaylist[]; empty: string }) {
  const [adding, setAdding] = useState(false);
  return (
    <section className="music-section">
      <header>
        <span className="music-section-title">{title}</span>
        <button className="icon-btn" title={`New playlist in ${title}`} onClick={() => setAdding(true)}>
          ＋
        </button>
      </header>
      {list.map((p) => (
        <PlaylistRow key={p.id} p={p} scope={scope} onDrop={(id) => movePlaylist(scope, id, p.id)} />
      ))}
      {adding && <NewPlaylist scope={scope} onDone={() => setAdding(false)} />}
      {!list.length && !adding && <p className="hint">{empty}</p>}
    </section>
  );
}

function SfxSettings() {
  const enabled = usePrefs((s) => s.sfxEnabled);
  const volume = usePrefs((s) => s.sfxVolume);
  const update = usePrefs((s) => s.update);
  return (
    <section className="music-section music-sfx">
      <header>
        <span className="music-section-title">Sound effects</span>
      </header>
      <label className="menu-check" title="Sounds on room reveals and handouts">
        <input type="checkbox" checked={enabled} onChange={(e) => update({ sfxEnabled: e.target.checked })} /> On
      </label>
      <div className="row">
        <input
          type="range"
          className="grow"
          min={0}
          max={1}
          step={0.05}
          value={volume}
          disabled={!enabled}
          title={`Volume ${Math.round(volume * 100)}%`}
          onChange={(e) => update({ sfxVolume: Number(e.target.value) })}
        />
        <Dropdown label="Test" title="Hear the sounds" disabled={!enabled} align="right">
          {(close) =>
            (
              [
                ["reveal", "Room revealed"],
                ["handout", "Handout shown"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                className="menu-item"
                onClick={() => {
                  close();
                  sfx(k);
                }}
              >
                {label}
              </button>
            ))
          }
        </Dropdown>
      </div>
    </section>
  );
}

function Sidebar() {
  const dungeonLists = useDoc((s) => s.dungeon?.musicPlaylists ?? EMPTY);
  const hasDungeon = useUi((s) => !!s.dungeonDir);
  const general = usePrefs((s) => s.globalPlaylists);
  return (
    <aside className="music-sidebar">
      <div className="music-sidebar-scroll">
        {hasDungeon && (
          <PlaylistSection scope="dungeon" title="This dungeon" list={dungeonLists} empty="Playlists saved with this dungeon (the list goes in the dungeon folder; the audio stays on this computer)." />
        )}
        <PlaylistSection scope="global" title="General" list={general} empty="Playlists for every dungeon." />
      </div>
      <SfxSettings />
    </aside>
  );
}

// ---- the open playlist -------------------------------------------------------------------------

function PlaylistTrackRow({ t, i, pkey }: { t: TrackRef; i: number; pkey: PlaylistKey }) {
  const cached = useDownloads((s) => !!s.cached[t.id]);
  const isNow = useMusic((s) => s.now?.ref.id === t.id && s.now.playlist?.id === pkey.id);
  const playing = useMusic((s) => s.playing);
  const [over, setOver] = useState(false);
  const play = () => (isNow ? togglePlay() : playPlaylist(pkey, { startId: t.id }));
  return (
    <div
      className={`track-row ${isNow ? "current" : ""} ${cached ? "" : "missing"} ${over ? "drop" : ""}`}
      onDoubleClick={() => cached && play()}
      draggable
      onDragStart={(e) => e.dataTransfer.setData("text/x-track", t.id)}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("text/x-track")) (e.preventDefault(), setOver(true));
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const id = e.dataTransfer.getData("text/x-track");
        if (id) moveInPlaylist(pkey, id, t.id);
      }}
    >
      <span className="track-num">
        <span className="n">{isNow && playing ? <Bars /> : i + 1}</span>
        <button className="icon-btn music-play" title={cached ? `Play ${t.title}` : "Not downloaded yet"} disabled={!cached} onClick={play}>
          {isNow && playing ? "⏸" : "▶"}
        </button>
      </span>
      <Cover src={t.image} size={32} />
      <span className="track-title">
        <span className="ellipsis" dir="auto">
          {t.title}
        </span>
        <span className="muted ellipsis small">{t.artist && t.artist !== sourceName(t) ? `${t.artist} · ${sourceName(t)}` : sourceName(t)}</span>
      </span>
      <RoleChip t={t} />
      <span className="track-status">
        <DownloadBadge t={t} />
      </span>
      <span className="track-actions">
        <button className="icon-btn" title="Copy a link to play this track from a note" onClick={() => copyLink(trackMarkdown(t.title, t.id))}>
          🔗
        </button>
        <AddToPlaylist t={t} />
        <button className="icon-btn danger-hover" title="Remove from this playlist" onClick={() => removeFromPlaylist(pkey, t.id)}>
          ✕
        </button>
      </span>
      <span className="track-time muted">{fmtTime(t.durationMs)}</span>
    </div>
  );
}

function PlaylistHeader({ p, pkey }: { p: MusicPlaylist; pkey: PlaylistKey }) {
  const overrides = usePrefs((s) => s.roleOverrides);
  const hasDungeon = useUi((s) => !!s.dungeonDir);
  const nowHere = useMusic((s) => s.now?.playlist?.id === p.id);
  const playing = useMusic((s) => s.playing);
  const files = usePlaylistFiles(p);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(p.name);
  const [size, setSize] = useState<number | null>(null);
  const music = musicOf(p, overrides);
  const amb = ambiencesOf(p, overrides);
  const missingKey = files.missing.map((t) => t.id).join("|");
  useEffect(() => {
    setSize(null);
    if (!files.missing.length) return;
    let live = true;
    backend
      .audioProbe(files.missing.map((t) => t.url))
      .then((sizes) => live && sizes.every((s) => s !== null) && setSize((sizes as number[]).reduce((a, b) => a + b, 0)))
      .catch(() => {});
    return () => void (live = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missingKey]);
  const remove = async () => {
    const ok = await confirmAsync(
      <>
        Delete the playlist <b dir="auto">{p.name}</b>? Its downloaded files stay until you remove unused downloads.
      </>,
      { confirmLabel: "Delete", danger: true },
    );
    if (ok) {
      deletePlaylist(pkey);
      openPlaylist(null);
    }
  };
  return (
    <header className="music-open-head">
      <div className="playlist-art">🎵</div>
      <div className="grow">
        <div className="muted small">{pkey.scope === "dungeon" ? "Playlist · this dungeon" : "Playlist · general"}</div>
        {renaming ? (
          <input
            className="playlist-rename"
            autoFocus
            dir="auto"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") (renamePlaylist(pkey, name), setRenaming(false));
              if (e.key === "Escape") setRenaming(false);
            }}
            onBlur={() => (renamePlaylist(pkey, name), setRenaming(false))}
          />
        ) : (
          <h2 dir="auto" title="Double-click to rename" onDoubleClick={() => (setName(p.name), setRenaming(true))}>
            {p.name}
          </h2>
        )}
        <div className="muted small">
          {music.length} {music.length === 1 ? "track" : "tracks"}
          {amb.length > 0 && ` · ${amb.length} ${amb.length === 1 ? "ambience" : "ambiences"} (on the right)`}
        </div>
        <div className="row music-open-actions">
          <button className="primary" disabled={!music.length} onClick={() => (nowHere ? togglePlay() : playPlaylist(pkey))}>
            {nowHere && playing ? "⏸ Pause" : "▶ Play"}
          </button>
          <button disabled={music.length < 2} title="Play in random order" onClick={() => playPlaylist(pkey, { shuffle: true })}>
            ⤮ Shuffle
          </button>
          {files.missing.length > 0 &&
            (files.downloading.length ? (
              <span className="dl-status">
                ⬇ Downloading {files.downloading.length} of {files.missing.length}
                {files.progress !== null && ` · ${Math.round(files.progress * 100)}%`}
              </span>
            ) : (
              <button title="Download everything this playlist needs onto this computer" onClick={() => downloadPlaylist(pkey)}>
                ⬇ Download {files.missing.length} missing{size ? ` (${fmtBytes(size)})` : ""}
              </button>
            ))}
          <Dropdown label="⋯" title="More" align="left" className="playlist-menu">
            {(close) => (
              <>
                <button className="menu-item" onClick={() => (close(), setName(p.name), setRenaming(true))}>
                  ✎ Rename
                </button>
                <button className="menu-item" onClick={() => (close(), copyLink(playlistMarkdown(p.name, p.id)))}>
                  🔗 Copy link for notes
                </button>
                {hasDungeon && (
                  <button className="menu-item" onClick={() => (close(), openPlaylist(changeScope(pkey, pkey.scope === "dungeon" ? "global" : "dungeon")))}>
                    {pkey.scope === "dungeon" ? "↗ Move to General (every dungeon)" : "↘ Move to this dungeon"}
                  </button>
                )}
                <button className="menu-item danger" onClick={() => (close(), void remove())}>
                  🗑 Delete playlist
                </button>
              </>
            )}
          </Dropdown>
        </div>
      </div>
    </header>
  );
}

function PlaylistPanel() {
  const open = useMusic((s) => s.open);
  const overrides = usePrefs((s) => s.roleOverrides);
  useDoc((s) => s.dungeon?.musicPlaylists);
  usePrefs((s) => s.globalPlaylists);
  const p = getPlaylist(open);
  if (!open || !p) {
    return (
      <div className="music-empty">
        <p>
          <b>Search</b> above for music and ambiences: ▶ plays music straight from the internet, and previews an ambience.
        </p>
        <p className="hint">
          Add tracks to a playlist with ＋ (they are downloaded so the playlist plays offline). Save ambiences with ☆: they appear on the right as switches that loop until
          you turn them off. Link a playlist or ambience from a note with <code>[[</code>.
        </p>
      </div>
    );
  }
  const music = musicOf(p, overrides);
  return (
    <div className="music-open">
      <PlaylistHeader p={p} pkey={open} />
      <div className="track-list">
        {music.map((t, i) => (
          <PlaylistTrackRow key={t.id} t={t} i={i} pkey={open} />
        ))}
        {!music.length && <p className="hint">No music yet. Search above and press ＋ on a track to add it here.</p>}
      </div>
    </div>
  );
}

// ---- bottom bars ---------------------------------------------------------------------------------

function PreviewBar() {
  const preview = useMusic((s) => s.preview);
  const pending = useDownloads((s) => (preview ? s.pending[preview.ref.id] : undefined));
  if (!preview) return null;
  const { ref, playing, positionMs, durationMs, saving } = preview;
  const f = fraction(pending);
  return (
    <div className="preview-bar" role="region" aria-label="Ambience preview">
      <span className="preview-label">🌧 Preview</span>
      <span className="preview-title ellipsis" dir="auto" title={ref.title}>
        <b>{ref.title}</b> <span className="muted">· {sourceName(ref)}</span>
      </span>
      <button className="icon-btn preview-play" title={playing ? "Pause the preview" : "Resume the preview"} onClick={() => previewAmbience(ref)} disabled={saving}>
        {playing ? "⏸" : "▶"}
      </button>
      <span className="muted small">{fmtTime(positionMs)}</span>
      <LiveRange className="grow preview-seek" value={positionMs} max={durationMs ?? 0} onCommit={seekPreview} title="Jump to a point in the preview" />
      <span className="muted small">{fmtTime(durationMs)}</span>
      {saving ? (
        <span className="preview-saving">Saving… {f === null ? "" : `${Math.round(f * 100)}%`}</span>
      ) : (
        <button className="primary preview-save" title="Save it to your ambiences and keep it playing as a loop" onClick={() => saveAndAdopt(ref)}>
          ☆ Save &amp; loop
        </button>
      )}
      <button className="icon-btn" title="Stop the preview" onClick={stopPreview}>
        ✕
      </button>
    </div>
  );
}

const TRANSITIONS: { value: Transition; label: string }[] = [
  { value: "cut", label: "Immediate cut" },
  { value: "short", label: "Short crossfade" },
  { value: "slow", label: "Slow crossfade" },
];

function Volume({ which }: { which: "music" | "ambience" }) {
  const v = usePrefs((s) => (which === "music" ? s.musicVolume : s.ambienceVolume));
  return (
    <label className="np-volume" title={which === "music" ? "Music volume" : "Ambience volume (all ambiences)"}>
      {which === "music" ? "♪" : "🌧"}
      <input type="range" min={0} max={1} step={0.01} value={v} onChange={(e) => setVolume(which, Number(e.target.value))} />
    </label>
  );
}

function NowPlayingBar() {
  const now = useMusic((s) => s.now);
  const playing = useMusic((s) => s.playing);
  const position = useMusic((s) => s.positionMs);
  const duration = useMusic((s) => s.durationMs);
  const shuffle = useMusic((s) => s.shuffle);
  const repeat = useMusic((s) => s.repeat);
  const open = useMusic((s) => s.open);
  const transition = usePrefs((s) => s.musicTransition);
  useDoc((s) => s.dungeon?.musicPlaylists);
  const from = now?.playlist ? getPlaylist(now.playlist) : null;
  const canPlay = !!now || !!open;
  return (
    <footer className="now-playing">
      <div className="np-track">
        {now ? (
          <>
            <Cover src={now.ref.image} size={44} />
            <div className="np-text">
              <b className="ellipsis" dir="auto">
                {now.ref.title}
              </b>
              <span className="muted ellipsis small">
                {now.loading ? (
                  "Loading…"
                ) : from ? (
                  <a href="#" onClick={(e) => (e.preventDefault(), openPlaylist(now.playlist))}>
                    from {from.name}
                  </a>
                ) : now.streaming ? (
                  `streaming · ${sourceName(now.ref)}`
                ) : (
                  sourceName(now.ref)
                )}
              </span>
            </div>
          </>
        ) : (
          <span className="muted">No music playing</span>
        )}
      </div>
      <div className="np-center">
        <div className="np-buttons">
          <button className={`icon-btn ${shuffle ? "on" : ""}`} title={shuffle ? "Shuffle is on" : "Shuffle"} onClick={toggleShuffle}>
            ⤮
          </button>
          <button className="icon-btn" title="Previous (or back to the start)" onClick={skipPrevious} disabled={!now}>
            ⏮
          </button>
          <button className="np-play" title={playing ? "Pause" : "Play"} onClick={togglePlay} disabled={!canPlay || now?.loading}>
            {playing ? "⏸" : "▶"}
          </button>
          <button className="icon-btn" title="Next" onClick={skipNext} disabled={!now?.playlist}>
            ⏭
          </button>
          <button
            className={`icon-btn repeat ${repeat !== "off" ? "on" : ""}`}
            title={repeat === "off" ? "Repeat: off (click: repeat the playlist)" : repeat === "all" ? "Repeat: the playlist (click: repeat this track)" : "Repeat: this track (click: off)"}
            onClick={cycleRepeat}
          >
            ↻{repeat === "one" && <span className="repeat-one">1</span>}
          </button>
        </div>
        <div className="np-seek">
          <span className="muted">{fmtTime(now ? position : null)}</span>
          <LiveRange className="grow" value={position} max={now ? (duration ?? 0) : 0} onCommit={seekMusic} title="Seek" />
          <span className="muted">{fmtTime(now ? duration : null)}</span>
        </div>
      </div>
      <div className="np-right">
        <Volume which="music" />
        <Volume which="ambience" />
        <select
          value={transition}
          title="How the music changes when you switch tracks or playlists"
          onChange={(e) => usePrefs.getState().update({ musicTransition: e.target.value as Transition })}
        >
          {TRANSITIONS.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </div>
    </footer>
  );
}

// ---- settings --------------------------------------------------------------------------------------

function SettingsDialog({ onClose }: { onClose: () => void }) {
  const savedKey = usePrefs((s) => s.freesoundKey);
  const [key, setKey] = useState(savedKey);
  const [show, setShow] = useState(false);
  const [usage, setUsage] = useState<{ files: number; bytes: number } | null>(null);
  const catalogs = useMusic((s) => s.catalogs);
  const refreshUsage = () => void backend.audioUsage().then(setUsage).catch(() => setUsage(null));
  useEffect(refreshUsage, []);
  const prune = async () => {
    const keep = tracksToKeep();
    const ok = await confirmAsync(
      <>Delete downloaded audio that no playlist or saved ambience uses (including those of other dungeons opened on this computer)? It can be downloaded again any time.</>,
      { confirmLabel: "Remove unused", danger: true },
    );
    if (!ok) return;
    // Keep what is playing too.
    const m = useMusic.getState();
    const playingNow = [m.now?.ref, ...m.ambiences].filter((x): x is TrackRef => !!x).map((r) => ({ id: r.id, url: r.url }));
    const removed = await backend.audioPrune([...keep, ...playingNow]);
    forgetCached(new Set([...keep, ...playingNow].map((i) => i.id)));
    useUi.getState().showToast(removed.files ? `Removed ${removed.files} files (${fmtBytes(removed.bytes)}).` : "Nothing to remove.");
    refreshUsage();
  };
  const saveKey = () => {
    usePrefs.getState().update({ freesoundKey: key.trim() });
    useUi.getState().showToast(key.trim() ? "Freesound key saved." : "Freesound key removed.");
  };
  return (
    <Modal title="Music sources & storage" onClose={onClose} size="medium">
      <div className="music-settings">
        <section>
          <h3>Freesound key</h3>
          <p className="hint">
            With a free key, ambience search also covers{" "}
            <a href="#" onClick={(e) => (e.preventDefault(), void openUrl("https://freesound.org"))}>
              Freesound
            </a>
            . Log in there, open{" "}
            <a href="#" onClick={(e) => (e.preventDefault(), void openUrl("https://freesound.org/apiv2/apply/"))}>
              freesound.org/apiv2/apply
            </a>
            , create credentials and paste the <b>Client secret/Api key</b> here. It stays in this computer's settings only.
          </p>
          <div className="row">
            <input
              className="grow"
              type={show ? "text" : "password"}
              spellCheck={false}
              placeholder="Freesound API key"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && saveKey()}
            />
            <button className="icon-btn" title={show ? "Hide" : "Show"} onClick={() => setShow(!show)}>
              {show ? "🙈" : "👁"}
            </button>
            <button className="primary" disabled={key.trim() === savedKey} onClick={saveKey}>
              Save
            </button>
          </div>
        </section>
        <section>
          <h3>Downloads on this computer</h3>
          <p className="hint">Playlists and saved ambiences are downloaded into the app's own folder (not into dungeons), so they play offline.</p>
          <div className="row">
            <span className="grow">{usage ? `${fmtBytes(usage.bytes)} in ${usage.files} ${usage.files === 1 ? "file" : "files"}` : "…"}</span>
            <button onClick={() => void prune()}>Remove unused downloads</button>
          </div>
        </section>
        <section>
          <h3>Catalogs</h3>
          <div className="row">
            <span className="grow small">
              Tabletop Audio: {catalogs.tta === "ok" ? "✓" : catalogs.tta === "loading" ? "loading…" : "⚠ not loaded"} · Incompetech:{" "}
              {catalogs.incompetech === "ok" ? "✓" : catalogs.incompetech === "loading" ? "loading…" : "⚠ not loaded"}
            </span>
            <button onClick={() => void loadCatalogs({ force: true })}>Refresh</button>
          </div>
        </section>
        <section>
          <h3>Credits</h3>
          <ul className="credits">
            {Object.values(SOURCES).map((s) => (
              <li key={s.name}>
                {s.credit}{" "}
                <a href="#" onClick={(e) => (e.preventDefault(), void openUrl(s.site))}>
                  ↗
                </a>
              </li>
            ))}
          </ul>
          <p className="hint">Free for your home games. Each track's ↗ in search shows its page and license.</p>
        </section>
      </div>
    </Modal>
  );
}

export function MusicView() {
  const loaded = usePrefs((s) => s.loaded);
  const center = useMusic((s) => s.center);
  const [settings, setSettings] = useState(false);
  if (!loaded) return <div className="music-view" />;
  return (
    <div className="music-view">
      <div className="music-body">
        <Sidebar />
        <main className="music-main">
          <SearchBar onSettings={() => setSettings(true)} />
          <div className="music-center">{center === "search" ? <SearchResults /> : <PlaylistPanel />}</div>
        </main>
        <AmbiencePanel />
      </div>
      <PreviewBar />
      <NowPlayingBar />
      {settings && <SettingsDialog onClose={() => setSettings(false)} />}
    </div>
  );
}
