import "./bridge";
import { createRoot } from "react-dom/client";
import "@/styles.css";
import { App } from "./App";
import { applyCachedTheme } from "./theme";
import { applyStoredScale } from "./scale";

// Before the first render, so every screen (pairing included) starts in the
// host's colors instead of flashing the default.
applyCachedTheme();
applyStoredScale();

createRoot(document.getElementById("root")!).render(<App />);
