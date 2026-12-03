// The wire contract between the host and the phone client. The hash pins the
// remote channels' schemas, so a change to what a phone sends or receives is
// never made by accident. The phone page always comes from the host it talks
// to, so the version only guards clients that do not: once a release has
// shipped it, raise it whenever the hash changes. Until then it stays 1.
import { createHash } from "node:crypto";
import { z } from "zod";
import { REMOTE_CHANNELS } from "./channels.js";

export const REMOTE_PROTOCOL = 1;

/** Recorded hash of the remote channels' schemas. */
export const REMOTE_SCHEMA_HASH =
  "2d11c2f80321869722996e30acfae0c5c231a4fa66ef8e38229ab9cd3eab152a";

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
