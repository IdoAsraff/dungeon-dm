/**
 * Global back/forward history of "places" in the DM window: what is selected or inspected in
 * each view (a room on the map, a note, a playlist, a combatant...). Pure data and logic; the
 * wiring to the stores is in `src/dm/navHistory.ts`.
 *
 * Only *what you look at* is history. Map zoom/pan, playback, typing, HP and turns are not.
 */
import type { EntityRef } from "../types";
import type { DocRef } from "../notes/store";
import type { InspectorTarget } from "../combat/store";

export type NavLocation =
  | { view: "dungeon"; levelId: string | null; selection: EntityRef | null; peek: DocRef | null }
  | { view: "notes"; tabId: string | null; doc: DocRef | null }
  | { view: "music"; list: { kind: "playlist"; scope: "dungeon" | "global"; id: string } | null; search: boolean }
  | { view: "combat"; inspect: InspectorTarget | null };

export interface NavStack {
  back: NavLocation[];
  forward: NavLocation[];
  current: NavLocation | null;
}

export const EMPTY_STACK: NavStack = { back: [], forward: [], current: null };
const MAX = 100;

/** Identity of a location: two locations with the same key are the same place. */
export function locationKey(l: NavLocation): string {
  switch (l.view) {
    case "dungeon":
      return JSON.stringify(["d", l.levelId, l.selection && [l.selection.kind, l.selection.id], l.peek]);
    case "notes":
      return JSON.stringify(["n", l.tabId, l.doc]);
    case "music":
      return JSON.stringify(["m", l.list && [l.list.kind, l.list.id], l.search]);
    case "combat":
      return JSON.stringify(["c", l.inspect]);
  }
}

/** Nothing is selected or inspected in this view. */
export function isEmptyLocation(l: NavLocation): boolean {
  switch (l.view) {
    case "dungeon":
      return !l.selection && !l.peek;
    case "notes":
      return !l.doc;
    case "music":
      return !l.list && !l.search;
    case "combat":
      return !l.inspect;
  }
}

/**
 * An empty place that is immediately followed by a selection in the same view (e.g. clicking
 * empty map, then another room) is not worth going back to: back should skip to the previous
 * selection. Switching level or view is still a step.
 */
function absorbedBy(prev: NavLocation, next: NavLocation): boolean {
  if (!isEmptyLocation(prev) || prev.view !== next.view) return false;
  if (prev.view === "dungeon" && next.view === "dungeon") return prev.levelId === next.levelId;
  return true;
}

/** The user moved to `next` (by clicking, opening, switching views...). */
export function recordMove(s: NavStack, next: NavLocation): NavStack {
  if (!s.current) return { ...s, current: next };
  if (locationKey(s.current) === locationKey(next)) return { ...s, current: next };
  const prev = s.current;
  let back = s.back;
  const top = back[back.length - 1];
  if (!absorbedBy(prev, next) && !(top && locationKey(top) === locationKey(prev))) back = [...back, prev];
  // Don't keep a place twice in a row once we're back at it.
  const nextTop = back[back.length - 1];
  if (nextTop && locationKey(nextTop) === locationKey(next)) back = back.slice(0, -1);
  return { back: back.slice(-MAX), forward: [], current: next };
}

/**
 * One step back (or forward). Entries that no longer exist (deleted room, closed combatant...)
 * are skipped. Returns null when there is nowhere to go.
 */
export function step(
  s: NavStack,
  direction: "back" | "forward",
  valid: (l: NavLocation) => boolean,
): { stack: NavStack; target: NavLocation } | null {
  const from = direction === "back" ? [...s.back] : [...s.forward];
  let target: NavLocation | undefined;
  while (from.length) {
    const candidate = direction === "back" ? from.pop()! : from.shift()!;
    if (valid(candidate) && (!s.current || locationKey(candidate) !== locationKey(s.current))) {
      target = candidate;
      break;
    }
  }
  if (!target) return null;
  const here = s.current ? [s.current] : [];
  const stack =
    direction === "back"
      ? { back: from, forward: [...here, ...s.forward], current: target }
      : { back: [...s.back, ...here], forward: from, current: target };
  return { stack, target };
}

/** Rewrites note references after a note or folder moved (`from` → `to`). */
export function remapLocations(s: NavStack, remap: (d: DocRef) => DocRef): NavStack {
  const one = (l: NavLocation): NavLocation =>
    l.view === "notes" && l.doc ? { ...l, doc: remap(l.doc) } : l.view === "dungeon" && l.peek ? { ...l, peek: remap(l.peek) } : l;
  return { back: s.back.map(one), forward: s.forward.map(one), current: s.current && one(s.current) };
}
