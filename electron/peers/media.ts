// Relays a media request for a peer's workspace to the peer's host, so the
// renderer never sees the peer's address or token.
import type http from "node:http";
import { PeerError, type PeerClient, type PeerFailure } from "./client.js";
import { forwardedHeaders, pipeAnswer } from "../remote/relay.js";

const KINDS = new Set(["thumb", "media", "frame", "waveform", "download"]);
const HOST_ID = /^[0-9a-f]+$/;
const FILE_ID = /^\d+$/;

/**
 * The upstream path is built here from checked parts: nothing of what the
 * renderer sent but the query string and three player headers reaches the
 * host. `onFailure` hears the host refusing our token and connection failures.
 */
export function relayPeerMedia(
  client: PeerClient,
  hostId: string,
  kind: string,
  fileId: string,
  search: string,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  onFailure: (failure: PeerFailure) => void = () => {},
): void {
  if (!KINDS.has(kind) || !HOST_ID.test(hostId) || !FILE_ID.test(fileId)) {
    res.writeHead(404).end();
    return;
  }
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(forwardedHeaders(req))) {
    if (typeof value === "string") headers[name] = value;
  }
  let closed = false;
  let upstream: http.IncomingMessage | null = null;
  // A closed client response must not leave the host serving into the void.
  res.on("close", () => {
    closed = true;
    if (!res.writableFinished) upstream?.destroy();
  });
  client
    .media(`/ws/${hostId}/${kind}/${fileId}${search}`, headers)
    .then((up) => {
      if (closed) {
        up.destroy();
        return;
      }
      upstream = up;
      if (up.statusCode === 401) {
        up.destroy();
        onFailure("unauthorized");
        res.writeHead(401).end();
        return;
      }
      pipeAnswer(up, res);
    })
    .catch((e: unknown) => {
      const failure = e instanceof PeerError ? e.failure : "offline";
      onFailure(failure);
      if (res.headersSent) res.destroy();
      else res.writeHead(failure === "offline" ? 504 : 502).end();
    });
}
