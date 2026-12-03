// The first slide of Discovery while something was captured on today's date
// in earlier years (#694): a few of those files, the years they are from, and
// the way into the On this day view.
import { Link } from "react-router";
import { CalendarHeart } from "lucide-react";
import type { OnThisDay } from "@shared/ipc/onThisDay";
import type { FileRow } from "@/ipc/types";
import { Button } from "@/components/ui/button";
import { MediaThumbnail } from "@/components/MediaThumbnail";
import type { TFunc } from "@/i18n/I18nProvider";
import { ON_THIS_DAY_PATH } from "@/routes/OnThisDay/utils";

/** Thumbnails shown on the slide: the newest file of each year first. */
const PREVIEW_COUNT = 6;

export function OnThisDayCard({
  onThisDay,
  mediaBase,
  t,
}: {
  onThisDay: OnThisDay;
  mediaBase: string;
  t: TFunc;
}) {
  const thisYear = new Date().getFullYear();
  const total = onThisDay.years.reduce((n, y) => n + y.total, 0);
  // Round-robin over the years, so the slide shows more than one of them.
  const preview: FileRow[] = [];
  for (let i = 0; preview.length < PREVIEW_COUNT; i++) {
    const row = onThisDay.years
      .map((y) => y.files[i])
      .filter((f) => f !== undefined);
    if (row.length === 0) break;
    preview.push(...row);
  }

  return (
    <div className="relative flex h-full w-full flex-col items-center justify-center gap-6 overflow-hidden bg-surface p-12 pt-16 text-center">
      <ul className="grid w-full max-w-3xl grid-cols-3 gap-3">
        {preview.slice(0, PREVIEW_COUNT).map((file) => (
          <li
            key={`${file.workspaceId}:${file.id}`}
            className="relative aspect-video overflow-hidden rounded-card border border-border bg-overlay text-muted"
          >
            <MediaThumbnail
              file={file}
              mediaBase={mediaBase}
              showPlayOverlay={false}
              scrubPreview={false}
              showProgress={false}
            />
          </li>
        ))}
      </ul>
      <div className="flex flex-col items-center gap-2">
        <h2 className="flex items-center gap-2 text-xl font-bold text-bright-fg">
          <CalendarHeart className="size-5 text-primary" />
          {t("onThisDay.title")}
        </h2>
        <p className="text-sm text-muted">
          {t("onThisDay.summary", { count: total })}
        </p>
        <p className="flex flex-wrap justify-center gap-1.5">
          {onThisDay.years.map(({ year }) => (
            <span
              key={year}
              className="rounded-full bg-overlay px-2.5 py-0.5 text-xs text-fg"
            >
              {t("onThisDay.yearsAgo", { count: thisYear - year })}
            </span>
          ))}
        </p>
      </div>
      <Button asChild size="lg" className="px-7 font-bold shadow-lg">
        <Link to={ON_THIS_DAY_PATH}>{t("discover.open")}</Link>
      </Button>
    </div>
  );
}
