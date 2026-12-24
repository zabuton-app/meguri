import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type MouseEvent,
  type PointerEvent,
} from "react";

export const LONG_PRESS_MS = 500;
/** Travel past which a press is a scroll, not a long press. */
export const MOVE_CANCEL_PX = 10;

/** For an element that takes a long press: iOS would otherwise open its image
 *  menu, and a held finger would select text. */
export const LONG_PRESS_CLASS = "select-none [-webkit-touch-callout:none]";

interface LongPressHandlers {
  onPointerDown?: (e: PointerEvent) => void;
  onPointerMove?: (e: PointerEvent) => void;
  onPointerUp?: () => void;
  onPointerCancel?: () => void;
  onContextMenu?: (e: MouseEvent) => void;
  onClickCapture?: (e: MouseEvent) => void;
  onKeyDown?: () => void;
}

/**
 * Handlers that call back when the element is held, or right-clicked. Android
 * sends a contextmenu event of its own for a held finger and iOS does not, so
 * whichever of it and the timer comes first counts. The click that ends a long
 * press is swallowed: it must not also open the file. Without a callback the
 * element is left as it is.
 */
export function useLongPress(onLongPress?: () => void): LongPressHandlers {
  const callback = useRef(onLongPress);
  useEffect(() => {
    callback.current = onLongPress;
  });
  const press = useRef<{ x: number; y: number; timer: number } | null>(null);
  const swallowClick = useRef(false);

  const cancel = useCallback(() => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  }, []);
  useEffect(() => cancel, [cancel]);

  const enabled = onLongPress !== undefined;
  return useMemo(() => {
    if (!enabled) return {};
    const fire = () => {
      cancel();
      swallowClick.current = true;
      callback.current?.();
    };
    return {
      onPointerDown: (e) => {
        cancel();
        swallowClick.current = false;
        // Another button's press comes as a contextmenu event.
        if (e.button !== 0) return;
        press.current = {
          x: e.clientX,
          y: e.clientY,
          timer: window.setTimeout(fire, LONG_PRESS_MS),
        };
      },
      onPointerMove: (e) => {
        const p = press.current;
        if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > MOVE_CANCEL_PX)
          cancel();
      },
      onPointerUp: cancel,
      onPointerCancel: cancel,
      onContextMenu: (e) => {
        e.preventDefault();
        if (press.current) fire();
        // Not when the timer already fired for this press. Otherwise a right
        // click or the keyboard's menu key, which no click follows.
        else if (!swallowClick.current) callback.current?.();
      },
      onClickCapture: (e) => {
        if (!swallowClick.current) return;
        swallowClick.current = false;
        e.preventDefault();
        e.stopPropagation();
      },
      // The long press's click never came (Android sends none), so a key's
      // click is not it.
      onKeyDown: () => {
        swallowClick.current = false;
      },
    };
  }, [enabled, cancel]);
}
