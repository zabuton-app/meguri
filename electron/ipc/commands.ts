import { shell } from "electron";
import { BUILTIN_COMMANDS } from "../core/commands/builtins.js";
import {
  ensureCommandsFile,
  copyBuiltinCommand,
} from "../core/commands/userCommands.js";
import { handle } from "../core/ipcHandler.js";
import type { IpcContext } from "./context.js";
import { openDetached } from "./shell.js";

function fileTargets(
  targets: { workspaceId: string; fileIds: number[] }[],
): { workspaceId: string; fileId: number }[] {
  return targets.flatMap(({ workspaceId, fileIds }) =>
    fileIds.map((fileId) => ({ workspaceId, fileId })),
  );
}

// The commands.json watcher runs for the app's life and needs no teardown
// (it dies with the process; emit is a no-op once the window is gone), as the
// custom.css one in ./customCss.ts.
export function registerCommandHandlers(ctx: IpcContext): void {
  const { commandRegistry: registry } = ctx;
  registry.watch(() => ctx.emit("commands:changed", registry.state()));

  handle("command_run", ({ commandId, targets, revision }) => {
    registry.assertRevision(revision);
    return { jobIds: ctx.commands.enqueue(commandId, fileTargets(targets)) };
  });

  handle("command_preview", async ({ commandId, targets }) => ({
    // Before the preview is worked out, so a reload meanwhile is caught.
    revision: registry.revision,
    ...(await ctx.commands.preview(commandId, fileTargets(targets))),
  }));

  handle("command_cancel", ({ jobId }) => {
    ctx.commands.cancel(jobId);
  });

  handle("command_jobs", () => ctx.commands.list());

  handle("commands_list", () => registry.state());

  // The path is the one the job itself wrote, never one the renderer sends.
  // Not checked with ensureFileInsideRoot: an absolute outputDir may be
  // outside every root, and the renderer cannot name another path here.
  handle("command_job_reveal", ({ jobId }) => {
    const output = ctx.commands.outputPath(jobId);
    if (!output) throw new Error("no output file");
    shell.showItemInFolder(output);
  });

  handle("commands_file_open", () => {
    ensureCommandsFile(registry.file);
    openDetached(registry.file);
  });

  handle("commands_file_reveal", () => {
    ensureCommandsFile(registry.file);
    shell.showItemInFolder(registry.file);
  });

  handle("command_copy_builtin", ({ commandId, name }) => {
    const builtIn = BUILTIN_COMMANDS.find((c) => c.id === commandId);
    if (!builtIn) throw new Error("not a built-in command");
    const id = copyBuiltinCommand(registry.file, builtIn, name);
    // Now rather than when the watcher notices, so the caller sees the copy.
    registry.reload();
    ctx.emit("commands:changed", registry.state());
    return { id };
  });
}
