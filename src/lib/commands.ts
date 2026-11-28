// What the renderer decides about commands (#713): which apply to a selection,
// and what they are called.
import type { TFunc } from "@/i18n/I18nProvider";
import type { TranslationKey } from "@/i18n/locales/ja";
import type { FileRow } from "@/ipc/types";
import {
  KEPT_FINISHED_JOBS,
  type CommandInfo,
  type CommandJob,
} from "@shared/commands";

/** The translated names of the built-in commands, by id
 *  (electron/core/commands/builtins.ts). */
const BUILTIN_NAMES: Record<string, TranslationKey> = {
  "builtin.pcm-mov": "runCommand.builtin.pcmMov",
  "builtin.dnxhr-hq": "runCommand.builtin.dnxhrHq",
  "builtin.prores-422": "runCommand.builtin.prores422",
};

/** A command's name in the app's language; a user's own keeps its name. */
export function commandName(
  t: TFunc,
  command: Pick<CommandInfo, "id" | "name">,
): string {
  const key = BUILTIN_NAMES[command.id];
  return key ? t(key) : command.name;
}

/** The commands every one of `rows` is a kind of file for. A command that
 *  fits only part of the selection is left out rather than run on part of it,
 *  which the main process would refuse anyway. */
export function applicableCommands(
  commands: CommandInfo[],
  rows: FileRow[],
): CommandInfo[] {
  if (rows.length === 0) return [];
  return commands.filter((command) =>
    rows.every((row) => (command.kinds as string[]).includes(row.kind)),
  );
}

export function isJobOver(job: CommandJob): boolean {
  return (
    job.state === "done" || job.state === "failed" || job.state === "cancelled"
  );
}

/** `jobs` with `job` in place of the one with its id, or added at the end,
 *  forgetting the oldest finished ones past the number main keeps. */
export function mergeJob(jobs: CommandJob[], job: CommandJob): CommandJob[] {
  const index = jobs.findIndex((j) => j.id === job.id);
  const next = index < 0 ? [...jobs, job] : jobs.slice();
  if (index >= 0) next[index] = job;
  let over = next.filter(isJobOver).length - KEPT_FINISHED_JOBS;
  if (over <= 0) return next;
  return next.filter((j) => !(isJobOver(j) && over-- > 0));
}
