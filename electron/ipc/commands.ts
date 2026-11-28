import { handle } from "../core/ipcHandler.js";
import type { IpcContext } from "./context.js";

export function registerCommandHandlers(ctx: IpcContext): void {
  handle("command_run", ({ commandId, targets }) => ({
    jobIds: ctx.commands.enqueue(
      commandId,
      targets.flatMap(({ workspaceId, fileIds }) =>
        fileIds.map((fileId) => ({ workspaceId, fileId })),
      ),
    ),
  }));

  handle("command_cancel", ({ jobId }) => {
    ctx.commands.cancel(jobId);
  });

  handle("command_jobs", () => ctx.commands.list());
}
