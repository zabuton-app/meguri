import { formatDuration } from "@/lib/format";

/** "0:00", "1:05", or "1:02:03" once the clip is long enough to need hours. */
export function clock(sec: number, withHours: boolean): string {
  return formatDuration(sec, { hours: withHours, fallback: "0:00" });
}
