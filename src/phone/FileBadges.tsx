import { Clock, Heart } from "lucide-react";

const badge = "absolute rounded bg-black/70 px-1 text-xs leading-5";

// Over a thumbnail, whose colors are unknown: the fixed dark backing keeps
// the badges legible in every theme.
export function FileBadges({
  favorite = false,
  watchLater = false,
  rating = 0,
  duration,
}: {
  favorite?: boolean;
  watchLater?: boolean;
  rating?: number;
  /** Formatted, or empty for none. */
  duration: string;
}) {
  return (
    <>
      {favorite && (
        <span className={`${badge} top-1 left-1 py-0.5 text-error`}>
          <Heart className="h-3.5 w-3.5" fill="currentColor" aria-hidden />
        </span>
      )}
      {watchLater && (
        <span
          data-watch-later
          className={`${badge} top-1 right-1 py-0.5 text-white`}
        >
          <Clock className="h-3.5 w-3.5" aria-hidden />
        </span>
      )}
      {rating > 0 && (
        <span className={`${badge} bottom-1 left-1 text-warn`}>★{rating}</span>
      )}
      {duration && (
        <span className={`${badge} right-1 bottom-1 text-white`}>
          {duration}
        </span>
      )}
    </>
  );
}
