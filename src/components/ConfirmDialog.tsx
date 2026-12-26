// In-app confirmation dialog. Provides useConfirm(), which returns a
// Promise<boolean> as a replacement for window.confirm. Place ConfirmProvider
// at the app root.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Button } from "@/components/ui/button";
import { useModalFocus } from "@/hooks/useModalFocus";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/utils";

export interface ConfirmCheckbox {
  label: string;
  hint?: string;
  defaultChecked?: boolean;
}

export interface ConfirmOptions {
  title?: string;
  message: string;
  /** Shown under the message: what the action will do, in more detail. */
  details?: ReactNode;
  confirmText?: string;
  cancelText?: string;
  destructive?: boolean;
  /** The confirm button is off (and Enter does nothing): the details say why
   *  the action cannot go ahead. */
  confirmDisabled?: boolean;
  /** Optional opt-in checkbox shown above the buttons (e.g. "also delete data"). */
  checkbox?: ConfirmCheckbox;
}

/** Result when a checkbox is present: the confirm flag plus the checkbox state. */
export interface ConfirmResult {
  confirmed: boolean;
  checked: boolean;
}

// Overloaded: with a checkbox the caller gets the checkbox state too; without it,
// the plain boolean form is preserved so existing callers stay unchanged.
type ConfirmFn = {
  (
    opts: ConfirmOptions & { checkbox: ConfirmCheckbox },
  ): Promise<ConfirmResult>;
  (opts: ConfirmOptions): Promise<boolean>;
};

const ConfirmContext = createContext<ConfirmFn>((() =>
  Promise.resolve(false)) as unknown as ConfirmFn);

export function useConfirm(): ConfirmFn {
  return useContext(ConfirmContext);
}

type State = ConfirmOptions & { resolve: (v: boolean | ConfirmResult) => void };

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [state, setState] = useState<State | null>(null);
  const [checked, setChecked] = useState(false);
  const okRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const messageId = useId();

  // One prompt shows at a time. A confirm requested while another is open
  // waits its turn rather than replacing it, so neither the prompt the user is
  // reading nor its caller's promise is thrown away.
  const queue = useRef<State[]>([]);
  const current = useRef<State | null>(null);

  const showNext = useCallback(() => {
    const next = queue.current.shift() ?? null;
    current.current = next;
    setChecked(next?.checkbox?.defaultChecked ?? false);
    setState(next);
  }, []);

  const confirm = useCallback(
    (opts: ConfirmOptions) =>
      new Promise<boolean | ConfirmResult>((resolve) => {
        queue.current.push({ ...opts, resolve });
        if (!current.current) showNext();
      }),
    [showNext],
  ) as ConfirmFn;

  const close = useCallback(
    (confirmed: boolean) => {
      const s = current.current;
      if (!s) return;
      s.resolve(s.checkbox ? { confirmed, checked } : confirmed);
      showNext();
    },
    [checked, showNext],
  );

  // Active while any prompt shows (queued prompts follow without a gap), so
  // focus returns to the opener once the last one is answered. Called before
  // the effect below so the opener is read before the OK button takes focus.
  useModalFocus(panelRef, { active: state !== null, initialFocus: okRef });

  // Focus the confirm button when opened, and again for each queued prompt.
  useEffect(() => {
    if (state) okRef.current?.focus();
  }, [state]);

  // Esc cancels / Enter confirms. A layout effect, so the keys are claimed as
  // soon as the prompt is on screen: a passive effect may run later, and an
  // Escape in between would close the modal underneath instead.
  useLayoutEffect(() => {
    if (!state) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close(false);
      } else if (e.key === "Enter") {
        e.preventDefault();
        // Not a key still held from whatever opened the dialog: its repeats
        // would answer the question before it was read.
        if (e.repeat) return;
        // Tab reaches Cancel, and Enter there means Cancel.
        const focused = document.activeElement;
        if (
          focused instanceof HTMLButtonElement &&
          focused !== okRef.current &&
          panelRef.current?.contains(focused)
        ) {
          focused.click();
          return;
        }
        if (current.current?.confirmDisabled) return;
        close(true);
      }
    };
    // Capture phase, matching Radix's dismissable layer: this dialog is on top,
    // so it must claim Escape before the modal underneath it — which listens in
    // the bubble phase and bails on defaultPrevented — gets a chance to close.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [state, close]);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {state && (
        <div
          className="modal-backdrop z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => close(false)}
        >
          <div
            ref={panelRef}
            tabIndex={-1}
            role="alertdialog"
            aria-modal="true"
            // Named by its title, or by the question itself when it has none.
            aria-labelledby={state.title ? titleId : messageId}
            aria-describedby={state.title ? messageId : undefined}
            className={cn(
              "w-full rounded-window border border-border bg-surface p-4 shadow-2xl outline-none",
              state.details ? "max-w-md" : "max-w-sm",
            )}
            onClick={(e) => e.stopPropagation()}
          >
            {state.title && (
              <h2
                id={titleId}
                className="mb-1 text-sm font-semibold text-bright-fg"
              >
                {state.title}
              </h2>
            )}
            <p id={messageId} className="whitespace-pre-line text-sm text-fg">
              {state.message}
            </p>
            {state.details && <div className="mt-3">{state.details}</div>}
            {state.checkbox && (
              <label className="mt-3 flex cursor-pointer items-start gap-2 text-sm text-fg">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => setChecked(e.target.checked)}
                  className="mt-0.5 size-4 shrink-0 accent-error"
                />
                <span>
                  {state.checkbox.label}
                  {state.checkbox.hint && (
                    <span className="mt-0.5 block text-xs text-muted">
                      {state.checkbox.hint}
                    </span>
                  )}
                </span>
              </label>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <Button size="sm" variant="outline" onClick={() => close(false)}>
                {state.cancelText ?? t("common.cancel")}
              </Button>
              <Button
                ref={okRef}
                size="sm"
                variant={state.destructive ? "destructive" : "default"}
                disabled={state.confirmDisabled}
                onClick={() => close(true)}
              >
                {state.confirmText ?? t("common.ok")}
              </Button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}
