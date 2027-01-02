import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { ALL_ID, HOME_ID } from "@shared/workspaceIds";
import { NotPairedError, NotSharedError, selectedWorkspace } from "./bridge";

/** What Home's searches go to: All, which the host has only while it shares
 *  several workspaces, else the one it shares. */
export function homeScopeOf(
  workspaces: readonly { id: string }[],
): string | null {
  return (
    workspaces.find((w) => w.id === ALL_ID)?.id ?? workspaces.at(0)?.id ?? null
  );
}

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
    queryCache: new QueryCache({
      onError,
      // Here, so that every read of the list counts, before anything renders it.
      onSuccess: (data, query) => {
        if (query.queryKey[0] !== "workspaces_list") return;
        const before = selectedWorkspace.homeScope();
        const scope = homeScopeOf(
          (data as { workspaces: { id: string }[] }).workspaces,
        );
        selectedWorkspace.setHomeScope(scope);
        if (before && before !== scope)
          void client.invalidateQueries({
            queryKey: ["files_search", HOME_ID],
          });
      },
    }),
    mutationCache: new MutationCache({ onError }),
  });
  // Rechecked on return to the page: the list, which is how an unshared
  // workspace shows up, and the look, which may have been changed (or a
  // stylesheet that broke this page turned off) on the desktop, as may Home's
  // settings. "always", since none of these goes stale by itself. Refetching
  // every loaded grid page would not be worth it.
  client.setQueryDefaults(["workspaces_list"], { refetchOnWindowFocus: true });
  // Home's are one short page each, and what was opened on the desktop moves on.
  client.setQueryDefaults(["files_search", HOME_ID], {
    refetchOnWindowFocus: true,
  });
  for (const key of ["theme_get", "theme_css_get", "home_get"])
    client.setQueryDefaults([key], { refetchOnWindowFocus: "always" });
  return client;
}
