import { useState } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { Panel, PhoneFrame, SCREEN_SCROLL } from "./Frame";

const NAME_MAX = 64;

function defaultName(): string {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return "Android phone";
  if (/iPhone/i.test(ua)) return "iPhone";
  if (/iPad/i.test(ua)) return "iPad";
  return "Phone";
}

export function PairPage({ onPaired }: { onPaired: () => void }) {
  const { t } = useI18n();
  const [secret] = useState(() => location.hash.replace(/^#/, ""));
  const [name, setName] = useState(defaultName);
  const [expired, setExpired] = useState(secret === "");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  async function pair() {
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch("/api/pair", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-Meguri": "1" },
        body: JSON.stringify({
          secret,
          name: name.trim().slice(0, NAME_MAX),
        }),
      });
      if (res.status === 403) setExpired(true);
      else if (!res.ok) setFailed(true);
      else {
        // The secret is single-use; do not leave it in history.
        history.replaceState(null, "", "/");
        onPaired();
      }
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <PhoneFrame>
      <Panel className={`flex flex-col gap-4 p-4 ${SCREEN_SCROLL}`}>
        <h1 className="text-lg font-semibold">{t("phone.pairTitle")}</h1>
        {expired ? (
          <>
            <p role="alert">{t("phone.pairExpired")}</p>
            {/* For a phone that is already paired and just opened this address. */}
            <a href="/" className="flex min-h-11 items-center underline">
              {t("phone.openLibrary")}
            </a>
          </>
        ) : (
          <>
            <label className="flex flex-col gap-1">
              <span>{t("phone.pairName")}</span>
              <input
                type="text"
                value={name}
                maxLength={NAME_MAX}
                onChange={(e) => setName(e.target.value)}
                className="min-h-11 rounded-xl bg-surface px-3"
              />
            </label>
            {failed && <p role="alert">{t("phone.pairFailed")}</p>}
            <button
              type="button"
              disabled={busy || name.trim() === ""}
              onClick={() => void pair()}
              className="min-h-11 rounded-xl bg-primary px-3 text-primary-foreground disabled:opacity-50"
            >
              {t("phone.pairButton")}
            </button>
          </>
        )}
      </Panel>
    </PhoneFrame>
  );
}
