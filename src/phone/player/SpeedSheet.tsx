import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useI18n } from "@/i18n/I18nProvider";
import { PLAYBACK_SPEEDS } from "@/lib/playbackSpeed";
import { cn } from "@/lib/utils";

/**
 * The button showing the playback speed, and the sheet of speeds it opens. A
 * sheet rather than the desktop's popover (SpeedMenu): the "Aa" text size zooms
 * the page, which moves a popover off a small screen. Modal, so that the tap
 * that dismisses it does not also play or pause the video.
 */
export function SpeedSheet({
  speed,
  onChange,
  container,
  className,
}: {
  speed: number;
  onChange: (speed: number) => void;
  /** The fullscreen element, while there is one. */
  container?: HTMLElement | null;
  className?: string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const title = t("player.speed");
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        aria-label={`${title}: ${t("player.speedValue", { speed })}`}
        className={cn("text-xs tabular-nums", className)}
      >
        {t("player.speedValue", { speed })}
      </DialogTrigger>
      <DialogContent
        container={container}
        // Arrow keys in here must not step to another file.
        data-no-swipe
        showCloseButton={false}
        aria-describedby={undefined}
        className="top-auto bottom-0 flex max-h-[calc(80svh/var(--phone-scale,1))] translate-y-0 flex-col gap-2 rounded-b-none p-3 pb-[max(--spacing(3),calc(env(safe-area-inset-bottom)/var(--phone-scale,1)))]"
      >
        <DialogTitle className="px-1 text-[15px]">{title}</DialogTitle>
        <div
          role="radiogroup"
          aria-label={title}
          className="grid min-h-0 grid-cols-4 gap-2 overflow-y-auto"
        >
          {PLAYBACK_SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={s === speed}
              onClick={() => {
                onChange(s);
                setOpen(false);
              }}
              className={cn(
                "min-h-11 rounded-[10px] px-1.5 text-sm tabular-nums",
                s === speed ? "bg-primary text-bg" : "bg-overlay",
              )}
            >
              {t("player.speedValue", { speed: s })}
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
