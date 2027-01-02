import { Sparkles } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";

/** Room to leave under the content, so that its end scrolls clear of the button. */
export const DISCOVER_BUTTON_ROOM = 72;

/** The desktop's round button, over the bottom right corner of what it follows
 *  in a column: it takes no height of its own. */
export function DiscoverButton({
  onClick,
  disabled,
}: {
  onClick: () => void;
  /** There is nothing to pick from. */
  disabled?: boolean;
}) {
  const { t } = useI18n();
  return (
    <div className="relative h-0 shrink-0">
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={t("discover.title")}
        className="absolute right-3 bottom-3 flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xl shadow-black/25 disabled:opacity-45"
      >
        <Sparkles className="size-6" aria-hidden />
      </button>
    </div>
  );
}
