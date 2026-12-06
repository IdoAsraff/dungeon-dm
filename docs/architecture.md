# Architecture

How Dungeon DM is put together. Read this first. `README.md` describes the features from the
user's side; its *Code layout* table lists what lives in each folder.

## The big picture

```
┌─────────────── Tauri app (one Rust process) ───────────────┐
│ src-tauri/src/lib.rs: folder I/O, settings, windows,        │
│ music downloads (offline audio cache)                       │
│                                                             │
│  ┌── webview "dm" ──────────┐  events   ┌── webview "player" ──┐
│  │ DmApp (src/dm/DmApp.tsx) │ ────────▶ │ PlayerApp            │
│  │ all stores, autosave,    │ PlayerData│ (src/player/)        │
│  │ notes, music, combat     │ ◀──────── │ renders fog-of-war   │
│  └──────────────────────────┘ viewport  └──────────────────────┘
└─────────────────────────────────────────────────────────────┘
```

- Both windows load the **same bundle**. `src/main.tsx` picks `DmApp` or `PlayerApp` from
  the window label (`dm` / `player`, declared in `src-tauri/tauri.conf.json`).
- The **DM window owns all state**. The player window only receives a `PlayerData` snapshot
  and sends back its viewport. It never reads the dungeon folder itself.
- There is no server. Network traffic is the music sources: the Tabletop Audio and
  Incompetech catalogs, the BBC Sound Effects / OpenGameArt / Freesound / Jamendo searches
  and Spotify's public link-name lookup (through
  `@tauri-apps/plugin-http`, limited to those URLs in `src-tauri/capabilities/default.json`),
  audio files streamed by `<audio>` elements, and downloads done in Rust (`audio_download`).

## Stores (Zustand)

| Store | File | What | Saved where |
| --- | --- | --- | --- |
| `useDoc` | `src/store/doc.ts` | The `Dungeon` (levels, rooms, doors, objects, texts, the dungeon's music playlists). Every change goes through an action here. **Undoable** (zundo + immer; typing in one field within 1.5s is merged into one undo step via `coalesceKey`). | Dungeon folder (autosave) |
| `useSession` | `src/store/session.ts` | Live play state: player focus/level, blackout, rotation, compass, brightness, the combat list/round/turn. Also `handout` and `viewCommand`, which are not saved. **Not undoable.** | `dungeon.json` → `session` (only the fields in `persistedSession`) |
| `useUi` | `src/store/ui.ts` | DM-window UI: open dungeon dir, current level, selection, drawing mode, dialogs, toast, the player viewport. | Not saved |
| `useNotes` | `src/notes/store.ts` | Notes files (in memory), tabs, folds, peek, search, and `mainView` (`dungeon`/`notes`/`music`/`combat`). | Notes: `notes/*.md` (each saved on its own timer). Tabs/folds: `.dungeon-dm/workspace.json` |
| (none) | `src/lib/uiZoom.ts` | ⌘+/⌘−/⌘0 zoom of the DM window's webview (`setZoom`; the player window keeps plain +/− for its map). | DM window `localStorage` (`dm-ui-zoom`) |
| `usePrefs` | `src/lib/prefs.ts` | App-wide settings: sound effects, music/ambience volumes and transition, "General" playlists, saved ambiences and their I/II/III levels, music↔ambience overrides, the Freesound key, each dungeon's track list (for pruning downloads). | Rust `Settings` (the app's config dir on this computer, not the dungeon) |
| `useMusic` | `src/music/store.ts` | Search (query, filter, results), the open playlist, what plays (music, ambiences, preview) and the playheads. | Not saved |
| `useDownloads` | `src/music/downloads.ts` | Which tracks are downloaded, the download queue and progress. | The files: the app's data dir, `audio/` (Rust) |
| `useCombatUi` | `src/combat/store.ts` | Combat tab inspector target, cheat sheet open. | localStorage |

Small per-machine UI preferences (panel widths, preview minimized...) use `localStorage` directly
(see `useResizableWidth`, `PlayerPreview`).

