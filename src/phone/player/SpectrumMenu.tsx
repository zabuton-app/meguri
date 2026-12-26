import { AudioLines } from "lucide-react";
import { SPECTRUM_PATTERN_LABELS } from "@/audio/spectrumLabels";
import {
  SPECTRUM_PATTERN_OPTIONS,
  type SpectrumPattern,
} from "@/audio/spectrumPatterns";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/utils";

const CHOICES = [null, ...SPECTRUM_PATTERN_OPTIONS];

/**
 * The button that opens the spectrum's patterns, and their sheet. Not modal,
 * and open until dismissed: the audio view stays in sight and undimmed, so
 * the patterns can be tried one after another.
 */
export function SpectrumMenu({
  value,
  onChange,
  disabled,
  className,
}: {
  /** Null is off. */
  value: SpectrumPattern | null;
  onChange: (pattern: SpectrumPattern | null) => void;
  disabled?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <Dialog modal={false}>
      <DialogTrigger
        disabled={disabled}
        aria-label={t("settings.audioSpectrumPattern")}
        className={cn(
          "flex h-11 w-11 items-center justify-center rounded-full bg-black/75 text-white disabled:opacity-40",
          className,
        )}
      >
        <AudioLines className="h-5 w-5" aria-hidden />
      </DialogTrigger>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className="top-auto bottom-0 flex max-h-[calc(50svh/var(--phone-scale,1))] translate-y-0 flex-col gap-2 rounded-b-none p-3 pb-[max(--spacing(3),calc(env(safe-area-inset-bottom)/var(--phone-scale,1)))]"
      >
        <DialogTitle className="px-1 text-[15px]">
          {t("settings.audioSpectrumPattern")}
        </DialogTitle>
        <div className="grid min-h-0 grid-cols-3 gap-2 overflow-y-auto">
          {CHOICES.map((p) => (
            <button
              key={p ?? "off"}
              type="button"
              aria-pressed={p === value}
              onClick={() => onChange(p)}
              className={cn(
                "min-h-11 rounded-[10px] px-1.5 text-sm break-words",
                p === value ? "bg-primary text-bg" : "bg-overlay",
              )}
            >
              {t(p ? SPECTRUM_PATTERN_LABELS[p] : "phone.spectrumOff")}
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
