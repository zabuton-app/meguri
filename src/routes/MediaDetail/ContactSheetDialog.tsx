// Export a video's contact sheet (#699): pick the grid and whether to draw the
// times, then the frames load (with progress), the sheet is drawn and main
// asks where to save it.
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "@/ipc/client";
import { useI18n } from "@/i18n/I18nProvider";
import { formatDuration } from "@/lib/format";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import {
  CONTACT_SHEET_GRIDS,
  DEFAULT_CONTACT_SHEET_GRID,
  type ContactSheetGrid,
  contactSheetTimes,
  drawContactSheet,
  loadContactSheetFrames,
} from "./contactSheet";

export function ContactSheetDialog({
  open,
  onOpenChange,
  fileId,
  wsId,
  mediaBase,
  basename,
  duration,
  width,
  height,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fileId: number;
  wsId: string;
  mediaBase: string;
  basename: string;
  duration: number;
  width: number | null;
  height: number | null;
}) {
  const { t } = useI18n();
  const [grid, setGrid] = useState<ContactSheetGrid>(
    DEFAULT_CONTACT_SHEET_GRID,
  );
  const [showTimes, setShowTimes] = useState(true);
  // Frames loaded so far while exporting; null when idle.
  const [progress, setProgress] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const total = grid * grid;

  // Closing the dialog (or leaving the file) stops the frames still loading.
  useEffect(() => {
    if (open) return;
    abortRef.current?.abort();
    abortRef.current = null;
  }, [open]);
  useEffect(() => () => abortRef.current?.abort(), []);

  const exportSheet = async () => {
    const ac = new AbortController();
    abortRef.current = ac;
    setProgress(0);
    try {
      const times = contactSheetTimes(duration, total);
      const base = `${mediaBase}/ws/${encodeURIComponent(wsId)}/frame/${fileId}`;
      const frames = await loadContactSheetFrames(
        times.map((sec) => `${base}?t=${sec}&q=high`),
        ac.signal,
        setProgress,
      );
      let data: Uint8Array<ArrayBuffer>;
      try {
        const info = [
          formatDuration(duration, { hours: true }),
          width && height ? `${width}×${height}` : "",
        ]
          .filter(Boolean)
          .join("  ·  ");
        data = await drawContactSheet(frames, grid, {
          title: basename,
          info,
          times: showTimes ? times : null,
          font: getComputedStyle(document.documentElement).fontFamily,
        });
      } finally {
        for (const f of frames) f?.close();
      }
      if (ac.signal.aborted) return;
      const res = await api.contactSheetSave(fileId, wsId, data);
      // A canceled save dialog leaves the options open to try again.
      if (res.saved) {
        toast.success(t("media.contactSheet.exported"));
        onOpenChange(false);
      }
    } catch (e) {
      if (ac.signal.aborted) return;
      console.error("contact sheet export failed:", e);
      toast.error(t("media.contactSheet.exportFailed"));
    } finally {
      if (abortRef.current === ac) abortRef.current = null;
      setProgress(null);
    }
  };

  const busy = progress !== null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader className="p-5 pb-3">
          <DialogTitle>{t("media.contactSheet.title")}</DialogTitle>
          <DialogDescription>
            {t("media.contactSheet.description")}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4 px-5 pb-5">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm">{t("media.contactSheet.grid")}</span>
            <div className="flex gap-1">
              {CONTACT_SHEET_GRIDS.map((n) => (
                <Button
                  key={n}
                  type="button"
                  size="sm"
                  variant={grid === n ? "default" : "outline"}
                  aria-pressed={grid === n}
                  disabled={busy}
                  onClick={() => setGrid(n)}
                >
                  {`${n}×${n}`}
                </Button>
              ))}
            </div>
          </div>
          <label className="flex items-center justify-between gap-3 text-sm">
            {t("media.contactSheet.showTimes")}
            <Switch
              checked={showTimes}
              disabled={busy}
              onCheckedChange={setShowTimes}
            />
          </label>
          {busy && (
            <p className="text-xs tabular-nums text-muted" role="status">
              {t("media.contactSheet.progress", { done: progress, total })}
            </p>
          )}
        </div>
        <DialogFooter className="border-t border-border p-4">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            disabled={busy || !mediaBase || !wsId}
            onClick={() => void exportSheet()}
          >
            {t("media.contactSheet.exportAction")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
