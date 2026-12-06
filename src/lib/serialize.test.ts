import { describe, expect, it } from "vitest";
import { DEFAULT_SESSION, roomTitle, type Dungeon, type Session } from "../types";
import { diffFiles, parseDungeon, prettyJson, serializeDungeon, DungeonFormatError } from "./serialize";
import { normalizePath, toFileRelative, toRootRelative } from "./markdownPaths";
import { buildPlayerData } from "./playerData";
import { compareRoomLabels, nextRoomLabel, roomLabelError } from "./roomLabels";

const dungeon: Dungeon = {
  name: "Test Crypt",
  musicPlaylists: [
    {
      id: "pl-tavern",
      name: "Tavern",
      tracks: [{ id: "tta:12", source: "tta", title: "Inn", artist: "Tabletop Audio", url: "https://sounds.tabletopaudio.com/12.mp3", durationMs: null, image: null, role: "ambience" }],
    },
  ],
  levels: [
    {
      id: "level-1",
      name: "Upper Crypt",
      width: 20,
      height: 10,
      scale: 5,
      description: "Damp.",
      dmImage: { path: "assets/l1.png", rect: { x: 0, y: 0, width: 20, height: 10 } },
      playerImage: null,
      rooms: [
        {
          id: "r-a",
          label: "1",
          title: "Entry Hall",
          polygon: [
            { x: 0, y: 0 },
            { x: 4, y: 0 },
            { x: 4, y: 4 },
            { x: 0, y: 4 },
          ],
          readAloud: "A cold room. ![door](assets/door.png)",
          dmNotes: "",
          playerKnown: true,
        },
        {
          id: "r-b",
          label: "2-17C",
          title: "",
          polygon: [
            { x: 6, y: 0 },
            { x: 9.5, y: 0 },
            { x: 9.5, y: 3 },
          ],
          readAloud: "",
          dmNotes: "Secret: a *ghoul*.",
          playerKnown: false,
        },
      ],
      doors: [{ id: "d-1", polygon: [{ x: 4, y: 1 }, { x: 5, y: 1 }, { x: 5, y: 2 }, { x: 4, y: 2 }], description: "Locked." }],
      objects: [{ id: "o-1", polygon: [{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 2, y: 2 }], description: "" }],
    },
  ],
};
const session: Session = { ...DEFAULT_SESSION, focus: { levelId: "level-1", roomId: "r-a" }, playerLevelId: "level-1", rotation: 90, compass: true, brightness: 0.6 };

describe("markdown path rewriting", () => {
  it("normalizes paths", () => {
    expect(normalizePath("levels/a/../../assets/x.png")).toBe("assets/x.png");
    expect(normalizePath("../x")).toBeNull();
  });

  it("round-trips relative image paths and leaves URLs alone", () => {
    const md = "![a](assets/x.png) [web](https://x.y/z) [anchor](#top) ![b](<assets/with space.png>)";
    const onDisk = toFileRelative(md, "levels/l1/rooms/1.dm.md");
    expect(onDisk).toContain("](../../../assets/x.png)");
    expect(onDisk).toContain("(https://x.y/z)");
    expect(onDisk).toContain("(#top)");
    expect(onDisk).toContain("(<../../../assets/with space.png>)");
    expect(toRootRelative(onDisk, "levels/l1/rooms/1.dm.md")).toBe(md);
    expect(toFileRelative(md, "background.md")).toBe(md);
  });
});

