import { describe, expect, it, vi } from "vitest";
import { QueryObserver, focusManager } from "@tanstack/react-query";
import { NotPairedError, NotSharedError, selectedWorkspace } from "../bridge";
import { createPhoneQueryClient } from "../queryClient";

const fail = (
  client: ReturnType<typeof createPhoneQueryClient>,
  error: Error,
) =>
  client
    .getMutationCache()
    .build(client, { mutationFn: () => Promise.reject(error) })
    .execute(undefined)
    .catch(() => {});

describe("createPhoneQueryClient", () => {
  it("reports not paired when an edit is answered 401", async () => {
    const onNotPaired = vi.fn();
    const client = createPhoneQueryClient(onNotPaired);
    await fail(client, new Error("HTTP 500"));
    expect(onNotPaired).not.toHaveBeenCalled();
    await fail(client, new NotPairedError("Not paired"));
    expect(onNotPaired).toHaveBeenCalledTimes(1);
  });

  it("rechecks the workspaces when an edit is answered 404", async () => {
    const client = createPhoneQueryClient(vi.fn());
    client.setQueryData(["workspaces_list"], {});
    await fail(client, new NotSharedError("Not shared"));
    expect(client.getQueryState(["workspaces_list"])?.isInvalidated).toBe(true);
  });

  it("sends Home to All, or to the one workspace that is shared", async () => {
    const client = createPhoneQueryClient(vi.fn());
    const read = (...ids: string[]) =>
      client.fetchQuery({
        queryKey: ["workspaces_list"],
        queryFn: async () => ({ workspaces: ids.map((id) => ({ id })) }),
      });
    const search = ["files_search", "__home__", {}];
    await read("__all__", "a", "b");
    expect(selectedWorkspace.homeScope()).toBe("__all__");
    client.setQueryData(search, {});
    await read("a");
    expect(selectedWorkspace.homeScope()).toBe("a");
    // What is on screen came from the other.
    expect(client.getQueryState(search)?.isInvalidated).toBe(true);
    await read();
    expect(selectedWorkspace.homeScope()).toBeNull();
  });

  // How a stylesheet that broke the page is taken back: off on the desktop,
  // then a return to this page.
  it("rechecks the desktop's look on return to the page", async () => {
    const client = createPhoneQueryClient(vi.fn());
    client.mount();
    const queryFn = vi.fn(async () => null);
    const stop = new QueryObserver(client, {
      queryKey: ["theme_css_get"],
      queryFn,
      staleTime: Infinity,
    }).subscribe(() => {});
    await vi.waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(client.isFetching()).toBe(0));
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await vi.waitFor(() => expect(queryFn).toHaveBeenCalledTimes(2));
    stop();
    client.unmount();
    focusManager.setFocused(undefined);
  });
});
