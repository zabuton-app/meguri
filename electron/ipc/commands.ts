import { shell } from "electron";
import { BUILTIN_COMMANDS } from "../core/commands/builtins.js";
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

  handle("commands_list", () =>
    BUILTIN_COMMANDS.map(({ id, name, kinds }) => ({
      id,
      name,
      kinds,
      builtIn: true,
    })),
  );

  // The path is the one the job itself wrote, never one the renderer sends.
  handle("command_job_reveal", ({ jobId }) => {
    const output = ctx.commands.outputPath(jobId);
    if (!output) throw new Error("no output file");
    shell.showItemInFolder(output);
  });
}
