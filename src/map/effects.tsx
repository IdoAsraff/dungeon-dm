/**
 * Visual effects shared by the DM map, the player window and the DM's
 * preview of it: the DM's pointer, rooms fading in when revealed, and crossfading
 * handouts.
 */
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { Group, Line } from "react-konva";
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
// Arcane violet, like a spell's light rather than a laser.
const POINTER_COLOR = "#9d6bff";
const POINTER_LIGHT = "#d9c2ff";

/**
 * DM -> player: where the DM is pointing, as a fraction (0–1) of the window's width and height,
 * or `{ up: true }` when released. Screen-relative, so it lands on the same spot of whatever the
 * players see (map or handout), and the preview is an exact scaled copy of the player window.
 */
export type PointerMsg = { x: number; y: number } | { up: true };

interface TrailPoint {
  x: number;
  y: number;
  /** performance.now() in the window that shows it. */
  t: number;
}

interface PointerState {
  /** Where the pointer is while the DM holds the mouse button; null otherwise. */
  at: { x: number; y: number } | null;
  trail: TrailPoint[];
}

/** The DM's pointer as shown in this window (each window has its own copy). */
export const usePointer = create<PointerState>()(() => ({ at: null, trail: [] }));

let clearTimer: ReturnType<typeof setTimeout> | null = null;

/** Shows a pointer message in this window (the DM preview calls it too, for itself). */
export function applyPointer(msg: PointerMsg) {
  const now = performance.now();
  if (clearTimer) clearTimeout(clearTimer);
  clearTimer = null;
  if ("up" in msg) {
    usePointer.setState({ at: null });
    // Let the trail fade, then forget it.
    clearTimer = setTimeout(() => usePointer.setState({ trail: [] }), TRAIL_MS + 50);
    return;
  }
  const fresh = usePointer.getState().trail.filter((p) => now - p.t < TRAIL_MS);
  usePointer.setState({ at: { x: msg.x, y: msg.y }, trail: [...fresh, { x: msg.x, y: msg.y, t: now }] });
}

/** Size of the pointer's design "pixel" for a window of this size (a 1080p TV ≈ 1.2). */
export function pointerUnit(width: number, height: number): number {
  return Math.max(0.35, Math.min(width, height) / 900);
}

/**
 * The DM's pointer, drawn over everything the players see (map and handouts; only a blackout
 * covers it): a glowing violet mote inside a slowly turning rune ring while the mouse is held,
 * leaving a short wake of fading motes behind it.
 */
export function PointerOverlay({ width, height }: { width: number; height: number }) {
  const { at, trail } = usePointer();
  const now = useAnimationNow(at !== null || trail.length > 0);
  if (!at && !trail.length) return null;
  const u = pointerUnit(width, height);
  const live = trail.filter((p) => now - p.t < TRAIL_MS);
  const pulse = 1 + 0.08 * Math.sin(now / 140);
  const X = (x: number) => x * width;
  const Y = (y: number) => y * height;
  return (
    <svg className="pointer-overlay" width={width} height={height}>
      <defs>
        <filter id="pointer-glow" x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur stdDeviation={6 * u} />
        </filter>
      </defs>
      {live.slice(1).map((p, i) => {
        const a = live[i];
        const k = 1 - (now - p.t) / TRAIL_MS;
        return (
          <line
            key={p.t}
            className="pointer-trail"
            x1={X(a.x)}
            y1={Y(a.y)}
            x2={X(p.x)}
            y2={Y(p.y)}
            stroke={POINTER_COLOR}
            strokeWidth={7 * u * (0.3 + 0.7 * k)}
            strokeLinecap="round"
            opacity={0.45 * k}
          />
        );
      })}
      {/* Motes of light left along the path; each drifts up a little as it fades. */}
      {live.map((p, i) => {
        const k = 1 - (now - p.t) / TRAIL_MS;
        const wobble = ((i * 37) % 7) - 3;
        return (
          <circle
            key={`m${p.t}`}
            cx={X(p.x) + wobble * u}
            cy={Y(p.y) - (1 - k) * 10 * u}
            r={(2.4 + (i % 3) * 1.1) * u * (0.5 + 0.5 * k)}
            fill={POINTER_LIGHT}
            opacity={0.9 * k}
          />
        );
      })}
      {at && (
        <g className="pointer-dot">
          <circle cx={X(at.x)} cy={Y(at.y)} r={27 * u * pulse} fill={POINTER_COLOR} opacity={0.65} filter="url(#pointer-glow)" />
          {/* A thin rune ring turning slowly around the point. */}
          <circle
            cx={X(at.x)}
            cy={Y(at.y)}
            r={19 * u}
            fill="none"
            stroke={POINTER_LIGHT}
            strokeWidth={2.2 * u}
            strokeDasharray={`${2.2 * u} ${5 * u}`}
            strokeLinecap="round"
            opacity={0.85}
            transform={`rotate(${(now / 25) % 360} ${X(at.x)} ${Y(at.y)})`}
          />
          <circle cx={X(at.x)} cy={Y(at.y)} r={10 * u} fill={POINTER_COLOR} stroke="rgba(30, 0, 60, 0.55)" strokeWidth={1.2 * u} />
          <circle cx={X(at.x)} cy={Y(at.y)} r={4.5 * u} fill="#f6efff" />
        </g>
      )}
    </svg>
  );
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
