import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { toast } from "sonner";
import { useI18n } from "@/i18n/I18nProvider";
import { isLayerOnTop, isTyping } from "@/lib/keyTarget";

/**
 * The tag "reject" adds. A plain manual tag, so the rejected files can be
 * searched for and acted on like any other; nothing is ever deleted.
 */
export const REJECTED_TAG = "rejected";

/** How many files this culling session kept, rejected and rated. */
export interface CullingTally {
  kept: number;
  rejected: number;
  rated: number;
}

/** What one key does to the shown file before moving on. */
type Mark =
  { kind: "keep" } | { kind: "reject" } | { kind: "rate"; rating: number };

/** The mark a key press asks for, or null. Digits from the number pad too. */
export function cullingMarkOf(e: KeyboardEvent): Mark | null {
  if (e.code === "KeyP") return { kind: "keep" };
  if (e.code === "KeyX") return { kind: "reject" };
  const digit = /^(?:Digit|Numpad)([0-5])$/.exec(e.code);
  if (digit) return { kind: "rate", rating: Number(digit[1]) };
  return null;
}

interface Args {
  fileId: number;
  wsId: string;
  /** The shown file can be marked: a loaded file the user may edit. */
  markable: boolean;
  /** The shown file's favorite state, which "keep" toggles. */
  favorite: boolean;
  setFavorite: (favorite: boolean) => void;
  setRating: (rating: number) => void;
  addTag: (name: string) => void;
  goNext: () => void;
  canNext: boolean;
  /** The detail view's own element: keys are left alone while a layer is over it. */
  viewRef: RefObject<HTMLElement | null>;
}

interface Result {
  active: boolean;
  toggle: () => void;
  tally: CullingTally;
}

interface Marked {
  kept: Set<string>;
  rejected: Set<string>;
  rated: Set<string>;
}

const emptyMarked = (): Marked => ({
  kept: new Set(),
  rejected: new Set(),
  rated: new Set(),
});

const tallyOf = (m: Marked): CullingTally => ({
  kept: m.kept.size,
  rejected: m.rejected.size,
  rated: m.rated.size,
});

/**
 * Culling mode in the detail view: `C` turns it on and off; while it is on,
 * `P` toggles the file's favorite (keep), `X` adds the tag "rejected", `1`–`5`
 * rate it and `0` clears the rating, and each of them moves to the next file.
 * Turning it off, marking the last file or closing the view ends the session
 * with a summary of what it kept, rejected and rated.
 *
 * Marks act on every kind. The video player's `0` (seek to the start) is the
 * one clash: the host tells the player to leave it to culling while the mode is
 * on, and `Home` still seeks. Files are counted once each, so going back and
 * changing a mark does not count the file twice.
 */
export function useCulling({
  fileId,
  wsId,
  markable,
  favorite,
  setFavorite,
  setRating,
  addTag,
  goNext,
  canNext,
  viewRef,
}: Args): Result {
  const { t } = useI18n();
  const [active, setActive] = useState(false);
  const [marked, setMarked] = useState<Marked>(emptyMarked);

  const summarize = useCallback(
    (m: Marked) => {
      toast.success(t("culling.summaryTitle"), {
        description: t("culling.tally", { ...tallyOf(m) }),
      });
    },
    [t],
  );

  const toggle = useCallback(() => {
    if (active) summarize(marked);
    setMarked(emptyMarked());
    setActive(!active);
  }, [active, marked, summarize]);

  const mark = (m: Mark) => {
    const key = `${wsId}:${fileId}`;
    const next: Marked = {
      kept: new Set(marked.kept),
      rejected: new Set(marked.rejected),
      rated: new Set(marked.rated),
    };
    if (m.kind === "keep") {
      setFavorite(!favorite);
      if (favorite) next.kept.delete(key);
      else next.kept.add(key);
    } else if (m.kind === "reject") {
      addTag(REJECTED_TAG);
      next.rejected.add(key);
    } else {
      setRating(m.rating);
      if (m.rating > 0) next.rated.add(key);
      else next.rated.delete(key);
    }
    if (canNext) {
      setMarked(next);
      goNext();
    } else {
      // The last file: nothing to move on to, so the session ends here.
      summarize(next);
      setMarked(emptyMarked());
      setActive(false);
    }
  };

  // Closing the view mid-session still says what the session did.
  const sessionRef = useRef({ active, marked, summarize });
  const markableRef = useRef(markable);
  const toggleRef = useRef(toggle);
  const markRef = useRef(mark);
  // Sync the latest values into refs (written after commit, not during render).
  useEffect(() => {
    sessionRef.current = { active, marked, summarize };
    markableRef.current = markable;
    toggleRef.current = toggle;
    markRef.current = mark;
  });
  useEffect(
    () => () => {
      const s = sessionRef.current;
      if (s.active) s.summarize(s.marked);
    },
    [],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      // A held key would mark a run of files without the user seeing them.
      if (e.repeat) return;
      if (isTyping() || isLayerOnTop(viewRef.current)) return;
      if (e.code === "KeyC") {
        e.preventDefault();
        toggleRef.current();
        return;
      }
      if (!sessionRef.current.active || !markableRef.current) return;
      const m = cullingMarkOf(e);
      if (!m) return;
      e.preventDefault();
      markRef.current(m);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // Handlers go through refs above (viewRef is one too), so registering
    // once is enough.
  }, [viewRef]);

  return { active, toggle, tally: tallyOf(marked) };
}
