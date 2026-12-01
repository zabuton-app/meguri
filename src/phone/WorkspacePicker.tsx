import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/ipc/client";
import { useI18n } from "@/i18n/I18nProvider";

export function LoadFailed({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col items-start gap-3 p-4">
      <p role="alert">{t("phone.loadFailed")}</p>
      <button
        type="button"
        onClick={onRetry}
        className="rounded border px-3 py-2"
      >
        {t("phone.retry")}
      </button>
    </div>
  );
}

export function Loading() {
  const { t } = useI18n();
  return <p className="p-4 text-muted">{t("phone.loading")}</p>;
}

export function WorkspacePicker({
  onSelect,
}: {
  onSelect: (id: string) => void;
}) {
  const { t } = useI18n();
  const q = useQuery({
    queryKey: ["workspaces_list"],
    queryFn: api.workspacesList,
    select: (d) => d.workspaces,
  });
  const only = q.data?.length === 1 ? q.data[0].id : null;

  // One shared workspace is not a choice, so skip the picker.
  useEffect(() => {
    if (only) onSelect(only);
  }, [only, onSelect]);

  if (q.isError && !q.data)
    return <LoadFailed onRetry={() => void q.refetch()} />;
  if (!q.data || only) return <Loading />;
  if (q.data.length === 0)
    return <p className="p-4">{t("phone.nothingShared")}</p>;
  return (
    <div className="flex flex-col gap-2 p-4">
      <h1 className="text-lg font-semibold">{t("phone.chooseWorkspace")}</h1>
      {q.data.map((w) => (
        <button
          key={w.id}
          type="button"
          onClick={() => onSelect(w.id)}
          className="rounded border px-3 py-3 text-left"
        >
          {w.emoji ? `${w.emoji} ` : ""}
          {w.label}
        </button>
      ))}
    </div>
  );
}
