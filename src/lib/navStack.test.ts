import { describe, expect, it } from "vitest";
import { EMPTY_STACK, recordMove, remapLocations, step, type NavLocation, type NavStack } from "./navStack";

const room = (id: string, levelId = "L1"): NavLocation => ({ view: "dungeon", levelId, selection: { kind: "room", id }, peek: null });
const emptyMap = (levelId = "L1"): NavLocation => ({ view: "dungeon", levelId, selection: null, peek: null });
const note = (path: string, tabId = "t1"): NavLocation => ({ view: "notes", tabId, doc: { kind: "note", path } });
const combatant = (id: string): NavLocation => ({ view: "combat", inspect: { kind: "combatant", id } });
const playlist = (id: string): NavLocation => ({ view: "music", list: { kind: "playlist", scope: "dungeon", id }, search: false });

const walk = (...locs: NavLocation[]): NavStack => locs.reduce(recordMove, EMPTY_STACK);
const all = () => true;

describe("global navigation history", () => {
  it("goes back and forward across views", () => {
    let s = walk(playlist("p1"), combatant("c1"), note("A.md"), room("r1"));
    const targets: NavLocation[] = [];
    for (let i = 0; i < 3; i++) {
      const r = step(s, "back", all)!;
      s = r.stack;
      targets.push(r.target);
    }
    expect(targets).toEqual([note("A.md"), combatant("c1"), playlist("p1")]);
    expect(step(s, "back", all)).toBeNull();
    const f = step(s, "forward", all)!;
    expect(f.target).toEqual(combatant("c1"));
  });

  it("a new move after going back drops the forward entries", () => {
    let s = walk(note("A.md"), note("B.md"), note("C.md"));
    s = step(s, "back", all)!.stack;
    s = recordMove(s, note("D.md"));
    expect(s.forward).toEqual([]);
    expect(step(s, "back", all)!.target).toEqual(note("B.md"));
  });

  it("skips an empty map between two selections on the same level", () => {
    const s = walk(room("r1"), emptyMap(), room("r2"));
    expect(step(s, "back", all)!.target).toEqual(room("r1"));
  });

  it("keeps switching levels as a step even with nothing selected", () => {
    const s = walk(emptyMap("L1"), emptyMap("L2"), room("r9", "L2"));
    const one = step(s, "back", all)!;
    expect(one.target).toEqual(emptyMap("L1"));
  });

  it("ignores moves that don't change the place", () => {
    const s = walk(room("r1"), room("r1"), room("r1"));
    expect(s.back).toEqual([]);
  });

  it("going to the place just behind you doesn't leave it twice in the history", () => {
    let s = walk(note("A.md"), note("B.md"));
    s = recordMove(step(s, "back", all)!.stack, note("C.md"));
    expect(s.back).toEqual([note("A.md")]);
  });

  it("skips places that no longer exist", () => {
    const s = walk(room("r1"), room("gone"), note("A.md"));
    const r = step(s, "back", (l) => !(l.view === "dungeon" && l.selection?.id === "gone"))!;
    expect(r.target).toEqual(room("r1"));
  });

  it("follows notes that were moved or renamed", () => {
    const s = walk(note("Old.md"), room("r1"));
    const moved = remapLocations(s, (d) => (d.kind === "note" && d.path === "Old.md" ? { kind: "note", path: "New/Old.md" } : d));
    expect(step(moved, "back", all)!.target).toEqual(note("New/Old.md"));
  });
});
