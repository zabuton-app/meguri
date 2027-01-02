// One row that scrolls sideways.
import { useState, type FocusEvent } from "react";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  type CarouselApi,
} from "@/components/ui/carousel";
import { mediaSortId } from "@/lib/mediaSortId";
import { cn } from "@/lib/utils";
import type { HomeViewProps } from "./types";

// Still there at either end, where it is disabled, so that a click too many on
// "next" does not open the card below it.
// Not for a finger, which swipes and would find them over the cards.
const ARROW =
  "pointer-coarse:hidden z-20 border-border-strong bg-bg/80 transition-opacity disabled:opacity-0";

export function CarouselView({ files, renderCard }: HomeViewProps) {
  const [api, setApi] = useState<CarouselApi>();

  // Bring a card focused from the keyboard into view. Not one focused by a
  // press: it would slide away from under the pointer before the click.
  const reveal = (index: number) => (e: FocusEvent<HTMLElement>) => {
    if (!api || !e.target.matches(":focus-visible")) return;
    // Snaps are pages of several slides.
    const page = api
      .internalEngine()
      .slideRegistry.findIndex((slides) => slides.includes(index));
    if (page >= 0) api.scrollTo(page);
  };

  return (
    <Carousel
      setApi={setApi}
      opts={{
        align: "start",
        containScroll: "trimSnaps",
        slidesToScroll: "auto",
      }}
      className="group/carousel h-full"
      // The arrow keys move between the cards (HomeView) rather than the pages.
      onKeyDownCapture={undefined}
    >
      <CarouselContent
        // Cut off at the module's sides, with room above and below for the shadow
        // a theme may give cards. On the right only at the end: before it, the
        // next card would show there, past the edge of the other modules.
        containerClassName="h-full overflow-visible [clip-path:inset(-1rem_0_-1rem_0)] group-has-[[data-next]:disabled]/carousel:[clip-path:inset(-1rem_-0.5rem_-1rem_0)]"
        className="-ml-3 h-full"
      >
        {files.map((file, i) => (
          <CarouselItem
            key={mediaSortId(file)}
            className="h-full basis-[232px] pl-3"
            onFocus={reveal(i)}
          >
            {renderCard(file, "caption")}
          </CarouselItem>
        ))}
      </CarouselContent>
      {/* Out of the tab order: the keyboard goes through the cards. */}
      <CarouselPrevious tabIndex={-1} className={cn(ARROW, "left-1")} />
      <CarouselNext data-next tabIndex={-1} className={cn(ARROW, "right-1")} />
    </Carousel>
  );
}