describe("dungeon serialization", () => {
  it("lays files out as documented", () => {
    const files = serializeDungeon(dungeon, session);
    expect(Object.keys(files).sort()).toEqual(
      [
        "dungeon.json",
        "levels/level-1/description.md",
        "levels/level-1/doors/d-1.md",
        "levels/level-1/level.json",
        "levels/level-1/rooms/1.read-aloud.md",
        "levels/level-1/rooms/2-17C.dm.md",
      ].sort(),
    );
    expect(files["levels/level-1/rooms/1.read-aloud.md"]).toBe("A cold room. ![door](../../../assets/door.png)\n");
    expect(files["levels/level-1/level.json"]).toContain("[[0, 0], [4, 0], [4, 4], [0, 4]]");
  });

  it("round-trips through parse", () => {
    const files = serializeDungeon(dungeon, session);
    const parsed = parseDungeon(files);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.dungeon).toEqual(dungeon);
    expect(parsed.session).toEqual(session);
    expect(serializeDungeon(parsed.dungeon, parsed.session)).toEqual(files);
  });

  it("reports a pre-notes background.md for migration", () => {
    const files = serializeDungeon(dungeon, session);
    expect(parseDungeon(files).legacyBackground).toBeNull();
    files["background.md"] = "# Lore\n\n![map](assets/overview.png)\n";
    expect(parseDungeon(files).legacyBackground).toBe("# Lore\n\n![map](assets/overview.png)");
  });

  it("keeps brightness within range and defaults it for older dungeons", () => {
    const files = serializeDungeon(dungeon, session);
    const dj = JSON.parse(files["dungeon.json"]);
    dj.session.brightness = 9;
    expect(parseDungeon({ ...files, "dungeon.json": JSON.stringify(dj) }).session.brightness).toBe(1.5);
    delete dj.session.brightness;
    expect(parseDungeon({ ...files, "dungeon.json": JSON.stringify(dj) }).session.brightness).toBe(1);
  });

  it("drops a focus that points at an unknown room", () => {
    const files = serializeDungeon(dungeon, { ...DEFAULT_SESSION, focus: { levelId: "level-1", roomId: "r-b" } });
    expect(parseDungeon(files).session.focus).toBeNull();
  });

  it("reports missing level files and rejects non-dungeons", () => {
    const files = serializeDungeon(dungeon, session);
    delete files["levels/level-1/level.json"];
    const parsed = parseDungeon(files);
    expect(parsed.dungeon.levels).toHaveLength(0);
    expect(parsed.warnings[0]).toMatch(/missing/);
    expect(() => parseDungeon({})).toThrow(DungeonFormatError);
  });

  it("relabeling a room renames its files", () => {
    const before = serializeDungeon(dungeon, session);
    const renumbered: Dungeon = {
      ...dungeon,
      levels: [{ ...dungeon.levels[0], rooms: dungeon.levels[0].rooms.map((r) => (r.id === "r-b" ? { ...r, label: "7" } : r)) }],
    };
    const { writes, deletes } = diffFiles(before, serializeDungeon(renumbered, session));
    expect(deletes).toEqual(["levels/level-1/rooms/2-17C.dm.md"]);
    expect(Object.keys(writes).sort()).toEqual(["levels/level-1/level.json", "levels/level-1/rooms/7.dm.md"]);
  });

  it("reads dungeons saved before titles and player-view settings existed", () => {
    const files = serializeDungeon(dungeon, session);
    const lj = JSON.parse(files["levels/level-1/level.json"]);
    for (const r of lj.rooms) delete r.title;
    files["levels/level-1/level.json"] = JSON.stringify(lj);
    files["dungeon.json"] = JSON.stringify({ format: 1, name: "Old", levels: ["level-1"], session: { focus: null } });
    const parsed = parseDungeon(files);
    expect(parsed.dungeon.levels[0].rooms.map((r) => r.title)).toEqual(["", ""]);
    expect(parsed.session).toEqual(DEFAULT_SESSION);
  });

  it("ignores the Spotify playlists older versions pinned, and bad playlist entries", () => {
    const files = serializeDungeon(dungeon, session);
    const dj = JSON.parse(files["dungeon.json"]);
    dj.playlists = [{ id: "37i9dQZF1DX", name: "Tavern", image: null }];
    dj.musicPlaylists = [...dj.musicPlaylists, { id: "pl-x", tracks: [{ id: "x", source: "spotify", url: "https://open.spotify.com/x" }] }, "junk"];
    const parsed = parseDungeon({ ...files, "dungeon.json": JSON.stringify(dj) });
    expect(parsed.dungeon.musicPlaylists).toEqual([...dungeon.musicPlaylists, { id: "pl-x", name: "Playlist", tracks: [] }]);
    expect(JSON.parse(serializeDungeon(parsed.dungeon, session)["dungeon.json"]).playlists).toBeUndefined();
  });

  it("defaults empty room titles to the room label", () => {
    expect(roomTitle({ title: "", label: "7" })).toBe("Room 7");
    expect(roomTitle({ title: "  ", label: "2-17C" })).toBe("Room 2-17C");
    expect(roomTitle({ title: "הגן המרכזי", label: "42" })).toBe("הגן המרכזי");
  });

  it("reads old numeric room numbers as labels, with their files", () => {
    const files = serializeDungeon(dungeon, session);
    const lj = JSON.parse(files["levels/level-1/level.json"]);
    lj.rooms[0] = { ...lj.rooms[0], number: 12 };
    delete lj.rooms[0].label;
    files["levels/level-1/level.json"] = JSON.stringify(lj);
    files["levels/level-1/rooms/12.read-aloud.md"] = "Old text.";
    const parsed = parseDungeon(files);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.dungeon.levels[0].rooms[0].label).toBe("12");
    expect(parsed.dungeon.levels[0].rooms[0].readAloud).toBe("Old text.");
  });

  it("cleans unusable and duplicate room labels when parsing", () => {
    const files = serializeDungeon(dungeon, session);
    const lj = JSON.parse(files["levels/level-1/level.json"]);
    lj.rooms[0].label = "a/b";
    lj.rooms[1].label = "A-B";
    files["levels/level-1/level.json"] = JSON.stringify(lj);
    const parsed = parseDungeon(files);
    expect(parsed.dungeon.levels[0].rooms.map((r) => r.label)).toEqual(["a-b", "A-B-2"]);
    expect(parsed.warnings).toHaveLength(2);
  });

  it("names room files after their labels", () => {
    const files = serializeDungeon(dungeon, session);
    expect(Object.keys(files)).toContain("levels/level-1/rooms/1.read-aloud.md");
    expect(JSON.parse(files["levels/level-1/level.json"]).rooms[1].label).toBe("2-17C");
  });

  it("pretty-prints JSON with compact points", () => {
    expect(prettyJson({ p: [[1, 2], [3.5, -4]] })).toBe('{\n  "p": [[1, 2], [3.5, -4]]\n}\n');
  });
});

