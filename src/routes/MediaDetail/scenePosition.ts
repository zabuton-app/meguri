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

  const after = Array.from({ length: sceneCount }, (_, i) =>
    Math.floor((total * (i + 0.5)) / sceneCount),
  ).findIndex((sec) => sec > position);
  return Math.max(0, (after === -1 ? sceneCount : after) - 1);
}
