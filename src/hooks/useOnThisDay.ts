// "On this day" (#694): the files captured on today's month and day in
// earlier years, across every workspace. Shared by the view and the card in
// Discovery, which shows only when this has something.
import { useQuery } from "@tanstack/react-query";
import { api } from "@/ipc/client";
import { useAppStatus } from "@/hooks/useAppStatus";
import { formatDay } from "@shared/day";

export function useOnThisDay() {
  const status = useAppStatus();
  // In the key, so a view left open past midnight asks for the new day the
  // next time it is read.
  const today = formatDay(new Date());
  return useQuery({
    queryKey: ["files_on_this_day", today],
    queryFn: () => api.filesOnThisDay(today),
    enabled: status.data?.ready ?? false,
  });
}