Read state outside React with `useX.getState()`; subscribe with `useX.subscribe` (used for
autosave, player sync, sound triggers).

## Loading and saving a dungeon

A dungeon is a folder (layout in the README's *Dungeon format*). The flow:

1. `src/lib/dungeonIO.ts` → `backend.loadDungeon(dir)` (Rust reads every `.json`/`.md` outside
   `notes/`, `assets/` and dot-folders into a `{path: content}` map).
2. `parseDungeon(files)` in `src/lib/serialize.ts` → `{ dungeon, session, warnings }`. Parsing
   is **tolerant**: missing fields get defaults, bad values are clamped or dropped.
3. `useDoc.load(dungeon)`, `useSession.setSession(session)`, `loadNotes(dir)`, then
   `startAutosave(dir, baseline)`.
4. **Autosave** (`src/store/autosave.ts`): on any `useDoc` change or a change to a persisted
   session field, it waits 400ms, runs `serializeDungeon(dungeon, persistedSession(session))`
   (a pure function → file map), diffs it with what was last saved, and calls
   `backend.saveFiles(dir, writes, deletes)`. Only changed files are written. Rust writes
   atomically and refuses paths outside the folder.
5. Notes are saved separately by `src/notes/store.ts` (`setNoteContent` → debounced write of
   that one file). Note moves/renames/trash go through dedicated Rust commands.
6. **Quitting** (closing the DM window, ⌘Q): `saveAndQuit()` in `src/lib/quit.ts` flushes both
   savers, shows a "Saving your changes…" overlay only if that takes over 150ms
   (`hasPendingSave()` / `hasPendingNotes()`), asks before quitting if a save failed, then calls
   the `quit_app` command. In Rust, `RunEvent::ExitRequested` is blocked until then (it emits
   `app:quit-requested` to the DM window; after 20s it quits anyway). Saving is otherwise
   silent: the toolbar only shows "⚠ Save failed".

Markdown in memory refers to images **relative to the dungeon root** (`assets/x.png`). On disk it
is relative to the file itself (`src/lib/markdownPaths.ts` converts), so the files also work in
other markdown apps.

## The player window

- `buildPlayerData(dungeon, session, resolveUrl)` (`src/lib/playerData.ts`) is the **only**
  path for data to reach the players. It sends only known rooms' polygons, the player
  background image, the session view settings and the handout image URLs. Add a field to
  `PlayerData` to show something new to players, and think about whether it leaks DM info.
- `usePlayerSync` in `DmApp.tsx` sends it through the `dm:player-data` event whenever
  `useDoc`/`useSession` change (once per animation frame, skipping duplicates). Event names are
  in `EVENTS`.
- The player sends `player:ready` on mount (the DM replies with a full snapshot) and
  `player:viewport` when its camera moves. The DM mirrors that viewport in `PlayerPreview`.
- **Camera moves** are commands, not state: `useSession.focusRoom` / `showWholeLevel` /
  `toggleRotation` set a `viewCommand` and bump `viewNonce`. The player runs each new nonce
  once. Players can still pan and zoom themselves.
- The DM's **pointer** (preview in pointer mode) uses a separate `dm:pointer` event (`PointerMsg`:
  a position as a *fraction of the window* — the preview is an exact scaled copy — or released;
  not part of `PlayerData`). `applyPointer` / `PointerOverlay` in `src/map/effects.tsx` keep and
  draw it (dot + fading trail) as an SVG above the map and handouts, below the blackout.
- **Camera control from the preview** uses the `dm:camera` event (`PlayerCamera`): pan/zoom
  send a whole view in the *player window's* pixels (preview pixels ÷ the preview/player width
  ratio), plus `zoom`, `fit`, `level` and `fullscreen` commands that run the same code as the
  player window's own buttons. The preview shows its new view at once and falls back to the
  reported viewport 400ms after the last move.
