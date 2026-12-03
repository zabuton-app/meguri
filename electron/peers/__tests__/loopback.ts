// macOS answers on 127.0.0.1 only, while Linux and Windows answer on all of
// 127.0.0.0/8. Tests that need a second local address run where there is one,
// as the host's bind-failure test does.
import net from "node:net";

async function canListen(host: string): Promise<boolean> {
  const server = net.createServer();
  const ok = await new Promise<boolean>((resolve) => {
    server.once("error", () => resolve(false));
    server.listen(0, host, () => resolve(true));
  });
  if (ok) await new Promise((r) => server.close(r));
  return ok;
}

/** Whether 127.0.0.2 and 127.0.0.3 can be used as other local addresses. */
export const OTHER_LOOPBACKS =
  (await canListen("127.0.0.2")) && (await canListen("127.0.0.3"));
