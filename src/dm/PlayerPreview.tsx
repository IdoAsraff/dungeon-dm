import { useEffect, useMemo, useRef, useState } from "react";
import { emit } from "@tauri-apps/api/event";
import type Konva from "konva";
import { useDoc } from "../store/doc";
import { useSession } from "../store/session";
import { useUi } from "../store/ui";
import { assetUrl, backend } from "../lib/backend";
import { brightnessFilter, buildPlayerData, EVENTS, type PlayerCamera } from "../lib/playerData";
import { zoomViewAt, type ViewTransform } from "../lib/geometry";
import { MAX_SCALE, MIN_SCALE } from "../map/common";
import { MAX_BRIGHTNESS, MIN_BRIGHTNESS } from "../types";
import { compassSizeFor, PlayerMapView } from "../map/PlayerMapView";
import { applyPointer, type PointerMsg } from "../map/effects";
import { CELL } from "../map/constants";

const STORAGE_KEY = "dm.playerPreview";

const camera = (c: PlayerCamera) => void emit(EVENTS.camera, c);

/** Shows the pointer in the preview and on the player window. */
const point = (m: PointerMsg) => {
  applyPointer(m);
  void emit(EVENTS.pointer, m);
};

interface PreviewPrefs {
  width: number;
  minimized: boolean;
  brightnessOpen: boolean;
  /** "navigate": dragging pans the player window. "pointer": holding the mouse points at things. */
  mode: "navigate" | "pointer";
}

function loadPrefs(): PreviewPrefs {
  const defaults: PreviewPrefs = { width: 320, minimized: false, brightnessOpen: false, mode: "navigate" };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...defaults, ...JSON.parse(raw) };
  } catch {
    /* storage unavailable */
  }
  return defaults;
}