- `PlayerPreview` (DM window, bottom left) renders the same `PlayerMapView` component from
  the same data, so it looks exactly like the TV. Its header row also holds **all the player
  window controls** (blackout, whole level, rotate, compass, brightness, hide handout). The
  toolbar only shows a red chip while a blackout or handout is active.

## The DM window

`DmApp.tsx` sets up global hooks (player sync, undo keys, ⌘1–4 view keys, ⌘J turns,
back/forward, sound triggers, the music lifecycle) and renders:

- `Toolbar` (top). One row, full at 1400px. See the toolbar rule in `CLAUDE.md`.
- **Dungeon view** (`.dm-main`): `DmMap` (Konva canvas: drawing, selection, shape editing),
  the `left-dock` (`CombatPanel` above `PlayerPreview`), `PeekPanel` (a note sliding
  over the map), and `SidePanel` (level overview or the selected room/door/object).
- **Notes view** (`.notes-host`): `NotesView` with a second `CombatPanel`.
- **Combat view** and **Music view**: rendered only while active.

The Dungeon and Notes views stay mounted and are hidden with `display:none`, so map and editor
state survives switching. **Some components exist twice in the DOM** (`CombatPanel`), so e2e
selectors must be scoped (`.dm-main ...`, `.combat-view ...`).

**Back / forward** is global, not per view. `src/lib/navStack.ts` (pure, unit-tested) keeps the
stacks of `NavLocation`s: per view, *what is selected or inspected* (dungeon: level + selection
+ peek; notes: tab + document; music: open list or search; combat: inspector target).
`src/dm/navHistory.ts` subscribes to those store fields, records each change once per tick,
and on back/forward restores only those fields (`apply`) and skips places that no longer
exist. To make something new a history step, add it to `NavLocation` (key, emptiness,
`currentLocation`, `apply`, `locationExists`) and subscribe to its field in
`startNavHistory`. Map zoom, playback, HP etc. deliberately aren't steps.

Shared UI pieces are in `src/components/`: `Modal`, `Dropdown`, `confirmAsync` + `ConfirmHost`,
`Toast` (`useUi.getState().showToast(text)`), `MarkdownEditor`, and `useResizableWidth`
(drag handle on a panel edge, width kept in localStorage).

## Map (Konva)

- Coordinates in the data are **grid squares** (`Point {x, y}`; 1 = one square). Pixels only exist
  in the view: `src/map/common.tsx` (grid, images, pan/zoom) and `src/map/constants.ts`.
- `src/lib/geometry.ts` holds the pure geometry: snapping, shapes from drawing tools, hit
  testing, bounds, the fit-to-view math. It is unit-tested.
- `src/map/PlayerMapView.tsx` is the fog-of-war view used by the player window and the preview.
  `src/map/effects.tsx` has the fades and the DM's pointer. `src/map/floorTile.ts` is the default flagstone floor.

## Notes and the editor

- **Documents** (`DocRef`): a note (`notes/<path>.md`), a **level document** (generated from a
  level; `src/notes/levelDoc.ts` keeps the headings fixed and writes edits back into room/level
  fields), or an **SRD** page (read-only, `src/rules`).
- ⌘←/⌘→ and Home/End are `lineEdgeKeymap` (`src/editor/commands.ts`): *logical* line start/end
  by the line's direction (CodeMirror's default goes to the *visual* edge, which in a Hebrew
  line ending with an English word or a link is in the middle of the line). Wrapped lines go to
  the end of the screen row. Mouse clicks get the same treatment in `linkClickSnap`
  (`livePreview.ts`): a click past the visual end of a row goes to its logical end, and a
  click on the edge of a rendered link's label goes just outside the hidden `[[`/`]]`.
