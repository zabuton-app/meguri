// Relays a phone's media request to the local media server, so the phone
// never learns the media server's token and the media server stays on loopback.
import http from "node:http";
import { pipeline } from "node:stream";

/** Request headers a player needs for seeking and revalidation. */
const FORWARDED = ["range", "if-none-match", "if-modified-since"] as const;

/** Upstream headers that describe the loopback hop or open the response to other origins. */
const DROPPED =
  /^(connection|keep-alive|transfer-encoding|access-control-.*)$/i;

/** The request headers a media relay passes on (a player's seek and revalidation ones only). */
export function forwardedHeaders(
  req: http.IncomingMessage,
): http.OutgoingHttpHeaders {
  const headers: http.OutgoingHttpHeaders = {};
  for (const name of FORWARDED) {
    const value = req.headers[name];
    if (value !== undefined) headers[name] = value;
  }
  return headers;
}

/** Answer `res` with an upstream response's status and the headers `keep`
 *  passes (by default all but the hop's own), then stream its body. */
export function pipeAnswer(
  up: http.IncomingMessage,
  res: http.ServerResponse,
  keep: (name: string) => boolean = (name) => !DROPPED.test(name),
): void {
  res.removeHeader("Cache-Control");
  for (const [name, value] of Object.entries(up.headers)) {
    if (value !== undefined && keep(name)) res.setHeader(name, value);
  }
  res.writeHead(up.statusCode ?? 502);
  // Tears down both sides when either ends early, so a dropped client does
  // not keep a transcode running on the host.
  pipeline(up, res, () => {});
}

export function relayMedia(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  upstreamUrl: string,
  token: string,
): void {
  const headers = { ...forwardedHeaders(req), "x-api-token": token };
  // Media is only ever loaded into a player here; opened as a page, it gets
  // no script and no access to this origin.
  res.setHeader("Content-Security-Policy", "sandbox; default-src 'none'");
  const upstream = http.request(upstreamUrl, { headers }, (up) =>
    pipeAnswer(up, res),
  );
  upstream.on("error", () => {
    if (!res.headersSent) res.writeHead(502).end();
    else res.destroy();
  });
  res.on("close", () => {
    if (!res.writableFinished) upstream.destroy();
  });
  upstream.end();
}
