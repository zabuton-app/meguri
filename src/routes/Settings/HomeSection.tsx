// Settings › General: whether Home is in the rail, and started on.
import { Switch } from "@/components/ui/switch";
import { useHomeSettings } from "@/hooks/useHomeSettings";
import { useI18n } from "@/i18n/I18nProvider";

export function HomeSection() {
  const { t } = useI18n();
  const { settings, set } = useHomeSettings();
  return (
    <section
      aria-label={t("settings.home")}
      className="flex flex-col gap-3 border-b border-border py-3"
    >
      <span className="text-sm font-semibold text-bright-fg">
        {t("settings.home")}
      </span>
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-col">
          <span className="text-sm text-fg">{t("settings.showHome")}</span>
          <span className="text-xs text-muted">
            {t("settings.showHomeDesc")}
          </span>
        </div>
        <Switch
          checked={settings?.show ?? false}
          disabled={!settings}
          onCheckedChange={(show) => set({ show })}
          aria-label={t("settings.showHome")}
        />
      </div>
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-col">
          <span className="text-sm text-fg">{t("settings.startOnHome")}</span>
          <span className="text-xs text-muted">
            {t("settings.startOnHomeDesc")}
          </span>
        </div>
        {/* Its value is kept while Home is hidden, for when it is back. */}
        <Switch
          checked={settings?.startOnHome ?? false}
          disabled={!settings?.show}
          onCheckedChange={(startOnHome) => set({ startOnHome })}
          aria-label={t("settings.startOnHome")}
        />
      </div>
    </section>
  );
}
