import { createElement, type ReactNode } from "react";
import type { FileRow } from "@/ipc/types";
import { kindIcon } from "@/lib/mediaKind";
import { fileNameOf } from "@/lib/relPath";
import { cn } from "@/lib/utils";
import { hasThumbFile, thumbUrl } from "@/lib/thumbUrl";

/** A file's thumbnail, or its kind's icon when it has none. */
export function Thumb({
  file: f,
  workspaceId,
  className,
  iconClassName,
  children,
}: {
  file: FileRow;
  workspaceId: string;
  /** The box: its size and corner radius. */
  className?: string;
  /** The icon's size. */
  iconClassName: string;
  /** Badges drawn over the thumbnail. */
  children?: ReactNode;
}) {
  const src = hasThumbFile(f)
    ? thumbUrl(location.origin, workspaceId, f.id)
    : null;
  return (
    <span className={cn("relative flex overflow-hidden bg-overlay", className)}>
      {src ? (
        <img
          src={src}
          alt={fileNameOf(f.relPath)}
          loading="lazy"
          className="h-full w-full object-cover"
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
