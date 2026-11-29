// The command jobs (#713) in the status bar: how many are left (and how far
// the running one has got, #746), and a popover listing them, where a job can be stopped, its new file shown in the folder,
// or its program's output read when it failed. Absent until a command has run.
//
// It also owns the command:jobs and commands:changed events
// (useCommandJobsEvents, useCommandsEvents), so the status bar, mounted for
// the app's whole life, is where they are followed. While jobs are left, one
// toast follows them: how many, the running file and how far it has got.
// It cannot be closed meanwhile, so it is not mistaken for done; when the
// queue runs dry the same toast turns into how it went, rather than one per
// file of a long selection, and goes as any other.
import { useCallback, useRef } from "react";
import { CircleAlert, CircleCheck, Loader2, Terminal } from "lucide-react";
import { toast } from "sonner";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { api } from "@/ipc/client";
import { useI18n, type TFunc } from "@/i18n/I18nProvider";
import type { TranslationKey } from "@/i18n/locales/ja";
import {
  useCommandJobs,
  useCommandJobsEvents,
  useCommandsEvents,
} from "@/hooks/useCommands";
import { commandName, isJobOver } from "@/lib/commands";
import type { CommandJob, CommandJobState } from "@shared/commands";

/** Queued jobs listed by name; the rest are counted. Keeps the list capped
 *  however many files were selected. */
const QUEUED_SHOWN = 20;

/** The one toast that follows the queue. */
const TOAST_ID = "command-jobs";

const STATE_KEY: Record<CommandJobState, TranslationKey> = {
  queued: "commandJobs.state.queued",
  running: "commandJobs.state.running",
  done: "commandJobs.state.done",
  failed: "commandJobs.state.failed",
  cancelled: "commandJobs.state.cancelled",
};

