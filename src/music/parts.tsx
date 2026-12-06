/** Small pieces shared by the Music view, search and the ambience panel. */
import { useEffect, useState, type ReactNode } from "react";
import { usePrefs } from "../lib/prefs";
import { useDoc } from "../store/doc";
import { useUi } from "../store/ui";
import { Dropdown } from "../components/ui";
import type { TrackRef } from "./catalog";
import { SOURCES } from "./catalog";
import { fraction, download, useDownloads } from "./downloads";
import { addLocalFiles, addToPlaylist, createPlaylist } from "./library";
import { roleOf, type MusicPlaylist, type PlaylistKey, type Scope } from "./playlists";
import { flipRole, useMusic } from "./store";

const EMPTY: MusicPlaylist[] = [];

export function fmtTime(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return "–:––";
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function Cover({ src, size = 40, icon = "♪" }: { src: string | null | undefined; size?: number; icon?: string }) {
  return src ? (
    <img className="music-cover" src={src} width={size} height={size} alt="" draggable={false} />
  ) : (
    <span className="music-cover empty" style={{ width: size, height: size, fontSize: size * 0.45 }}>
      {icon}
    </span>
  );
}

export const sourceName = (t: TrackRef) => SOURCES[t.source]?.name ?? t.source;

/** The track's role now (the DM may have switched it). */
export function useRole(t: TrackRef) {
  return usePrefs((s) => roleOf(t, s.roleOverrides));
}

/** "♪ Music" / "🌧 Ambience": clicking it switches the track to the other. */
export function RoleChip({ t }: { t: TrackRef }) {
  const role = useRole(t);
  const changed = role !== t.role;
  const other = role === "music" ? "an ambience" : "music";
  return (
    <button
      className={`role-chip ${role} ${changed ? "changed" : ""}`}
      title={`${role === "music" ? "Music" : "Ambience"}${changed ? ` (you changed it; ${sourceName(t)} calls it ${t.role})` : ""}. Click to use it as ${other}.`}
      onClick={(e) => {
        e.stopPropagation();
        flipRole(t);
      }}
    >
      <span className="rc-now">{role === "music" ? "♪" : "🌧"}</span>
      <span className="rc-swap">⇄ {role === "music" ? "🌧" : "♪"}</span>
      {changed && <span className="role-dot" />}
    </button>
  );
}

/** Download state of a track: nothing when downloaded, progress, or a ⬇ / ⚠ button. */
export function DownloadBadge({ t }: { t: TrackRef }) {
  const cached = useDownloads((s) => !!s.cached[t.id]);
  const pending = useDownloads((s) => (t.id in s.pending ? s.pending[t.id] : undefined));
  const failed = useDownloads((s) => s.failed[t.id]);
  if (cached) return null;
  if (pending !== undefined) {
    const f = fraction(pending);
    return (
      <span className="dl-badge running" title={f === null ? "Waiting to download" : `Downloading… ${Math.round(f * 100)}%`}>
        <span className="dl-ring" style={{ ["--p" as string]: `${Math.round((f ?? 0) * 100)}%` }} />
      </span>
    );
  }
  if (t.source === "local")
    return (
      <button
        className="dl-badge"
        title="Your own file, not on this computer. Click to add it again (pick the same file)."
        onClick={(e) => {
          e.stopPropagation();
          void addLocalFiles();
        }}
      >
        📁
      </button>
    );
  return (
    <button
      className={`dl-badge ${failed ? "failed" : ""}`}
      title={failed ? `Download failed: ${failed}\nClick to try again.` : "Not on this computer yet. Click to download."}
      onClick={(e) => {
        e.stopPropagation();
        download([t]);
      }}
    >
      {failed ? "⚠" : "⬇"}
    </button>
  );
}

function PlaylistPicks({ list, scope, onPick }: { list: MusicPlaylist[]; scope: Scope; onPick: (key: PlaylistKey) => void }) {
  const open = useMusic((s) => s.open);
  if (!list.length) return null;
  return (
    <>
      <div className="menu-heading">{scope === "dungeon" ? "This dungeon" : "General"}</div>
      {list.map((p) => (
        <button key={p.id} className="menu-item" onClick={() => onPick({ scope, id: p.id })}>
          <span className="grow ellipsis" dir="auto">
            🎵 {p.name}
          </span>
          {open?.scope === scope && open.id === p.id && <span className="menu-meta">open</span>}
        </button>
      ))}
    </>
  );
}

/** ＋ on a track: add it to a playlist, or to a new one. */
export function AddToPlaylist({ t, label = "＋" }: { t: TrackRef; label?: ReactNode }) {
  const dungeonLists = useDoc((s) => s.dungeon?.musicPlaylists ?? EMPTY);
  const hasDungeon = useUi((s) => !!s.dungeonDir);
  const general = usePrefs((s) => s.globalPlaylists);
  const [name, setName] = useState("");
  const create = (scope: Scope, close: () => void) => {
    const key = createPlaylist(scope, name || t.title);
    addToPlaylist(key, t);
    setName("");
    close();
  };
  return (
    <Dropdown label={label} title="Add to a playlist" className="music-add track-add" align="right">
      {(close) => (
        <div className="music-picker" onClick={(e) => e.stopPropagation()}>
          <div className="music-picker-list">
            <PlaylistPicks list={dungeonLists} scope="dungeon" onPick={(k) => (addToPlaylist(k, t), close())} />
            <PlaylistPicks list={general} scope="global" onPick={(k) => (addToPlaylist(k, t), close())} />
            {!dungeonLists.length && !general.length && <div className="menu-empty">No playlists yet.</div>}
          </div>
          <div className="music-picker-new">
            <input
              dir="auto"
              placeholder="New playlist…"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && create(hasDungeon ? "dungeon" : "global", close)}
            />
            <div className="row">
              {hasDungeon && (
                <button onClick={() => create("dungeon", close)} title="A new playlist saved with this dungeon">
                  ＋ Dungeon
                </button>
              )}
              <button onClick={() => create("global", close)} title="A new playlist available in every dungeon">
                ＋ General
              </button>
            </div>
          </div>
        </div>
      )}
    </Dropdown>
  );
}

/** A slider that shows the dragged value at once and calls `onCommit` when the hand stops. */
export function LiveRange({ value, max, onCommit, title, className }: { value: number; max: number; onCommit: (v: number) => void; title: string; className?: string }) {
  const [draft, setDraft] = useState<number | null>(null);
  useEffect(() => {
    if (draft === null) return;
    const t = setTimeout(() => {
      onCommit(draft);
      setTimeout(() => setDraft(null), 600);
    }, 200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);
  return (
    <input
      type="range"
      className={className}
      min={0}
      max={max || 1}
      value={draft ?? Math.min(value, max || 1)}
      title={title}
      disabled={!max}
      onChange={(e) => setDraft(Number(e.target.value))}
    />
  );
}

/** Copies the markdown link for a playlist/track/ambience, to paste into a note. */
export function copyLink(markdown: string) {
  void navigator.clipboard
    ?.writeText(markdown)
    .then(() => useUi.getState().showToast("Link copied. Paste it into a note or room text."))
    .catch(() => useUi.getState().showToast("Couldn't copy the link."));
}

/** Three little moving bars: "this is playing". */
export function Bars({ on = true }: { on?: boolean }) {
  return (
    <span className={`bars ${on ? "on" : ""}`} aria-hidden>
      <i />
      <i />
      <i />
    </span>
  );
}
