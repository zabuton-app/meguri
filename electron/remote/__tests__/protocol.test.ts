import { describe, expect, it } from "vitest";
import { REMOTE_SCHEMA_HASH, remoteSchemaHash } from "../protocol.js";

describe("protocol", () => {
  it("the remote schemas match the recorded hash", () => {
    expect(
      remoteSchemaHash(),
      "A remote channel's schema changed: bump REMOTE_PROTOCOL and update REMOTE_SCHEMA_HASH",
    ).toBe(REMOTE_SCHEMA_HASH);
  });
});
