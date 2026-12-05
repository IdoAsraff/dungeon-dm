#!/usr/bin/env node
// The player preview controls the player window's camera: pan, zoom, fit, level, fullscreen.
// Also: clicking just past a rendered link at the end of a Hebrew line puts the cursor after ]].
import { run, DM_CLIP, META, sleep } from "./lib.mjs";

const CM = `const c = document.querySelector(".notes-main .cm-content"); const t = c && (c.cmView || c.cmTile); const v = t && (t.rootView?.view || t.view || t.root?.view);`;

await run(
  async (h) => {
    const stage = () => h.player(`const s = window.Konva.stages.find((s) => s.width() > 300); return { x: s.x(), y: s.y(), scale: s.scaleX() }`);
    const playerLevel = () => h.player(`return document.querySelector(".player-controls button.active")?.textContent ?? null`);
    h.check(await h.waitFor(`return !!document.querySelector(".player-preview .preview-body canvas")`), "the preview shows the player view");
    await h.waitFor(`return !!document.querySelector(".player-root canvas")`, 4000, "player");
    await sleep(800);

    // ---- level ------------------------------------------------------------------------
    const options = await h.dm(`return [...document.querySelectorAll(".player-preview .preview-level option")].map((o) => o.textContent)`);
    h.check(options.length === 2, `the preview has a level picker (${options.join(", ")})`);
    await h.dm(`const s = document.querySelector(".player-preview .preview-level"); s.value = "level-2"; s.dispatchEvent(new Event("change", { bubbles: true })); return true`);
    h.check(await h.waitFor(`return document.querySelector(".player-controls button.active")?.textContent === "Cellar"`, 3000, "player"), "picking a level switches the player window");
    h.check(await h.waitFor(`return document.querySelector(".player-preview .preview-level").value === "level-2"`), "…and the preview follows it");

    // ---- zoom buttons -------------------------------------------------------------------
    await sleep(500);
    let before = await stage();
    await h.click(".player-preview .preview-zoom button", "+");
    await sleep(300);
    let after = await stage();
    h.check(Math.abs(after.scale / before.scale - 1.25) < 0.01, `+ zooms the player window in (${before.scale.toFixed(3)} → ${after.scale.toFixed(3)})`);
    await h.click(".player-preview .preview-zoom button", "−");
    await sleep(300);
    h.check(Math.abs((await stage()).scale - before.scale) < 0.01, "− zooms back out");

    // ---- drag to pan ----------------------------------------------------------------------
    const box = await h.locate(".player-preview .preview-body canvas");
    const pw = await h.player(`return window.innerWidth`);
    const f = box.width / pw;
    before = await stage();
    await h.drag({ x: box.x, y: box.y }, { x: box.x + 40, y: box.y + 20 });
    await sleep(300);
    after = await stage();
    h.check(Math.abs(after.x - before.x - 40 / f) < 6 && Math.abs(after.y - before.y - 20 / f) < 6, `dragging the preview pans the player window (${(after.x - before.x).toFixed(0)}, ${(after.y - before.y).toFixed(0)} ≈ ${(40 / f).toFixed(0)}, ${(20 / f).toFixed(0)})`);

    // ---- wheel to zoom ----------------------------------------------------------------------
    before = await stage();
    await h.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: box.x, y: box.y, deltaX: 0, deltaY: -300 });
    await sleep(300);
    after = await stage();
    h.check(after.scale > before.scale * 1.3, `the mouse wheel over the preview zooms the player window (${before.scale.toFixed(3)} → ${after.scale.toFixed(3)})`);

    // ---- fit and fullscreen -----------------------------------------------------------------
    await h.click(".player-preview .preview-zoom button", "⤢");
    await sleep(700);
    const fitted = await stage();
    h.check(fitted.scale < after.scale, "⤢ shows the whole revealed level again");
    await h.top(`window.__calls.length = 0`);
    await h.click(".player-preview .preview-header button", "⛶");
    h.check(await h.top(`return window.__calls.includes("set_player_fullscreen")`).then(async (v) => v || (await sleep(300), h.top(`return window.__calls.includes("set_player_fullscreen")`))), "⛶ toggles the player window's fullscreen");
    await h.shot("preview-camera", { x: 0, y: 420, width: 420, height: 440 });

    // ---- clicking after a rendered link at the end of a Hebrew line -------------------------
    await h.focusDm();
    await h.key("2", META);
    await h.click(".tree-row.note", "Background");
    await h.waitFor(`return !!document.querySelector(".notes-main .cm-content")`);
    await h.click(".notes-main .cm-content");
    await h.dm(`${CM} v.dispatch({ selection: { anchor: v.state.doc.length } }); v.focus(); return true`);
    await h.key("Enter");
    await h.type("העיר האבודה והחורבות - [[Background|שכבה 0 – העיר האבודה]]");
    await h.key("Escape"); // close the [[ suggestions
    await h.key("Enter");
    await h.type("שורה אחרת");
    await sleep(200);
    // The link is rendered now (the cursor is on another line). In a right-to-left line its end
    // is its left edge: click in the empty space just left of it. (Clicking the link itself
    // follows it.)
    for (const [dx, what] of [[-12, "left of"]]) {
      await h.dm(`${CM} v.dispatch({ selection: { anchor: v.state.doc.length } }); return true`);
      await sleep(100);
      const r = await h.dm(`const links = [...document.querySelectorAll(".notes-main .cm-wikilink")].filter((e) => !e.closest(".link-preview")); const b = links.at(-1).getBoundingClientRect(); return { x: b.left, y: b.top + b.height / 2 }`);
      await h.clickAt(r.x + dx, r.y);
      await sleep(150);
      const s = await h.dm(`${CM} const l = v.state.doc.lineAt(v.state.selection.main.head); return { head: v.state.selection.main.head - l.from, len: l.length, text: l.text }`);
      h.check(s.text.endsWith("]]") && s.head === s.len, `clicking ${what} the link at the line's end puts the cursor after ]] (${s.head}/${s.len})`);
    }
    // An English link at the end of a Hebrew line: its *start* is on the left, but a click
    // in the empty space left of it still means "end of the line".
    await h.dm(`${CM} v.dispatch({ selection: { anchor: v.state.doc.length } }); return true`);
    await h.key("Enter");
    await h.type("עוד שורה - [[Background]]");
    await h.key("Escape");
    await h.key("Enter");
    await h.type("x");
    await sleep(150);
    const r2 = await h.dm(`const b = [...document.querySelectorAll(".notes-main .cm-wikilink")].filter((e) => !e.closest(".link-preview")).at(-1).getBoundingClientRect(); return { x: b.left, y: b.top + b.height / 2 }`);
    await h.clickAt(r2.x - 15, r2.y);
    await sleep(150);
    const s2 = await h.dm(`${CM} const l = v.state.doc.lineAt(v.state.selection.main.head); return { head: v.state.selection.main.head - l.from, len: l.length, text: l.text }`);
    h.check(s2.text.endsWith("[[Background]]") && s2.head === s2.len, `clicking left of an English link ending a Hebrew line puts the cursor at the line end (${s2.head}/${s2.len})`);
    // Clicking in the middle of a word still puts the cursor there.
    const mid = await h.dm(`const ls = [...document.querySelectorAll(".notes-main .cm-line")]; const el = ls.find((l) => l.textContent.startsWith("עוד שורה")); const b = el.getBoundingClientRect(); return { x: b.right - 20, y: b.top + b.height / 2 }`);
    await h.clickAt(mid.x, mid.y);
    await sleep(150);
    const s3 = await h.dm(`${CM} const l = v.state.doc.lineAt(v.state.selection.main.head); return { head: v.state.selection.main.head - l.from, len: l.length }`);
    h.check(s3.head > 0 && s3.head < 6, `clicking inside the text still places the cursor there (${s3.head})`);
    await h.shot("preview-link-click", DM_CLIP);
  },
  {
    patch: (fx) => {
      const d = JSON.parse(fx.dungeon["dungeon.json"]);
      if (!d.levels.includes("level-2")) d.levels.push("level-2");
      fx.dungeon["dungeon.json"] = JSON.stringify(d, null, 2);
      const l = JSON.parse(fx.dungeon["levels/level-1/level.json"]);
      l.id = "level-2";
      l.name = "Cellar";
      for (const r of l.rooms) r.playerKnown = true;
      fx.dungeon["levels/level-2/level.json"] = JSON.stringify(l, null, 2);
    },
  },
);
