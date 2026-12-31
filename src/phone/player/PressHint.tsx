import type { CSSProperties } from "react";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Hint } from "./usePressHint";

/** What was just pressed (usePressHint), over the picture its parent holds: a
 *  hint, not a control. Over a picture, so fixed colors. */
export function PressHint({ hint }: { hint: Hint | null }) {
  // Keyed, so another press in a row runs the animation again.
  return hint === null ? null : <Shown key={hint} hint={hint} />;
}

const SHAPE =
  "press-bounce pointer-events-none absolute inset-y-2 flex flex-col items-center justify-center text-white";

/** A soft shape bounces in where the press was: in the middle with what the
 *  play button did, on a side with arrows hopping that way. */
function Shown({ hint }: { hint: Hint }) {
  if (typeof hint !== "number") {
    const Icon = hint === "play" ? Play : Pause;
    return (
      <span
        aria-hidden
        data-testid={`hint-${hint}`}
        className={cn(SHAPE, "inset-x-[30%]")}
      >
        {/* Its sides curve in, as if the side shapes had been cut out. */}
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full fill-black/55"
        >
          <path d="M14 0H86Q101 0 98 13Q80 50 98 87Q101 100 86 100H14Q-1 100 2 87Q20 50 2 13Q-1 0 14 0Z" />
        </svg>
        <Icon className="press-pop relative h-14 w-14" fill="currentColor" />
      </span>
    );
  }
  const back = hint < 0;
  const Arrow = back ? ChevronLeft : ChevronRight;
  return (
    <span
      aria-hidden
      data-testid={back ? "hint-back" : "hint-forward"}
      style={{ "--press-dir": back ? -1 : 1 } as CSSProperties}
      className={cn(
        SHAPE,
        "w-[34%] bg-black/55",
        back
          ? "left-2 origin-left rounded-[1.5rem_50%_50%_1.5rem]"
          : "right-2 origin-right rounded-[50%_1.5rem_1.5rem_50%]",
      )}
    >
      <span className={cn("flex", back && "flex-row-reverse")}>
        {[0, 1, 2].map((i) => (
          <Arrow
            key={i}
            className="press-hop -mx-2 h-10 w-10"
            strokeWidth={4}
            style={{ animationDelay: `${i * 90}ms` }}
          />
        ))}
      </span>
      <span className="text-2xl font-extrabold tabular-nums">
        {back ? hint : `+${hint}`}
      </span>
    </span>
  );
}
