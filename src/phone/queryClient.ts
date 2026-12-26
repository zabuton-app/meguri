import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { NotPairedError, NotSharedError } from "./bridge";

/** The phone app's client. `onNotPaired` runs when the host answers a call or
 *  an edit that this phone is not (or no longer) paired. */
export function createPhoneQueryClient(onNotPaired: () => void): QueryClient {
  const onError = (error: unknown) => {
    if (error instanceof NotPairedError) onNotPaired();
    // Recheck the list: Library leaves a workspace that is no longer on
    // it. One still listed (shared but the host cannot open it, such as
    // an unplugged drive) keeps its retry instead of bouncing through
    // the picker and back.
    else if (error instanceof NotSharedError)
      void client.invalidateQueries({ queryKey: ["workspaces_list"] });
  };
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: false,
        retry: (count, error) =>
          !(
            error instanceof NotPairedError || error instanceof NotSharedError
          ) && count < 1,
      },
    },
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
  });
  // Rechecked on return to the page: the list, which is how an unshared
  // workspace shows up, and the look, which may have been changed (or a
  // stylesheet that broke this page turned off) on the desktop. "always", since
  // the look never goes stale by itself. Refetching every loaded grid page
  // would not be worth it.
  client.setQueryDefaults(["workspaces_list"], { refetchOnWindowFocus: true });
  for (const key of ["theme_get", "theme_css_get"])
    client.setQueryDefaults([key], { refetchOnWindowFocus: "always" });
  return client;
}
