// Home's settings. Workspaces owns them: whether Home is shown decides what
// the rail lists and what can be active.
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
}
