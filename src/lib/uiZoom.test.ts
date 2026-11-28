import { describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/webview", () => ({ getCurrentWebview: () => ({ setZoom: async () => {} }) }));
import { nextZoom, zoomKey } from "./uiZoom";

describe("UI zoom", () => {
  it("steps through the zoom levels and stops at the ends", () => {
    expect(nextZoom(1, 1)).toBe(1.1);
    expect(nextZoom(1, -1)).toBe(0.9);
    expect(nextZoom(2, 1)).toBe(2);
    expect(nextZoom(0.67, -1)).toBe(0.67);
    expect(nextZoom(1.5, 0)).toBe(1);
  });

  it("reads ⌘+ / ⌘− / ⌘0 (and Ctrl on Windows), nothing else", () => {
    const k = (key: string, mod: Partial<KeyboardEvent> = { metaKey: true }) => zoomKey({ key, metaKey: false, ctrlKey: false, altKey: false, ...mod });
    expect(k("=")).toBe(1);
    expect(k("+")).toBe(1);
    expect(k("-")).toBe(-1);
    expect(k("0")).toBe(0);
    expect(k("-", { ctrlKey: true })).toBe(-1);
    expect(k("-", {})).toBeNull();
    expect(k("1")).toBeNull();
  });
});
