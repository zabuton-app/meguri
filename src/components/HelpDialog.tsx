// The help list, opened with the rail's "?": the tours that can be played, each
// with its page of the user guide, and the way to the keyboard shortcuts.
import { useRef } from "react";
import {
  ExternalLink,
  Keyboard,
  Route as RouteIcon,
  type LucideIcon,
} from "lucide-react";
import { useNavigate } from "react-router";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useI18n } from "@/i18n/I18nProvider";
import { isHelpKey } from "@/settings/keybindings";
import { helpTours } from "@/tour/availability";
import { useOpenGuide } from "@/tour/guide";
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
  const openGuide = useOpenGuide();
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
        className="max-w-sm"
        onOpenAutoFocus={() => {
          opener.current = document.activeElement;
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          if (opener.current instanceof HTMLElement) opener.current.focus();
          picked.current?.();
          picked.current = null;
        }}
        onKeyDown={(e) => {
          // Kept from the list's own handler, which would open the shortcuts
          // over this dialog while it still holds the focus and the pointer.
          if (!isHelpKey(e.nativeEvent)) return;
          e.preventDefault();
          e.stopPropagation();
          pick(onShortcuts);
        }}
      >
        <DialogHeader className="p-5 pb-3">
          <DialogTitle className="text-base">{t("help.title")}</DialogTitle>
          <DialogDescription>{t("help.description")}</DialogDescription>
        </DialogHeader>
        <div className="flex max-h-[60vh] flex-col overflow-y-auto px-3 pb-3">
          {helpTours().map(({ guide, ...tour }) => (
            <div key={tour.id} className="flex shrink-0 items-center gap-1">
              <HelpRow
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
              {guide && (
                <button
                  type="button"
                  onClick={() => openGuide(guide)}
                  title={t("help.guide", { name: t(tour.name) })}
                  aria-label={t("help.guide", { name: t(tour.name) })}
                  className="shrink-0 rounded-control p-2 text-muted transition hover:bg-fg/10 hover:text-bright-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ExternalLink className="size-4" />
                </button>
              )}
            </div>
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
      className="flex min-w-0 flex-1 items-center gap-2.5 rounded-control px-2 py-2 text-left text-sm transition hover:bg-fg/10 hover:text-bright-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Icon className="size-4 shrink-0 text-muted" />
      {label}
    </button>
  );
}
