import { useI18n } from "@/i18n/I18nProvider";

export function NotPaired() {
  const { t } = useI18n();
  return (
    <p role="alert" className="p-4">
      {t("phone.notPaired")}
    </p>
  );
}
