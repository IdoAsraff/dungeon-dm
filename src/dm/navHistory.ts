/**
 * Global back/forward (⌘⌥← / ⌘⌥→, the ← → buttons in the toolbar, mouse back/forward buttons).
 *
 * Watches the stores for "where the DM is looking" (see `NavLocation` in src/lib/navStack.ts),
 * records each change, and restores a recorded place on back/forward. Restoring only changes
 * those fields: map zoom, playback, combat state etc. are left alone.
 */
import { create } from "zustand";
import { EMPTY_STACK, locationKey, recordMove, remapLocations, step, type NavLocation, type NavStack } from "../lib/navStack";
import { pathMovedListeners, showDocInTab, useNotes } from "../notes/store";
import { useUi } from "../store/ui";
import { useDoc } from "../store/doc";
import { useSession } from "../store/session";
import { useMusic, openPlaylist } from "../music/store";
import { useCombatUi } from "../combat/store";
import { getPlaylist } from "../music/library";

interface NavState {
  stack: NavStack;
}

export const useNav = create<NavState>()(() => ({ stack: EMPTY_STACK }));

/** Where the DM is looking right now. */
export function currentLocation(): NavLocation {
  const notes = useNotes.getState();
  switch (notes.mainView) {
    case "dungeon": {
      const ui = useUi.getState();
      return { view: "dungeon", levelId: ui.currentLevelId, selection: ui.selection, peek: notes.peek };
    }
    case "notes": {
      const tab = notes.tabs.find((t) => t.id === notes.activeTab);
      return { view: "notes", tabId: tab?.id ?? null, doc: tab?.doc ?? null };
    }
    case "music": {
      const m = useMusic.getState();
      const search = m.center === "search";
      return { view: "music", list: !search && m.open ? { kind: "playlist", scope: m.open.scope, id: m.open.id } : null, search };
    }
    case "combat":
      return { view: "combat", inspect: useCombatUi.getState().inspect };
  }
}

/** False for places that no longer exist (deleted room or note, removed combatant). */
export function locationExists(l: NavLocation): boolean {
  switch (l.view) {
    case "dungeon": {
      const level = useDoc.getState().dungeon?.levels.find((x) => x.id === l.levelId);
      if (l.levelId && !level) return false;
      if (l.selection && level) {
        const list: { id: string }[] =
          l.selection.kind === "room" ? level.rooms : l.selection.kind === "door" ? level.doors : level.objects;
        if (!list.some((e) => e.id === l.selection!.id)) return false;
      }
      return !l.peek || docExists(l.peek);
    }
    case "notes":
      return !l.doc || docExists(l.doc);
    case "music":
      return !l.list || !!getPlaylist({ scope: l.list.scope, id: l.list.id });
    case "combat":
      return l.inspect?.kind !== "combatant" || useSession.getState().combat.some((c) => c.id === (l.inspect as { id: string }).id);
  }
}

function docExists(d: NonNullable<Extract<NavLocation, { view: "notes" }>["doc"]>): boolean {
  if (d.kind === "note") return useNotes.getState().files[d.path] !== undefined;
  if (d.kind === "level") return !!useDoc.getState().dungeon?.levels.some((l) => l.id === d.levelId);
  return true;
}

let restoring = false;
let timer: ReturnType<typeof setTimeout> | null = null;

/** Records the current place once the current burst of store updates is over. */
function scheduleRecord() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    const here = currentLocation();
    const { stack } = useNav.getState();
    if (restoring) {
      restoring = false;
      useNav.setState({ stack: { ...stack, current: here } });
      return;
    }
    if (stack.current && locationKey(stack.current) === locationKey(here)) return;
    useNav.setState({ stack: recordMove(stack, here) });
  }, 0);
}

function apply(l: NavLocation) {
  const notes = useNotes.getState();
  switch (l.view) {
    case "dungeon":
      useUi.getState().set({ currentLevelId: l.levelId, selection: l.selection, editingShape: false, draw: null });
      notes.set({ mainView: "dungeon", peek: l.peek });
      break;
    case "notes":
      if (l.doc) showDocInTab(l.tabId, l.doc);
      else notes.set({ mainView: "notes" });
      break;
    case "music": {
      const m = useMusic.getState();
      if (l.search) m.set({ center: "search" });
      else if (l.list) openPlaylist({ scope: l.list.scope, id: l.list.id });
      else m.set({ center: "open" });
      notes.set({ mainView: "music" });
      break;
    }
    case "combat":
      useCombatUi.getState().set({ inspect: l.inspect });
      notes.set({ mainView: "combat" });
      break;
  }
}

export function navigate(direction: "back" | "forward") {
  // Record a pending change first so "back" starts from where the DM really is.
  if (timer) {
    clearTimeout(timer);
    timer = null;
    const here = currentLocation();
    const { stack } = useNav.getState();
    if (!restoring && (!stack.current || locationKey(stack.current) !== locationKey(here))) useNav.setState({ stack: recordMove(stack, here) });
  }
  const r = step(useNav.getState().stack, direction, locationExists);
  if (!r) return;
  useNav.setState({ stack: r.stack });
  restoring = true;
  apply(r.target);
  scheduleRecord();
}

/** Starts watching the stores. Call once (DmApp). Returns a cleanup function. */
export function startNavHistory(): () => void {
  useNav.setState({ stack: { ...EMPTY_STACK, current: currentLocation() } });
  const onMoved = (remap: Parameters<typeof remapLocations>[1]) => useNav.setState({ stack: remapLocations(useNav.getState().stack, remap) });
  pathMovedListeners.add(onMoved);
  const unsubs = [
    useNotes.subscribe((s, p) => {
      if (s.mainView !== p.mainView || s.activeTab !== p.activeTab || s.tabs !== p.tabs || s.peek !== p.peek) scheduleRecord();
    }),
    useUi.subscribe((s, p) => {
      if (s.dungeonDir !== p.dungeonDir) {
        // Another dungeon: its history starts fresh.
        useNav.setState({ stack: EMPTY_STACK });
        restoring = false;
      }
      if (s.currentLevelId !== p.currentLevelId || s.selection !== p.selection) scheduleRecord();
    }),
    useMusic.subscribe((s, p) => {
      if (s.open !== p.open || s.center !== p.center) scheduleRecord();
    }),
    useCombatUi.subscribe((s, p) => {
      if (s.inspect !== p.inspect) scheduleRecord();
    }),
  ];
  return () => {
    unsubs.forEach((u) => u());
    pathMovedListeners.delete(onMoved);
    if (timer) clearTimeout(timer);
    timer = null;
  };
}
