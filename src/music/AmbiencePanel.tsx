/**
 * The right column of the Music view: ambiences. On top, what is playing now (with ✕ and
 * Clear all); then the open playlist's ambiences (highlighted); then the other saved ones.
 * Each row is a toggle with I / II / III volume.
 */
import { useState } from "react";
import { usePrefs } from "../lib/prefs";
import { useDoc } from "../store/doc";
import { Dropdown, confirmAsync } from "../components/ui";
import type { TrackRef } from "./catalog";
import { LEVEL_GAIN, type Level } from "./engine";
import { useDownloads } from "./downloads";
import { addToPlaylist, getPlaylist, moveSavedAmbience, playlistsWith, removeFromPlaylist, saveAmbience, unsaveAmbience } from "./library";
import { ambienceMarkdown } from "./links";
import { ambiencesOf, roleOf, type PlaylistKey } from "./playlists";
import { Bars, DownloadBadge, copyLink, sourceName } from "./parts";
import { clearAmbiences, flipRole, setAmbienceLevel, toggleAmbience, turnOnAmbiences, useMusic } from "./store";

const LEVELS: Level[] = [1, 2, 3];
const LEVEL_NAME: Record<Level, string> = { 1: "Low", 2: "Medium", 3: "High" };

function LevelButtons({ t }: { t: TrackRef }) {
  const level = usePrefs((s) => s.ambienceLevels[t.id] ?? 2);
  return (
    <span className="level-btns" role="group" aria-label="Volume">
      {LEVELS.map((l) => (
        <button
          key={l}
          className={level === l ? "on" : ""}
          title={`${LEVEL_NAME[l]} volume (${Math.round(LEVEL_GAIN[l] * 100)}%)`}
          onClick={(e) => {
            e.stopPropagation();
            setAmbienceLevel(t.id, l);
          }}
        >
          {"I".repeat(l)}
        </button>
      ))}
    </span>
  );
}

function AmbienceRow({ t, open, openName, inPlaylist }: { t: TrackRef; open: PlaylistKey | null; openName: string | null; inPlaylist: boolean }) {
  const on = useMusic((s) => s.ambiences.some((a) => a.id === t.id));
  const cached = useDownloads((s) => !!s.cached[t.id]);
  const saved = usePrefs((s) => s.savedAmbiences.some((a) => a.id === t.id));
  const [drop, setDrop] = useState(false);
  const unsave = async () => {
    const lists = playlistsWith(t.id);
    if (lists.length) {
      const ok = await confirmAsync(
        <>
          Remove <b dir="auto">{t.title}</b> from your saved ambiences? It stays in {lists.map((p) => p.name).join(", ")}.
        </>,
        { confirmLabel: "Remove" },
      );
      if (!ok) return;
    }
    unsaveAmbience(t.id);
  };
  return (
    <div
      className={`amb-row ${on ? "on" : ""} ${cached ? "" : "missing"} ${drop ? "drop" : ""}`}
      onClick={() => cached && toggleAmbience(t)}
      title={cached ? (on ? "Playing. Click to turn it off." : "Click to turn it on (it loops until you turn it off)") : undefined}
      draggable={saved && !inPlaylist}
      onDragStart={(e) => e.dataTransfer.setData("text/x-ambience", t.id)}
      onDragOver={saved && !inPlaylist ? (e) => (e.preventDefault(), setDrop(true)) : undefined}
      onDragLeave={() => setDrop(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrop(false);
        const id = e.dataTransfer.getData("text/x-ambience");
        if (id) moveSavedAmbience(id, t.id);
      }}
    >
      {cached ? (
        <span className={`amb-switch ${on ? "on" : ""}`} role="switch" aria-checked={on}>
          <i />
        </span>
      ) : (
        <DownloadBadge t={t} compact />
      )}
      <span className="amb-text">
        <span className="ellipsis amb-title" dir="auto">
          {on && <Bars />}
          {t.title}
        </span>
        <span className="muted ellipsis amb-source">{t.artist && t.artist !== sourceName(t) ? `${t.artist} · ${sourceName(t)}` : sourceName(t)}</span>
      </span>
      <LevelButtons t={t} />
      <span className="amb-actions" onClick={(e) => e.stopPropagation()}>
        {inPlaylist && open ? (
          <button className="icon-btn danger-hover" title={`Remove from ${openName ?? "this playlist"}`} onClick={() => removeFromPlaylist(open, t.id)}>
            ✕
          </button>
        ) : (
          open && (
            <button className="icon-btn amb-add" title={`Add to ${openName ?? "the open playlist"}`} onClick={() => addToPlaylist(open, t)}>
              ＋
            </button>
          )
        )}
        <Dropdown label="⋯" title="More" className="amb-menu" align="right">
          {(close) => (
            <>
              {!saved && (
                <button className="menu-item" onClick={() => (close(), saveAmbience(t))}>
                  ☆ Save to my ambiences
                </button>
              )}
              <button className="menu-item" onClick={() => (close(), copyLink(ambienceMarkdown(t.title, t.id)))}>
                🔗 Copy link for notes
              </button>
              <button className="menu-item" onClick={() => (close(), flipRole(t))}>
                ♪ Use as music instead
              </button>
              {saved && (
                <button className="menu-item danger" onClick={() => (close(), void unsave())}>
                  ✕ Remove from my ambiences
                </button>
              )}
            </>
          )}
        </Dropdown>
      </span>
    </div>
  );
}