- **Every markdown text box** in the app (room texts, door/object descriptions, notes) is
  CodeMirror 6 with the same setup (`src/editor/setup.ts`). Live preview decorations are in
  `livePreview.ts`, tables in `tables.ts` (a block widget replaces the table's lines, so it
  must be a state field, not a view plugin; the widget is an atomic range, so only its ✎
  button puts the cursor inside, which shows the raw text until the cursor leaves). Hovering
  any `[data-target]` link in an editor shows `src/notes/LinkPreview.tsx` (one listener on the
  document, mounted in `DmApp`), heading folding in `folding.ts`, and paste/format commands and `[[`
  autocomplete in `commands.ts`.
- An editor learns how to resolve links and images and what clicks do through the
  `EditorContext` facet (`src/editor/context.ts`). The implementations are in
  `src/editor/appContext.ts`: `fieldContext` for dungeon fields and `noteContext` for notes.
  New link-like behavior (e.g. music links) is added as a decoration in `livePreview.ts`
  plus a callback on the context.
- Links: `src/lib/wikiLinks.ts` (parse, resolve, rewrite on rename) and `src/notes/links.ts`
  (index, backlinks, completions, moving with link updates). `src/notes/sources.ts` lists every
  non-note text (`FieldRef`) for search and backlinks.
- **Rooms are identified by a `label`** (string: "12", "2-17C"), unique per level ignoring case.
  It is drawn on the map, used as the link heading (`[[Level 2#2-17C]]`, resolved by
  `levelHeadingTarget`) and as the room's file names (`rooms/<label>.dm.md`). Validation,
  natural sorting and the default label of new rooms are in `src/lib/roomLabels.ts`; always sort
  rooms with `sortedRooms` / `compareRoomLabels`. Relabeling goes through `useDoc.setRoomLabel`
  and then `relinkRelabeledRoom` (links by the old label follow). Old files store a numeric
  `number`, which the parser reads as the label.
- `useNotes.indexVersion` is bumped when link targets may resolve differently. Editors redraw
  their decorations when it changes.

## Rules, stat blocks and combat

- `src/rules/data/*.json` is **generated** by `scripts/build-rules-data.mjs` (monsters,
  conditions, quick reference) and `scripts/build-srd-items.mjs` (`items.json`, `spells.json`)
  from local checkouts of 5e-bits/5e-database and crobi/dnd5e-quickref. Don't edit it by hand.
  Items live under `SRD/Items/...`, one folder deeper than monsters, so a bare `[[Mule]]` stays
  the monster.
  `src/rules/srd.ts` exposes it.
