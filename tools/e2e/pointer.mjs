#!/usr/bin/env node
// The preview's pointer mode (a bright dot + trail on the player window while the mouse is
// held) and "Conceal all rooms" in the level overview.
import { run, DM_CLIP, PLAYER_CLIP, META, sleep } from "./lib.mjs";

await run(
  async (h) => {
  await h.waitFor(`return !!document.querySelector(".player-root canvas")`, 4000, "player");
  await h.waitFor(`return !!document.querySelector(".player-preview .preview-body canvas")`);
  await sleep(800);
  // The pointer's dot in the player window, in player-window pixels.
  const dots = () =>
    h.player(`return [...document.querySelectorAll(".player-root .pointer-dot circle")].slice(-1).map((c) => { const b = c.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })`);
  const trail = () => h.player(`return document.querySelectorAll(".player-root .pointer-trail").length`);
  const stageX = () => h.player(`return window.Konva.stages.find((s) => s.width() > 300).x()`);

  h.check(!(await h.dm(`return /Ping|⌥/.test(document.querySelector(".dm-main .map-hint")?.textContent ?? "")`)), "no ping hint left");
  h.check((await dots()).length === 0, "nothing is shown on the player window before pointing");

  // ---- switch the preview to pointer mode ---------------------------------------------
  h.check(await h.dm(`return document.querySelector(".player-preview .mode-btn")?.textContent === "✋"`), "the preview starts in navigation mode (✋)");
  await h.click(".player-preview .mode-btn");
  h.check(await h.dm(`return document.querySelector(".player-preview .mode-btn")?.textContent === "🔦"`), "clicking the icon switches to the pointer (🔦)");

  // ---- hold, move, release ----------------------------------------------------------------
  const box = await h.locate(".player-preview .preview-body canvas"); // center + size
  const pw = await h.player(`return window.innerWidth`);
  const f = box.width / pw;
  const x0 = await stageX();
  const left = box.x - box.width / 2;
  const top = box.y - box.height / 2;
  const at = { x: box.x - 30, y: box.y - 10 };
  await h.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
  await h.send("Input.dispatchMouseEvent", { type: "mousePressed", x: at.x, y: at.y, button: "left", clickCount: 1 });
  await sleep(250);
  let d = await dots();
  const want = { x: (at.x - left) / f, y: (at.y - top) / f };
  h.check(d.length > 0, "holding the mouse shows a bright dot on the player window");
  h.check(d.length > 0 && Math.abs(d[0].x - want.x) < 4 && Math.abs(d[0].y - want.y) < 4, `…exactly where the DM points (${d[0] ? `${d[0].x.toFixed(0)},${d[0].y.toFixed(0)}` : "-"} ≈ ${want.x.toFixed(0)},${want.y.toFixed(0)})`);
  for (let i = 1; i <= 8; i++) {
    await h.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x + i * 8, y: at.y + i * 3, button: "left", buttons: 1 });
    await sleep(25);
  }
  await sleep(30);
  h.check((await trail()) > 0, "moving while holding leaves a trail");
  await h.shot("pointer-player", PLAYER_CLIP);
  await h.shot("pointer-preview", { x: 0, y: 420, width: 420, height: 440 });
  h.check(Math.abs((await stageX()) - x0) < 1, "pointing doesn't pan the player window");
  await h.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: at.x + 64, y: at.y + 24, button: "left", clickCount: 1 });
  await sleep(700);
  h.check((await dots()).length === 0 && (await trail()) === 0, "releasing the mouse hides the pointer and its trail fades");

  // ---- rotated player view: the dot still lands where the DM points ------------------------
  await h.click(".player-preview .preview-controls button", "Rotate");
  await sleep(1200);
  await h.send("Input.dispatchMouseEvent", { type: "mousePressed", x: at.x, y: at.y, button: "left", clickCount: 1 });
  await sleep(250);
  d = await dots();
  h.check(d.length > 0 && Math.abs(d[0].x - want.x) < 5 && Math.abs(d[0].y - want.y) < 5, `with a rotated view too (${d[0] ? `${d[0].x.toFixed(0)},${d[0].y.toFixed(0)}` : "-"} ≈ ${want.x.toFixed(0)},${want.y.toFixed(0)})`);
  await h.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: at.x, y: at.y, button: "left", clickCount: 1 });
  await h.click(".player-preview .preview-controls button", "Unrotate");

  // ---- over a handout ---------------------------------------------------------------------
  await h.key("2", META);
  await h.click(".tree-row.note", "Background");
  await h.waitFor(`return !!document.querySelector(".notes-main .cm-image-handout")`);
  await h.dm(`document.querySelector(".notes-main .cm-image-handout").dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); return true`);
  h.check(await h.waitFor(`return !!document.querySelector(".player-root .player-handout img")`, 3000, "player"), "a handout is shown to the players");
  await h.key("1", META);
  await sleep(900);
  await h.send("Input.dispatchMouseEvent", { type: "mousePressed", x: at.x, y: at.y, button: "left", clickCount: 1 });
  for (let i = 1; i <= 6; i++) {
    await h.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x + i * 8, y: at.y + i * 3, button: "left", buttons: 1 });
    await sleep(25);
  }
  await sleep(30);
  d = await dots();
  const want2 = { x: (at.x + 48 - left) / f, y: (at.y + 18 - top) / f };
  h.check(d.length > 0 && Math.abs(d[0].x - want2.x) < 5 && Math.abs(d[0].y - want2.y) < 5, `the pointer shows over the handout, where the DM points (${d[0] ? `${d[0].x.toFixed(0)},${d[0].y.toFixed(0)}` : "-"} ≈ ${want2.x.toFixed(0)},${want2.y.toFixed(0)})`);
  h.check(
    // The overlay ignores the mouse; let it take hits for a moment to see what's on top there.
    await h.player(`const o = document.querySelector(".pointer-overlay"); o.style.pointerEvents = "auto"; const top = document.elementFromPoint(${d[0]?.x ?? 0}, ${d[0]?.y ?? 0}); o.style.pointerEvents = ""; return !!top?.closest(".pointer-overlay")`),
    "…drawn above the handout image",
  );
  await h.shot("pointer-handout", PLAYER_CLIP);
  await h.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: at.x + 48, y: at.y + 18, button: "left", clickCount: 1 });
  await h.click(".toolbar button", "Hide handout");
  await h.click(".player-preview .mode-btn");

  // ---- conceal all rooms --------------------------------------------------------------------
  // Rooms the players know on the Ground Floor (other fixtures may add more levels).
  const known = () => h.top(`return JSON.parse(window.__playerData.at(-1)).levels.find((l) => l.id === "level-1")?.rooms.length ?? 0`);
  h.check((await known()) > 0, `the players know some rooms (${await known()})`);
  await h.click(".dm-main .side-panel .rooms-heading button", "Conceal all rooms");
  await h.waitFor(`return [...document.querySelectorAll("button")].some((b) => b.textContent === "Conceal all rooms" && !b.closest(".side-panel"))`);
  await h.shot("pointer-conceal-confirm", DM_CLIP);
  await h.dm(`[...document.querySelectorAll("button")].find((b) => b.textContent === "Conceal all rooms" && !b.closest(".side-panel")).click(); return true`);
  await sleep(300);
  h.check((await known()) === 0, "Conceal all rooms hides every room from the players");
  h.check(!(await h.dm(`return !!document.querySelector(".dm-main .rooms-heading button")`)), "…and the button goes away (nothing left to conceal)");
  await h.dm(`document.activeElement?.blur(); return true`);
  await h.key("z", META);
  await sleep(300);
  h.check((await known()) > 0, "⌘Z brings them back");
  },
  {
    patch: (fx) => {
      if (!fx.notes["Background.md"].includes("![[images.jpeg]]")) fx.notes["Background.md"] += "\n\n![[images.jpeg]]\n";
    },
  },
);
