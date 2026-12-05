/**
 * Visual effects shared by the DM map, the player window and the DM's
 * preview of it: the DM's pointer, rooms fading in when revealed, and crossfading
 * handouts.
 */
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { Circle, Group, Line } from "react-konva";
import type { Polygon } from "../types";
import { toFlat } from "../lib/geometry";
import { CELL } from "./constants";

// ---- animation clock -------------------------------------------------------------

/** Current time, re-rendering every frame while `active` is true. */
export function useAnimationNow(active: boolean): number {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (!active) return;
    let frame = requestAnimationFrame(function tick(t) {
      setNow(t);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [active]);
  return active ? now : performance.now();
}

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

// ---- pointer ----------------------------------------------------------------------

/** How long the trail behind a moving pointer stays visible. */
export const TRAIL_MS = 450;
const POINTER_COLOR = "#ff3b30";

/** DM -> player: where the DM is pointing (grid squares), or `levelId: null` when released. */
export type PointerMsg = { levelId: string; x: number; y: number } | { levelId: null };

interface TrailPoint {
  x: number;
  y: number;
  /** performance.now() in the window that shows it. */
  t: number;
}

interface PointerState {
  levelId: string | null;
  /** Where the pointer is while the DM holds the mouse button; null otherwise. */
  at: { x: number; y: number } | null;
  trail: TrailPoint[];
}

/** The DM's pointer as shown in this window (each window has its own copy). */
export const usePointer = create<PointerState>()(() => ({ levelId: null, at: null, trail: [] }));

let clearTimer: ReturnType<typeof setTimeout> | null = null;

/** Shows a pointer message in this window (the DM preview calls it too, for itself). */
export function applyPointer(msg: PointerMsg) {
  const now = performance.now();
  const s = usePointer.getState();
  if (clearTimer) clearTimeout(clearTimer);
  clearTimer = null;
  if (msg.levelId === null) {
    usePointer.setState({ at: null });
    // Let the trail fade, then forget it.
    clearTimer = setTimeout(() => usePointer.setState({ trail: [] }), TRAIL_MS + 50);
    return;
  }
  const fresh = s.levelId === msg.levelId ? s.trail.filter((p) => now - p.t < TRAIL_MS) : [];
  usePointer.setState({ levelId: msg.levelId, at: { x: msg.x, y: msg.y }, trail: [...fresh, { x: msg.x, y: msg.y, t: now }] });
}

/**
 * The DM's pointer on `levelId`: a bright red dot while the mouse is held, with a short trail
 * that fades behind it. `unit` is one screen "pixel" of the design, so the dot looks the same
 * relative to the window on a TV and in the small preview; `viewScale` is the stage scale.
 */
export function PointerMark({ levelId, viewScale, unit }: { levelId: string; viewScale: number; unit: number }) {
  const { levelId: on, at, trail } = usePointer();
  const now = useAnimationNow(on === levelId && (at !== null || trail.length > 0));
  if (on !== levelId) return null;
  const px = unit / Math.max(viewScale, 0.001);
  const live = trail.filter((p) => now - p.t < TRAIL_MS);
  const pulse = 1 + 0.08 * Math.sin(now / 140);
  return (
    <Group listening={false}>
      {live.slice(1).map((p, i) => {
        const a = live[i];
        const k = 1 - (now - p.t) / TRAIL_MS;
        return (
          <Line
            key={p.t}
            points={[a.x * CELL, a.y * CELL, p.x * CELL, p.y * CELL]}
            stroke={POINTER_COLOR}
            strokeWidth={9 * px * (0.4 + 0.6 * k)}
            lineCap="round"
            opacity={0.55 * k}
            shadowColor={POINTER_COLOR}
            shadowBlur={10 * px}
          />
        );
      })}
      {at && (
        <>
          <Circle x={at.x * CELL} y={at.y * CELL} radius={22 * px * pulse} fill={POINTER_COLOR} opacity={0.28} shadowColor={POINTER_COLOR} shadowBlur={30 * px} />
          <Circle x={at.x * CELL} y={at.y * CELL} radius={10 * px} fill={POINTER_COLOR} shadowColor={POINTER_COLOR} shadowBlur={18 * px} />
          <Circle x={at.x * CELL} y={at.y * CELL} radius={4.5 * px} fill="#fff" />
        </>
      )}
    </Group>
  );
}

/** Size of the pointer's design "pixel" for a window of this size (a 1080p TV ≈ 1.2). */
export function pointerUnit(width: number, height: number): number {
  return Math.max(0.35, Math.min(width, height) / 900);
}

// ---- rooms fading in on reveal -----------------------------------------------------

export const REVEAL_MS = 1400;

/**
 * Tracks rooms that became known while this view was showing the level and
 * returns when each started fading in. Rooms already known when the level is
 * first shown do not fade.
 */
export function useRevealFades(levelId: string | null, roomIds: string[]): Map<string, number> {
  const seen = useRef<{ levelId: string | null; ids: Set<string> }>({ levelId: null, ids: new Set() });
  const fades = useRef(new Map<string, number>());
  if (seen.current.levelId !== levelId) {
    seen.current = { levelId, ids: new Set(roomIds) };
    fades.current = new Map();
  } else {
    for (const id of roomIds) {
      if (!seen.current.ids.has(id)) {
        seen.current.ids.add(id);
        fades.current.set(id, performance.now());
      }
    }
    // Concealed rooms may fade in again if they are revealed later.
    for (const id of [...seen.current.ids]) if (!roomIds.includes(id)) seen.current.ids.delete(id);
  }
  const now = performance.now();
  for (const [id, at] of fades.current) if (now - at > REVEAL_MS) fades.current.delete(id);
  return fades.current;
}

/** Black veils over newly revealed rooms that dissolve away. */
export function RevealVeils({ rooms, fades }: { rooms: { id: string; polygon: Polygon }[]; fades: Map<string, number> }) {
  const now = useAnimationNow(fades.size > 0);
  return (
    <Group listening={false}>
      {rooms.map((r) => {
        const at = fades.get(r.id);
        if (at === undefined) return null;
        const t = Math.min(1, (now - at) / REVEAL_MS);
        if (t >= 1) return null;
        return <Line key={r.id} points={toFlat(r.polygon, CELL)} closed fill="#000" opacity={1 - easeOut(t)} />;
      })}
    </Group>
  );
}

// ---- handouts ----------------------------------------------------------------------

const HANDOUT_MS = 600;

/** Full-screen handout image that fades in, fades out, and crossfades when it changes. */
export function HandoutLayer({ urls }: { urls: string[] | null }) {
  const [layers, setLayers] = useState<{ url: string; urls: string[]; key: number; leaving: boolean }[]>([]);
  const url = urls?.length ? urls.join("\n") : null;
  const seq = useRef(0);
  useEffect(() => {
    setLayers((ls) => {
      const current = ls.find((l) => !l.leaving);
      if (current?.url === url) return ls;
      const next = ls.map((l) => ({ ...l, leaving: true }));
      if (url) next.push({ url, urls: url.split("\n"), key: ++seq.current, leaving: false });
      return next;
    });
    const t = setTimeout(() => setLayers((ls) => ls.filter((l) => !l.leaving)), HANDOUT_MS + 50);
    return () => clearTimeout(t);
  }, [url]);
  return (
    <>
      {layers.map((l) => (
        <div
          key={l.key}
          className={`player-handout ${l.urls.length > 1 ? "many" : ""} ${l.leaving ? "leaving" : "entering"}`}
          style={{ animationDuration: `${HANDOUT_MS}ms` }}
        >
          {l.urls.map((u, i) => (
            <img key={i} src={u} alt="" />
          ))}
        </div>
      ))}
    </>
  );
}
