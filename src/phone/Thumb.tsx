import { createElement, type ReactNode } from "react";
import type { FileRow } from "@/ipc/types";
import { kindIcon } from "@/lib/mediaKind";
import { fileNameOf } from "@/lib/relPath";
import { cn } from "@/lib/utils";
import { hasThumbFile, thumbUrl } from "@/lib/thumbUrl";

/** A file's thumbnail, or its kind's icon when it has none. */
export function Thumb({
  file: f,
  className,
  iconClassName,
  slot,
  contain = false,
  loading = "lazy",
  children,
}: {
  file: FileRow;
  /** The box: its size and corner radius. */
  className?: string;
  /** The part of the desktop it stands for, which themes style (docs/theming.md). */
  slot?: "media-card";
  /** The icon's size. */
  iconClassName: string;
  /** Show the whole picture, letterboxed, instead of filling the box. */
  contain?: boolean;
  loading?: "lazy" | "eager";
  /** Badges drawn over the thumbnail. */
  children?: ReactNode;
}) {
  const src = hasThumbFile(f)
    ? thumbUrl(location.origin, f.workspaceId, f.id)
    : null;
  return (
    <span
      data-slot={slot}
      className={cn("relative flex overflow-hidden bg-overlay", className)}
    >
      {src ? (
        <img
          src={src}
          alt={fileNameOf(f.relPath)}
          loading={loading}
          // A mouse drag on it is a swipe, not the browser's image drag.
          draggable={false}
          className={cn(
            "h-full w-full",
            contain ? "object-contain" : "object-cover",
          )}
        />
      ) : (
        createElement(kindIcon(f.kind), {
          className: cn("m-auto text-muted", iconClassName),
          "aria-hidden": true,
        })
      )}
      {children}
    </span>
  );
}
