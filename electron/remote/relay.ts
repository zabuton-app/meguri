// Relays a phone's media request to the local media server, so the phone
// never learns the media server's token and the media server stays on loopback.
import http from "node:http";
import { pipeline } from "node:stream";

/** Request headers a player needs for seeking and revalidation. */
const FORWARDED = ["range", "if-none-match", "if-modified-since"] as const;

/** Upstream headers that describe the loopback hop or open the response to other origins. */
const DROPPED =
  /^(connection|keep-alive|transfer-encoding|access-control-.*)$/i;

export function relayMedia(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  upstreamUrl: string,
  token: string,
): void {
  const headers: http.OutgoingHttpHeaders = { "x-api-token": token };
  for (const name of FORWARDED) {
    const value = req.headers[name];
    if (value !== undefined) headers[name] = value;
  }
  const upstream = http.request(upstreamUrl, { headers }, (up) => {
    res.removeHeader("Cache-Control");
    for (const [name, value] of Object.entries(up.headers)) {
      if (value !== undefined && !DROPPED.test(name))
        res.setHeader(name, value);
    }
    res.writeHead(up.statusCode ?? 502);
    // Tears down both sides when either ends early, so a dropped phone does
    // not keep a transcode running on the host.
    pipeline(up, res, () => {});
  });
  upstream.on("error", () => {
    if (!res.headersSent) res.writeHead(502).end();
    else res.destroy();
  });
  res.on("close", () => {
    if (!res.writableFinished) upstream.destroy();
  });
  upstream.end();
}
