// The wire contract between the host and its clients (a phone, another PC).
// The hash pins the remote channels' schemas, so a change to what a client
// sends or receives is never made by accident. The phone page always comes
// from the host it talks to, so the version only guards clients that do not
// (another PC's Meguri). When the hash changes: if the released version
// already shipped this protocol number, raise it; if it did not (the number
// was raised since the last release), keep it and only record the new hash.
import { createHash } from "node:crypto";
import { z } from "zod";
import { REMOTE_CHANNELS } from "./channels.js";

export const REMOTE_PROTOCOL = 2;

/** Recorded hash of the remote channels' schemas. */
export const REMOTE_SCHEMA_HASH =
  "273071817a0969cf2897f2dd2036751fb26c5fc6c8c2aa5ec3b0fd72979a29f7";

export function remoteSchemaHash(): string {
  const schemas: Record<string, { input: unknown; output: unknown }> = {};
  for (const name of Object.keys(REMOTE_CHANNELS).sort()) {
    const { input, output } =
      REMOTE_CHANNELS[name as keyof typeof REMOTE_CHANNELS];
    schemas[name] = {
      input: z.toJSONSchema(input, { unrepresentable: "any" }),
      output: z.toJSONSchema(output, { unrepresentable: "any" }),
    };
  }
  return createHash("sha256").update(JSON.stringify(schemas)).digest("hex");
}
