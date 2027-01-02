import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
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
import { applyCachedTheme, setAppearance } from "../theme";

type Handler = (channel: string, args?: unknown) => unknown;

// src/ipc/client captures window.api when it is first imported, so the stub
// is installed before that and forwards to a handler each test replaces.
const state = vi.hoisted(
  (): {
    handler: Handler;
    calls: { channel: string; args: unknown }[];
  } => ({ handler: () => undefined, calls: [] }),
);
vi.hoisted(() => {
  (globalThis as unknown as { api: unknown }).api = {
    invoke: async (channel: string, args?: unknown) => {
      state.calls.push({ channel, args });
      return state.handler(channel, args);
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
      return state.handler(channel, args);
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
  setAppearance("system");
  vi.restoreAllMocks();
});

// The search's rows and a file_get answer for any of them.
const row = (id: number, workspaceId = "a") => ({
  id,
  workspaceId,
  relPath: `dir/file${id}${workspaceId}.jpg`,
  kind: "image",
  ext: "jpg",
  duration: null,
  thumbStatus: "done",
  hasThumb: 1,
});
const detail = (id: number, workspaceId: string) => ({
  ...row(id, workspaceId),
  size: 1,
  width: 1,
  height: 1,
  tags: [],
  bookmarks: [],
  note: "",
});
function serveRows(
  pages: Record<number, { items: unknown[]; nextCursor: number | null }>,
  workspaces = [ws("a", "Videos")],
) {
  stubApi((channel, args) => {
    if (channel === "workspaces_list") return list(...workspaces);
    if (channel === "files_search") {
      const cursor = (args as { query: { cursor?: number } }).query.cursor ?? 0;
      return pages[cursor] ?? { items: [], nextCursor: null };
    }
    if (channel === "file_get") {
      const a = args as { id: number; workspaceId: string };
      return detail(a.id, a.workspaceId);
    }
    return undefined;
  });
}
const twoPages = {
  0: { items: [row(1), row(2)], nextCursor: 2 },
  2: { items: [row(3)], nextCursor: null },
};
const fileGets = () =>
  state.calls
    .filter((c) => c.channel === "file_get")
    .map((c) => c.args as { id: number; workspaceId: string });

const at = (clientX: number) => ({
  clientX,
  clientY: 300,
  pointerId: 1,
  isPrimary: true,
});
async function swipe(el: Element, dx: number) {
  await act(async () => {
    fireEvent.pointerDown(el, at(300));
    fireEvent.pointerMove(el, at(300 + dx / 2));
    fireEvent.pointerMove(el, at(300 + dx));
    fireEvent.pointerUp(el, at(300 + dx));
  });
}
// The open file's name, in its details.
const openName = (name: string) =>
  screen.findByText(name, { selector: "[data-library] ~ * *" });
// The open file's media box, which takes the swipe.
const mediaBox = () =>
  document.querySelector<HTMLElement>("[data-library] ~ * [data-stage]")!;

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

  const home = {
    show: true,
    startOnHome: false,
    resumePlayback: true,
    unreadable: [],
    layout: null,
    collections: [],
  };
  const buttons = () => screen.getAllByRole("button").map((b) => b.textContent);

  it("the picker lists Home first while the desktop shows it", async () => {
    stubApi((channel) =>
      channel === "home_get"
        ? home
        : list(ws("__all__", "All"), ws("a", "Videos"), ws("b", "Photos")),
    );
    render(<App />);
    await screen.findByRole("button", { name: "Home" });
    expect(buttons()).toEqual(["Home", "All", "Videos", "Photos"]);
  });

  it("the picker leaves Home out when it is off, and when it cannot be read", async () => {
    for (const answer of [
      () => ({ ...home, show: false }),
      () => {
        throw new Error("HTTP 500");
      },
    ]) {
      stubApi((channel) =>
        channel === "home_get"
          ? answer()
          : list(ws("a", "Videos"), ws("b", "Photos")),
      );
      render(<App />);
      await screen.findByRole("button", { name: "Photos" });
      expect(buttons()).toEqual(["Videos", "Photos"]);
      cleanup();
    }
  });

  it("a single shared workspace opens without asking, with Home beside it", async () => {
    stubApi((channel) =>
      channel === "home_get" ? home : list(ws("a", "Videos")),
    );
    render(<App />);
    expect(
      await screen.findByRole("button", { name: "Switch workspace" }),
    ).toBeTruthy();
    expect(selectedWorkspace.get()).toBe("a");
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

  it("carries the desktop's part names, and hides under an open file", async () => {
    selectedWorkspace.set("a");
    stubApi((channel) => {
      if (channel === "files_search")
        return {
          items: [
            {
              id: 5,
              workspaceId: "a",
              relPath: "pic.jpg",
              kind: "image",
              size: 1,
              thumbStatus: "done",
              hasThumb: 1,
            },
          ],
          nextCursor: null,
        };
      if (channel === "workspaces_list") return list(ws("a", "Alpha"));
      if (channel === "workspace_stats")
        return { fileCount: 1, lastScanAt: null };
      return undefined;
    });
    const { container } = render(<App />);
    const row = await screen.findByRole("button", { name: /pic\.jpg/ });
    expect(row.dataset.slot).toMatch(/^media-(row|card)$/);
    for (const slot of [
      "title-bar",
      "filter-bar",
      "search-trigger",
      "content-panel",
    ])
      expect(
        container.querySelector(`[data-slot="${slot}"]`),
        slot,
      ).toBeTruthy();
    // Inside the panel, whose corners round it: on the frame, a theme's
    // background for it was a square strip.
    const panel = container.querySelector('[data-slot="content-panel"]')!;
    await waitFor(() =>
      expect(panel.lastElementChild?.getAttribute("data-slot")).toBe(
        "status-bar",
      ),
    );
    expect(panel.className).toContain("overflow-hidden");
    // The search's icon is inside the part, so a theme's filter on it cannot
    // draw the field over the icon.
    expect(
      container.querySelector('[data-slot="search-trigger"] svg'),
    ).toBeTruthy();
    const library = container.querySelector("[data-library]")!;
    expect(library.className).not.toContain("invisible");
    fireEvent.click(row);
    // A theme may clear the file screen's background (the frame's color).
    await waitFor(() => expect(library.className).toContain("invisible"));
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

  it("media the host refuses leads to the not-paired screen once it says so", async () => {
    let paired = true;
    const calls: string[] = [];
    stubApi((channel) => {
      calls.push(channel);
      if (!paired) throw new NotPairedError("Not paired");
      if (channel === "files_search") return { items: [], nextCursor: null };
      return list(ws("a", "Videos"));
    });
    render(<App />);
    expect(await screen.findByText("Videos")).toBeTruthy();
    // Revoked on the desktop: the next thumbnail the browser loads gets 401,
    // which only an error event on the element shows.
    paired = false;
    const img = document.createElement("img");
    img.src = "/ws/a/thumb/1";
    document.body.appendChild(img);
    img.dispatchEvent(new Event("error"));
    expect(await screen.findByText(/This phone is not paired/)).toBeTruthy();
    img.remove();
  });

  it("a broken image from elsewhere asks the host nothing", async () => {
    // Start in Library: the picker's auto-selection would mount another
    // useEntries observer and refetch the stale workspaces_list query.
    selectedWorkspace.set("a");
    const calls: string[] = [];
    stubApi((channel) => {
      calls.push(channel);
      if (channel === "files_search") return { items: [], nextCursor: null };
      return list(ws("a", "Videos"));
    });
    render(<App />);
    expect(await screen.findByText("Videos")).toBeTruthy();
    // Only the re-check counts: the start-up's other requests (the theme, the
    // first page) may still be arriving on a slow machine.
    const lists = () => calls.filter((c) => c === "workspaces_list").length;
    const before = lists();
    const img = document.createElement("img");
    img.src = "/assets/logo.png";
    document.body.appendChild(img);
    img.dispatchEvent(new Event("error"));
    await new Promise((r) => setTimeout(r, 50));
    expect(lists()).toBe(before);
    img.remove();
  });

  it("a remembered workspace the host stopped sharing returns to the picker", async () => {
    selectedWorkspace.set("gone");
    stubApi(() => list(ws("a", "Videos"), ws("b", "Photos")));
    render(<App />);
    expect(await screen.findByRole("button", { name: "Photos" })).toBeTruthy();
    expect(selectedWorkspace.get()).toBeNull();
  });

  it("a remembered workspace that was the only one left is replaced", async () => {
    selectedWorkspace.set("gone");
    stubApi(() => list(ws("a", "Videos")));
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
      if (channel === "theme_get" || channel === "theme_css_get") return null;
      if (channel === "host_get" || channel === "home_get")
        throw new NotSharedError("Not shared");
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

  it("keeps the host's background on <html> once rendered, and when one is picked", async () => {
    const vars = Object.fromEntries(
      REMOTE_THEME_TOKENS.map((k) => [k, "#123456"]),
    );
    const t = {
      light: { appearance: "light", vars },
      dark: { appearance: "dark", vars },
    };
    localStorage.setItem("meguri-phone-theme", JSON.stringify(t));
    document.documentElement.style.backgroundColor = "";
    stubApi(() => list(ws("a", "Videos")));
    // As main.tsx does before the first render.
    applyCachedTheme();
    render(<App />);
    expect(await screen.findByText("Videos")).toBeTruthy();
    expect(document.documentElement.style.backgroundColor).toBe("#123456");
    act(() => setAppearance("dark"));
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

  describe("stepping through the list", () => {
    beforeEach(() => selectedWorkspace.set("a"));

    it("a left swipe on the file opens the next row and replaces the history entry", async () => {
      serveRows(twoPages);
      render(<App />);
      fireEvent.click(await screen.findByRole("button", { name: /file1a/ }));
      await openName("file1a.jpg");
      const length = history.length;
      await swipe(mediaBox(), -200);
      await waitFor(() =>
        expect(fileGets().at(-1)).toEqual({ id: 2, workspaceId: "a" }),
      );
      await openName("file2a.jpg");
      expect(history.length).toBe(length);
      expect(location.search).toBe("?w=a&f=2");
    });

    it("back after swiping returns to the list", async () => {
      serveRows(twoPages);
      render(<App />);
      fireEvent.click(await screen.findByRole("button", { name: /file1a/ }));
      await openName("file1a.jpg");
      await swipe(mediaBox(), -200);
      await openName("file2a.jpg");
      fireEvent.click(await screen.findByRole("button", { name: "Back" }));
      await waitFor(() =>
        expect(
          screen.getByRole("button", { name: /file2a/ }).closest("[inert]"),
        ).toBeNull(),
      );
      expect(
        screen.queryByText("file2a.jpg", { selector: "[data-library] ~ * *" }),
      ).toBeNull();
      expect(location.search).toBe("");
    });

    it("the last loaded row loads the next page before stepping", async () => {
      serveRows(twoPages);
      render(<App />);
      fireEvent.click(await screen.findByRole("button", { name: /file2a/ }));
      await openName("file2a.jpg");
      const length = history.length;
      await swipe(mediaBox(), -200);
      await waitFor(() =>
        expect(fileGets().at(-1)).toEqual({ id: 3, workspaceId: "a" }),
      );
      expect(history.length).toBe(length);
      expect(
        state.calls.some(
          (c) =>
            c.channel === "files_search" &&
            (c.args as { query: { cursor?: number } }).query.cursor === 2,
        ),
      ).toBe(true);
      expect(location.search).toBe("?w=a&f=3");
    });

    it("back after stepping from a linked file still stays in Meguri", async () => {
      history.replaceState(null, "", "/?w=a&f=1");
      serveRows(twoPages);
      render(<App />);
      await screen.findByRole("button", { name: /file2a/, hidden: true });
      await openName("file1a.jpg");
      await swipe(mediaBox(), -200);
      await openName("file2a.jpg");
      // No list entry was pushed, so going back would leave Meguri.
      const leave = vi.spyOn(history, "back");
      fireEvent.click(await screen.findByRole("button", { name: "Back" }));
      await waitFor(() =>
        expect(
          screen.getByRole("button", { name: /file2a/ }).closest("[inert]"),
        ).toBeNull(),
      );
      expect(leave).not.toHaveBeenCalled();
      expect(
        screen.queryByText("file2a.jpg", {
          selector: "[data-library] ~ * *",
        }),
      ).toBeNull();
      expect(location.search).toBe("");
    });

    it("only the media box moves, and nothing outside it slides sideways", async () => {
      serveRows(twoPages);
      const { container } = render(<App />);
      fireEvent.click(await screen.findByRole("button", { name: /file1a/ }));
      await openName("file1a.jpg");
      const box = mediaBox();
      await act(async () => {
        fireEvent.pointerDown(box, at(300));
        fireEvent.pointerMove(box, at(250));
        fireEvent.pointerMove(box, at(200));
      });
      expect(box.querySelector<HTMLElement>("[style]")?.style.transform).toBe(
        "translateX(-100px)",
      );
      for (let el = box.parentElement; el; el = el.parentElement)
        expect(el.style.transform).toBe("");
      // Nothing outside the box moves, so the scrollers need no sideways clip.
      const scroller =
        container.querySelector<HTMLElement>("[data-library] + *")!;
      expect(scroller.className).not.toContain("overflow-x-hidden");
      await act(async () => {
        fireEvent.pointerUp(box, at(200));
      });
      await openName("file2a.jpg");
      for (const el of scroller.querySelectorAll<HTMLElement>("*"))
        expect(el.style.transform).toBe("");
    });

    it("a step scrolls the file screen to the top", async () => {
      serveRows(twoPages);
      const { container } = render(<App />);
      fireEvent.click(await screen.findByRole("button", { name: /file1a/ }));
      await openName("file1a.jpg");
      const scroller =
        container.querySelector<HTMLElement>("[data-library] + *")!;
      scroller.scrollTop = 300;
      await swipe(mediaBox(), -200);
      await openName("file2a.jpg");
      expect(scroller.scrollTop).toBe(0);
    });

    it("a key step during a swipe's slide is not stepped past", async () => {
      serveRows({ 0: { items: [row(1), row(2), row(3)], nextCursor: null } });
      render(<App />);
      fireEvent.click(await screen.findByRole("button", { name: /file1a/ }));
      await openName("file1a.jpg");
      await swipe(mediaBox(), -200);
      // The swipe slides on before it steps; a key gets there first.
      fireEvent.keyDown(window, { key: "ArrowRight" });
      await openName("file2a.jpg");
      await act(() => new Promise((r) => setTimeout(r, 300)));
      expect(fileGets().at(-1)).toEqual({ id: 2, workspaceId: "a" });
    });

    it("a swipe still steps when its file arrives during the slide", async () => {
      let arrive: () => void = () => {};
      stubApi((channel, args) => {
        if (channel === "workspaces_list") return list(ws("a", "Videos"));
        if (channel === "files_search")
          return { items: [row(1), row(2), row(3)], nextCursor: null };
        if (channel === "file_get") {
          const a = args as { id: number; workspaceId: string };
          if (a.id !== 2) return detail(a.id, a.workspaceId);
          return new Promise((r) => {
            arrive = () => r(detail(2, "a"));
          });
        }
        return undefined;
      });
      render(<App />);
      fireEvent.click(await screen.findByRole("button", { name: /file1a/ }));
      await openName("file1a.jpg");
      await swipe(mediaBox(), -200);
      await waitFor(() =>
        expect(fileGets().at(-1)).toEqual({ id: 2, workspaceId: "a" }),
      );
      // Swiped again while file 2 is still loading; it arrives mid-slide.
      await swipe(mediaBox(), -200);
      await act(async () => arrive());
      await waitFor(() =>
        expect(fileGets().at(-1)).toEqual({ id: 3, workspaceId: "a" }),
      );
    });

    it("two swipes while the next page loads step once", async () => {
      let release: (page: unknown) => void = () => {};
      stubApi((channel, args) => {
        if (channel === "workspaces_list") return list(ws("a", "Videos"));
        if (channel === "files_search") {
          const cursor =
            (args as { query: { cursor?: number } }).query.cursor ?? 0;
          if (cursor === 0) return { items: [row(1), row(2)], nextCursor: 2 };
          return new Promise((r) => (release = r));
        }
        if (channel === "file_get") {
          const a = args as { id: number; workspaceId: string };
          return detail(a.id, a.workspaceId);
        }
        return undefined;
      });
      render(<App />);
      fireEvent.click(await screen.findByRole("button", { name: /file2a/ }));
      await openName("file2a.jpg");
      const box = mediaBox();
      await swipe(box, -200);
      await swipe(box, -200);
      await act(async () =>
        release({ items: [row(3), row(4)], nextCursor: null }),
      );
      await openName("file3a.jpg");
      await new Promise((r) => setTimeout(r, 50));
      expect(fileGets()).toEqual([
        { id: 2, workspaceId: "a" },
        { id: 3, workspaceId: "a" },
      ]);
      expect(location.search).toBe("?w=a&f=3");
    });

    it("at the first row a right swipe stays", async () => {
      serveRows(twoPages);
      render(<App />);
      fireEvent.click(await screen.findByRole("button", { name: /file1a/ }));
      await openName("file1a.jpg");
      await swipe(mediaBox(), 200);
      await new Promise((r) => setTimeout(r, 50));
      expect(await openName("file1a.jpg")).toBeTruthy();
      expect(fileGets()).toEqual([{ id: 1, workspaceId: "a" }]);
      expect(location.search).toBe("?w=a&f=1");
    });

    it("under All the next row's workspace is used", async () => {
      selectedWorkspace.set("__all__");
      serveRows({ 0: { items: [row(1), row(1, "b")], nextCursor: null } }, [
        ws("__all__", "All"),
        ws("a", "Videos"),
        ws("b", "Beta"),
      ]);
      render(<App />);
      fireEvent.click(await screen.findByRole("button", { name: /file1a/ }));
      await openName("file1a.jpg");
      await swipe(mediaBox(), -200);
      await waitFor(() =>
        expect(fileGets().at(-1)).toEqual({ id: 1, workspaceId: "b" }),
      );
      expect(location.search).toBe("?w=b&f=1");
    });

    it("a file opened from a link that is not in the loaded rows does not swipe", async () => {
      history.replaceState(null, "", "/?w=a&f=9");
      serveRows(twoPages);
      render(<App />);
      await screen.findByRole("button", { name: /file2a/, hidden: true });
      await openName("file9a.jpg");
      await swipe(mediaBox(), -200);
      await new Promise((r) => setTimeout(r, 50));
      expect(await openName("file9a.jpg")).toBeTruthy();
      expect(fileGets()).toEqual([{ id: 9, workspaceId: "a" }]);
      expect(location.search).toBe("?w=a&f=9");
    });
  });
  describe("collections", () => {
    const coll = (id: string, name: string, n: number) => ({
      id,
      name,
      active: false,
      items: Array.from({ length: n }, (_, i) => ({
        workspaceId: "a",
        relPath: `f${i}.jpg`,
      })),
      createdAt: 0,
      updatedAt: 0,
      locked: id === "watch-later",
    });
    const withCollections = (extra?: (c: string, a: unknown) => unknown) =>
      stubApi((channel, args) => {
        if (channel === "workspaces_list")
          return {
            workspaces: [ws("a", "Videos")],
            collections: [coll("watch-later", "x", 2), coll("c1", "Trip", 1)],
          };
        if (channel === "files_search")
          return { items: [row(1, "a")], nextCursor: null };
        if (channel === "file_get") {
          const a = args as { id: number; workspaceId: string };
          return detail(a.id, a.workspaceId);
        }
        return extra?.(channel, args);
      });

    it("the picker lists them before the workspaces, as the rail, with counts", async () => {
      withCollections();
      render(<App />);
      const buttons = await screen.findAllByRole("button");
      expect(buttons.map((b) => b.textContent)).toEqual([
        "Watch Later2",
        "Trip1",
        "Videos",
      ]);
      // One workspace plus collections is a choice: nothing is auto-picked.
      expect(selectedWorkspace.get()).toBeNull();
    });

    it("groups the digits of a collection's count for the app's language", async () => {
      stubApi((channel) => {
        if (channel === "workspaces_list")
          return {
            workspaces: [ws("a", "Videos")],
            collections: [coll("c1", "Trip", 1234)],
          };
        return undefined;
      });
      render(<App />);
      const button = await screen.findByRole("button", { name: /Trip/ });
      expect(button.textContent).toBe("Trip1,234");
    });

    it("opening one searches its scope in the stored order", async () => {
      withCollections();
      render(<App />);
      fireEvent.click(await screen.findByRole("button", { name: /Trip/ }));
      await screen.findByText(/file1a\.jpg/);
      expect(selectedWorkspace.get()).toBe("collection:c1");
      const search = state.calls.filter((c) => c.channel === "files_search");
      // The bridge adds the selected scope (above) as the request's workspaceId.
      expect(search[0].args).toMatchObject({ query: { sort: "manual" } });
    });

    it("a file opened from one uses its own workspace", async () => {
      selectedWorkspace.set("collection:watch-later");
      withCollections();
      render(<App />);
      fireEvent.click(await screen.findByRole("button", { name: /file1a/ }));
      await waitFor(() =>
        expect(fileGets()).toEqual([{ id: 1, workspaceId: "a" }]),
      );
      expect(await screen.findByText("Videos")).toBeTruthy();
    });
  });

  describe("other PCs", () => {
    const peer = (status = "online") => ({
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      name: "Desk PC",
      status,
      allId: "remote:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa:__all__",
      workspaces: [
        {
          id: "remote:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa:ab01",
          name: "Movies",
        },
      ],
      collections: [
        {
          id: "remote:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa:collection:watch-later",
          name: "Watch Later",
          locked: true,
          count: 3,
        },
      ],
    });
    const withPeer = (
      files: (args: unknown) => unknown = () => ({
        items: [row(1, "remote:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa:ab01")],
        nextCursor: null,
      }),
      status = () => "online",
    ) =>
      stubApi((channel, args) => {
        if (channel === "workspaces_list")
          return { ...list(ws("a", "Videos")), peers: [peer(status())] };
        if (channel === "files_search") return files(args);
        if (channel === "file_get") {
          const a = args as { id: number; workspaceId: string };
          return detail(a.id, a.workspaceId);
        }
        return undefined;
      });

    it("the picker shows a heading per PC, then its All, collections and workspaces", async () => {
      withPeer();
      render(<App />);
      const heading = await screen.findByRole("heading", { name: /Desk PC/ });
      expect(heading.textContent).toContain("Online");
      const buttons = screen.getAllByRole("button");
      expect(buttons.map((b) => b.textContent)).toEqual([
        "Videos",
        "All",
        "Watch Later3",
        "Movies",
      ]);
      // A PC's All has the Layers icon, as the desktop group and the rail.
      const all = buttons.find((b) => b.textContent === "All")!;
      expect(all.querySelector("svg.lucide-layers")).toBeTruthy();
      expect(all.querySelector("svg.lucide-star")).toBeNull();
      // The host's single workspace is no longer the only choice.
      expect(selectedWorkspace.get()).toBeNull();
    });

    it("opening a PC's entry selects its remote ID and names the PC", async () => {
      withPeer();
      render(<App />);
      fireEvent.click(await screen.findByRole("button", { name: "Movies" }));
      expect(selectedWorkspace.get()).toBe(
        "remote:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa:ab01",
      );
      expect(
        await screen.findByRole("button", { name: "Switch workspace" }),
      ).toBeTruthy();
      expect(screen.getByText("Desk PC › Movies")).toBeTruthy();
      // Its rows carry their remote workspace, so a file opens there.
      fireEvent.click(await screen.findByRole("button", { name: /file1/ }));
      await waitFor(() =>
        expect(fileGets()).toEqual([
          {
            id: 1,
            workspaceId: "remote:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa:ab01",
          },
        ]),
      );
      // The file's own top bar names the PC too.
      expect(
        await screen.findByText("Desk PC › Movies", {
          selector: "[data-library] ~ * *",
        }),
      ).toBeTruthy();
    });

    it("a PC's collection searches in the stored order", async () => {
      selectedWorkspace.set(
        "remote:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa:collection:watch-later",
      );
      withPeer();
      render(<App />);
      expect(await screen.findByText("Desk PC › Watch Later")).toBeTruthy();
      const search = state.calls.filter((c) => c.channel === "files_search");
      expect(search[0].args).toMatchObject({ query: { sort: "manual" } });
    });

    it("a failed call names the PC and its current status", async () => {
      selectedWorkspace.set("remote:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa:ab01");
      let status = "online";
      withPeer(
        () => {
          status = "offline";
          throw new Error("HTTP 503");
        },
        () => status,
      );
      render(<App />);
      const alert = await screen.findByRole("alert", {}, { timeout: 3000 });
      // The list is asked again, so the status is the PC's current one.
      await waitFor(() => expect(alert.textContent).toContain("Offline"));
      expect(alert.textContent).toContain("Desk PC");
    });

    it("a failed call leaves the status out while the PC still reads online", async () => {
      selectedWorkspace.set("remote:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa:ab01");
      withPeer(() => {
        throw new Error("HTTP 503");
      });
      render(<App />);
      const alert = await screen.findByRole("alert", {}, { timeout: 3000 });
      await new Promise((r) => setTimeout(r, 1500));
      expect(alert.textContent).toContain("Couldn't load from Desk PC.");
      expect(alert.textContent).not.toContain("Online");
    });

    it("a failed call names no PC when the host does not answer either", async () => {
      selectedWorkspace.set("remote:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa:ab01");
      let hostUp = true;
      stubApi((channel) => {
        if (channel === "workspaces_list") {
          if (!hostUp) throw new Error("HTTP 503");
          return { ...list(ws("a", "Videos")), peers: [peer()] };
        }
        if (channel === "files_search") {
          // Remote access was switched off: the host answers nothing.
          hostUp = false;
          throw new Error("HTTP 503");
        }
        return undefined;
      });
      render(<App />);
      const alert = await screen.findByRole("alert", {}, { timeout: 3000 });
      await new Promise((r) => setTimeout(r, 1500));
      expect(alert.textContent).toContain("Check that remote access is on");
      expect(alert.textContent).not.toContain("Desk PC");
    });
  });
});

/** A stand-in for navigator.mediaSession: what it shows and its handlers. */
function stubMediaSessionForApp() {
  const handlers = new Map<string, MediaSessionActionHandler>();
  const session = {
    metadata: null as {
      title: string;
      artist: string;
      artwork: { src: string }[];
    } | null,
    playbackState: "none" as MediaSessionPlaybackState,
    setActionHandler: (action: string, h: MediaSessionActionHandler | null) => {
      if (h) handlers.set(action, h);
      else handlers.delete(action);
    },
    setPositionState: () => {},
  };
  Object.defineProperty(navigator, "mediaSession", {
    value: session,
    configurable: true,
  });
  vi.stubGlobal(
    "MediaMetadata",
    class {
      title: string;
      artist: string;
      artwork: { src: string }[];
      constructor(init: MediaMetadataInit) {
        this.title = init.title ?? "";
        this.artist = init.artist ?? "";
        this.artwork = (init.artwork ?? []).map((a) => ({ src: a.src }));
      }
    },
  );
  return {
    session,
    has: (action: string) => handlers.has(action),
    fire: (action: string, details: Partial<MediaSessionActionDetails> = {}) =>
      act(() =>
        handlers.get(action)!({
          action,
          ...details,
        } as MediaSessionActionDetails),
      ),
  };
}

describe("stepping from the OS media controls", () => {
  const song = (id: number) => ({
    ...row(id),
    relPath: `music/song${id}.mp3`,
    kind: "audio",
    ext: "mp3",
    duration: 200,
  });
  beforeEach(() => {
    selectedWorkspace.set("a");
    stubApi((channel, args) => {
      if (channel === "workspaces_list") return list(ws("a", "Music"));
      if (channel === "files_search")
        return { items: [song(1), song(2)], nextCursor: null };
      if (channel === "file_get") {
        const a = args as { id: number };
        return { ...song(a.id), size: 1, tags: [], bookmarks: [], note: "" };
      }
      return undefined;
    });
    HTMLMediaElement.prototype.pause = vi.fn();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, "mediaSession");
  });

  async function openFirst() {
    const os = stubMediaSessionForApp();
    const play = vi.fn(() => Promise.resolve());
    HTMLMediaElement.prototype.play = play;
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: /song1/ }));
    await openName("song1.mp3");
    return { os, play };
  }
  const audio = () => document.querySelector<HTMLAudioElement>("audio")!;

  it("next while playing opens the next file and plays it", async () => {
    const { os, play } = await openFirst();
    fireEvent.play(audio());
    play.mockClear();
    os.fire("nexttrack");
    await openName("song2.mp3");
    expect(os.session.metadata?.title).toBe("song2.mp3");
    expect(play).toHaveBeenCalledOnce();
    expect(location.search).toBe("?w=a&f=2");
  });

  it("next while paused opens the next file without playing it", async () => {
    const { os, play } = await openFirst();
    play.mockClear();
    await waitFor(() => expect(os.has("nexttrack")).toBe(true));
    os.fire("nexttrack");
    await openName("song2.mp3");
    expect(audio().getAttribute("src")).toContain("/media/2");
    fireEvent.loadedMetadata(audio());
    expect(play).not.toHaveBeenCalled();
  });
});
