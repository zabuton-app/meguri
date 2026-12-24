import { describe, expect, it, vi } from "vitest";
import { NotPairedError, NotSharedError } from "../bridge";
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
});
