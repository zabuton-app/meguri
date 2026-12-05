// Discovery's odds (#770): a file's weight is the product of independent
// factors, so forgotten files come up more often and none is ever excluded.
// The reason shown on the card is the factor that raised the weight most, so
// it always matches what actually tilted the pick. The values are hand-tuned
// starting points.
import { RECENT_DAYS } from "../../shared/discover.js";
import type { DiscoverReason } from "../../shared/ipc/schema.js";

export const DAY = 86_400;
/** From this many days on, "not opened for a long time" is at its full boost. */
const LONG_DAYS = 365;

const NEVER_OPENED = 1.5;
/** Weight right after opening; rises linearly to 1 at RECENT_DAYS. */
const JUST_OPENED = 0.3;
/** Weight at LONG_DAYS or more; rises linearly from 1 at RECENT_DAYS. */
const LONG_UNOPENED = 1.5;
const FAVORITE = 1.2;
const SHOWN_THIS_SESSION = 0.2;

export interface DiscoverMeta {
  /** Unix seconds; null when the file was never opened. */
  lastAccessedAt: number | null;
  rating: number | null;
  favorite: number | null;
  /** Discovery already dealt it this session. */
  shown: boolean;
}

/** The weight of one file and, when a factor raised it, why. */
export function discoverWeight(
  m: DiscoverMeta,
  now: number,
): { weight: number; reason: DiscoverReason | null } {
  // Only a factor above 1 can be the reason; one that lowers the odds has none.
  const factors: { value: number; reason?: DiscoverReason }[] = [];
  const days =
    m.lastAccessedAt == null
      ? null
      : Math.max(0, (now - m.lastAccessedAt) / DAY);
  if (days == null) {
    factors.push({ value: NEVER_OPENED, reason: { kind: "neverOpened" } });
  } else if (days < RECENT_DAYS) {
    factors.push({
      value: JUST_OPENED + ((1 - JUST_OPENED) * days) / RECENT_DAYS,
    });
  } else {
    const t = Math.min(1, (days - RECENT_DAYS) / (LONG_DAYS - RECENT_DAYS));
    factors.push({
      value: 1 + (LONG_UNOPENED - 1) * t,
      reason: { kind: "notOpened", months: Math.max(1, Math.floor(days / 30)) },
    });
  }
  if (m.favorite || (m.rating ?? 0) >= 4) {
    factors.push({
      value: FAVORITE,
      reason: {
        kind: days != null && days < RECENT_DAYS ? "favorite" : "staleFavorite",
      },
    });
  }
  if (m.shown) factors.push({ value: SHOWN_THIS_SESSION });

  let weight = 1;
  let best: { value: number; reason?: DiscoverReason } | null = null;
  for (const f of factors) {
    weight *= f.value;
    if (f.value > 1 && (!best || f.value > best.value)) best = f;
  }
  return { weight, reason: best?.reason ?? null };
}

/**
 * The `recent` order (#889): every file opened within RECENT_DAYS has the same
 * odds, less once dealt this session so a short list still cycles, and says
 * when it was opened. Files outside the window are filtered out before this.
 */
export function recentWeight(
  m: DiscoverMeta,
  now: number,
): { weight: number; reason: DiscoverReason | null } {
  const days =
    m.lastAccessedAt == null
      ? 0
      : Math.floor(Math.max(0, now - m.lastAccessedAt) / DAY);
  return {
    weight: m.shown ? SHOWN_THIS_SESSION : 1,
    reason: { kind: "opened", days },
  };
}
