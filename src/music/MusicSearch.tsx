/**
 * Searching the online sources: the search box with its Music / Ambience filter, and the
 * results. Music plays (streamed) with ▶; an ambience is previewed with ▶ and saved with ☆.
 */
import { useEffect, useState, type ReactNode } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { usePrefs } from "../lib/prefs";
import { roleOf } from "./playlists";
import type { Track } from "./catalog";
import { unsaveAmbience } from "./library";
import { AddToPlaylist, Bars, Cover, DownloadBadge, RoleChip, fmtTime, sourceName, useRole } from "./parts";
import { clearSearch, playTrack, previewAmbience, runSearch, saveAndAdopt, toggleFilter, togglePlay, useMusic } from "./store";

export function SearchBar({ onSettings }: { onSettings: () => void }) {
  const query = useMusic((s) => s.query);
  const filter = useMusic((s) => s.filter);
  const catalogs = useMusic((s) => s.catalogs);
  const [draft, setDraft] = useState(query);
  useEffect(() => setDraft(query), [query]);
  useEffect(() => {
    if (draft === useMusic.getState().query) return;
    const t = setTimeout(() => void runSearch(draft), 250);
    return () => clearTimeout(t);
  }, [draft]);
  const loading = Object.values(catalogs).includes("loading");
  const failed = (Object.keys(catalogs) as (keyof typeof catalogs)[]).filter((k) => catalogs[k] === "error");
  return (
    <div className="music-search">
      <div className="music-search-box">
        <span className="music-search-icon">⌕</span>
        <input
          type="search"
          dir="auto"
          placeholder="Search: tavern, battle, cave, rain…"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setDraft("");
              clearSearch();
            }
          }}
        />
      </div>
      <div className="role-filter" role="group" aria-label="Show only">
        <button
          className={`filter-btn music ${filter === "music" ? "on" : ""}`}
          title={filter === "music" ? "Showing music only. Click again to show both." : "Show music only"}
          onClick={() => toggleFilter("music")}
        >
          ♪ Music
        </button>
        <button
          className={`filter-btn ambience ${filter === "ambience" ? "on" : ""}`}
          title={filter === "ambience" ? "Showing ambiences only. Click again to show both." : "Show ambiences only"}
          onClick={() => toggleFilter("ambience")}
        >
          🌧 Ambience
        </button>
      </div>
      {(loading || failed.length > 0) && (
        <span className="muted small catalog-status" title={failed.length ? "Check the internet connection. ⚙ Sources & storage can try again." : undefined}>
          {loading ? "Loading catalogs…" : `⚠ Couldn't load ${failed.map((f) => (f === "tta" ? "Tabletop Audio" : "Incompetech")).join(" and ")}`}
        </span>
      )}
      <span className="grow" />
      <button className="icon-btn" title="Sources, Freesound key, downloads and credits" onClick={onSettings}>
        ⚙
      </button>
    </div>
  );
}

