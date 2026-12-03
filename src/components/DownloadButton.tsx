// The detail view's Download, for a paired PC's file (see useFileDownload).
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useFileDownload, type DownloadTarget } from "@/hooks/useFileDownload";
import { useI18n } from "@/i18n/I18nProvider";

export function DownloadButton({ workspaceId, fileId, name }: DownloadTarget) {
  const { t } = useI18n();
  const { download, pending } = useFileDownload();
  return (
    <Button
      variant="outline"
      size="sm"
      className="border-muted/35 bg-surface"
      disabled={pending}
      onClick={() => download({ workspaceId, fileId, name })}
    >
      <Download />
      {t("remote.download")}
    </Button>
  );
}
