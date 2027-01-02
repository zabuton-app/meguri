import type { ReactNode } from "react";
import type { FileRow } from "@/ipc/types";

/** "overlay" shows the name over the picture, on hover and on focus;
 *  "caption" shows it below, the rows of a list beside a small picture. */
export type CardVariant =
  "overlay" | "caption" | "row" | "row-medium" | "row-large";

/** A view only arranges files in its box: it neither fetches nor navigates. */
export interface HomeViewProps {
  files: FileRow[];
  /** The box, in pixels. */
  width: number;
  height: number;
  renderCard: (file: FileRow, variant: CardVariant) => ReactNode;
}
