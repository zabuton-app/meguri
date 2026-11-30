import { useI18n } from "@/i18n/I18nProvider";
import { Panel, PhoneFrame } from "./Frame";

export function NotPaired() {
  const { t } = useI18n();
  return (
    <PhoneFrame>
      <Panel className="p-4">
        <p role="alert">{t("phone.notPaired")}</p>
      </Panel>
    </PhoneFrame>
  );
}
