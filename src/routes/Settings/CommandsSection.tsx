// Settings: commands (#745). The user's own commands live in commands.json,
// written in their own editor; this shows what was read from it and what was
// skipped, opens the file, and copies a built-in command into it to start
// from. Nothing here writes a command the user typed: the copy is made by
// main from the built-in's own definition.
import { useCallback } from "react";
import { Copy, FileCode, FolderOpen } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/ipc/client";
import { useCommandsState } from "@/hooks/useCommands";
import { useI18n, type TFunc } from "@/i18n/I18nProvider";
import { commandName } from "@/lib/commands";
import type { CommandFileProblem, CommandInfo } from "@shared/commands";

export function CommandsSection() {
  const { t } = useI18n();
  const state = useCommandsState();
  const builtIns = state?.commands.filter((c) => c.builtIn) ?? [];
  const own = state?.commands.filter((c) => !c.builtIn) ?? [];

  const fail = useCallback(
    (e: unknown) => toast.error(e instanceof Error ? e.message : String(e)),
    [],
  );
  const copy = useCallback(
    (command: CommandInfo) => {
      api
        .commandCopyBuiltin(
          command.id,
          t("settings.commands.copyName", { name: commandName(t, command) }),
        )
        .then(() => toast.success(t("settings.commands.copied")), fail);
    },
    [t, fail],
  );

  return (
    <>
      <section className="flex flex-col gap-3 border-b border-border py-3">
        <div className="flex flex-col">
          <span className="text-sm font-semibold text-bright-fg">
            {t("settings.commands.file")}
          </span>
          <span className="text-xs text-muted">
            {t("settings.commands.fileDesc")}
          </span>
        </div>
        <div className="flex items-center justify-between gap-3">
          {/* Selectable: the path is what the user looks for in a file manager. */}
          <span className="min-w-0 select-text break-all font-mono text-xs text-muted">
            {state?.file}
          </span>
          <div className="flex shrink-0 gap-2">
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => void api.commandsFileReveal().catch(fail)}
            >
              <FolderOpen className="size-4" />
              {t("settings.commands.reveal")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => void api.commandsFileOpen().catch(fail)}
            >
              <FileCode className="size-4" />
              {t("settings.commands.open")}
            </Button>
          </div>
        </div>
        {state && state.problems.length > 0 && (
          <ul
            className="space-y-1 rounded-control border border-error/40 bg-error/5 p-2 text-xs"
            data-testid="commands-problems"
          >
            {state.problems.map((problem, i) => (
              <li key={i} className="select-text break-words text-error">
                {problemText(t, problem)}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-2 border-b border-border py-3">
        <span className="text-sm font-semibold text-bright-fg">
          {t("settings.commands.own")}
        </span>
        {own.length === 0 ? (
          <span className="text-xs text-muted">
            {t("settings.commands.noOwn")}
          </span>
        ) : (
          <ul className="space-y-1 text-sm text-fg" data-testid="commands-own">
            {own.map((command) => (
              <li key={command.id} className="flex items-baseline gap-2">
                <span className="truncate">{command.name}</span>
                <span className="truncate font-mono text-xs text-muted">
                  {command.id}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-2 border-b border-border py-3">
        <div className="flex flex-col">
          <span className="text-sm font-semibold text-bright-fg">
            {t("settings.commands.builtIn")}
          </span>
          <span className="text-xs text-muted">
            {t("settings.commands.builtInDesc")}
          </span>
        </div>
        <ul className="space-y-1">
          {builtIns.map((command) => (
            <li
              key={command.id}
              className="flex items-center justify-between gap-3 text-sm text-fg"
            >
              <span className="truncate">{commandName(t, command)}</span>
              <Button
                variant="outline"
                size="sm"
                className="shrink-0 gap-1.5"
                onClick={() => copy(command)}
              >
                <Copy className="size-4" />
                {t("settings.commands.copy")}
              </Button>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

function problemText(t: TFunc, problem: CommandFileProblem): string {
  if (problem.index === null)
    return t("settings.commands.fileProblem", { msg: problem.message });
  return t("settings.commands.problem", {
    n: problem.index + 1,
    id: problem.id ?? "—",
    msg: problem.message,
  });
}