describe("player data", () => {
  it("includes only known rooms, without secrets", () => {
    const data = buildPlayerData(dungeon, { ...session, viewNonce: 3, viewCommand: { kind: "level", levelId: "level-1" } }, (p) => `url:${p}`);
    expect(data.levels).toHaveLength(1);
    expect(data.levels[0].rooms.map((r) => r.id)).toEqual(["r-a"]);
    expect(JSON.stringify(data)).not.toContain("ghoul");
    expect(JSON.stringify(data)).not.toContain("Locked");
    expect(JSON.stringify(data)).not.toContain("l1.png"); // DM image never sent
    expect(data.focus).toEqual(session.focus);
    expect(data.viewNonce).toBe(3);
    expect(data.viewCommand).toEqual({ kind: "level", levelId: "level-1" });
    expect(data.rotation).toBe(90);
    expect(data.compass).toBe(true);
    expect(JSON.stringify(data)).not.toContain("Entry Hall"); // titles are DM-only
  });

  it("omits levels without known rooms", () => {
    const hidden: Dungeon = {
      ...dungeon,
      levels: [{ ...dungeon.levels[0], rooms: dungeon.levels[0].rooms.map((r) => ({ ...r, playerKnown: false })) }],
    };
    const data = buildPlayerData(hidden, { ...session, viewNonce: 0, viewCommand: null }, (p) => p);
    expect(data.levels).toEqual([]);
    expect(data.focus).toBeNull();
  });
});

describe("room labels", () => {
  it("gives new rooms the lowest free whole number", () => {
    expect(nextRoomLabel([])).toBe("1");
    expect(nextRoomLabel(["1", "2", "4", "2-17C"])).toBe("3");
    expect(nextRoomLabel(["2", "3"])).toBe("1");
  });

  it("validates labels", () => {
    expect(roomLabelError("2-17C", ["1", "2"])).toBeNull();
    expect(roomLabelError("  ", [])).toMatch(/Enter a label/);
    expect(roomLabelError("2-17c", ["2-17C"])).toMatch(/already exists/);
    expect(roomLabelError("a#b", [])).toMatch(/can't contain/);
    expect(roomLabelError("x".repeat(17), [])).toMatch(/16 characters/);
    expect(roomLabelError("חדר א", [])).toBeNull();
  });

  it("sorts labels naturally", () => {
    const labels = ["2-17B", "10", "2-9", "2", "2-17A", "2-10", "1"];
    expect([...labels].sort(compareRoomLabels)).toEqual(["1", "2", "2-9", "2-10", "2-17A", "2-17B", "10"]);
  });
});