/** A small, resizable mirror of exactly what the player window currently shows. */
export function PlayerPreview() {
  const [prefs, setPrefs] = useState(loadPrefs);
  const dungeon = useDoc((s) => s.dungeon);
  const session = useSession();
  const dir = useUi((s) => s.dungeonDir);
  const vp = useUi((s) => s.playerViewport);
  const resizing = useRef<{ startX: number; startW: number } | null>(null);
  // While the DM drags/zooms here, show the new view at once instead of waiting for the
  // player window to report it back (player window pixels).
  const [local, setLocal] = useState<ViewTransform | null>(null);
  const localTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (localTimer.current && clearTimeout(localTimer.current)), []);
  const bodyRef = useRef<HTMLDivElement>(null);
  const pointing = useRef(false);
  /** Turns a mouse position into a grid position on the shown level (set while rendering). */
  const toGrid = useRef<(clientX: number, clientY: number) => PointerMsg | null>(() => null);

  // Pointer mode: the pointer follows the mouse while the button is held, anywhere on screen.
  useEffect(() => {
    let frame: number | null = null;
    let last: PointerMsg | null = null;
    const move = (e: MouseEvent) => {
      if (!pointing.current) return;
      last = toGrid.current(e.clientX, e.clientY);
      if (frame === null)
        frame = requestAnimationFrame(() => {
          frame = null;
          if (last && pointing.current) point(last);
        });
    };
    const up = () => {
      if (!pointing.current) return;
      pointing.current = false;
      point({ levelId: null });
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    return () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      /* ignore */
    }
  }, [prefs]);

  useEffect(() => {
    const move = (e: MouseEvent) => {
      if (!resizing.current) return;
      const w = Math.max(180, Math.min(1000, resizing.current.startW + (e.clientX - resizing.current.startX)));
      setPrefs((p) => ({ ...p, width: w }));
    };
    const up = () => (resizing.current = null);
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    return () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
    };
  }, []);

  const data = useMemo(
    () => buildPlayerData(dungeon, session, (p) => (dir ? assetUrl(dir, p) : p)),
    [dungeon, session, dir],
  );

  if (prefs.minimized) {
    return (
      <button
        className={`preview-pill ${data.blackout ? "blackout" : ""}`}
        onClick={() => setPrefs({ ...prefs, minimized: false })}
        title="Show player view preview"
      >
        ▣ Player view{data.blackout ? " · BLACKED OUT" : ""}
        {data.brightness !== 1 ? ` · ☀ ${Math.round(data.brightness * 100)}%` : ""}
      </button>
    );
  }

  const aspect = vp && vp.width > 0 && vp.height > 0 ? vp.height / vp.width : 10 / 16;
  const width = prefs.width;
  const height = Math.round(width * aspect);
  const level = vp ? (data.levels.find((l) => l.id === vp.levelId) ?? null) : null;
  const f = vp && vp.width > 0 ? width / vp.width : 1;
  const playerView: ViewTransform | null = local ?? (vp ? { x: vp.x, y: vp.y, scale: vp.scale } : null);
  const view = playerView ? { x: playerView.x * f, y: playerView.y * f, scale: playerView.scale * f } : { x: 0, y: 0, scale: 1 };

  /** Moves the player window's camera (and this preview right away). */
  const moveCamera = (v: ViewTransform) => {
    if (!vp?.levelId) return;
    setLocal(v);
    if (localTimer.current) clearTimeout(localTimer.current);
    localTimer.current = setTimeout(() => setLocal(null), 400);
    camera({ kind: "view", levelId: vp.levelId, view: v });
  };
  const onDragMove = (e: Konva.KonvaEventObject<DragEvent>) => {
    const stage = e.target.getStage();
    if (!stage || e.target !== stage || !playerView) return;
    moveCamera({ scale: playerView.scale, x: stage.x() / f, y: stage.y() / f });
  };
  const onWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const pointer = e.target.getStage()?.getPointerPosition();
    if (!pointer || !playerView) return;
    // Same feel as the player window: pinch arrives as ctrl+wheel with small deltas.
    const factor = Math.exp(-e.evt.deltaY * (e.evt.ctrlKey ? 0.01 : 0.0015));
    moveCamera(zoomViewAt(playerView, pointer.x / f, pointer.y / f, factor, MIN_SCALE, MAX_SCALE));
  };
  const focusRoomId = data.focus && level && data.focus.levelId === level.id ? data.focus.roomId : null;
  const rotation = vp?.rotation ?? 0;
  toGrid.current = (clientX, clientY) => {
    const box = bodyRef.current?.getBoundingClientRect();
    if (!box || !vp?.levelId) return null;
    // Screen -> stage -> (un-rotated) world pixels -> grid squares.
    const sx = (clientX - box.left - view.x) / view.scale;
    const sy = (clientY - box.top - view.y) / view.scale;
    const [wx, wy] = rotation === 90 ? [sy, -sx] : [sx, sy];
    return { levelId: vp.levelId, x: wx / CELL, y: wy / CELL };
  };
  const pointerMode = prefs.mode === "pointer";
  const onBodyMouseDown = (e: React.MouseEvent) => {
    if (!pointerMode || e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    const m = toGrid.current(e.clientX, e.clientY);
    if (!m) return;
    e.preventDefault();
    pointing.current = true;
    point(m);
  };

  return (
    <div className="player-preview" style={{ width }}>
      <div className="preview-header">
        <span>Player view</span>
        {vp && data.levels.length > 1 ? (
          <select
            className="preview-level"
            value={vp.levelId ?? ""}
            onChange={(e) => camera({ kind: "level", levelId: e.target.value })}
            title="Level shown on the player window (levels with revealed rooms)"
          >
            {data.levels.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        ) : (
          level && <span> · {level.name}</span>
        )}
        {data.blackout && <span className="preview-flag">BLACKED OUT</span>}
        <span className="grow" />
        {vp && (
          <button
            className={`icon-btn mode-btn ${pointerMode ? "on" : ""}`}
            onClick={() => setPrefs({ ...prefs, mode: pointerMode ? "navigate" : "pointer" })}
            title={
              pointerMode
                ? "Pointer: hold the mouse on the preview to point at things on the player screen (a bright dot with a trail). Click for navigation."
                : "Navigation: drag the preview to move the player window's view. Click for the pointer."
            }
          >
            {pointerMode ? "🔦" : "✋"}
          </button>
        )}
        <button
          className={`icon-btn brightness-btn ${prefs.brightnessOpen || data.brightness !== 1 ? "on" : ""}`}
          title="Player window brightness"
          onClick={() => setPrefs({ ...prefs, brightnessOpen: !prefs.brightnessOpen })}
        >
          ☀{data.brightness !== 1 ? ` ${Math.round(data.brightness * 100)}%` : ""}
        </button>
        {vp && (
          <button className="icon-btn" title="Player window fullscreen on/off (F in the player window)" onClick={() => camera({ kind: "fullscreen" })}>
            ⛶
          </button>
        )}
        <button className="icon-btn" title="Minimize" onClick={() => setPrefs({ ...prefs, minimized: true })}>
          ▁
        </button>
      </div>
      <PlayerControls />
      {prefs.brightnessOpen && <BrightnessRow value={data.brightness} />}
      <div
        ref={bodyRef}
        className={`preview-body ${pointerMode ? "pointer-mode" : ""}`}
        style={{ height, filter: brightnessFilter(data.brightness) }}
        onMouseDown={onBodyMouseDown}
      >
        {vp ? (
          <PlayerMapView
            level={level}
            focusRoomId={focusRoomId}
            width={width}
            height={height}
            view={view}
            rotation={rotation}
            compass={data.compass}
            compassSize={compassSizeFor(vp.width, vp.height) * f}
            blackout={data.blackout}
            handout={data.handout?.urls ?? null}
            blackoutLabel="Players see a black screen"
            interactive
            draggable={!pointerMode}
            onWheel={onWheel}
            onDragMove={onDragMove}
          />
        ) : null}
        {vp && level && (
          <div className="preview-zoom">
            <button onClick={() => camera({ kind: "zoom", factor: 1.25 })} title="Zoom the player window in">
              +
            </button>
            <button onClick={() => camera({ kind: "zoom", factor: 0.8 })} title="Zoom the player window out">
              −
            </button>
            <button onClick={() => camera({ kind: "fit" })} title="Show everything revealed on this level">
              ⤢
            </button>
          </div>
        )}
        {!vp && (
          <div className="preview-empty">
            <span>Player window not open</span>
            <button onClick={() => void backend.showPlayerWindow()}>Open it</button>
          </div>
        )}
      </div>
      <div
        className="preview-resize"
        title="Drag to resize"
        onMouseDown={(e) => {
          e.preventDefault();
          resizing.current = { startX: e.clientX, startW: prefs.width };
        }}
      />
    </div>
  );
}

/** What the player window shows: blackout, whole level, rotation, compass, handout. */
function PlayerControls() {
  const blackout = useSession((s) => s.blackout);
  const rotation = useSession((s) => s.rotation);
  const compass = useSession((s) => s.compass);
  const handout = useSession((s) => s.handout);
  const session = useSession.getState;

  const showWholeLevel = () => {
    const dungeon = useDoc.getState().dungeon;
    // The level the player window shows right now (players can switch it themselves).
    const levelId = useUi.getState().playerViewport?.levelId ?? session().playerLevelId ?? useUi.getState().currentLevelId;
    const level = dungeon?.levels.find((l) => l.id === levelId);
    if (!level || !level.rooms.some((r) => r.playerKnown)) {
      useUi.getState().showToast(`Nothing is revealed on ${level?.name ?? "this level"} yet.`);
      return;
    }
    session().showWholeLevel(level.id);
  };

  return (
    <div className="preview-controls" role="group" aria-label="Player window">
      <button
        className={blackout ? "danger-on" : ""}
        onClick={() => session().setBlackout(!blackout)}
        title={blackout ? "The player window is black — click to show the map again" : "Black out the player window"}
      >
        {blackout ? "◼ Blacked out" : "◼ Blackout"}
      </button>
      <button onClick={showWholeLevel} title="Zoom the player window out to everything revealed on the players' current level (clears the focused room)">
        ⤢ Whole level
      </button>
      <button onClick={() => session().toggleRotation()} title={rotation === 0 ? "Rotate the player view 90° clockwise" : "Rotate the player view back"}>
        {rotation === 0 ? "⟳ Rotate" : "⟲ Unrotate"}
      </button>
      <button
        className={compass ? "active" : ""}
        onClick={() => session().setCompass(!compass)}
        title={compass ? "Hide the compass on the player window" : "Show a compass on the player window"}
      >
        🧭 Compass
      </button>
      {handout && (
        <button className="danger-on" onClick={() => session().showHandout(null)} title="The players see an image — click to go back to the map">
          🖼 Hide handout
        </button>
      )}
    </div>
  );
}

/** Slider row for the player window's brightness. */
function BrightnessRow({ value }: { value: number }) {
  const set = (v: number) => useSession.getState().setBrightness(v);
  return (
    <div className="brightness-row">
      <span className="brightness-icon dim">☀</span>
      <input
        type="range"
        min={MIN_BRIGHTNESS}
        max={MAX_BRIGHTNESS}
        step={0.05}
        value={value}
        onChange={(e) => set(Number(e.target.value))}
        onDoubleClick={() => set(1)}
        title="Player window brightness · double-click for normal"
      />
      <span className="brightness-icon">☀</span>
      <span className="brightness-value">{Math.round(value * 100)}%</span>
      <button disabled={value === 1} onClick={() => set(1)} title="Back to normal brightness">
        Reset
      </button>
    </div>
  );
}
