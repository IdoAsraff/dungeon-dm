#!/usr/bin/env node
// Global back/forward across views, player controls in the preview, silent saving + quit,
// and ⌘← / ⌘→ in right-to-left (Hebrew) lines.
import { run, DM_CLIP, META, ALT, SHIFT, sleep } from "./lib.mjs";

// The CodeMirror view of the open note (CM keeps a reference on its content element).
const CM = `const c = document.querySelector(".notes-main .cm-content"); const t = c && (c.cmView || c.cmTile); const v = t && (t.rootView?.view || t.view || t.root?.view);`;

await run(
  async (h) => {
    const waitTop = async (js, ms = 3000) => {
      for (let t = 0; t < ms; t += 100) {
        if (await h.top(js)) return true;
        await sleep(100);
      }
      return false;
    };
    const toolbarText = () => h.dm(`return document.querySelector(".toolbar").textContent`);
    const view = () =>
      h.dm(`return [".dm-main", ".notes-host", ".music-host", ".combat-host"].find((s) => { const el = document.querySelector(s); return el && el.offsetParent !== null; })`);
    /** Waits (briefly) until that view is the visible one. */
    const isView = async (sel) => {
      for (let t = 0; t < 2000; t += 100) {
        if ((await view()) === sel) return true;
        await sleep(100);
      }
      return false;
    };

    // ---- player controls live in the preview; the toolbar only warns -------------------
    const oneRow = await h.dm(`return document.querySelector(".toolbar").getBoundingClientRect().height`);
    h.check(oneRow < 50, `toolbar is one row (${oneRow}px)`);
    h.check(!/Blackout|Whole level|Compass/.test(await toolbarText()), "the toolbar no longer has the player controls");
    h.check(
      await h.dm(`return [...document.querySelectorAll(".player-preview .preview-controls button")].map((b) => b.textContent).join("|")`).then((t) =>
        /Blackout/.test(t) && /Whole level/.test(t) && /Rotate/.test(t) && /Compass/.test(t),
      ),
      "the player preview has Blackout, Whole level, Rotate and Compass",
    );
    await h.click(".player-preview .preview-controls button", "Blackout");
    h.check(await h.waitFor(`return /Blacked out/.test(document.querySelector(".toolbar").textContent)`), "blackout shows a warning chip in the toolbar");
    h.check(await waitTop(`return JSON.parse(window.__playerData.at(-1)).blackout === true`), "the players are blacked out");
    await h.shot("nav-preview-blackout", DM_CLIP);
    await h.click(".toolbar button", "Blacked out");
    h.check(await h.waitFor(`return !/Blacked out/.test(document.querySelector(".toolbar").textContent)`), "clicking the chip ends the blackout");

    // ---- silent saving -------------------------------------------------------------------
    await h.click(".dm-main .side-panel .entity-list button");
    await h.waitFor(`return !!document.querySelector(".room-title-input")`);
    await h.click(".room-title-input");
    await h.key("End");
    await h.type(" x");
    h.check(!/Saving/.test(await toolbarText()), "no “Saving…” text while saving");
    h.check(await waitTop(`return window.__saved.some((w) => Object.values(w).some((c) => c.includes(" x")))`, 3000), "the change is saved in the background");

    // ---- quit waits for a slow save ------------------------------------------------------
    await h.top(`window.__saveDelayMs = 1200; window.__quit = 0`);
    await h.type("y");
    await sleep(450); // the save starts (400ms debounce) and is now slow
    await h.top(`window.__bus("app:quit-requested", null)`);
    h.check(await h.waitFor(`return !!document.querySelector(".quit-overlay")`, 1000), "quitting during a save shows “Saving your changes…”");
    await h.shot("nav-quit-overlay", DM_CLIP);
    h.check(await waitTop(`return window.__quit === 1`, 4000), "the app quits once the save finished");
    h.check(await h.top(`return window.__saved.some((w) => Object.values(w).some((c) => c.includes(" xy")))`), "the last change was saved before quitting");
    await h.top(`window.__saveDelayMs = 0`);
    await h.top(`window.__bus("app:quit-requested", null)`);
    h.check(await waitTop(`return window.__quit === 2`, 2000), "with nothing pending, quitting is immediate");
    h.check(!(await h.dm(`return !!document.querySelector(".quit-overlay")`)), "…and shows no overlay");

    // ---- global back / forward ------------------------------------------------------------
    // 1. a room on the map (selected above). 2. a note. 3. a combatant. 4. a playlist.
    const roomId = await h.dm(`return document.querySelector(".room-title-input").value`);
    await h.key("Escape");
    await h.key("2", META);
    await h.click(".tree-row.note", "Background");
    await h.waitFor(`return /Background/.test(document.querySelector(".note-tab.active")?.textContent ?? "")`);
    await h.key("4", META);
    await h.click(".combat-view .combat-add-name");
    await h.type("Nokk");
    for (let i = 0; i < 3 && !(await h.dm(`return document.querySelectorAll(".combat-view .combat-row").length > 0`)); i++) {
      await h.key("Enter"); // Name ↵ Stats ↵ HP ↵ adds
      await sleep(150);
    }
    h.check(await h.waitFor(`return document.querySelectorAll(".combat-view .combat-row").length > 0`), "a combatant was added");
    await h.click(".combat-view .combat-row .combat-row-space");
    h.check(await h.waitFor(`return /Nokk/.test(document.querySelector(".combat-inspector")?.textContent ?? "")`), "a combatant is inspected");
    await h.key("3", META);
    await h.click(".music-host .music-row", "Tavern Nights");
    h.check(await h.waitFor(`return !!document.querySelector(".music-host .music-row.selected")`), "a playlist is open");

    await h.dm(`document.activeElement?.blur()`);
    await h.key("ArrowLeft", META | ALT);
    h.check(await isView(".combat-host"), "⌘⌥← goes back to the Combat tab");
    h.check(await h.waitFor(`return /Nokk/.test(document.querySelector(".combat-inspector")?.textContent ?? "")`), "…with the combatant still inspected");
    await h.key("ArrowLeft", META | ALT);
    h.check(await isView(".notes-host"), "back again: Notes");
    h.check(await h.dm(`return /Background/.test(document.querySelector(".note-tab.active")?.textContent ?? "")`), "…on the same note");
    await h.key("ArrowLeft", META | ALT);
    h.check(await isView(".dm-main"), "back again: the Dungeon view");
    h.check(await h.waitFor(`return document.querySelector(".room-title-input")?.value === ${JSON.stringify(roomId)}`), `…with room “${roomId}” selected again`);
    await h.click(".toolbar .nav-btn", "→");
    h.check(await isView(".notes-host"), "the toolbar's → goes forward to Notes");
    await h.key("ArrowRight", META | ALT);
    await h.key("ArrowRight", META | ALT);
    h.check(await isView(".music-host"), "forward twice more: Music");
    h.check(await h.dm(`return /Tavern Nights/.test(document.querySelector(".music-host .music-row.selected")?.textContent ?? "")`), "…with the playlist open");
    h.check(await h.dm(`return document.querySelectorAll(".toolbar .nav-btn")[1].disabled`), "→ is disabled at the newest place");
    await h.shot("nav-toolbar", { x: 0, y: 0, width: 1400, height: 60 });

    // ---- ⌘← / ⌘→ in Hebrew lines ----------------------------------------------------------
    await h.key("2", META);
    await h.click(".notes-main .cm-content");
    await h.dm(`${CM} v.dispatch({ selection: { anchor: v.state.doc.length } }); v.focus(); return true`);
    const lines = ["שורה בעברית שנגמרת במילה English", "קישור לעיירה [[מדנה והדרך למחילות|העיירה מדנה]]", "An English line"];
    await h.key("Enter");
    await h.type(lines.join("\n"));
    const state = () => h.dm(`${CM} const l = v.state.doc.lineAt(v.state.selection.main.head); return { head: v.state.selection.main.head, from: l.from, to: l.to, n: l.number, text: l.text }`);
    const goTo = (lineFromEnd, offset) =>
      h.dm(`${CM} const l = v.state.doc.line(v.state.doc.lines - ${lineFromEnd}); v.dispatch({ selection: { anchor: l.from + ${offset} } }); v.focus(); return true`);

    await goTo(2, 3);
    await h.key("ArrowLeft", META);
    let s = await state();
    h.check(s.head === s.to, `⌘← in a Hebrew line ending in English goes to the end of the line (${s.head - s.from}/${s.to - s.from})`);
    const before = await h.dm(`${CM} return v.state.doc.lines`);
    await h.key("Enter");
    h.check((await h.dm(`${CM} return v.state.doc.lines`)) === before + 1 && (await state()).text === "", "…so ⏎ starts a new line");
    await h.key("z", META); // undo the new line

    await goTo(1, 4);
    await h.key("ArrowLeft", META);
    s = await state();
    h.check(s.head === s.to, `⌘← in a Hebrew line ending in a link goes past the closing ]] (${s.head - s.from}/${s.to - s.from})`);
    await h.key("ArrowRight", META);
    s = await state();
    h.check(s.head === s.from, "⌘→ in a Hebrew line goes to its start");

    await goTo(0, 4);
    await h.key("ArrowRight", META);
    s = await state();
    h.check(s.head === s.to, "⌘→ in an English line goes to its end");
    await h.key("ArrowLeft", META | SHIFT);
    s = await h.dm(`${CM} const r = v.state.selection.main; const l = v.state.doc.lineAt(r.head); return { a: r.anchor, h: r.head, from: l.from, to: l.to }`);
    h.check(s.h === s.from && s.a === s.to, "⇧⌘← selects to the line start");
    await h.shot("nav-rtl-editor", DM_CLIP);
  },
  {
    patch: (fx) => {
      const d = JSON.parse(fx.dungeon["dungeon.json"]);
      d.musicPlaylists = [{ id: "pl-tavern", name: "Tavern Nights", tracks: [] }];
      fx.dungeon["dungeon.json"] = JSON.stringify(d, null, 2);
    },
  },
);
