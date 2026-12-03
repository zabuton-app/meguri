import "./bridge";
import { createRoot } from "react-dom/client";
import "@/styles.css";
import { App } from "./App";
import { applyRemoteThemes, loadCachedTheme } from "./theme";
import { applyStoredScale } from "./scale";

// Before the first render, so every screen (pairing included) starts in the
// host's colors instead of flashing the default.
const cached = loadCachedTheme();
if (cached) applyRemoteThemes(cached);
applyStoredScale();

createRoot(document.getElementById("root")!).render(<App />);
