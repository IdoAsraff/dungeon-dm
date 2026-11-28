import React from "react";
import ReactDOM from "react-dom/client";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import "./styles.css";
import { DmApp } from "./dm/DmApp";
import { PlayerApp } from "./player/PlayerApp";
import { installUiZoom } from "./lib/uiZoom";

// Both windows load the same bundle; the window label decides which UI to show.
const label = getCurrentWebviewWindow().label;
document.documentElement.dataset.window = label;
// The player window keeps plain +/− for zooming its map; ⌘+/⌘− size the DM window's UI.
if (label !== "player") installUiZoom();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>{label === "player" ? <PlayerApp /> : <DmApp />}</React.StrictMode>,
);
