import { useQuery } from "@tanstack/react-query";
import { RemoteHomeSchema, type RemoteHome } from "@shared/ipc/schema";

/** The desktop's Home, which the phone follows. */
export function useHostHome() {
  return useQuery({
    queryKey: ["home_get"],
    // A remote-only channel, so it is not in the typed client.
    queryFn: async (): Promise<RemoteHome> =>
      RemoteHomeSchema.parse(await window.api.invoke("home_get")),
  });
}
