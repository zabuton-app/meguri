import { frameTimes } from "@/filmstrip/frames";

export function sceneIndexAtPosition(
  total: number | null,
  position: number,
  sceneCount: number,
): number | null {
  if (
    total == null ||
    !Number.isFinite(total) ||
    total <= 0 ||
    !Number.isFinite(position) ||
    !Number.isInteger(sceneCount) ||
    sceneCount <= 0
  )
    return null;

  const after = frameTimes(total, sceneCount).findIndex(
    (sec) => sec > position,
  );
  return Math.max(0, (after === -1 ? sceneCount : after) - 1);
}
