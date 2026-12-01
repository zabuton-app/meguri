import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";

const CACHE_KEY = "meguri-phone-logo";
const PNG_PREFIX = "data:image/png;base64,";

// Only a PNG data URL is ever put in an <img src>, whatever storage or the
// host hands back.
function isLogo(v: unknown): v is string {
  return typeof v === "string" && v.startsWith(PNG_PREFIX);
}

function loadCachedLogo(): string | undefined {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return isLogo(raw) ? raw : undefined;
  } catch {
    return undefined;
  }
}

function cacheLogo(logo: string): void {
  try {
    localStorage.setItem(CACHE_KEY, logo);
  } catch {
    // Private mode or blocked storage: the logo just is not remembered.
  }
}

/** The host's picked logo, or null until it is known (the glyph shows then). */
export function useHostLogo(): string | null {
  const q = useQuery({
    queryKey: ["logo_image"],
    // logo_image is a remote-only channel, so it is not in the typed client.
    queryFn: () => window.api.invoke("logo_image"),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    // A failed call keeps the glyph and is not retried. The page always comes
    // from the host that serves the channel, so a failure is transient.
    retry: false,
    // Placeholder, not initialData: the cached logo must not count as fetched.
    placeholderData: loadCachedLogo,
  });
  const logo = isLogo(q.data) ? q.data : null;
  useEffect(() => {
    if (logo && !q.isPlaceholderData) cacheLogo(logo);
  }, [logo, q.isPlaceholderData]);
  return logo;
}
