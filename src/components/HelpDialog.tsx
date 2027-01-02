// The help list, opened with the rail's "?": the tours that can be played, each
// with its page of the user guide.
import { useId, useRef } from "react";
import { Play } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useI18n } from "@/i18n/I18nProvider";
import { api } from "@/ipc/client";
import { isHelpKey } from "@/settings/keybindings";
import { helpTours } from "@/tour/availability";
import { useOpenGuide } from "@/tour/guide";
import type { Tour } from "@/tour/tours";
import { useStartTour } from "@/tour/useStartTour";
import { HOME_ID } from "@shared/workspaceIds";

export function HelpDialog({
  open,
  onOpenChange,
  onShortcuts,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** "?" was pressed: it opens the shortcuts from here as anywhere else. */
  onShortcuts: () => void;
}) {
  const { t } = useI18n();
  const startTour = useStartTour();
  const workspaces = useQuery({
    queryKey: ["workspaces_list"],
    queryFn: api.workspacesList,
  });
  // Home is a workspace only while it is turned on in Settings.
  const hasHome = workspaces.data?.workspaces.some((w) => w.id === HOME_ID);
  const tours = helpTours().filter((tour) => tour.screen !== "home" || hasHome);
  // Opened without a Radix trigger, so what to hand focus back to is kept here.
  const opener = useRef<Element | null>(null);
  // What was picked runs once the dialog has closed and focus is back, so that
  // what it opens can take the focus, and hand it back in turn.
  const picked = useRef<(() => void) | null>(null);
  const pick = (action: () => void) => {
    picked.current = action;
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-lg"
        onOpenAutoFocus={(e) => {
          opener.current = document.activeElement;
          // The first tutorial, rather than the guide link before it.
          const content = e.currentTarget as HTMLElement;
          const first = content.querySelector<HTMLElement>("[data-tour-id]");
          if (!first) return;
          e.preventDefault();
          first.focus();
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          if (opener.current instanceof HTMLElement) opener.current.focus();
          picked.current?.();
          picked.current = null;
        }}
        onKeyDown={(e) => {
          // Kept from the app's own shortcuts, which listen on window: the
          // command menu or the shortcuts would open over this dialog, and it
          // would stay on top of whatever they lead to. Esc is not affected.
          e.stopPropagation();
          if (!isHelpKey(e.nativeEvent)) return;
          e.preventDefault();
          pick(onShortcuts);
        }}
      >
        <DialogHeader className="border-b border-border px-5 py-4">
          <DialogTitle className="text-base">{t("help.title")}</DialogTitle>
          <DialogDescription>{t("help.description")}</DialogDescription>
        </DialogHeader>
        <div className="mx-5 my-4 flex max-h-[60vh] flex-col divide-y divide-border overflow-y-auto rounded-card border border-border bg-surface">
          {tours.map((tour) => (
            <TourRow
              key={tour.id}
              tour={tour}
              onPlay={() => pick(() => startTour(tour))}
            />
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function TourRow({ tour, onPlay }: { tour: Tour; onPlay: () => void }) {
  const { t } = useI18n();
  const openGuide = useOpenGuide();
  const id = useId();
  const { guide } = tour;
  // Every row has the same buttons, so their names end with the row's.
  return (
    <div className="flex shrink-0 items-center gap-4 px-3 py-2.5">
      <div className="min-w-0 flex-1">
        <p id={`${id}-name`} className="text-sm font-medium">
          {t(tour.name)}
        </p>
        <p className="mt-0.5 text-xs text-muted">{t(tour.description)}</p>
        {guide && (
          <button
            type="button"
            id={`${id}-guide`}
            aria-labelledby={`${id}-guide ${id}-name`}
            onClick={() => openGuide(guide)}
            className="mt-1 rounded-sm text-left text-xs text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t("tour.guide")}
          </button>
        )}
      </div>
      <Button
        variant="outline"
        size="sm"
        id={`${id}-play`}
        data-tour-id={tour.id}
        aria-labelledby={`${id}-play ${id}-name`}
        onClick={onPlay}
        className="shrink-0 gap-1.5"
      >
        <Play className="size-3.5" />
        {t("help.play")}
      </Button>
    </div>
  );
}