- A **stat block** is a note containing a ```` ```statblock ```` YAML block (the Obsidian
  Fantasy Statblocks format): `src/rules/statblock.ts` (types, YAML in/out, helpers),
  `statNotes.ts` (stat block notes, lookup by reference), `pasteStatblock.ts` (parses text
  pasted from D&D Beyond or a book), `StatblockView.tsx` / `StatNotePane.tsx` (card and
  edit form).
- A combatant links to stats by key: `"note:Stats/Goblin.md"` or `"srd:monster:goblin"`.
  `useSession.remapStats` keeps links working when notes move.
- Combat data lives in `useSession` (saved). The pure rules (HP input, damage with temp HP,
  turn order, condition countdown) are in `src/lib/combat.ts` and unit-tested. UI is in
  `src/combat/*` (the tab) and `src/dm/CombatPanel.tsx` (the compact panel; it reuses
  `CombatList`).

## Music and sound

Everything is in `src/music/`. Pure, unit-tested parts:

- `catalog.ts`: the `Track` / `TrackRef` shape (`id` = `"<source>:<id>"`), converting each
  source's data (`fromTabletopAudio`, `fromIncompetech`, `fromBbc`, `fromOpenGameArt` (its
  search page's HTML: there is no API), `fromFreesound`, `fromJamendo`; which Tabletop Audio
  types count as ambience) and the search ranking (`searchTracks`).
- `playlists.ts`: `MusicPlaylist` (a name and `TrackRef`s; music and ambiences are told apart
  by role, `roleOf` with the DM's overrides), list edits, parsing, `nextPlayable` (skips tracks
  not downloaded yet).
- `engine.ts`: `AudioEngine` plays everything with `<audio>` elements (no WebAudio, so streams
  from other sites work): one music voice (crossfades), up to `MAX_AMBIENCES` looping layers
  (each loop seam overlaps the end with a fresh element starting at 0), and one preview.
  Volumes and fades are set on the elements every `tick()` (50ms timer). Elements come from a
  factory, so tests use fakes (`engine.test.ts`, `store.test.ts`).

With app state:

- `sources.ts`: fetching (Tauri HTTP plugin; tests set `window.__musicFetch`). The two
  catalogs are downloaded whole, kept in localStorage and refreshed daily. `LIVE_SOURCES` are
  searched online per query (BBC, OpenGameArt, and with the DM's keys Freesound and Jamendo),
  each with its default role; `runSearch` in the store runs them in parallel into
  `useMusic.live[id]` and filters by role and source.
- `downloads.ts`: `useDownloads` and a two-at-a-time queue over the Rust `audio_*` commands
  (`audio_download` emits `audio:progress`). Downloaded files play through the asset protocol
  (`fileUrl`); the audio folder is allowed at startup. Nothing deletes files except
  `audio_prune` ("Remove unused downloads", keeping `tracksToKeep()`).
- **The DM's own files** are the `local` source: `addLocalFiles` (library.ts) picks files and
  `audio_import` copies them into the audio folder; the list is `usePrefs.localTracks` (per
  computer) and is searched with the catalogs. Their id is `local:<file name>~<size>`, so the
  same file added on another computer matches the dungeon's playlists; their `url` is a
  `local://audio.<ext>` placeholder (they can't be downloaded; `download()` skips them).
- `library.ts`: playlists (this dungeon's via `useDoc.setMusicPlaylists`, undoable; global
  ones in prefs), saved ambiences, role overrides. Adding a track queues its download; adding
  an ambience to a playlist also saves it.
- `store.ts`: `useMusic` and every action that plays: `playTrack` (streams), `playPlaylist`
  (downloaded tracks only), `toggleAmbience`, `previewAmbience` / `saveAndAdopt` (the preview
  becomes a loop once downloaded), the streaming fallback (download, then play) and
  `startMusic()` (DmApp: catalogs, the engine timer, registering the dungeon's tracks).
- `links.ts`: links in text: `music:playlist/<id>`, `music:track/<id>`, `ambience:<id>`
  (`musicLinkInfo` for display, `followMusicLink` on click) and Spotify URLs (names from
  Spotify's public oEmbed, cached in localStorage; opened with `open_spotify_link`).
- UI: `MusicView.tsx` (sidebar, open playlist, preview and player bars, settings),
  `MusicSearch.tsx`, `AmbiencePanel.tsx`, `parts.tsx`, `MiniPlayer.tsx` (toolbar).

- `src/audio/sfx.ts` synthesizes the sound effects with WebAudio (no files).
  `triggers.ts` plays them when store changes happen (room revealed, handout shown).

## Backend (Rust)

`src-tauri/src/lib.rs` is a single file of `#[tauri::command]` functions plus their tests.
`src/lib/backend.ts` wraps each one with types; call `backend.x(...)`, not `invoke` directly
Path safety: every dungeon-relative path goes through
`safe_join`, which rejects `..` and absolute paths. Use it in new file commands.
`Settings` has a `#[serde(flatten)] extra` map, so the frontend can store new preference keys
(`usePrefs`) **without Rust changes**.

## Styling

- One stylesheet, `src/styles.css`, in sections marked `/* ---- name ---- */`. Add new styles
  at the end of the section they belong to, or in a new section.
- Dark theme only. Use the variables in `:root` (`--bg`, `--bg-2`, `--bg-3`, `--border`,
  `--text`, `--muted`, `--accent`, `--known`, `--danger`, `--focus`, `--radius`) rather than new
  colors.
- Buttons have a label and/or an emoji icon with a `title` tooltip. Text inputs and text
  displays get `dir="auto"` for Hebrew.
