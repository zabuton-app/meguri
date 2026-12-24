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
  // The one query worth rechecking on return to the page: it is how an
  // unshared workspace shows up. Refetching every loaded grid page would not be.
  client.setQueryDefaults(["workspaces_list"], { refetchOnWindowFocus: true });
  return client;
}
