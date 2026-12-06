/**
 * The toolbar's Music tab doubles as a mini-player: while a track is loaded it shows its
 * name with play/pause and next, and how many ambiences are on, on every view.
 */
import { skipNext, togglePlay, useMusic } from "./store";

export function MusicTab({ on, onClick }: { on: boolean; onClick: () => void }) {
  const now = useMusic((s) => s.now);
  const playing = useMusic((s) => s.playing);
  const ambiences = useMusic((s) => s.ambiences);
  const t = now?.ref;
  const amb = ambiences.length;
  const ambTitle = amb ? `\n🌧 ${ambiences.map((a) => a.title).join(", ")}` : "";
  return (
    <>
      <button className={on ? "on" : ""} onClick={onClick} title={t ? `Music (⌘3)\nNow ${playing ? "playing" : "paused"}: ${t.title}${ambTitle}` : `Music (⌘3)${ambTitle}`}>
        🎵 {t ? <span className="music-tab-track">{t.title}</span> : <span className="vs-label">Music</span>}
        {amb > 0 && (
          <span className="amb-count" title={`${amb} ${amb === 1 ? "ambience" : "ambiences"} on`}>
            🌧{amb}
          </span>
        )}
      </button>
      {t && (
        <span className="mini-player" role="group" aria-label="Music controls">
          <button title={playing ? "Pause music" : "Play music"} onClick={togglePlay} disabled={now?.loading}>
            {playing ? "⏸" : "▶"}
          </button>
          <button title="Next track" onClick={skipNext} disabled={!now?.playlist}>
            ⏭
          </button>
        </span>
      )}
    </>
  );
}
