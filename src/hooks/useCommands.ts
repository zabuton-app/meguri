// Commands (#713) in the renderer: the list to offer, running one on files
// after a confirmation, and the jobs it queued. Main owns the jobs; the
// renderer reads them once
// (command_jobs) and then follows the command:jobs events, which
// useCommandJobsEvents (mounted once, by the status bar) writes into the cache.
import { createElement, useCallback, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CommandPreviewDetails } from "@/components/CommandPreviewDetails";
import { useConfirm } from "@/components/ConfirmDialog";
import { api, events } from "@/ipc/client";
import { useI18n } from "@/i18n/I18nProvider";
import type { FileRow } from "@/ipc/types";
import { commandName, mergeJobs } from "@/lib/commands";
import type { CommandInfo, CommandJob, CommandsState } from "@shared/commands";

const COMMANDS_KEY = ["commands_list"] as const;
const JOBS_KEY = ["command_jobs"] as const;
const NO_COMMANDS: CommandInfo[] = [];
const NO_JOBS: CommandJob[] = [];

/** The commands there are and the state of commands.json, kept current by
 *  useCommandsEvents as the user edits the file. */
export function useCommandsState(): CommandsState | undefined {
  return useQuery({
    queryKey: COMMANDS_KEY,
    queryFn: () => api.commandsList(),
    staleTime: Infinity,
  }).data;
}

/** The commands to offer, built-in ones first. */
export function useCommandList(): CommandInfo[] {
  return useCommandsState()?.commands ?? NO_COMMANDS;
}

/** The jobs main keeps, oldest first. */
export function useCommandJobs(): CommandJob[] {
  return (
    useQuery({
      queryKey: JOBS_KEY,
      queryFn: () => api.commandJobs(),
      // Kept current by the events.
      staleTime: Infinity,
    }).data ?? NO_JOBS
  );
}

/** Follows the command:jobs events into the cache; `onJobs` sees each one,
 *  the jobs that changed and all of them as they are after it. Mount once. */
export function useCommandJobsEvents(
  onJobs: (changed: CommandJob[], jobs: CommandJob[]) => void,
): void {
  const qc = useQueryClient();
  useEffect(
    () =>
      events.onCommandJobs((changed) => {
        const jobs = mergeJobs(
          qc.getQueryData<CommandJob[]>(JOBS_KEY) ?? [],
          changed,
        );
        qc.setQueryData<CommandJob[]>(JOBS_KEY, jobs);
        onJobs(changed, jobs);
      }),
    [qc, onJobs],
  );
}

/** Follows the commands:changed events into the cache. Mount once, beside
 *  useCommandJobsEvents. */
export function useCommandsEvents(): void {
  const qc = useQueryClient();
  useEffect(
    () =>
      events.onCommandsChanged((state) =>
        qc.setQueryData<CommandsState>(COMMANDS_KEY, state),
      ),
    [qc],
  );
}

/**
 * Runs a command on files once the user has confirmed where its new files
 * go, or says why it could not. The confirmation shows what
 * main works out (command_preview); a missing output folder stops it there.
 */
export function useRunCommand(): (
  command: CommandInfo,
  rows: FileRow[],
) => void {
  const { t } = useI18n();
  const confirm = useConfirm();
  return useCallback(
    (command, rows) => {
      // One entry per file, in the order picked: an `all` command hands the
      // files to its program in that order.
      const input = {
        commandId: command.id,
        targets: rows.map((row) => ({
          workspaceId: row.workspaceId,
          fileId: row.id,
        })),
      };
      void (async () => {
        try {
          const preview = await api.commandPreview(input);
          const ok = await confirm({
            title: commandName(t, command),
            message: t("runCommand.confirm.message", { count: preview.files }),
            details: createElement(CommandPreviewDetails, { preview }),
            confirmText: t("runCommand.confirm.run"),
            confirmDisabled:
              preview.outputs?.some((o) => o.state === "missing") ?? false,
          });
          if (!ok) return;
          // The status bar's toast follows the jobs from here.
          await api.commandRun({ ...input, revision: preview.revision });
        } catch (e) {
          toast.error(
            t("runCommand.failed", {
              msg: e instanceof Error ? e.message : String(e),
            }),
          );
        }
      })();
    },
    [t, confirm],
  );
}
