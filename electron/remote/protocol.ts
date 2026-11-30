// The wire contract between the host and the phone client. The hash pins the
// remote channels' schemas, so a change to what a phone sends or receives
// cannot ship without a deliberate protocol bump.
import { createHash } from "node:crypto";
import { z } from "zod";
import { REMOTE_CHANNELS } from "./channels.js";

export const REMOTE_PROTOCOL = 1;

/** Recorded hash of the remote channels' schemas; update together with REMOTE_PROTOCOL. */
export const REMOTE_SCHEMA_HASH =
  "f594f4d863a27ce6ca95d089f670d522d24119efc587f54ccd1a9226196baa8f";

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
