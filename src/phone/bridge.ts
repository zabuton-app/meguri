// The phone's stand-in for the preload's window.api: the shared renderer code
// calls window.api.invoke, and here that becomes an HTTP call to the host.
// main.tsx imports this first so the bridge exists before anything reads it.
import { HOME_ID } from "@shared/workspaceIds";
import type { Bridge } from "@/ipc/client";

export class NotPairedError extends Error {}
export class NotSharedError extends Error {}
/** Any other answer that is not a success, with its status. */
export class HttpError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

export interface RemoteBridgeDeps {
  fetch: typeof fetch;
  origin: string;
  workspaceId: () => string | null;
}

function inputWorkspaceId(args: unknown): string | undefined {
  if (typeof args !== "object" || args === null) return undefined;
  const id = (args as { workspaceId?: unknown }).workspaceId;
  return typeof id === "string" ? id : undefined;
}

// appName and appGlyph are what the desktop preload hands down; the phone
// has no main process to ask, so the shared code gets them from here.
export function createRemoteBridge(
  deps: RemoteBridgeDeps,
): Bridge & { appName: string; appGlyph: string } {
  return {
    appName: "Meguri",
    appGlyph: "巡",
    async invoke<T = unknown>(channel: string, args?: unknown): Promise<T> {
      if (channel === "app_status") {
        // The phone has no scan root or init phase of its own.
        return {
          root: null,
          ready: true,
          initError: null,
          initErrorKind: null,
          mediaBase: deps.origin,
          workspaceId: deps.workspaceId(),
          devMode: false,
        } as T;
      }
      const res = await deps.fetch(`/api/call/${channel}`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-Meguri": "1" },
        // The last one is sent as the page goes away, and must outlive it.
        ...(channel === "file_save_position" && { keepalive: true }),
        body: JSON.stringify({
          // A call about one file names its workspace; the host refuses a body
          // workspace that differs from the input's. Otherwise (a search, which
          // may span all) it is the selected one.
          workspaceId:
            inputWorkspaceId(args) ?? deps.workspaceId() ?? undefined,
          input: args,
        }),
      });
      if (res.status === 401) throw new NotPairedError("Not paired");
      if (res.status === 404) throw new NotSharedError("Not shared");
      // Status only: a response body could carry paths from the host.
      if (!res.ok) throw new HttpError(res.status);
      return (await res.json()) as T;
    },
    on: () => () => {},
    addDroppedWorkspace: () =>
      Promise.reject(new Error("Not available on the phone")),
  };
}

const WORKSPACE_KEY = "meguri-phone-workspace";

// localStorage only seeds the value (and keeps it for the next visit): the
// bridge and the UI read this one variable, so another tab's change cannot
// make a request go to a workspace the screen is not showing.
let current: string | null = (() => {
  try {
    return localStorage.getItem(WORKSPACE_KEY);
  } catch {
    return null;
  }
})();

// Home is no workspace to the host: what its calls go to instead.
let homeScope: string | null = null;

export const selectedWorkspace = {
  get(): string | null {
    return current;
  },
  set(id: string | null): void {
    current = id;
    try {
      if (id === null) localStorage.removeItem(WORKSPACE_KEY);
      else localStorage.setItem(WORKSPACE_KEY, id);
    } catch {
      // Private mode: the choice just is not remembered.
    }
  },
  /** The workspace calls go to: the selected one, except on Home. */
  scope(): string | null {
    return current === HOME_ID ? homeScope : current;
  },
  homeScope(): string | null {
    return homeScope;
  },
  setHomeScope(id: string | null): void {
    homeScope = id;
  },
};

(window as unknown as { api: Bridge }).api = createRemoteBridge({
  fetch: window.fetch.bind(window),
  origin: location.origin,
  workspaceId: () => selectedWorkspace.scope(),
});
