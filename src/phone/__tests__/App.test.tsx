import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { focusManager } from "@tanstack/react-query";
import { REMOTE_THEME_TOKENS } from "@shared/remoteTheme";
import { App } from "../App";
import { NotPairedError, NotSharedError, selectedWorkspace } from "../bridge";

type Handler = (channel: string) => unknown;

// src/ipc/client captures window.api when it is first imported, so the stub
// is installed before that and forwards to a handler each test replaces.
const state = vi.hoisted(
  (): {
    handler: (channel: string) => unknown;
    calls: { channel: string; args: unknown }[];
  } => ({ handler: () => undefined, calls: [] }),
);
vi.hoisted(() => {
  (globalThis as unknown as { api: unknown }).api = {
    invoke: async (channel: string, args?: unknown) => {
      state.calls.push({ channel, args });
      return state.handler(channel);
    },
    on: () => () => {},
  };
});

function stubApi(handler: Handler) {
  state.handler = handler;
}

const list = (...workspaces: unknown[]) => ({ workspaces, collections: [] });
const ws = (id: string, label: string) => ({
  id,
  path: `/p/${id}`,
  label,
  active: false,
});

beforeEach(() => {
  // A phone: happy-dom's window is 1024 px, which is the tablet layout.
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  // Importing ../bridge replaced window.api with the real bridge; code that
  // reads window.api at call time (the theme query) needs the stub back.
  (globalThis as unknown as { api: unknown }).api = {
    invoke: async (channel: string, args?: unknown) => {
      state.calls.push({ channel, args });
      return state.handler(channel);
    },
    on: () => () => {},
  };
  state.calls = [];
  localStorage.clear();
  selectedWorkspace.set(null);
  history.replaceState(null, "", "/");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("phone App", () => {
  it("a single shared workspace opens without asking", async () => {
    stubApi(() => list(ws("a", "Videos")));
    render(<App />);
    expect(await screen.findByText("Videos")).toBeTruthy();
    expect(selectedWorkspace.get()).toBe("a");
    expect(
      screen.queryByRole("button", { name: "Switch workspace" }),
    ).toBeNull();
  });

  it("several shared workspaces show the picker", async () => {
    stubApi(() => list(ws("a", "Videos"), ws("b", "Photos")));
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Photos" }));
    expect(selectedWorkspace.get()).toBe("b");
    expect(
      await screen.findByRole("button", { name: "Switch workspace" }),
    ).toBeTruthy();
  });

  it("the picker's panel scrolls when the list is taller than the screen", async () => {
    // The frame is the viewport height and clips; the panel must scroll.
    stubApi(() => list(ws("a", "Videos"), ws("b", "Photos")));
    render(<App />);
    const panel = (
      await screen.findByRole("button", { name: "Photos" })
    ).closest("[data-panel]");
    expect(panel?.className).toContain("min-h-0");
    expect(panel?.className).toContain("overflow-y-auto");
  });

  it("lists All first and searches with __all__", async () => {
    stubApi(() => list(ws("__all__", "All"), ws("a", "Videos"), ws("b", "B")));
    render(<App />);
    const rows = await screen.findAllByRole("button");
    expect(rows[0].textContent).toBe("All");
    fireEvent.click(rows[0]);
    // The bridge sends the selected workspace as the request's workspaceId.
    expect(selectedWorkspace.get()).toBe("__all__");
    await waitFor(() =>
      expect(state.calls.some((c) => c.channel === "files_search")).toBe(true),
    );
  });

  it("does not auto-select All", async () => {
    stubApi(() => list(ws("__all__", "All"), ws("a", "Videos"), ws("b", "B")));
    render(<App />);
    await screen.findByText("Choose a workspace");
    expect(selectedWorkspace.get()).toBeNull();
  });

  it("falls back to the picker when All is gone", async () => {
    selectedWorkspace.set("__all__");
    stubApi(() => list(ws("a", "Videos"), ws("b", "B")));
    render(<App />);
    await screen.findByText("Choose a workspace");
    expect(selectedWorkspace.get()).toBeNull();
  });

  it("opens a row of All in its own workspace", async () => {
    selectedWorkspace.set("__all__");
    stubApi((channel) => {
      if (channel === "workspaces_list")
        return list(ws("__all__", "All"), ws("a", "Videos"), ws("b", "Beta"));
      if (channel === "files_search")
        return {
          items: [
            {
              id: 5,
              workspaceId: "b",
              relPath: "dir/clip.mp4",
              kind: "video",
              duration: 65,
              thumbStatus: "done",
              hasThumb: 1,
            },
          ],
          nextCursor: null,
        };
      if (channel === "file_get")
        return {
          id: 5,
          workspaceId: "b",
          relPath: "dir/clip.mp4",
          kind: "image",
          ext: "jpg",
          size: 1,
          width: 1,
          height: 1,
          duration: null,
          thumbStatus: "done",
          hasThumb: 1,
          tags: [],
          bookmarks: [],
          note: "",
        };
      return undefined;
    });
    const { container } = render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: /clip\.mp4/ }));
    await waitFor(() =>
      expect(state.calls.find((c) => c.channel === "file_get")?.args).toEqual({
        id: 5,
        workspaceId: "b",
      }),
    );
    // The file's top bar names its own workspace, not "All".
    expect(await screen.findByText("Beta")).toBeTruthy();
    expect(
      container.querySelector('img[src*="/ws/b/"]') ??
        container.querySelector('[src*="/ws/b/"]'),
    ).toBeTruthy();
  });

  it("a file from another workspace names its own workspace", async () => {
    selectedWorkspace.set("a");
    history.replaceState(null, "", "/?w=b&f=5");
    stubApi((channel) => {
      if (channel === "files_search") return { items: [], nextCursor: null };
      if (channel === "file_get")
        return {
          id: 5,
          workspaceId: "b",
          relPath: "dir/pic.jpg",
          kind: "image",
          ext: "jpg",
          size: 1,
          width: 1,
          height: 1,
          duration: null,
          thumbStatus: "done",
          hasThumb: 1,
          tags: [],
          bookmarks: [],
          note: "",
        };
      return list(ws("a", "Alpha"), ws("b", "Beta"));
    });
    render(<App />);
    expect(await screen.findByText("pic.jpg")).toBeTruthy();
    expect(await screen.findByText("Beta")).toBeTruthy();
  });

  it("nothing shared explains what to do", async () => {
    stubApi(() => list());
    render(<App />);
    expect(await screen.findByText(/Nothing is shared yet/)).toBeTruthy();
  });

  it("a 401 shows the not-paired screen", async () => {
    stubApi(() => {
      throw new NotPairedError("Not paired");
    });
    render(<App />);
    expect(await screen.findByText(/This phone is not paired/)).toBeTruthy();
  });

  it("a remembered workspace the host stopped sharing returns to the picker", async () => {
    selectedWorkspace.set("gone");
    stubApi(() => ({ workspaces: [ws("a", "Videos"), ws("b", "Photos")] }));
    render(<App />);
    expect(await screen.findByRole("button", { name: "Photos" })).toBeTruthy();
    expect(selectedWorkspace.get()).toBeNull();
  });

  it("a remembered workspace that was the only one left is replaced", async () => {
    selectedWorkspace.set("gone");
    stubApi(() => ({ workspaces: [ws("a", "Videos")] }));
    render(<App />);
    expect(await screen.findByText("Videos")).toBeTruthy();
    expect(selectedWorkspace.get()).toBe("a");
  });

  it("a NotSharedError from workspaces_list (QueryCache path) returns to the picker", async () => {
    selectedWorkspace.set("gone");
    let calls = 0;
    stubApi(() => {
      if (calls++ === 0) throw new NotSharedError("Not shared");
      return list(ws("a", "Videos"), ws("b", "Photos"));
    });
    render(<App />);
    expect(await screen.findByRole("button", { name: "Photos" })).toBeTruthy();
    expect(selectedWorkspace.get()).toBeNull();
  });

  it("a files_search that is no longer shared returns to the picker", async () => {
    selectedWorkspace.set("a");
    let shared = true;
    stubApi((channel) => {
      if (channel === "files_search") {
        if (shared) {
          shared = false;
          throw new NotSharedError("Not shared");
        }
        return { items: [], nextCursor: null };
      }
      // The host drops a workspace it stops sharing from the list too.
      return shared
        ? list(ws("a", "Videos"), ws("b", "Photos"))
        : list(ws("b", "Photos"), ws("c", "Music"));
    });
    render(<App />);
    expect(await screen.findByRole("button", { name: "Photos" })).toBeTruthy();
    expect(selectedWorkspace.get()).toBeNull();
  });

  it("a shared workspace the host cannot open offers a retry, not a loop", async () => {
    selectedWorkspace.set("a");
    const calls: Record<string, number> = {};
    stubApi((channel) => {
      calls[channel] = (calls[channel] ?? 0) + 1;
      if (channel === "files_search") throw new NotSharedError("Not shared");
      return list(ws("a", "Videos"));
    });
    render(<App />);
    expect(await screen.findByRole("button", { name: "Retry" })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 100));
    expect(calls.files_search).toBe(1);
    expect(selectedWorkspace.get()).toBe("a");
  });

  it("a failed recheck on return keeps the library on screen", async () => {
    let fail = false;
    stubApi((channel) => {
      if (channel === "files_search") return { items: [], nextCursor: null };
      if (fail) throw new Error("HTTP 503");
      return list(ws("a", "Videos"), ws("b", "Photos"));
    });
    selectedWorkspace.set("a");
    render(<App />);
    expect(await screen.findByText("Videos")).toBeTruthy();
    fail = true;
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await new Promise((r) => setTimeout(r, 1500));
    expect(screen.getByText("Videos")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a file left open when the workspace is lost is not opened in the next one", async () => {
    selectedWorkspace.set("gone");
    history.replaceState(null, "", "/?f=5");
    stubApi(() => list(ws("a", "Videos"), ws("b", "Photos")));
    render(<App />);
    expect(await screen.findByRole("button", { name: "Photos" })).toBeTruthy();
    expect(location.search).toBe("");
  });

  it("another error offers a retry", async () => {
    let calls = 0;
    stubApi((channel) => {
      if (channel === "theme_get") return null;
      if (calls++ < 2) throw new Error("HTTP 503");
      return list(ws("a", "Videos"));
    });
    render(<App />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Retry" }, { timeout: 3000 }),
    );
    expect(await screen.findByText("Videos")).toBeTruthy();
  });

  it("/pair shows the pair page", async () => {
    history.replaceState(null, "", "/pair#abc");
    stubApi(() => list());
    render(<App />);
    expect(await screen.findByText("Pair this phone")).toBeTruthy();
  });

  it("keeps the host's background on <html> after ThemeProvider paints", async () => {
    const t = {
      appearance: "dark",
      vars: Object.fromEntries(REMOTE_THEME_TOKENS.map((k) => [k, "#123456"])),
    };
    localStorage.setItem("meguri-phone-theme", JSON.stringify(t));
    document.documentElement.style.backgroundColor = "";
    stubApi(() => list(ws("a", "Videos")));
    render(<App />);
    expect(await screen.findByText("Videos")).toBeTruthy();
    expect(document.documentElement.style.backgroundColor).toBe("#123456");
  });

  it("does not ask for the theme while pairing", async () => {
    history.replaceState(null, "", "/pair#abc");
    const calls: string[] = [];
    stubApi((channel) => {
      calls.push(channel);
      return list();
    });
    render(<App />);
    expect(await screen.findByText("Pair this phone")).toBeTruthy();
    await new Promise((r) => setTimeout(r, 50));
    expect(calls).not.toContain("theme_get");
  });

  it("asks for the theme once paired", async () => {
    const calls: string[] = [];
    stubApi((channel) => {
      calls.push(channel);
      return list(ws("a", "Videos"));
    });
    render(<App />);
    expect(await screen.findByText("Videos")).toBeTruthy();
    await waitFor(() => expect(calls).toContain("theme_get"));
  });

  it("returning to the page rechecks the shared workspaces but not the files", async () => {
    const calls: Record<string, number> = {};
    stubApi((channel) => {
      calls[channel] = (calls[channel] ?? 0) + 1;
      if (channel === "files_search") return { items: [], nextCursor: null };
      return list(ws("a", "Videos"));
    });
    render(<App />);
    expect(await screen.findByText("Videos")).toBeTruthy();
    await waitFor(() => expect(calls.files_search).toBe(1));
    const listCalls = calls.workspaces_list;
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await waitFor(() => expect(calls.workspaces_list).toBe(listCalls + 1));
    await new Promise((r) => setTimeout(r, 50));
    expect(calls.files_search).toBe(1);
  });

  it("a loading line shows while the workspaces load", async () => {
    stubApi(() => new Promise(() => {}));
    render(<App />);
    expect(await screen.findByText("Loading…")).toBeTruthy();
  });
});
