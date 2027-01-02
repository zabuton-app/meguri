// Home's settings and layout. Workspaces owns the settings: whether Home is
// shown decides what the rail lists and what can be active.
import { loadConfig, updateConfig } from "../core/appConfig.js";
import { handle } from "../core/ipcHandler.js";
import type { IpcContext } from "./context.js";

export function registerHomeHandlers(ctx: IpcContext): void {
  const { ws, emit } = ctx;
  handle("home_settings_get", () => ws.home());
  handle("home_settings_set", (patch) => {
    ws.setHome(patch);
    // The rail lists Home or not, and hiding it may have moved to "All".
    emit("workspace:changed", { activeId: ws.activeId });
    return ws.home();
  });
  handle("home_layout_get", () => loadConfig().homeLayout);
  handle("home_layout_set", (homeLayout) => {
    updateConfig((c) => ({ ...c, homeLayout }));
    // updateConfig logs a failed write instead of throwing.
    if (JSON.stringify(loadConfig().homeLayout) !== JSON.stringify(homeLayout))
      throw new Error("Home's layout could not be saved");
  });
}
