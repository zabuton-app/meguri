// The "?" in a screen's header, which starts the tour of that screen. It also
// tells the tours that the screen is in front while it is mounted, so putting
// it in the header is all a screen needs (Home reports itself).
import { useEffect } from "react";
import { HelpCircle } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import { helpTours } from "./availability";
import { useTour } from "./TourProvider";
import type { TourScreen } from "./tours";

export function TourButton({
  screen,
  className,
}: {
  screen: TourScreen;
  /** The look of the header's other buttons. */
  className?: string;
}) {
  const { t } = useI18n();
  const { play, reportScreen } = useTour();
  useEffect(() => {
    reportScreen(screen, true);
    return () => reportScreen(screen, false);
  }, [screen, reportScreen]);

  const tour = helpTours().find((entry) => entry.screen === screen);
  if (!tour) return null;
  return (
    <button
      type="button"
      onClick={() => play(tour.id)}
      title={t("help.screen")}
      aria-label={t("help.screen")}
      className={className}
    >
      <HelpCircle className="size-4" />
    </button>
  );
}
