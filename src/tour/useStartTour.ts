// Starting a tour from elsewhere than its own screen: opens the screen, and
// plays the tour there.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { ALL_ID, HOME_ID } from "@shared/workspaceIds";
import { api } from "@/ipc/client";
import type { AppStatus } from "@/ipc/types";
import { invalidateWorkspaceScoped } from "@/lib/workspaceScope";
import { clearHomeOrder } from "@/routes/Discover/utils";
import { useTour } from "./TourProvider";
import { TOUR_SCREENS, type Tour } from "./tours";

export function useStartTour(): (tour: Pick<Tour, "id" | "screen">) => void {
  const navigate = useNavigate();
  const { play } = useTour();
  const qc = useQueryClient();
  const { mutate: switchTo } = useMutation({
    mutationFn: (id: string) => api.workspaceSwitch(id),
    onSuccess: () => invalidateWorkspaceScoped(qc),
  });
  return ({ id, screen }) => {
    // Home and the list are one route: the active workspace tells them apart.
    const onHome =
      qc.getQueryData<AppStatus>(["app_status"])?.workspaceId === HOME_ID;
    if (screen === "home" && !onHome) switchTo(HOME_ID);
    if (screen === "list" && onHome) switchTo(ALL_ID);
    // Any way into Discovery but Home's own (see its utils).
    clearHomeOrder();
    void navigate(TOUR_SCREENS[screen]);
    play(id);
  };
}