function PlayingStrip() {
  const ambiences = useMusic((s) => s.ambiences);
  return (
    <div className={`amb-playing ${ambiences.length ? "" : "empty"}`}>
      <div className="amb-playing-head">
        <span className="music-section-title">Playing now</span>
        <button className="clear-all" disabled={!ambiences.length} title="Turn off every ambience" onClick={clearAmbiences}>
          Clear all
        </button>
      </div>
      {ambiences.length ? (
        <div className="amb-chips">
          {ambiences.map((a) => (
            <span key={a.id} className="amb-chip" title={a.title}>
              <Bars />
              <span className="ellipsis" dir="auto">
                {a.title}
              </span>
              <button title={`Turn off “${a.title}”`} onClick={() => toggleAmbience(a)}>
                ✕
              </button>
            </span>
          ))}
        </div>
      ) : (
        <p className="muted small">No ambiences playing.</p>
      )}
    </div>
  );
}

export function AmbiencePanel() {
  const open = useMusic((s) => s.open);
  const center = useMusic((s) => s.center);
  const saved = usePrefs((s) => s.savedAmbiences);
  const overrides = usePrefs((s) => s.roleOverrides);
  useDoc((s) => s.dungeon?.musicPlaylists);
  usePrefs((s) => s.globalPlaylists);
  const playlist = center === "open" || open ? getPlaylist(open) : null;
  const key = playlist ? open : null;
  const mine = playlist ? ambiencesOf(playlist, overrides) : [];
  const inMine = new Set(mine.map((a) => a.id));
  const others = saved.filter((a) => !inMine.has(a.id) && roleOf(a, overrides) === "ambience");
  return (
    <aside className="ambience-panel">
      <header className="ambience-head">
        <h2>🌧 Ambiences</h2>
      </header>
      <PlayingStrip />
      <div className="ambience-scroll">
        {playlist && (
          <section className="amb-section in-playlist">
            <header>
              <span className="music-section-title ellipsis" dir="auto">
                In {playlist.name}
              </span>
              {mine.length > 0 && (
                <button className="link-btn" title="Turn on every ambience of this playlist" onClick={() => turnOnAmbiences(mine)}>
                  Turn all on
                </button>
              )}
            </header>
            {mine.map((a) => (
              <AmbienceRow key={a.id} t={a} open={key} openName={playlist.name} inPlaylist />
            ))}
            {!mine.length && <p className="hint">Add ambiences to this playlist with ＋ on the saved ones below, or from search.</p>}
          </section>
        )}
        <section className="amb-section">
          <header>
            <span className="music-section-title">{playlist ? "Other saved ambiences" : "Saved ambiences"}</span>
          </header>
          {others.map((a) => (
            <AmbienceRow key={a.id} t={a} open={key} openName={playlist?.name ?? null} inPlaylist={false} />
          ))}
          {!saved.length && (
            <p className="hint">
              Search with the <b>🌧 Ambience</b> filter, ▶ to preview, then ☆ to save one here. Saved ambiences are kept for every dungeon and loop until you turn them off.
            </p>
          )}
        </section>
      </div>
    </aside>
  );
}
