/**
 * ⌘+ / ⌘− / ⌘0 make the whole DM window (text and UI) bigger or smaller, like browser zoom.
 * It uses the webview's own zoom, so the map's mouse coordinates stay right, and the level
 * is remembered across restarts (localStorage of the DM window).
 */
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useUi } from "../store/ui";

export const ZOOM_STEPS = [0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
const KEY = "dm-ui-zoom";

/** The zoom after one step in `dir` (+1 bigger, −1 smaller, 0 back to 100%). */
export function nextZoom(current: number, dir: 1 | -1 | 0): number {
  if (dir === 0) return 1;
  if (dir > 0) return ZOOM_STEPS.find((z) => z > current + 0.001) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1];
  return [...ZOOM_STEPS].reverse().find((z) => z < current - 0.001) ?? ZOOM_STEPS[0];
}

/** Which zoom step a key press asks for, or null if it isn't a zoom shortcut. */
export function zoomKey(e: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey">): 1 | -1 | 0 | null {
  if (!(e.metaKey || e.ctrlKey) || e.altKey) return null;
  if (e.key === "=" || e.key === "+") return 1;
  if (e.key === "-" || e.key === "_") return -1;
  if (e.key === "0") return 0;
  return null;
}

function stored(): number {
  try {
    const z = Number(localStorage.getItem(KEY));
    return z >= ZOOM_STEPS[0] && z <= ZOOM_STEPS[ZOOM_STEPS.length - 1] ? z : 1;
  } catch {
    return 1;
  }
}

function apply(z: number) {
  getCurrentWebview()
    .setZoom(z)
    .catch((e) => console.warn("could not zoom", e));
}

/** Restores the saved zoom and listens for the shortcuts (everywhere, also while typing). */
export function installUiZoom() {
  let zoom = stored();
  if (zoom !== 1) apply(zoom);
  window.addEventListener(
    "keydown",
    (e) => {
      const dir = zoomKey(e);
      if (dir === null) return;
      e.preventDefault();
      e.stopPropagation();
      zoom = nextZoom(zoom, dir);
      apply(zoom);
      try {
        localStorage.setItem(KEY, String(zoom));
      } catch {
        // the zoom just isn't remembered
      }
      useUi.getState().showToast(`Zoom ${Math.round(zoom * 100)}%`);
    },
    true,
  );
}
