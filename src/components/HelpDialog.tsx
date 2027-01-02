// The help list, opened with the rail's "?": the tours that can be played, and
// the way to the keyboard shortcuts.
import { useRef } from "react";
import { Keyboard, Route as RouteIcon, type LucideIcon } from "lucide-react";
import { useNavigate } from "react-router";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useI18n } from "@/i18n/I18nProvider";
import { helpTours } from "@/tour/availability";
import { useTour } from "@/tour/TourProvider";
import { TOUR_SCREENS } from "@/tour/tours";

export function HelpDialog({
  open,
  onOpenChange,
  onShortcuts,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onShortcuts: () => void;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { play } = useTour();
  // What was picked runs once the dialog has closed: closing hands focus back
  // to the opener, which would take it from whatever opened in the meantime.
  const picked = useRef<(() => void) | null>(null);
  const pick = (action: () => void) => {
    picked.current = action;
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-sm"
        onCloseAutoFocus={() => {
          picked.current?.();
          picked.current = null;
        }}
      >
        <DialogHeader className="p-5 pb-3">
          <DialogTitle className="text-base">{t("help.title")}</DialogTitle>
          <DialogDescription>{t("help.description")}</DialogDescription>
        </DialogHeader>
        <div className="flex max-h-[60vh] flex-col overflow-y-auto px-3 pb-3">
          {helpTours().map((tour) => (
            <HelpRow
              key={tour.id}
              tourId={tour.id}
              Icon={RouteIcon}
              label={t(tour.name)}
              onClick={() =>
                pick(() => {
                  void navigate(TOUR_SCREENS[tour.screen]);
                  play(tour.id);
                })
              }
            />
          ))}
        </div>
        <div className="flex flex-col border-t border-border p-3">
          <HelpRow
            Icon={Keyboard}
            label={t("shortcuts.title")}
            onClick={() => pick(onShortcuts)}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}

function HelpRow({
  Icon,
  label,
  onClick,
  tourId,
}: {
  Icon: LucideIcon;
  label: string;
  onClick: () => void;
  tourId?: string;
}) {
  return (
    <button
      type="button"
      data-tour-id={tourId}
      onClick={onClick}
      className="flex shrink-0 items-center gap-2.5 rounded-control px-2 py-2 text-left text-sm transition hover:bg-fg/10 hover:text-bright-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Icon className="size-4 shrink-0 text-muted" />
      {label}
    </button>
  );
}
