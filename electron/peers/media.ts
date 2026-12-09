// Relays a media request for a peer's workspace to the peer's host, so the
// renderer never sees the peer's address or token.
import type http from "node:http";
import { PeerError, type PeerClient, type PeerFailure } from "./client.js";
import { forwardedHeaders, pipeAnswer } from "../remote/relay.js";
import { isMediaContentType } from "../core/server.js";

const KINDS = new Set(["thumb", "media", "frame", "waveform", "download"]);
const HOST_ID = /^[0-9a-f]+$/;
const FILE_ID = /^\d+$/;
/** The host is another PC: only what a player needs of its answer goes on. */
const ANSWER_HEADERS = new Set([
  "content-type",
  "content-length",
  "content-range",
  "accept-ranges",
  "etag",
  "last-modified",
  "cache-control",
  "content-disposition",
]);

/**
 * The path on the host for one of its files, from checked parts; null when a
 * part is not one the host serves.
 */
export function peerMediaPath(
  hostId: string,
  kind: string,
  fileId: string,
  search = "",
): string | null {
  if (!KINDS.has(kind) || !HOST_ID.test(hostId) || !FILE_ID.test(fileId))
    return null;
  return `/ws/${hostId}/${kind}/${fileId}${search}`;
}

/**
 * The upstream path is built here from checked parts: nothing of what the
 * renderer sent but the query string and three player headers reaches the
 * host. `onFailure` hears every failure to get an answer (the monitor decides
 * which say anything about the peer); a failure relaying an answer is not one.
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
  const upstreamPath = peerMediaPath(hostId, kind, fileId, search);
  if (!upstreamPath) {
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
  const answer = (up: http.IncomingMessage) => {
    if (closed) {
      up.destroy();
      return;
    }
    upstream = up;
    const status = up.statusCode ?? 502;
    if (status === 401) {
      up.destroy();
      onFailure("unauthorized");
      res.writeHead(401).end();
      return;
    }
    // A redirect would send the player somewhere the host chose; a 304 is
    // the answer to a revalidation the player asked for.
    if (status >= 300 && status < 400 && status !== 304) {
      up.destroy();
      res.writeHead(502).end();
      return;
    }
    // The host picks these headers. A type that can run script, opened as a
    // page, would run on this PC's origins, so only the media server's own
    // types go on, and a disposition only as a download's attachment.
    if (status !== 304) {
      const type = up.headers["content-type"];
      up.headers["content-type"] = isMediaContentType(type)
        ? type
        : "application/octet-stream";
    }
    const disposition = up.headers["content-disposition"];
    if (kind !== "download") delete up.headers["content-disposition"];
    else if (!/^attachment(;|$)/i.test(disposition ?? ""))
      up.headers["content-disposition"] = "attachment";
    pipeAnswer(up, res, (name) => ANSWER_HEADERS.has(name));
  };
  client.media(upstreamPath, headers).then(
    (up) => {
      try {
        answer(up);
      } catch {
        // Relaying went wrong here (a header Node will not send on): the
        // host answered, so this says nothing about it.
        up.destroy();
        if (res.headersSent) res.destroy();
        else res.writeHead(502).end();
      }
    },
    (e: unknown) => {
      // Anything but a PeerError is a fault here, which says nothing about the host.
      const failure = e instanceof PeerError ? e.failure : null;
      if (failure) onFailure(failure);
      if (res.headersSent) res.destroy();
      else
        res
          .writeHead(failure === "offline" || failure === "timeout" ? 504 : 502)
          .end();
    },
  );
}