export function CommandJobsStatus() {
  const { t } = useI18n();
  const jobs = useCommandJobs();
  // What ended since the queue was last empty, for the toast when it is again.
  const ended = useRef({ done: 0, failed: 0 });
  const onJobs = useCallback(
    (changed: CommandJob[], all: CommandJob[]) => {
      for (const job of changed) {
        if (job.state === "done") ended.current.done += 1;
        if (job.state === "failed") ended.current.failed += 1;
      }
      if (all.some((j) => !isJobOver(j))) {
        showProgressToast(t, all);
        return;
      }
      const { done, failed } = ended.current;
      ended.current = { done: 0, failed: 0 };
      // Back to a toast that can be closed and goes by itself.
      const settle = { id: TOAST_ID, description: null, ...CLOSABLE };
      if (failed > 0)
        toast.error(t("commandJobs.someFailed", { count: failed }), settle);
      else if (done > 0)
        toast.success(t("commandJobs.allDone", { count: done }), settle);
      // All cancelled: nothing to say, and nothing left to follow.
      else toast.dismiss(TOAST_ID);
    },
    [t],
  );
  useCommandJobsEvents(onJobs);
  useCommandsEvents();

  if (jobs.length === 0) return null;
  const active = jobs.filter((j) => !isJobOver(j)).length;
  const queued = jobs.filter((j) => j.state === "queued");
  // Newest first: what just happened is what the user opened this to see.
  const shown = [
    ...jobs.filter((j) => j.state !== "queued").reverse(),
    ...queued.slice(0, QUEUED_SHOWN),
  ];
  // The running job's share, when it is known (#746).
  const share = jobs.find((j) => j.state === "running")?.progress ?? null;
  const label =
    active > 0
      ? share === null
        ? t("commandJobs.busy", { count: active })
        : t("commandJobs.busyProgress", {
            count: active,
            percent: percentOf(share),
          })
      : t("commandJobs.idle");

  return (
    <Popover>
      <PopoverTrigger
        className="flex items-center gap-1.5 rounded-control px-1 transition hover:bg-overlay hover:text-fg"
        title={t("commandJobs.title")}
        data-testid="command-jobs-status"
      >
        {active > 0 ? (
          <Loader2
            size={12}
            className="animate-spin text-primary"
            aria-hidden
          />
        ) : (
          <Terminal size={12} className="opacity-70" aria-hidden />
        )}
        <span className="truncate">{label}</span>
      </PopoverTrigger>
      <PopoverContent side="top" className="w-96 p-0">
        <h2 className="border-b border-border px-3 py-2 text-xs font-bold text-fg">
          {t("commandJobs.title")}
        </h2>
        <ul className="max-h-96 overflow-y-auto py-1">
          {shown.map((job) => (
            <JobRow key={job.id} job={job} t={t} />
          ))}
        </ul>
        {queued.length > QUEUED_SHOWN && (
          <p className="border-t border-border px-3 py-1.5 text-2xs text-muted">
            {t("commandJobs.moreQueued", {
              count: queued.length - QUEUED_SHOWN,
            })}
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** What the progress toast had changed, given back for the one saying how
 *  the queue went. */
const CLOSABLE = {
  dismissible: true,
  closeButton: undefined,
  duration: undefined,
} as const;

/** Shows or updates the toast that follows the queue while jobs are left. */
function showProgressToast(t: TFunc, jobs: CommandJob[]): void {
  const active = jobs.filter((j) => !isJobOver(j)).length;
  const running = jobs.find((j) => j.state === "running") ?? null;
  const share = running?.progress ?? null;
  const title =
    share === null
      ? t("commandJobs.busy", { count: active })
      : t("commandJobs.busyProgress", {
          count: active,
          percent: percentOf(share),
        });
  // A loading toast has no close button, no swipe and no timer.
  toast.loading(title, {
    id: TOAST_ID,
    dismissible: false,
    closeButton: false,
    description: running ? (
      <span className="flex flex-col gap-1" data-testid="command-jobs-toast">
        <span className="truncate">{jobFiles(t, running)}</span>
        {share !== null && <ProgressBar share={share} label={title} />}
      </span>
    ) : null,
  });
}

function jobFiles(t: TFunc, job: CommandJob): string {
  return job.files.length === 1
    ? job.files[0].name
    : t("commandJobs.files", { count: job.files.length });
}

function ProgressBar({ share, label }: { share: number; label: string }) {
  return (
    <span
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percentOf(share)}
      aria-label={label}
      className="block h-1 overflow-hidden rounded-full bg-overlay"
    >
      <span
        className="block h-full bg-primary transition-[width]"
        style={{ width: `${percentOf(share)}%` }}
      />
    </span>
  );
}

function JobRow({ job, t }: { job: CommandJob; t: TFunc }) {
  const files = jobFiles(t, job);
  const fail = (e: unknown) =>
    toast.error(e instanceof Error ? e.message : String(e));
  return (
    <li
      className="flex flex-col gap-1 px-3 py-1.5 text-xs"
      data-state={job.state}
    >
      <div className="flex items-center gap-2">
        <StateIcon state={job.state} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-fg" title={files}>
            {files}
          </span>
          <span className="block truncate text-2xs text-muted">
            {commandName(t, { id: job.commandId, name: job.commandName })} ·{" "}
            {t(STATE_KEY[job.state])}
            {job.progress !== null &&
              ` · ${t("commandJobs.percent", { percent: percentOf(job.progress) })}`}
          </span>
          {job.progress !== null && (
            <span className="mt-1 block">
              <ProgressBar share={job.progress} label={files} />
            </span>
          )}
        </span>
        {!isJobOver(job) && (
          <button
            type="button"
            className="rounded-control border border-border px-2 py-0.5 text-2xs text-fg transition hover:bg-overlay"
            onClick={() => void api.commandCancel(job.id).catch(fail)}
          >
            {t("commandJobs.cancel")}
          </button>
        )}
        {job.state === "done" && job.outputName && (
          <button
            type="button"
            className="rounded-control border border-border px-2 py-0.5 text-2xs text-fg transition hover:bg-overlay"
            title={t("commandJobs.wrote", { name: job.outputName })}
            onClick={() => void api.commandJobReveal(job.id).catch(fail)}
          >
            {t("commandJobs.reveal")}
          </button>
        )}
      </div>
      {job.state === "failed" && (
        <div className="pl-5 text-2xs">
          {job.error && <p className="text-error">{job.error}</p>}
          {job.output && (
            <details>
              <summary className="cursor-pointer text-muted">
                {t("commandJobs.output")}
              </summary>
              <pre className="mt-1 max-h-40 select-text overflow-auto whitespace-pre-wrap rounded-control bg-overlay p-2 font-mono text-2xs text-fg">
                {job.output}
              </pre>
            </details>
          )}
        </div>
      )}
    </li>
  );
}

/** A share as a whole percentage, rounded down so 100 means finished. */
function percentOf(share: number): number {
  return Math.floor(share * 100);
}

function StateIcon({ state }: { state: CommandJobState }) {
  switch (state) {
    case "running":
      return (
        <Loader2
          className="size-3.5 shrink-0 animate-spin text-primary"
          aria-hidden
        />
      );
    case "done":
      return (
        <CircleCheck className="size-3.5 shrink-0 text-primary" aria-hidden />
      );
    case "failed":
      return (
        <CircleAlert className="size-3.5 shrink-0 text-error" aria-hidden />
      );
    default:
      return <span className="size-3.5 shrink-0" aria-hidden />;
  }
}
