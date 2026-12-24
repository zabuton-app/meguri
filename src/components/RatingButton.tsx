// Rating stars with a self-contained mutation. Like FavoriteButton, it runs the
// mutation and syncs the affected queries so list cards and the detail view
// reflect the new rating. Used across the grid/list views.
import { useSetRating } from "@/hooks/useFileMarks";
import { RatingStars, RatingStarsView } from "@/components/RatingStars";
import { isRemoteId } from "@/lib/remote";

interface Props {
  fileId: number;
  /** Owning workspace ID (file IDs are unique only within a workspace). */
  workspaceId: string;
  /** Current rating (0..5). */
  rating: number;
  size?: number;
  /** Added to each star's button, for a larger touch target. */
  starClassName?: string;
}

export function RatingButton({
  fileId,
  workspaceId,
  rating,
  size = 16,
  starClassName,
}: Props) {
  // A paired PC's file. Read from the ID rather than useReadOnly: a list
  // mounts one of these per card, and the hook would add a query observer
  // to each.
  const readOnly = isRemoteId(workspaceId);

  const setRating = useSetRating();

  // A paired PC's file: its rating is shown, not set.
  if (readOnly)
    return (
      <RatingStarsView
        value={rating}
        size={size}
        file={{ id: fileId, workspaceId }}
      />
    );

  return (
    <div
      // Prevent the surrounding Link / row click from navigating.
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      className="flex items-center"
    >
      <RatingStars
        value={rating}
        onChange={(r) => setRating.mutate({ fileId, workspaceId, rating: r })}
        size={size}
        disabled={setRating.isPending}
        starClassName={starClassName}
        file={{ id: fileId, workspaceId }}
      />
    </div>
  );
}
