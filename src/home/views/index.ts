import type { ComponentType } from "react";
import type { HomeViewId } from "../modules";
import { CarouselView } from "./CarouselView";
import { GridView } from "./GridView";
import { LargeListView, MediumListView, SmallListView } from "./ListView";
import { PhotoWallView } from "./PhotoWallView";
import type { HomeViewProps } from "./types";

export type { CardVariant, HomeViewProps } from "./types";

export const HOME_VIEWS: Record<HomeViewId, ComponentType<HomeViewProps>> = {
  wall: PhotoWallView,
  carousel: CarouselView,
  grid: GridView,
  list: SmallListView,
  "list-medium": MediumListView,
  "list-large": LargeListView,
};
