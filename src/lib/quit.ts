/**
 * Quitting the app (closing the DM window, ⌘Q): everything is saved in the background, so
 * this only has to wait for writes still pending. If that takes a moment, a "Saving your
 * changes…" overlay shows; if saving failed, the DM chooses whether to quit anyway.
 */
import { createElement } from "react";
import { backend } from "./backend";
import { flush, hasPendingSave } from "../store/autosave";
import { flushNotes, hasPendingNotes } from "../notes/store";
import { useUi } from "../store/ui";
import { confirmAsync } from "../components/ui";

/** How long the save may take before the overlay appears (avoids a flash on quick saves). */
const OVERLAY_DELAY_MS = 150;

let quitting = false;

export async function saveAndQuit(): Promise<void> {
  if (quitting) return;
  quitting = true;
  try {
    const slow = hasPendingSave() || hasPendingNotes() ? setTimeout(() => useUi.getState().set({ quitting: true }), OVERLAY_DELAY_MS) : null;
    try {
      await flush();
      await flushNotes();
    } finally {
      if (slow) clearTimeout(slow);
      useUi.getState().set({ quitting: false });
    }
    const { saveStatus, saveError } = useUi.getState();
    if (saveStatus === "error") {
      const ok = await confirmAsync(
        createElement("span", null, "Your latest changes could not be saved (", saveError ?? "unknown error", "). Quit anyway and lose them?"),
        { confirmLabel: "Quit without saving", danger: true },
      );
      if (!ok) return;
    }
    await backend.quitApp();
  } finally {
    quitting = false;
  }
}
