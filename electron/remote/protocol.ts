// The wire contract between the host and its clients (a phone, another PC).
// The hash pins the remote channels' schemas, so a change to what a client
// sends or receives is never made by accident. The phone page always comes
// from the host it talks to, so the version only guards clients that do not
// (another PC's Meguri). The phone-only channels are left out of the hash for the
// same reason. When the hash changes: if the released version
// already shipped this protocol number, raise it; if it did not (the number
// was raised since the last release), keep it and only record the new hash.
import { createHash } from "node:crypto";
import { z } from "zod";
import { REMOTE_CHANNELS } from "./channels.js";

export const REMOTE_PROTOCOL = 4;

/** Recorded hash of the remote channels' schemas. */
export const REMOTE_SCHEMA_HASH =
  "485ee5bf0c62aaab61a3bb51958bb8e2a9edae06893d5454f8cb30051458d982";

export function remoteSchemaHash(): string {
  const schemas: Record<string, { input: unknown; output: unknown }> = {};
  for (const name of Object.keys(REMOTE_CHANNELS).sort()) {
    const entry = REMOTE_CHANNELS[name as keyof typeof REMOTE_CHANNELS];
    if ("write" in entry || "phoneOnly" in entry) continue;
    const { input, output } = entry;
    schemas[name] = {
      input: z.toJSONSchema(input, { unrepresentable: "any" }),
      output: z.toJSONSchema(output, { unrepresentable: "any" }),
    };
  }
  return createHash("sha256").update(JSON.stringify(schemas)).digest("hex");
}