function ResultRow({ t }: { t: Track }) {
  const role = useRole(t);
  const isNow = useMusic((s) => s.now?.ref.id === t.id);
  const playing = useMusic((s) => s.playing);
  const preview = useMusic((s) => (s.preview?.ref.id === t.id ? s.preview : null));
  const ambienceOn = useMusic((s) => s.ambiences.some((a) => a.id === t.id));
  const saved = usePrefs((s) => s.savedAmbiences.some((a) => a.id === t.id));
  const active = role === "music" ? isNow && playing : !!preview?.playing;
  const play = () => {
    if (role === "music") return isNow ? togglePlay() : playTrack(t);
    previewAmbience(t);
  };
  return (
    <div className={`result-row ${role} ${active || ambienceOn ? "current" : ""}`} onDoubleClick={play}>
      <button
        className={`result-play ${active ? "on" : ""}`}
        title={role === "music" ? (active ? "Pause" : "Play (streamed from the internet)") : active ? "Pause the preview" : "Preview this ambience (plays once, the music keeps playing)"}
        onClick={play}
      >
        {active ? "⏸" : "▶"}
      </button>
      <Cover src={t.image} size={36} icon={role === "music" ? "♪" : "🌧"} />
      <div className="result-text">
        <span className="ellipsis result-title" dir="auto">
          {(active || ambienceOn) && <Bars />}
          {t.title}
        </span>
        <span className="muted small ellipsis" dir="auto">
          {t.artist && t.artist !== sourceName(t) ? `${t.artist} · ` : ""}
          {sourceName(t)}
          {t.tags.length > 0 && <span className="result-tags"> · {t.tags.slice(0, 6).join(", ")}</span>}
        </span>
      </div>
      <RoleChip t={t} />
      <span className="track-time muted">{fmtTime(t.durationMs)}</span>
      <span className="result-actions">
        {role === "ambience" &&
          (saved ? (
            <button className="icon-btn save-btn saved" title="Saved in your ambiences. Click to remove it from them." onClick={() => unsaveAmbience(t.id)}>
              ★
            </button>
          ) : (
            <button className="icon-btn save-btn" title="Save to your ambiences (downloads it so it can loop)" onClick={() => saveAndAdopt(t)}>
              ☆
            </button>
          ))}
        {saved && <DownloadBadge t={t} compact />}
        <AddToPlaylist t={t} />
        {t.page && (
          <button className="icon-btn" title={`Open on ${sourceName(t)} (license: ${t.license})`} onClick={() => void openUrl(t.page!)}>
            ↗
          </button>
        )}
      </span>
    </div>
  );
}

const PAGE = 40;

function ResultSection({ title, tracks, children, empty }: { title: string; tracks: Track[]; children?: ReactNode; empty: string }) {
  const [shown, setShown] = useState(PAGE);
  const query = useMusic((s) => s.query);
  useEffect(() => setShown(PAGE), [query]);
  return (
    <section className="result-section">
      <h3>
        {title} <span className="muted">{tracks.length || ""}</span>
      </h3>
      {tracks.slice(0, shown).map((t) => (
        <ResultRow key={t.id} t={t} />
      ))}
      {tracks.length > shown && (
        <button className="show-more" onClick={() => setShown(shown + PAGE * 2)}>
          Show more ({tracks.length - shown} left)
        </button>
      )}
      {!tracks.length && <p className="hint">{empty}</p>}
      {children}
    </section>
  );
}

function FreesoundResults() {
  const fs = useMusic((s) => s.freesound);
  const overrides = usePrefs((s) => s.roleOverrides);
  const tracks = fs.tracks.filter((t) => roleOf(t, overrides) === "ambience");
  if (fs.status === "idle") return null;
  return (
    <div className="freesound-results">
      <h4>
        Freesound {fs.status === "loading" && <span className="muted">searching…</span>}
        {fs.status === "ok" && <span className="muted">{tracks.length || "no matches"}</span>}
      </h4>
      {fs.status === "nokey" && <p className="hint">Add your free Freesound key in ⚙ to also search thousands of ambient sounds (rain, fire, crowds, caves…).</p>}
      {fs.status === "error" && <p className="error small">{fs.message}</p>}
      {tracks.map((t) => (
        <ResultRow key={t.id} t={t} />
      ))}
    </div>
  );
}

export function SearchResults() {
  const results = useMusic((s) => s.results);
  const filter = useMusic((s) => s.filter);
  const query = useMusic((s) => s.query);
  const open = useMusic((s) => s.open);
  const overrides = usePrefs((s) => s.roleOverrides);
  const music = results.filter((t) => roleOf(t, overrides) === "music");
  const ambience = results.filter((t) => roleOf(t, overrides) === "ambience");
  const what = query.trim() ? `for “${query.trim()}”` : "";
  return (
    <div className="music-results">
      {open && (
        <button className="icon-btn music-back" onClick={() => useMusic.getState().set({ center: "open" })}>
          ← Back to the playlist
        </button>
      )}
      {filter !== "ambience" && <ResultSection title="♪ Music" tracks={music} empty={`No music ${what}. Try another word (a mood, an instrument, a place).`} />}
      {filter !== "music" && (
        <ResultSection title="🌧 Ambience" tracks={ambience} empty={`No ambiences ${what} in Tabletop Audio.`}>
          <FreesoundResults />
        </ResultSection>
      )}
    </div>
  );
}
