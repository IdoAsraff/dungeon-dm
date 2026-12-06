/**
 * Searching the online sources: the search box with its Music / Ambience filter, and the
 * results. Music plays (streamed) with ▶; an ambience is previewed with ▶ and saved with ☆.
 */
import { useEffect, useState, type ReactNode } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { usePrefs } from "../lib/prefs";
import { roleOf } from "./playlists";
import { SOURCES, type Role, type SourceId, type Track } from "./catalog";
import { LIVE_IDS, LIVE_SOURCES, type LiveId } from "./sources";
import { addLocalFiles, removeLocalFile, unsaveAmbience } from "./library";
import { confirmAsync } from "../components/ui";
import { AddToPlaylist, Bars, Cover, DownloadBadge, RoleChip, fmtTime, sourceName, useRole } from "./parts";
import { clearSearch, loadMore, playTrack, previewAmbience, runSearch, saveAndAdopt, setSourceFilter, toggleFilter, togglePlay, useMusic } from "./store";

/** "All sources" or one source (a source that needs a key says so). */
function SourcePicker() {
  const source = useMusic((s) => s.source);
  const freesoundKey = usePrefs((s) => s.freesoundKey);
  const jamendoKey = usePrefs((s) => s.jamendoKey);
  const keys = { freesoundKey, jamendoKey };
  const ids = Object.keys(SOURCES) as SourceId[];
  return (
    <select
      className={`source-filter ${source ? "on" : ""}`}
      value={source ?? ""}
      title="Search one source only"
      onChange={(e) => setSourceFilter((e.target.value || null) as SourceId | null)}
    >
      <option value="">All sources</option>
      {ids.map((id) => {
        const key = (LIVE_SOURCES as Partial<Record<SourceId, { key?: "freesoundKey" | "jamendoKey" }>>)[id]?.key;
        return (
          <option key={id} value={id}>
            {SOURCES[id].name}
            {key && !keys[key].trim() ? " (needs a key)" : ""}
          </option>
        );
      })}
    </select>
  );
}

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
      <SourcePicker />
      {(loading || failed.length > 0) && (
        <span className="muted small catalog-status" title={failed.length ? "Check the internet connection. ⚙ can try again." : undefined}>
          {loading ? "Loading…" : `⚠ ${failed.map((f) => (f === "tta" ? "Tabletop Audio" : "Incompetech")).join(" and ")} offline`}
        </span>
      )}
      <span className="grow" />
      <button className="icon-btn add-files" title="Add your own audio files (MP3, M4A, WAV, FLAC…). They stay on this computer." onClick={() => void addLocalFiles()}>
        📁＋
      </button>
      <button className="icon-btn" title="Sources, Freesound key, downloads and credits" onClick={onSettings}>
        ⚙
      </button>
    </div>
  );
}

async function removeLocal(t: Track) {
  const ok = await confirmAsync(
    <>
      Remove <b dir="auto">{t.title}</b> from 📁 My files on this computer?
    </>,
    { confirmLabel: "Remove", danger: true },
  );
  if (ok) await removeLocalFile(t);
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
          {t.tags.length > 0 && <span className="result-tags"> · {t.tags.slice(0, 4).join(", ")}</span>}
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
        {saved && <DownloadBadge t={t} />}
        <AddToPlaylist t={t} />
        {t.source === "local" && (
          <button className="icon-btn danger-hover" title="Remove this file from this computer (playlists keep it, shown as missing)" onClick={() => void removeLocal(t)}>
            🗑
          </button>
        )}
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

function ResultSection({ title, tracks, children, empty }: { title: string; tracks: Track[]; children?: ReactNode; empty: string | null }) {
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
          More ({tracks.length - shown})
        </button>
      )}
      {!tracks.length && empty && <p className="hint">{empty}</p>}
      {children}
    </section>
  );
}

