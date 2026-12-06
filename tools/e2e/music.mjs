#!/usr/bin/env node
// Music without Spotify: search the (fake) online sources, stream music, preview and save
// ambiences, ambience toggles with I/II/III, playlists with music + ambiences, downloads,
// switching music/ambience, links in notes (playlists, ambiences, Spotify), Freesound and
// the streaming fallback. Audio really plays (short generated tones; see fixture.mjs).
import { run, DM_CLIP, META, ALT, sleep } from "./lib.mjs";

const M = `const m = await import("/src/music/store.ts");`;
const CM = `const c = document.querySelector(".notes-main .cm-content"); const t = c && (c.cmView || c.cmTile); const v = t && (t.rootView?.view || t.view || t.root?.view);`;

await run(async (h) => {
  const state = (expr) => h.dm(`${M} const s = m.useMusic.getState(); return ${expr};`);
  const search = async (q) => {
    await h.click(".music-search input");
    await h.dm(`const i = document.querySelector(".music-search input"); i.select(); return 1`);
    await h.type(q);
    await sleep(500);
  };
  const row = (title) => `[...document.querySelectorAll(".result-row")].find((r) => r.querySelector(".result-title")?.textContent.includes(${JSON.stringify(title)}))`;
  const clickRow = async (title, sel) => {
    const p = await h.dm(`const r = ${row(title)}; const b = r.querySelector(${JSON.stringify(sel)}); b.scrollIntoView({ block: "center" }); const x = b.getBoundingClientRect(); return { x: x.left + x.width / 2, y: x.top + x.height / 2 };`);
    await h.clickAt(p.x, p.y);
  };
  const ambOn = () => state(`s.ambiences.map((a) => a.title)`);
  const waitTop = async (js, ms = 4000) => {
    for (let t = 0; t < ms; t += 100) {
      const v = await h.top(js);
      if (v) return v;
      await sleep(100);
    }
    return null;
  };

  // ---- the view --------------------------------------------------------------------------
  await h.key("3", META);
  h.check(await h.waitFor(`return !!document.querySelector(".music-view .ambience-panel")`), "the Music view has a playlists column, the middle, and an Ambiences column");
  h.check(!(await h.dm(`return /Spotify|Connect/.test(document.querySelector(".music-view").textContent)`)), "no Spotify connect screen any more");
  h.check(await h.waitFor(`${M} const c = m.useMusic.getState().catalogs; return c.tta === "ok" && c.incompetech === "ok"`), "both catalogs load");
  await h.shot("music-empty", DM_CLIP);

  // ---- search + filter ---------------------------------------------------------------------
  await search("tavern");
  const sections = () => h.dm(`return [...document.querySelectorAll(".result-section")].map((s) => s.querySelector("h3").textContent + ": " + [...s.querySelectorAll(".result-title")].map((t) => t.textContent).join(", "))`);
  let secs = await sections();
  h.check(secs.length === 2 && /Music.*The Britons/.test(secs[0]) && /Tavern Brawl/.test(secs[0]) && /Ambience.*Crackling Hearth/.test(secs[1]), `searching splits music and ambiences (${secs.join(" | ")})`);
  await h.click(".role-filter .filter-btn", "Ambience");
  secs = await sections();
  h.check(secs.length === 1 && /Ambience/.test(secs[0]), "the Ambience filter shows only ambiences");
  await h.click(".role-filter .filter-btn", "Ambience");
  h.check((await sections()).length === 2, "clicking the active filter again shows both");
  await h.click(".role-filter .filter-btn", "Music");
  await h.dm(`const i = document.querySelector(".music-search input"); i.select(); return 1`);
  await h.key("Backspace");
  await sleep(500);
  secs = await sections();
  h.check(secs.length === 1 && /The Britons/.test(secs[0]) && /Crusade/.test(secs[0]), "the filter with an empty search browses everything of that kind");
  await h.click(".role-filter .filter-btn", "Music");

  // ---- stream music ---------------------------------------------------------------------------
  await search("britons");
  await clickRow("The Britons", ".result-play");
  h.check(await h.waitFor(`${M} return m.useMusic.getState().now?.ref.title === "The Britons" && m.useMusic.getState().playing`), "▶ on a music result plays it");
  await sleep(1500);
  h.check((await state("s.positionMs")) > 500, `…and it really plays (at ${await state("s.positionMs")}ms)`);
  h.check(await h.dm(`return document.querySelector(".now-playing").textContent.includes("🌐")`), "the now-playing bar says it is streamed");

  // ---- preview an ambience, then save it as a loop -----------------------------------------------
  await search("hearth");
  await clickRow("Crackling Hearth", ".result-play");
  h.check(await h.waitFor(`return !!document.querySelector(".preview-bar")`), "▶ on an ambience shows the preview bar");
  await sleep(1200);
  h.check((await state("s.playing")) && (await state("s.preview.positionMs")) > 300, "the preview plays while the music keeps playing");
  await h.shot("music-preview", DM_CLIP);
  await search("rain");
  await clickRow("Rainy Night", ".result-play");
  await sleep(300);
  h.check((await state("s.preview.ref.title")) === "Rainy Night" && (await h.dm(`return document.querySelectorAll(".preview-bar").length`)) === 1, "previewing another ambience replaces the preview (one at a time)");
  await h.click(".preview-bar .preview-save");
  h.check(await h.waitFor(`return !!document.querySelector(".preview-bar .preview-saving")`, 1000), "☆ Save downloads it first");
  h.check(await h.waitFor(`return !document.querySelector(".preview-bar")`, 4000), "…then the preview bar goes away");
  h.check(JSON.stringify(await ambOn()) === '["Rainy Night"]', "…and it keeps playing as a looping ambience");
  h.check(await h.dm(`return document.querySelector(".amb-playing").textContent.includes("Rainy Night")`), "it shows under Playing now");
  h.check(await h.dm(`return /🌧1/.test(document.querySelector(".toolbar").textContent)`), "the toolbar's Music tab shows 🌧1");

  // ---- save from search with ☆, then toggle ---------------------------------------------------
  await search("hearth");
  await clickRow("Crackling Hearth", ".save-btn");
  h.check(await h.waitFor(`return [...document.querySelectorAll(".amb-row")].some((r) => r.textContent.includes("Crackling Hearth") && !r.classList.contains("missing"))`, 4000), "☆ saves it to the ambience list (downloaded)");
  await h.click(".amb-row", "Crackling Hearth");
  h.check(JSON.stringify(await ambOn()) === '["Rainy Night","Crackling Hearth"]', "clicking a saved ambience turns it on, alongside the other");
  await h.dm(`const r = [...document.querySelectorAll(".amb-row")].find((r) => r.textContent.includes("Crackling Hearth")); r.querySelectorAll(".level-btns button")[2].click(); return 1`);
  h.check(await h.dm(`${M} return (await import("/src/lib/prefs.ts")).usePrefs.getState().ambienceLevels["tta:503"] === 3`), "III sets its volume to high");
  await sleep(2500);
  h.check(await h.dm(`${M} return m.audioEngine().ambienceKeys().length === 2`), "both loops keep playing");
  await h.shot("music-ambiences", DM_CLIP);

  // ---- toolbar still one row with music + ambiences ----------------------------------------------
  const tb = await h.dm(`return document.querySelector(".toolbar").getBoundingClientRect().height`);
  h.check(tb < 50, `the toolbar stays one row with a song and ambiences playing (${tb}px)`);
  await h.shot("music-toolbar", { x: 0, y: 0, width: 1400, height: 60 });

  await h.click(".amb-playing .clear-all");
  h.check((await ambOn()).length === 0, "Clear all turns every ambience off");

  // ---- a playlist with music and ambiences --------------------------------------------------------
  await h.click(".music-section header .icon-btn");
  await h.type("Goblin Fight");
  await h.key("Enter");
  h.check(await h.waitFor(`return document.querySelector(".music-open-head h2")?.textContent === "Goblin Fight"`), "＋ in This dungeon makes a playlist and opens it");
  await search("battle");
  for (const title of ["Crusade", "Dragon's Hoard"]) {
    await clickRow(title, ".track-add .tb-btn");
    await h.click(".dropdown-panel .menu-item", "Goblin Fight");
  }
  await search("goblins");
  await h.click(".role-filter .filter-btn", "Ambience");
  await clickRow("Goblin Warren", ".track-add .tb-btn");
  await h.click(".dropdown-panel .menu-item", "Goblin Fight");
  await h.click(".role-filter .filter-btn", "Ambience");
  await h.click(".music-sidebar .music-row", "Goblin Fight");
  h.check(await h.waitFor(`return document.querySelectorAll(".track-list .track-row").length === 2`), "the playlist lists its 2 music tracks");
  h.check(await h.dm(`const s = document.querySelector(".amb-section.in-playlist"); return !!s && s.textContent.includes("Goblin Warren")`), "its ambience is highlighted at the top of the Ambiences column");
  h.check(await h.dm(`return document.querySelector(".ambience-scroll .amb-section").classList.contains("in-playlist")`), "…above the other saved ones");
  h.check(await h.waitFor(`return document.querySelectorAll(".track-list .track-row.missing").length === 0`, 4000), "the tracks are downloaded");
  const saved = await waitTop(`const p = JSON.parse(window.__fs.dungeon["dungeon.json"]).musicPlaylists; return p?.[0]?.tracks.length === 3 && p`);
  h.check(saved?.[0]?.name === "Goblin Fight", `the playlist is saved in dungeon.json (${saved?.[0]?.tracks.length} tracks; the audio isn't)`);
  h.check(await h.waitFor(`return !document.querySelector(".amb-section.in-playlist .amb-row.missing")`, 4000), "its ambience is downloaded too");
  await h.shot("music-playlist", DM_CLIP);

  await h.click(".music-open-actions button", "Play");
  h.check(await h.waitFor(`${M} return m.useMusic.getState().now?.ref.title === "Crusade"`), "▶ Play plays the playlist from its first track");
  await h.click(".now-playing .icon-btn[title='Next']");
  h.check((await state("s.now.ref.title")) === "Dragon's Hoard", "⏭ goes to the next track");
  await h.click(".amb-section.in-playlist .link-btn", "All");
  h.check(JSON.stringify(await ambOn()) === '["Goblin Warren"]', "▶ All starts the playlist's ambiences");

  // ---- switching music ↔ ambience ------------------------------------------------------------------
  await h.dm(`const r = [...document.querySelectorAll(".track-row")].find((r) => r.textContent.includes("Dragon's Hoard")); r.querySelector(".role-chip").click(); return 1`);
  await sleep(200);
  h.check(
    (await h.dm(`return document.querySelectorAll(".track-list .track-row").length`)) === 1 && (await h.dm(`return document.querySelector(".amb-section.in-playlist").textContent.includes("Dragon's Hoard")`)),
    "clicking a track's ♪ label makes it an ambience: it moves to the playlist's ambiences",
  );
  await h.dm(`const r = [...document.querySelectorAll(".amb-row")].find((r) => r.textContent.includes("Dragon's Hoard")); return !!r`);
  await h.click(".amb-section.in-playlist .amb-row .amb-menu .tb-btn");
  await h.click(".dropdown-panel .menu-item", "Make it music");
  await sleep(200);
  h.check((await h.dm(`return document.querySelectorAll(".track-list .track-row").length`)) === 2, "…and “Make it music” moves it back");

  // ---- links in notes ---------------------------------------------------------------------------------
  await h.click(".amb-playing .clear-all");
  await h.key("2", META);
  await h.click(".tree-row.note", "Background");
  await h.waitFor(`return !!document.querySelector(".notes-main .cm-content")`);
  await h.click(".notes-main .cm-content");
  await h.dm(`${CM} v.dispatch({ selection: { anchor: v.state.doc.length } }); v.focus(); return true`);
  await h.key("Enter");
  await h.type("[[Gob");
  h.check(await h.waitFor(`return [...document.querySelectorAll(".cm-tooltip-autocomplete li")].some((l) => l.textContent.includes("🎵 Goblin Fight")) && [...document.querySelectorAll(".cm-tooltip-autocomplete li")].some((l) => l.textContent.includes("🌧 Goblin Warren"))`), "[[ suggests the playlist and the saved ambience");
  await h.dm(`[...document.querySelectorAll(".cm-tooltip-autocomplete li")].find((l) => l.textContent.includes("🎵 Goblin Fight")).dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); return 1`);
  await sleep(200);
  await h.type(" and ");
  await h.type("[[Warren");
  await h.waitFor(`return [...document.querySelectorAll(".cm-tooltip-autocomplete li")].some((l) => l.textContent.includes("🌧 Goblin Warren"))`);
  await h.dm(`[...document.querySelectorAll(".cm-tooltip-autocomplete li")].find((l) => l.textContent.includes("🌧 Goblin Warren")).dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); return 1`);
  await h.key("Enter");
  await h.type("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M");
  await h.key("Enter");
  await h.type("x");
  await sleep(500);
  const text = await h.dm(`${CM} return v.state.doc.toString()`);
  h.check(/\[🎵 Goblin Fight\]\(music:playlist\/pl-[a-z0-9]+\)/.test(text) && /\[🌧 Goblin Warren\]\(ambience:tta%3A501\)/.test(text), "the suggestions insert music links");
  h.check(await h.waitFor(`return [...document.querySelectorAll(".notes-main .cm-music-spotify")].some((e) => e.textContent.includes("Fake Spotify Mix"))`), "a bare Spotify link shows its real name (looked up) in green");
  await h.shot("music-links", DM_CLIP);
  await h.dm(`${M} m.audioEngine().stopMusic(0); m.useMusic.setState({ now: null, playing: false }); return 1`);
  await h.click(".notes-main .cm-music-playlist");
  h.check(await h.waitFor(`${M} return m.useMusic.getState().now?.ref.title === "Crusade"`), "clicking a playlist link plays it");
  await h.click(".notes-main .cm-music-ambience");
  h.check(JSON.stringify(await ambOn()) === '["Goblin Warren"]', "clicking an ambience link turns it on");
  h.check(await h.waitFor(`return document.querySelector(".notes-main .cm-music-ambience")?.classList.contains("on")`), "…and the link lights up while it plays");
  await h.click(".notes-main .cm-music-ambience");
  h.check((await ambOn()).length === 0, "clicking it again turns it off");
  await h.click(".notes-main .cm-music-spotify");
  h.check(await h.top(`return window.__openedSpotify.includes("spotify:playlist:37i9dQZF1DXcBWIGoYBM5M")`), "clicking a Spotify link opens it in Spotify");
  await h.dm(`${CM} v.dispatch({ selection: { anchor: v.state.doc.length } }); return 1`);

  // ---- Freesound with a key ---------------------------------------------------------------------------------
  await h.key("3", META);
  await search("rain");
  h.check(await h.waitFor(`return /Freesound key/.test(document.querySelector(".music-results").textContent)`), "without a key, search says how to add Freesound");
  await h.click(".music-search .icon-btn[title*='Freesound']");
  await h.click(".music-settings input[type=password]");
  await h.type("good-key");
  await h.click(".music-settings button.primary", "Save");
  await h.shot("music-settings", DM_CLIP);
  await h.key("Escape");
  await search("rain ");
  h.check(await h.waitFor(`return [...document.querySelectorAll(".live-results .result-title")].some((t) => t.textContent.includes("heavy rain on tent"))`), "with a key, Freesound results appear under Ambience");

  // ---- BBC, OpenGameArt, Jamendo ---------------------------------------------------------------------------
  const liveTitles = (src) => h.dm(`return [...document.querySelectorAll(".live-results")].filter((l) => l.querySelector("h4").textContent.startsWith(${JSON.stringify(src)})).flatMap((l) => [...l.querySelectorAll(".result-title")].map((t) => t.textContent))`);
  await search("tavern");
  h.check(await h.waitFor(`return [...document.querySelectorAll(".result-section")][0].textContent.includes("The Rowdy Tavern")`), "OpenGameArt music shows under ♪ Music");
  h.check((await liveTitles("BBC")).some((t) => t.includes("Busy country pub")), "BBC finds a pub for “tavern” (its own wording)");
  h.check(await h.dm(`return /Jamendo key/.test(document.querySelector(".music-results").textContent)`), "Jamendo asks for its key");
  await h.click(".music-search .icon-btn[title*='Freesound']");
  await h.dm(`return 1`);
  const jam = await h.dm(`const i = document.querySelectorAll(".music-settings input[type=password]")[1]; i.scrollIntoView(); const b = i.getBoundingClientRect(); return { x: b.left + 20, y: b.top + b.height / 2 }`);
  await h.clickAt(jam.x, jam.y);
  await h.type("good-jamendo");
  await h.key("Enter");
  await h.key("Escape");
  await search("feast");
  h.check(await h.waitFor(`return [...document.querySelectorAll(".live-results .result-title")].some((t) => t.textContent.includes("Knightly Feast"))`), "with a key, Jamendo results appear under Music");
  await search("pub");
  await h.waitFor(`return [...document.querySelectorAll(".live-results .result-title")].filter((t) => t.textContent.startsWith("Pub Song")).length === 50`);
  await h.click(".live-results .show-more", "More");
  h.check(
    await h.waitFor(`return [...document.querySelectorAll(".live-results .result-title")].filter((t) => t.textContent.startsWith("Pub Song")).length === 60 && ![...document.querySelectorAll(".live-results .show-more")].some((b) => b.textContent === "More" && b.closest(".live-results").textContent.includes("Pub Song"))`),
    "More loads the next page of a live source (50 → 60, then no more)",
  );
  await search("rain");
  await h.dm(`const s = document.querySelector(".source-filter"); s.value = "bbc"; s.dispatchEvent(new Event("change", { bubbles: true })); return 1`);
  await h.waitFor(`return (${JSON.stringify("")} , [...document.querySelectorAll(".live-results h4")].some((h) => h.textContent.startsWith("BBC")))`);
  await sleep(300);
  const shown = await h.dm(`return [...document.querySelectorAll(".result-row .result-text .muted")].map((m) => m.textContent)`);
  h.check(shown.length > 0 && shown.every((t) => /BBC|A Recordist/.test(t)), `the source menu shows only that source (${shown.length} BBC results)`);
  await h.shot("music-sources", DM_CLIP);
  await clickRow("Heavy rain", ".result-play");
  h.check(await h.waitFor(`${M} return m.useMusic.getState().preview?.ref.source === "bbc" && m.useMusic.getState().preview.playing`), "a BBC sound previews like any ambience");
  await h.click(".preview-bar .icon-btn[title='Stop the preview']");
  await h.dm(`const s = document.querySelector(".source-filter"); s.value = ""; s.dispatchEvent(new Event("change", { bubbles: true })); return 1`);
  // Browsing a live source without a query.
  await h.click(".music-search input");
  await h.dm(`document.querySelector(".music-search input").select(); return 1`);
  await h.key("Backspace");
  await sleep(400);
  await h.dm(`const s = document.querySelector(".source-filter"); s.value = "oga"; s.dispatchEvent(new Event("change", { bubbles: true })); return 1`);
  h.check(await h.waitFor(`return [...document.querySelectorAll(".live-results .result-title")].map((t) => t.textContent).join("|") === "The Rowdy Tavern|Battle Theme A"`), "picking a live source with an empty search browses it");
  await h.dm(`const s = document.querySelector(".source-filter"); s.value = ""; s.dispatchEvent(new Event("change", { bubbles: true })); return 1`);

  // ---- your own files -------------------------------------------------------------------------------------
  await h.top(`window.__pickFiles = ["/Users/dm/Music/Liberi_Fatali.mp3", "/Users/dm/Music/Boss Theme 2.wav", "/Users/dm/notes.txt"]`);
  await h.click(".music-search .add-files");
  h.check(await h.waitFor(`return /2 files.*My files|wasn't added/.test(document.querySelector(".toast")?.textContent ?? "")`), "📁＋ adds the picked audio files (and says what it skipped)");
  await h.dm(`const s = document.querySelector(".source-filter"); s.value = "local"; s.dispatchEvent(new Event("change", { bubbles: true })); return 1`);
  await h.click(".music-search input");
  await h.dm(`document.querySelector(".music-search input").select(); return 1`);
  await h.key("Backspace");
  await sleep(400);
  h.check(
    await h.waitFor(`return [...document.querySelectorAll(".result-title")].map((t) => t.textContent).sort().join("|") === "Boss Theme 2|Liberi Fatali"`),
    "the source menu's My files lists them (titles from the file names)",
  );
  await h.dm(`const s = document.querySelector(".source-filter"); s.value = ""; s.dispatchEvent(new Event("change", { bubbles: true })); return 1`);
  await search("liberi");
  h.check(await h.waitFor(`return [...document.querySelectorAll(".result-title")].some((t) => t.textContent.includes("Liberi Fatali"))`), "they are found by search");
  await clickRow("Liberi Fatali", ".result-play");
  h.check(await h.waitFor(`${M} const n = m.useMusic.getState().now; return n?.ref.source === "local" && !n.streaming && m.useMusic.getState().playing`), "▶ plays the file from this computer");
  await clickRow("Liberi Fatali", ".track-add .tb-btn");
  await h.click(".dropdown-panel .menu-item", "Goblin Fight");
  const pl = await waitTop(`const p = JSON.parse(window.__fs.dungeon["dungeon.json"]).musicPlaylists[0]; return p.tracks.find((t) => t.source === "local")`);
  h.check(pl?.id === "local:Liberi_Fatali~128044" && pl.url === "local://audio.mp3", "it can go in a playlist; the dungeon only stores its name and id, not the audio");
  // Another computer: the file isn't there.
  await h.dm(`const d = await import("/src/music/downloads.ts"); const c = { ...d.useDownloads.getState().cached }; delete c["local:Liberi_Fatali~128044"]; d.useDownloads.setState({ cached: c }); return 1`);
  await h.click(".music-sidebar .music-row", "Goblin Fight");
  h.check(await h.waitFor(`const r = [...document.querySelectorAll(".track-row")].find((r) => r.textContent.includes("Liberi Fatali")); return r?.classList.contains("missing") && r.querySelector(".dl-badge")?.textContent === "📁"`), "without the file, the playlist shows it missing with 📁 to add it again");
  await h.top(`window.__pickFiles = ["/Volumes/Other/Liberi_Fatali.mp3"]`);
  await h.dm(`[...document.querySelectorAll(".track-row")].find((r) => r.textContent.includes("Liberi Fatali")).querySelector(".dl-badge").click(); return 1`);
  h.check(await h.waitFor(`const r = [...document.querySelectorAll(".track-row")].find((r) => r.textContent.includes("Liberi Fatali")); return r && !r.classList.contains("missing")`), "adding the same file again (same name and size) makes it play again");
  await search("boss theme");
  await clickRow("Boss Theme 2", ".danger-hover");
  await h.click(".modal-footer button.danger", "Remove");
  h.check(await h.waitFor(`return ![...document.querySelectorAll(".result-title")].some((t) => t.textContent.includes("Boss Theme 2"))`), "🗑 removes a file from My files");
  await h.shot("music-local", DM_CLIP);

  // ---- streaming fallback ----------------------------------------------------------------------------------
  await h.top(`window.__failStreams = true`);
  await search("fog");
  await clickRow("Dark Fog", ".result-play");
  h.check(await h.waitFor(`${M} const n = m.useMusic.getState().now; return n?.ref.title === "Dark Fog" && !n.streaming && m.useMusic.getState().playing`, 5000), "if streaming fails, the track is downloaded and then plays");
  await h.top(`window.__failStreams = false`);

  // ---- back/forward between a playlist and search ---------------------------------------------------------------
  await h.click(".music-sidebar .music-row", "Goblin Fight");
  await search("crusade");
  await h.dm(`document.activeElement?.blur(); return 1`);
  await h.key("ArrowLeft", META | ALT);
  h.check(await h.waitFor(`return document.querySelector(".music-open-head h2")?.textContent === "Goblin Fight"`), "⌘⌥← goes back from search to the playlist");

  // ---- remove unused downloads ---------------------------------------------------------------------------------
  // (What is playing is kept too: stop the streamed-then-downloaded Dark Fog first.)
  await h.dm(`${M} m.audioEngine().stopMusic(0); m.useMusic.setState({ now: null, playing: false }); return 1`);
  const before = await h.top(`return Object.keys(window.__audioCache).length`);
  await h.click(".music-search .icon-btn[title*='Freesound']");
  await h.click(".music-settings button", "Remove unused");
  await h.click(".modal-footer button.danger", "Remove unused");
  await sleep(300);
  const after = await h.top(`return Object.keys(window.__audioCache)`);
  h.check(after.length === before - 1 && !after.includes("incompetech:Dark Fog") && after.includes("tta:501") && after.includes("tta:502"), `Remove unused downloads keeps playlists and saved ambiences (${before} → ${after.length} files)`);
  await h.key("Escape");
});
