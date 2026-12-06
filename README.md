# Dungeon DM

A two-window desktop tool for running a dungeon crawl: a **DM window** with the full
map, room descriptions and controls, and a **player window** (for a TV or second screen)
that shows only the rooms the players know about. Everything outside them is blacked out.

The DM window has four views: **Dungeon** (the map), **Notes**, an Obsidian-like
folder of linked markdown notes that also contains a generated document per level,
**Music**, with playlists and looping ambiences from free online sources, and **Combat**, a combat tracker linked to
5e stat blocks (the free SRD monsters plus your own).

Built with Tauri 2 (Rust), React, TypeScript, Konva (map canvas), CodeMirror 6
(Obsidian-style live-preview markdown) and Zustand + zundo (undo/redo).

## Running

Requirements: Node.js and a Rust toolchain ([rustup](https://rustup.rs)). On macOS you
also need the Xcode command line tools.

```sh
npm install
npm run app:dev      # run in development mode (hot reload)
npm run app:build    # build "src-tauri/target/release/bundle/macos/Dungeon DM.app"
```

### Windows version

The Windows installer is cross-built on the Mac (Apple Silicon), with no Windows machine
needed. One-time setup (downloads about 1 GB of tools into `~/.cache/winbuild`, nothing
system-wide):

```sh
sh scripts/setup-windows-build.sh
npm run app:build:windows   # → src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/Dungeon DM_<version>_x64-setup.exe
```

Send that one `…-setup.exe` file. It installs for the current Windows user (no admin
rights needed), with a Start-menu entry and an uninstaller. Things to know:

- The installer isn't code-signed, so Windows SmartScreen says "Windows protected your PC".
  Click **More info → Run anyway**.
- It needs Microsoft Edge WebView2, which Windows 10 and 11 already include. If it's missing,
  the installer downloads it (needs internet).
- Keyboard shortcuts shown as ⌘ use **Ctrl** on Windows.
- Tauri calls cross-compiling "experimental". The app is the same code, but test on a real
  Windows PC before relying on it at the table.

Tests:

```sh
npm test             # frontend unit tests (vitest)
npm run test:rust    # backend unit tests
npm run typecheck
```

## Using it

1. **Pick a dungeon.** On start the DM window asks for a dungeon: open a dungeon folder,
   pick a recent one (its **×** removes it from the list; the folder stays), or create a new one. The player window opens alongside it.
2. **Levels.** The levels dropdown in the toolbar switches levels, adds one (name, grid
   size, feet per square, description, DM/player background images), edits the current
   one, or deletes one (🗑). **Level doc** opens the level's document in Notes.
3. **Background images.** Each level can have a DM image and a player image. Use
   **Calibrate…** to line an image up with the grid. You can drag it, set its
   offset and size, enter the image's pixels per square, or fit it to the grid.
   Without an image, rooms get a grey-blue flagstone floor.
4. **Drawing.** **+ Room**, **+ Door** and **+ Object** (global objects) each offer
   box, circle, freeform and polygon tools. Points snap to the grid (change this with
   the Snap selector in the drawing banner; hold <kbd>Alt</kbd> to ignore it). For
   polygons, click to add corners, then close the shape by clicking the first corner,
   double-clicking, or pressing <kbd>Enter</kbd>. Corridors are just rooms. New rooms get
   the lowest free number as their label, and the title field is ready for typing; press
   <kbd>Enter</kbd> without a title to keep "Room N".
5. **Running a room.** Click a room on the map (or in the side list, which shows room
   titles); the selected room gets a thick white outline on the map. You get its title (click to edit), its **read-aloud** text and **DM notes**,
   plus these actions:
   - **Reveal**, or **Reveal & focus player window**
   - **Conceal** (not allowed on the room the player window is focused on)
   - **Focus player window**, which zooms the player view to the room
   - **Edit shape**: drag corners, click a midpoint to add a corner, double-click a
     corner to remove it, or drag the whole shape
   - **Redraw** and **Delete**

   With no room selected, the side panel lists the level's rooms; **Conceal all rooms** next to
   the list hides every revealed room on the level from the players at once (it asks first,
   and <kbd>⌘Z</kbd> undoes it).
   - Click the ✎ next to the room label to change it. A label can be a number or any
     short code from your adventure, like `2-17C` or `B3` (up to 16 characters, unique on
     the level). Links to the room by its old label are updated. Rooms are listed in
     natural order (2, 2-9, 2-10, 2-17A, 10).
6. **Player window.** It shows the revealed rooms over the player background image with
   the grid on top. The focused room is shown normally and the other revealed rooms are
   dimmed; with no focused room, everything revealed is shown normally. Players can zoom,
   pan, and switch between levels that have at least one revealed room. Doors, objects,
   titles and all text are never sent to it. Press <kbd>F</kbd> in it to toggle fullscreen.
   The buttons under the header of the **player preview** (bottom left, see 7) control it:
   - **Blackout**: the player window turns completely black until you click again.
   - **Whole level**: zooms out to everything revealed on the players' current level
     (and clears the focused room).
   - **Rotate / Unrotate**: turns the player view 90° clockwise and back, so tall
     rooms can fill a wide screen. Focusing and "Whole level" fit the rotated view.
   - **Compass**: shows or hides a compass on the player window (it turns with the view).
   - **Hide handout**: appears while an image is shown to the players (see Notes).

   While the players see a black screen or a handout, a red **◼ Blacked out** /
   **🖼 Hide handout** button also shows in the toolbar on every view; click it to go back
   to the map.

   **Pointer:** the ✋ / 🔦 icon in the player preview's header switches the preview between
   **navigation** (✋, drag to move the players' view) and the **pointer** (🔦). With the
   pointer, hold the mouse button on the preview: a glowing violet mote in a turning rune ring shows at that spot on the
   player screen (and in the preview) for as long as you hold it, and moving leaves a short
   fading trail, so you can point at things and trace paths ("the scream comes from *here*").
   Nothing shows while the button is up. It works over unrevealed areas and over handouts
   too (point at a detail of the image); only a blackout hides it.

   **Transitions:** newly revealed rooms fade in on the player screen, blackout fades to
   and from black, and handouts fade in, crossfade when you show another, and fade out.
7. **Player preview.** The bottom-left panel in the DM window mirrors exactly what the
   player window shows. Drag its right edge to resize it, or ▁ to minimize it. **☀** in its
   header opens a **brightness** slider for the player window (20%–150%; dim it for a
   dark scene or brighten a dull TV). The preview shows the same brightness, and it is
   saved with the dungeon.

   It also **steers the player window's camera**, with the same tools the player window has:
   drag the preview to pan, scroll or pinch over it to zoom, **+ / − / ⤢** (bottom right)
   to zoom in, out or back to everything revealed, the **level picker** in its header to
   switch the level the players see (levels with revealed rooms), and **⛶** to turn the
   player window's fullscreen on or off.
8. **Combat.** The full tracker is the **⚔ Combat** tab (<kbd>⌘4</kbd>); a compact copy sits
   above the preview on the Dungeon and Notes views (click its title to open the tab).
   Only you see it. See [Combat](#combat) below.
9. **Windows menu.** Show the player window, turn its fullscreen/kiosk mode on or off,
   and assign each window to a display. These choices are remembered between sessions.

Every change is saved automatically in the background (the toolbar only shows something
if saving fails). If you quit while a change is still being written, a short "Saving your
changes…" message appears and the app closes when it's done. <kbd>Ctrl/⌘+Z</kbd> undoes and
<kbd>Ctrl/⌘+Shift+Z</kbd> redoes; inside a text editor these keys undo your typing.
<kbd>Esc</kbd> cancels drawing, leaves shape editing, or clears the selection.

**Back / forward.** The **← →** buttons next to the dungeon name (or <kbd>⌘⌥←</kbd> /
<kbd>⌘⌥→</kbd>, or the mouse's back/forward buttons) step through what you looked at, across
all views, like a web browser: a room or door you selected, a level, a note peeked over the
map, the note open in a Notes tab, the playlist open in Music, what the Combat inspector
shows. Going back switches to that view and selects it again. Things you *do* aren't
steps: zoom and pan, playing music, typing, HP and turns stay as they are.

### Notes

Switch with the **🗺 Dungeon / 📝 Notes** buttons (or <kbd>⌘1</kbd> / <kbd>⌘2</kbd>).

- **Files.** The sidebar is a folder tree: create notes and folders (＋ buttons,
  <kbd>⌘N</kbd>, or right-click), rename them (double-click, <kbd>F2</kbd>, or click the
  note's title), drag them into folders, and delete them (they go to `notes/.trash`).
  Renaming or moving a note updates every link to it. Names in the tree start at the left,
  Hebrew ones too.
- **Editing** works like Obsidian's live preview: markdown is rendered as you write and
  the raw syntax only shows where your cursor is. Headings, bold/italic (<kbd>⌘B</kbd>,
  <kbd>⌘I</kbd>), links (<kbd>⌘K</kbd>), lists, checklists (`- [ ]`), quotes, callouts
  (`> [!warning] Title`), tables, code, tags (`#npc`) and images. Each line follows its own
  direction, so Hebrew is right-to-left. Click the chevron next to a heading to fold
  everything under it; folds are remembered. Tables (`| d10 | Encounter |` …) show as real
  tables (right-to-left when most cells start in Hebrew). Clicking a table doesn't edit it
  (links in it still work); its **✎** button shows the text for editing, and it turns back
  into a table when the cursor leaves.
- **Links.** Type `[[` to link another note (`[[Note]]`, `[[Note#Heading]]`,
  `[[Note|shown text]]`) or a room: rooms are suggested by title or label, the current level's
  first (`[[פונדק` → `[[Level#T1|פונדק השבלול המשולש]]`). Clicking a link opens it, ⌘-click opens it in a new tab, and a
  link to a note that doesn't exist yet creates it. Holding the mouse over a link shows a
  preview of what it links to (an SRD item, spell or monster, or your note, shown the same way); it goes
  away when the mouse moves off the link. `[[Level name#42]]` links to room 42, `[[Level name#2-17C]]` to room 2-17C.
  Links work in room, door and level descriptions too; on the Dungeon view they open the
  note in a side panel (**peek**) without leaving the map, and room links select the room.
  Each note lists its **linked mentions** (backlinks) at the bottom.
- **Images.** Paste or drop an image. In notes it is stored in
  `notes/attachments/` and embedded as `![[image.png]]` (`![[image.png|300]]` sets the
  width). Hover an image and click **▶ Show to players** to show it full-screen in the
  player window as a handout.
- **Tabs.** Open several notes in tabs; the toolbar's ← / → (<kbd>⌘⌥←</kbd> / <kbd>⌘⌥→</kbd>)
  go back and forward (see *Back / forward* above), <kbd>⌘W</kbd> closes a tab.
  <kbd>⌘O</kbd> opens any note by name.
- **Hebrew lines.** <kbd>⌘←</kbd> / <kbd>⌘→</kbd> follow each line's direction: in a
  right-to-left line <kbd>⌘←</kbd> goes to the end of the line (even when it ends with an
  English word or a link) and <kbd>⌘→</kbd> to its start. <kbd>Home</kbd> / <kbd>End</kbd>
  always go to the start / end. Clicking in the empty space after a line's text (left of a
  Hebrew line) puts the cursor at its end, after any closing `]]`.
- **Level documents.** The locked `levels` folder has one document per level, generated
  from the map: the level's **Background**, then **Rooms** with each room's
  **Read-aloud** and **DM notes**. Edit the text of any section (it is the same text as
  in the room panel); the headings and structure can't be changed. **📍 Map** next to a
  room shows it on the map; the room panel's **📝 Level doc** jumps the other way.
- **Search.** <kbd>⌘F</kbd> searches the open note; <kbd>⌘⇧F</kbd> searches everything:
  notes, level documents, and door/object descriptions. Matching ignores upper/lower
  case and Hebrew vowel marks.

| Shortcut | Action |
| --- | --- |
| <kbd>⌘1</kbd> / <kbd>⌘2</kbd> / <kbd>⌘3</kbd> / <kbd>⌘4</kbd> | Dungeon / Notes / Music / Combat |
| <kbd>⌘J</kbd> / <kbd>⌘⇧J</kbd> | Next / previous turn (works everywhere) |
| <kbd>⌘+</kbd> / <kbd>⌘−</kbd> / <kbd>⌘0</kbd> | Bigger / smaller / normal text and UI in the DM window (remembered) |
| <kbd>⌘O</kbd> | Open a note or level document by name |
| <kbd>⌘⇧F</kbd> | Search everything |
| <kbd>⌘F</kbd> | Search in the open note |
| <kbd>⌘N</kbd> | New note (Notes view) |
| <kbd>⌘W</kbd> | Close tab |
| <kbd>⌘⌥←</kbd> / <kbd>⌘⌥→</kbd> | Back / forward through what you looked at, in every view (also the mouse's back/forward buttons) |
| <kbd>⌘B</kbd> / <kbd>⌘I</kbd> / <kbd>⌘K</kbd> | Bold / italic / link |

### Combat

The **⚔ Combat** tab (<kbd>⌘4</kbd>) has three columns: a **cheat sheet** on the left
(movement, actions, bonus actions, reactions, conditions, cover, light and vision; « hides
it), the **combatant list** in the middle, and the **inspector** on the right.

- **Adding:** type a name, <kbd>Tab</kbd>, optionally the **stats** (autocomplete: your own
  stat blocks first, then the SRD monsters), <kbd>Tab</kbd>, the HP (pre-filled with the
  stat block's average — change it or just go on), <kbd>Enter</kbd>. `Goblin x4` adds
  Goblin 1–4. With stats, AC is filled in too; party members can just have AC and HP.
- **A line:** turn marker ▶ · ⋮⋮ grip (drag to reorder) · Enemy/Party · name · stats ·
  condition icons · ✦ apply condition · AC · HP / max · ✕. HP turns orange at half and the
  line fades at 0. Type `-7`, `+5` or a number in HP as before.
- **Stats:** click a line's stats name to see the stat block in the inspector. Each
  combatant keeps its own HP, AC and conditions — editing them never changes the stat
  block. Custom stat blocks have **📝 Open note ↗** to edit them; SRD ones are read-only.
- **Conditions:** ✦ (or the inspector's box) — type a condition and <kbd>Enter</kbd>. Add a
  number for rounds (`frightened 3`) or the exhaustion level (`exhaustion 2`); any other
  text becomes a custom tag (e.g. *Blessed*); *Concentrating* is built in. Hover an icon for
  its name, click it for the rules, right-click it to remove it. In the inspector you can
  change rounds and exhaustion level or remove it.
- **Turns:** **▶ Start combat** / **⏭ Next turn** (<kbd>⌘J</kbd>, also on the Dungeon view's
  panel), ⏮ back (<kbd>⌘⇧J</kbd>), ⏹ ends the round count. The list order is the turn order.
  Timed conditions count down at the end of their creature's turn; when one runs out you
  get a notice.
- **Inspector:** HP with **Damage** / **Heal** (temporary HP is used first; healing stops at
  max HP), AC, max and temp HP, conditions with their rules, a note, and the stat block.
- **Show enemy:** if a stat block has an image, **🖼 Show enemy** shows it to the players
  (like a handout). **🖼 Show all enemies** shows every standing enemy's image side by
  side (once per image) until you hide it.
- Everything is saved with the dungeon.

**Stat blocks.** A stat block is a note: **＋📜** in the Notes sidebar (or *New stat block*
on a folder's right-click menu) creates one in `Stats/`, but it can live in any folder.
It shows as a stat block card; **✎ Edit** opens a form (name, size, type, alignment, AC,
HP, speed, abilities, saves, skills, senses, languages, CR, image, traits, actions, bonus
actions, reactions, legendary actions). **📋 Paste** fills it from text copied from
D&D Beyond or a book (check the result). Below the card is the free-text description. The
note uses the `statblock` format of Obsidian's Fantasy Statblocks plugin.

**SRD.** The locked **SRD** folder in Notes has the free 5e (2014) rules, read-only: 334
monsters, the 15 conditions, items (237 pieces of equipment and 361 magic items) and 319
spells. `[[Goblin]]`, `[[Longsword]]` or `[[Fireball]]` links to them (a note of yours with the
same name wins; when an item and a monster share a name, `[[Mule]]` is the monster and
`[[SRD/Items/Equipment/Mule]]` the item). **Make a custom copy** turns an SRD monster into your own editable stat block.
Content from later books isn't included — paste those stat blocks from your own books.

### Music and sound effects

**🎵 Music** (<kbd>⌘3</kbd>) plays music and ambiences from free online sources, in this
app (no Spotify, no account). It has three columns: playlists on the left, search or the
open playlist in the middle, and **🌧 Ambiences** on the right.

- **Music and ambiences.** One music track plays at a time (switching crossfades, see
  the transition menu: *Cut*, *Fade* or *Slow fade*). Ambiences (rain,
  fire, a cave, a crowd…) are layered under it: up to 8 at once, each looping until you
  turn it off. Every track has a **♪** / **🌧** label from its source; clicking it
  switches the track between music and ambience (hover shows ⇄; a dashed outline shows you
  changed it).
- **Search** (the box at the top) covers, by title, tags, mood, instruments and description:
  - [Tabletop Audio](https://tabletopaudio.com): 500+ ten-minute ambiences and mood tracks;
  - [Incompetech](https://incompetech.com): Kevin MacLeod, 1,400+ tracks;
  - [BBC Sound Effects](https://sound-effects.bbcrewind.co.uk): 33,000 recordings, the best
    ambiences (pubs, crowds, rain, fire, caves, forests). Its descriptions are British and
    literal, so "tavern" also tries "pub";
  - [OpenGameArt](https://opengameart.org): music made for games (taverns, dungeons, battles);
  - with your free keys (see ⚙ below): [Freesound](https://freesound.org) (ambient sounds)
    and [Jamendo](https://www.jamendo.com) (a large free music library).

  **♪ Music** / **🌧 Ambience** next to the box filter the results (clicking the active one
  again shows both), and the **source menu** (*All sources*) limits them to one source.
  A filter or source with an empty box lists everything of it. Results are grouped by
  source. Tabletop Audio and Incompetech are downloaded once a day and searched on this
  computer; the others are searched online, 50 results at a time (**More** loads the next).
- **📁 Your own files.** **📁＋** (next to ⚙) adds audio files from your computer (MP3,
  M4A, AAC, WAV, FLAC, OGG; several at once), e.g. soundtracks you bought. They are copied
  into the app's own folder (never into the dungeon) and then work like any other track:
  search finds them by file name, the source menu's **My files** lists them, ▶ plays them,
  and they go in playlists, can be ambiences and can be linked from notes. 🗑 on a result
  removes one from this computer. **On another computer** they aren't there: a playlist
  shows them with 📁; click it and pick the same file (same name and size) to add it again.
- **Playing from search.** ▶ on music plays it straight from the internet. ▶ on an
  ambience **previews** it: a 🌧 Preview bar appears above the player bar (with a
  scrubber), the music keeps playing, it plays once, and only one preview plays at a
  time. **☆ Save** in that bar (or ☆ on its row) saves it: once it is downloaded it becomes
  a looping ambience, continuing from where the preview was.
- **Ambiences column.** **Playing** lists what is on, with ✕ and **Clear all**.
  Below are your saved ambiences (one list for every dungeon, drag to reorder): click a
  row to turn it on or off; **I / II / III** set its volume (low / medium / high); ⋯ has
  *Copy link*, *Make it music* and *Unsave*.
- **Playlists.** **This dungeon** (the list is saved in `dungeon.json`) and **General**
  (every dungeon, kept in this computer's settings); ＋ makes one. ＋ on any track adds it
  to a playlist (or a new one). Playlists hold music and ambiences: opening one shows its
  music in the middle (drag to reorder, ✕ to remove, 🔗 copies a link to one track) and
  highlights its ambiences at the top of the Ambiences column, where ＋ / ✕ add or remove
  them and **▶ All** turns them all on. Opening or playing a playlist never turns
  ambiences on by itself. Double-click a playlist's name (or ⋯) to rename, move it
  between This dungeon and General, copy its link, or delete it.
- **Offline.** Playlist tracks and saved ambiences are downloaded to this computer (the
  app's own folder, never into the dungeon, so git stays small). A playlist plays its
  downloaded tracks and skips the ones still downloading; on another computer, open the
  playlist and click **⬇ N** (the number of missing tracks). Only search results stream.
- **Player bar** (bottom): shuffle, previous (or back to the start), play/pause, next,
  repeat (playlist → track → off), seek, the music volume ♪, the ambience volume 🌧 and
  the transition. If a site can't be streamed, the track is downloaded and then played.
- **Toolbar.** While a track is loaded, the 🎵 tab shows its name with ⏸ and ⏭, and
  🌧*N* while ambiences are on, on every view.
- **⚙ Music settings** (next to the search box): your **Freesound key** (log in at
  freesound.org, open [freesound.org/apiv2/apply](https://freesound.org/apiv2/apply/),
  create credentials and paste the *Client secret/Api key*) and **Jamendo key** (at
  [devportal.jamendo.com](https://devportal.jamendo.com) create an app and paste its
  *Client ID*); both stay in this computer's settings, how much space downloads take with **Remove unused** (keeps
  everything a playlist or saved ambience uses, including other dungeons opened on this
  computer), refreshing the catalogs, and credits.
- **Links in text.** In notes, room and level texts, `[[` also suggests your playlists
  (🎵) and saved ambiences (🌧) and inserts a link like `[🎵 Tavern](music:playlist/…)` or
  `[🌧 Rain](ambience:…)`. Click a playlist link to play it (⌘-click opens it in Music);
  click an ambience link to turn it on or off (it lights up while it plays).
  **Spotify links** (a markdown link or a pasted URL) stay green with 🎵 and show the
  playlist's or song's name; clicking opens them in the Spotify app, or the browser.

**Sound effects** play in the DM's speakers: a deep discovery sound when a room is
revealed and a similar one when a handout is shown. The
Music view has an on/off switch, a volume slider and **Test**. They are generated in
the app (no sound files).

## Dungeon format

A dungeon is a plain folder, easy to read and friendly to git:

```
my-dungeon/
  dungeon.json                    name, level order, player-window state (focus, blackout,
                                  rotation, compass, brightness), combat list and round, the dungeon's
                                  music playlists (track lists only: the audio is downloaded per computer)
  assets/                         images (backgrounds, images in descriptions)
  notes/                          your notes: markdown files and folders (Obsidian-compatible)
    attachments/                  images pasted into notes
    .trash/                       deleted notes
  .dungeon-dm/workspace.json      open note tabs and folded headings
  levels/<level-id>/
    level.json                    grid size & scale, background images + calibration,
                                  room labels and titles, room / door / object polygons,
                                  player-known flags
    description.md                level description
    rooms/<label>.read-aloud.md   read-aloud text of the room labeled <label> (e.g. 2-17C)
    rooms/<label>.dm.md           DM notes of that room
    doors/<door-id>.md            door descriptions
    objects/<object-id>.md        global object descriptions
```

Polygons are lists of `[x, y]` points in grid squares. Markdown files reference images
with paths relative to themselves, so they also display correctly in other markdown
viewers. Empty descriptions have no file. Dungeons saved before room labels stored a
whole `number` per room; it is read as the label. Level documents are not stored as files; they
are generated from `levels/`. Dungeons from before notes existed had a single
`background.md`; opening them moves it to `notes/Background.md`.

## Example

`examples/sample-dungeon` is a tiny dungeon: one level with two rooms joined by a
corridor and two doors. Open it from the start screen with **Open dungeon folder…**.
The first room is already revealed to the players.

## Code layout

| Path | What |
| --- | --- |
| `src-tauri/src/lib.rs` | Rust backend: dungeon folder I/O (atomic writes, path safety), image import, settings, displays and windows |
| `src/types.ts` | Data model |
| `src/lib/serialize.ts` | Dungeon to/from the folder layout; only changed files are written |
| `src/store/doc.ts` | Dungeon document store with undo history (text edits are merged into one step) |
| `src/store/autosave.ts` | Debounced autosave |
| `src/lib/playerData.ts` | The player-safe subset sent to the player window |
| `src/dm/*` | DM window (toolbar, map and drawing, side panel, dialogs, preview) |
| `src/player/PlayerApp.tsx` | Player window |
| `src/map/*` | Shared canvas pieces (grid, images, pan/zoom, fog-of-war view) |
| `src/editor/*` | CodeMirror setup: live preview, folding, links, image paste, contexts |
| `src/notes/*` | Notes: store, file tree, tabs, level documents, links/backlinks, search, peek |
| `src/lib/wikiLinks.ts` | `[[link]]` parsing, resolution and rewriting on rename |
| `src/music/*` | Music: sources and search, the audio engine (crossfades, loops), playlists and saved ambiences, downloads, links in text, the Music view and toolbar mini-player |
| `src/audio/*` | Synthesized sound effects and what triggers them |
| `src/rules/*` | 5e stat blocks: format, SRD data, stat block notes, paste parser, views |
| `src/combat/*` | Combat tab: list, inspector, cheat sheet, autocompletes |
| `scripts/build-rules-data.mjs` | Regenerates `src/rules/data` and `public/rules-icons` from the open sources |
| `scripts/build-srd-items.mjs` | Regenerates `src/rules/data/{items,spells}.json` (equipment, magic items, spells) from 5e-database |
| `scripts/setup-windows-build.sh` | Installs the tools for `npm run app:build:windows` (cross-building the Windows installer) into `~/.cache/winbuild` |
| `tools/e2e/` | Browser test harness: the real UI with a mocked backend, driven by scripts |

Developer documentation (architecture, recipes for common changes, testing) is in
[`docs/`](docs/); `CLAUDE.md` is the entry point for Claude Code sessions.

## Credits

- 5e rules content: *System Reference Document 5.1* by Wizards of the Coast LLC, licensed
  under [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/legalcode), via
  [5e-bits/5e-database](https://github.com/5e-bits/5e-database) (MIT).
- Combat cheat sheet: [crobi/dnd5e-quickref](https://github.com/crobi/dnd5e-quickref) (MIT).
- Icons: [game-icons.net](https://game-icons.net) (CC BY 3.0).
- Music and ambiences are not bundled; they are played from their sources:
  [Tabletop Audio](https://tabletopaudio.com) (CC BY-NC-ND 4.0),
  [Kevin MacLeod / incompetech.com](https://incompetech.com) (CC BY 4.0),
  [BBC Sound Effects](https://sound-effects.bbcrewind.co.uk) (© BBC, RemArc licence: personal,
  educational and research use only), and [OpenGameArt](https://opengameart.org),
  [Freesound](https://freesound.org) and [Jamendo](https://www.jamendo.com) (each track
  under its author's license).