const KEY_HINT: Partial<Record<LiveId, string>> = {
  freesound: "⚙ Add a free Freesound key for many more ambiences.",
  jamendo: "⚙ Add a free Jamendo key for a large music library.",
};

/** Each live source's results of one role (status lines only in the source's own section). */
function LiveResultsFor({ role }: { role: Role }) {
  const live = useMusic((s) => s.live);
  const overrides = usePrefs((s) => s.roleOverrides);
  return (
    <>
      {LIVE_IDS.map((id) => {
        const r = live[id];
        if (r.status === "idle") return null;
        const own = LIVE_SOURCES[id].role === role;
        const tracks = r.tracks.filter((t) => roleOf(t, overrides) === role);
        if (!own && !tracks.length) return null;
        return (
          <div key={id} className="live-results">
            <h4>
              {SOURCES[id].name} {own && r.status === "loading" && <span className="muted">…</span>}
              {own && r.status === "ok" && <span className="muted">{tracks.length || "—"}</span>}
            </h4>
            {own && r.status === "nokey" && <p className="hint">{KEY_HINT[id]}</p>}
            {own && r.status === "error" && <p className="error small">{r.message}</p>}
            {tracks.map((t) => (
              <ResultRow key={t.id} t={t} />
            ))}
            {own && r.more && (
              <button className="show-more" disabled={r.loadingMore} onClick={() => void loadMore(id)}>
                {r.loadingMore ? "…" : "More"}
              </button>
            )}
          </div>
        );
      })}
    </>
  );
}

export function SearchResults() {
  const results = useMusic((s) => s.results);
  const filter = useMusic((s) => s.filter);
  const source = useMusic((s) => s.source);
  const query = useMusic((s) => s.query);
  const open = useMusic((s) => s.open);
  const live = useMusic((s) => s.live);
  const overrides = usePrefs((s) => s.roleOverrides);
  const music = results.filter((t) => roleOf(t, overrides) === "music");
  const ambience = results.filter((t) => roleOf(t, overrides) === "ambience");
  const what = query.trim() ? `for “${query.trim()}”` : "";
  // "No music…" only when nothing at all came back for that role.
  const liveHas = (role: Role) => LIVE_IDS.some((id) => live[id].status === "loading" || live[id].tracks.some((t) => roleOf(t, overrides) === role));
  const catalogSource = !source || source === "tta" || source === "incompetech" || source === "local";
  const noFiles = source === "local" && !results.length;
  // A section with nothing to show at all (e.g. ♪ Music when only BBC is picked) is left out.
  const liveShows = (role: Role) =>
    LIVE_IDS.some((id) => live[id].status !== "idle" && (LIVE_SOURCES[id].role === role || live[id].tracks.some((t) => roleOf(t, overrides) === role)));
  const showMusic = filter !== "ambience" && (music.length > 0 || catalogSource || liveShows("music"));
  const showAmbience = filter !== "music" && (ambience.length > 0 || catalogSource || liveShows("ambience"));
  return (
    <div className="music-results">
      {open && (
        <button className="icon-btn music-back" onClick={() => useMusic.getState().set({ center: "open" })}>
          ← Back
        </button>
      )}
      {noFiles && (
        <p className="hint">
          No files yet: <button className="link-btn" onClick={() => void addLocalFiles()}>📁＋ add your own audio files</button> (they stay on this computer).
        </p>
      )}
      {!noFiles && showMusic && (
        <ResultSection title="♪ Music" tracks={music} empty={catalogSource && !liveHas("music") ? `No music ${what}.` : null}>
          <LiveResultsFor role="music" />
        </ResultSection>
      )}
      {!noFiles && showAmbience && (
        <ResultSection title="🌧 Ambience" tracks={ambience} empty={catalogSource && !liveHas("ambience") ? `No ambiences ${what}.` : null}>
          <LiveResultsFor role="ambience" />
        </ResultSection>
      )}
    </div>
  );
}
