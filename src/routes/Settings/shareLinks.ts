export const SHARE_SITE_URL = "https://zabuton-app.github.io/meguri/";

export type ShareService = "x" | "bluesky" | "reddit";

export function buildShareUrl(service: ShareService, text: string): string {
  const url = new URL(
    service === "x"
      ? "https://x.com/intent/tweet"
      : service === "bluesky"
        ? "https://bsky.app/intent/compose"
        : "https://www.reddit.com/submit",
  );

  if (service === "x") {
    url.searchParams.set("text", text);
    url.searchParams.set("url", SHARE_SITE_URL);
  } else if (service === "bluesky") {
    url.searchParams.set("text", `${text} ${SHARE_SITE_URL}`);
  } else {
    url.searchParams.set("title", text);
    url.searchParams.set("url", SHARE_SITE_URL);
  }

  return url.toString();
}
