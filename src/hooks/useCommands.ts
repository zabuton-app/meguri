// Commands (#713) in the renderer: the list to offer, running one on files,
// and the jobs it queued. Main owns the jobs; the renderer reads them once
// (command_jobs) and then follows the command:job events, which
// useCommandJobsEvents (mounted once, by the status bar) writes into the cache.
import { useCallback, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, events } from "@/ipc/client";
import { useI18n } from "@/i18n/I18nProvider";
import type { FileRow } from "@/ipc/types";
import { bulkTargets } from "@/lib/bulkEdit";
import { mergeJob } from "@/lib/commands";
import type { CommandInfo, CommandJob } from "@shared/commands";

const COMMANDS_KEY = ["commands_list"] as const;
const JOBS_KEY = ["command_jobs"] as const;
const NO_COMMANDS: CommandInfo[] = [];
const NO_JOBS: CommandJob[] = [];

/** The commands there are; they do not change while the app runs. */
export function useCommandList(): CommandInfo[] {
  return (
    useQuery({
      queryKey: COMMANDS_KEY,
      queryFn: () => api.commandsList(),
      staleTime: Infinity,
    }).data ?? NO_COMMANDS
  );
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

/** Follows the command:job events into the cache; `onJob` sees each one,
 *  with the jobs as they are after it. Mount once. */
export function useCommandJobsEvents(
  onJob: (job: CommandJob, jobs: CommandJob[]) => void,
): void {
  const qc = useQueryClient();
  useEffect(
    () =>
      events.onCommandJob((job) => {
        const jobs = mergeJob(
          qc.getQueryData<CommandJob[]>(JOBS_KEY) ?? [],
          job,
        );
        qc.setQueryData<CommandJob[]>(JOBS_KEY, jobs);
        onJob(job, jobs);
      }),
    [qc, onJob],
  );
}

/** Runs a command on files, saying how many jobs it queued or why not. */
export function useRunCommand(): (
  command: CommandInfo,
  rows: FileRow[],
) => void {
  const { t } = useI18n();
  return useCallback(
    (command, rows) => {
      api
        .commandRun({ commandId: command.id, targets: bulkTargets(rows) })
        .then(
          ({ jobIds }) =>
            toast.success(t("runCommand.queued", { count: jobIds.length })),
          (e: unknown) =>
            toast.error(
              t("runCommand.failed", {
                msg: e instanceof Error ? e.message : String(e),
              }),
            ),
        );
    },
    [t],
  );
}
