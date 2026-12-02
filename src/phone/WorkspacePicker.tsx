import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Star } from "lucide-react";
import { ALL_ID } from "@shared/workspaceIds";
import { api } from "@/ipc/client";
import { useI18n } from "@/i18n/I18nProvider";
import { Panel, PhoneFrame, SCREEN_SCROLL, ScreenPanel } from "./Frame";

export function LoadFailed({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col items-start gap-4">
      <p role="alert">{t("phone.loadFailed")}</p>
      <button
        type="button"
        onClick={onRetry}
        className="min-h-11 rounded-xl bg-primary px-3 text-primary-foreground"
      >
        {t("phone.retry")}
      </button>
    </div>
  );
}

export function Loading() {
  const { t } = useI18n();
  return <p className="text-muted">{t("phone.loading")}</p>;
}

export function WorkspacePicker({
  onSelect,
  pickFirst = false,
}: {
  onSelect: (id: string) => void;
  /** Take the first shared workspace instead of asking (the tablet, whose
   *  rail switches between them). */
  pickFirst?: boolean;
}) {
  const { t } = useI18n();
  const q = useQuery({
    queryKey: ["workspaces_list"],
    queryFn: api.workspacesList,
    select: (d) => d.workspaces,
  });
  // One shared workspace is not a choice, so skip the picker.
  const auto =
    q.data?.length === 1 || (pickFirst && q.data?.length) ? q.data[0].id : null;
  useEffect(() => {
    if (auto) onSelect(auto);
  }, [auto, onSelect]);

  if (q.isError && !q.data)
    return (
      <ScreenPanel>
        <LoadFailed onRetry={() => void q.refetch()} />
      </ScreenPanel>
    );
  if (!q.data || auto)
    return (
      <ScreenPanel>
        <Loading />
      </ScreenPanel>
    );
  if (q.data.length === 0)
    return (
      <PhoneFrame>
        <Panel className="p-4">
          <p>{t("phone.nothingShared")}</p>
        </Panel>
      </PhoneFrame>
    );
  return (
    <PhoneFrame>
      <Panel className={`flex flex-col gap-4 p-4 ${SCREEN_SCROLL}`}>
        <h1 className="text-lg font-semibold">{t("phone.chooseWorkspace")}</h1>
        {q.data.map((w) => (
          <button
            key={w.id}
            type="button"
            onClick={() => onSelect(w.id)}
            className="min-h-11 rounded-xl bg-surface px-3 text-left"
          >
            {w.id === ALL_ID ? (
              <span className="flex items-center gap-2">
                <Star className="size-4" aria-hidden />
                {t("workspace.all")}
              </span>
            ) : (
              <>
                {w.emoji ? `${w.emoji} ` : ""}
                {w.label}
              </>
            )}
          </button>
        ))}
      </Panel>
    </PhoneFrame>
  );
}
