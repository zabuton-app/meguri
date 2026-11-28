// What a command run will write (#745), in the confirmation before it starts:
// each output folder with the names planned in it, a folder the run will
// create, and one that is missing, which stops the run. For a command that
// writes no {output:…}, the program it starts, since what that program creates
// or changes is up to it.
import { AlertTriangle, Folder, FolderPlus } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import type { CommandPreview } from "@shared/commands";

/** Names listed per folder; the rest are counted. */
const NAMES_SHOWN = 5;

export function CommandPreviewDetails({
  preview,
}: {
  preview: CommandPreview;
}) {
  const { t } = useI18n();
  if (!preview.outputs) {
    return (
      <div className="space-y-1.5 text-xs" data-testid="command-preview">
        <p className="flex gap-1.5 text-warn">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          {t("runCommand.confirm.noOutput")}
        </p>
        <p className="text-muted">{t("runCommand.confirm.program")}</p>
        <p className="select-text break-all rounded-control bg-overlay px-2 py-1 font-mono text-fg">
          {preview.program}
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-2 text-xs" data-testid="command-preview">
      <p className="text-muted">{t("runCommand.confirm.outputs")}</p>
      <ul className="max-h-64 space-y-2 overflow-y-auto">
        {preview.outputs.map((output) => (
          <li key={output.folder} data-state={output.state}>
            <p className="flex items-start gap-1.5">
              {output.state === "create" ? (
                <FolderPlus
                  className="mt-0.5 size-3.5 shrink-0 text-primary"
                  aria-hidden
                />
              ) : output.state === "missing" ? (
                <AlertTriangle
                  className="mt-0.5 size-3.5 shrink-0 text-error"
                  aria-hidden
                />
              ) : (
                <Folder
                  className="mt-0.5 size-3.5 shrink-0 text-muted"
                  aria-hidden
                />
              )}
              <span className="min-w-0 select-text break-all font-mono text-fg">
                {output.folder}
                {output.state === "create" && (
                  <span className="ml-1 font-sans text-primary">
                    {t("runCommand.confirm.create")}
                  </span>
                )}
              </span>
            </p>
            {output.state === "missing" ? (
              <p className="pl-5 text-error">
                {t("runCommand.confirm.missing")}
              </p>
            ) : (
              <ul className="pl-5 text-fg">
                {output.names.slice(0, NAMES_SHOWN).map((name, i) => (
                  <li key={i} className="truncate" title={name}>
                    {name}
                  </li>
                ))}
                {output.names.length > NAMES_SHOWN && (
                  <li className="text-muted">
                    {t("runCommand.confirm.more", {
                      count: output.names.length - NAMES_SHOWN,
                    })}
                  </li>
                )}
              </ul>
            )}
          </li>
        ))}
      </ul>
      <p className="text-2xs text-muted">{t("runCommand.confirm.planned")}</p>
    </div>
  );
}
