// Home's suggestions opened in Discovery: the same files, whatever order was
// last picked there.
import {
  beforeAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { Route, Routes } from "react-router";
import type { FileRow } from "@/ipc/types";
import Discover from "@/routes/Discover";
import { clearHomeOrder, DISCOVER_ORDER_KEY } from "@/routes/Discover/utils";
import Home from "@/routes/Home";
import {
  defaultAppStatus,
  defaultWorkspacesList,
  sampleFileRow,
} from "@/test/fixtures";
import { renderWithProviders } from "@/test/renderWithProviders";
import { HOME_ID } from "@shared/workspaceIds";

const filesRandom = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => Promise<unknown>>(),
);
vi.mock("@/ipc/client", () => ({
  api: {
    appStatus: () =>
      Promise.resolve({ ...defaultAppStatus, workspaceId: HOME_ID }),
    workspacesList: () => Promise.resolve(defaultWorkspacesList),
    filesSearch: () => Promise.resolve({ items: [], nextCursor: null }),
    filesRandom: (...args: unknown[]) => filesRandom(...args),
    smartCollectionsList: () =>
      Promise.resolve({ collections: [], defaultId: null, needsImport: false }),
    scanUnreadableWorkspaces: () => Promise.resolve([]),
    homeLayoutGet: () => Promise.resolve(null),
    peersGet: () =>
      Promise.resolve({
        enabled: false,
        encrypted: false,
        thisName: "",
        peers: [],
      }),
  },
  events: {
    onThumbDone: () => () => {},
    onScanDone: () => () => {},
    onScanProgress: () => () => {},
    onPeersChanged: () => () => {},
    onWorkspaceChanged: () => () => {},
  },
  ALL_ID: "__all__",
  COLLECTION_ID_PREFIX: "collection:",
  collectionTarget: (id: string) => `collection:${id}`,
}));

const rows = (...ids: number[]): FileRow[] =>
  ids.map((id) => ({ ...sampleFileRow, id, relPath: `file-${id}.mp4` }));

const go = (path: string) =>
  act(() => {
    window.location.hash = `#${path}`;
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
/** Discovery's cards, in order, once they are on screen. */
const queue = () =>
  waitFor(() => {
    const ids = screen
      .getAllByRole("group")
      .flatMap((s) => /file-(\d+)/.exec(s.textContent ?? "")?.[1] ?? []);
    expect(ids).not.toEqual([]);
    return ids;
  });
const checked = (name: string) =>
  screen.getByRole("radio", { name }).getAttribute("aria-checked");

async function openFromHome() {
  renderWithProviders(
    <Routes>
      <Route path="/" element={<Home />}>
        <Route path="discover" element={<Discover />} />
        <Route path="file/:id" element={<p>detail</p>} />
      </Route>
    </Routes>,
  );
  await screen.findByRole("link", { name: "file-3.mp4" });
  fireEvent.click(screen.getByRole("button", { name: "Open in Discovery" }));
  await screen.findByRole("radio", { name: "Forgotten first" });
}

beforeEach(() => {
  clearHomeOrder();
  localStorage.setItem("meguri.lang", "en");
  localStorage.setItem(DISCOVER_ORDER_KEY, "random");
  filesRandom.mockReset();
  filesRandom.mockImplementation((_filter, _shown, order) =>
    Promise.resolve(order === "random" ? rows(7, 8) : rows(3, 1, 2)),
  );
});
afterEach(() => localStorage.clear());

// The route loads it when it is first shown, which the first test would wait for.
beforeAll(async () => {
  await import("@/home/HomeView");
});

describe("Discovery opened from Home's suggestions", () => {
  it("shows them in their order, and leaves the order picked there", async () => {
    await openFromHome();
    expect(await queue()).toEqual(["3", "1", "2"]);
    expect(checked("Forgotten first")).toBe("true");
    // Home's own draw and no other.
    expect(filesRandom).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(DISCOVER_ORDER_KEY)).toBe("random");
  });

  it("is the same queue after a file opened from it", async () => {
    await openFromHome();
    go("/file/3");
    await screen.findByText("detail");
    go("/discover");
    expect(await queue()).toEqual(["3", "1", "2"]);
    expect(filesRandom).toHaveBeenCalledTimes(1);
  });

  it("takes another order from there on", async () => {
    await openFromHome();
    fireEvent.click(screen.getByRole("radio", { name: "Recently opened" }));
    await waitFor(() =>
      expect(filesRandom.mock.calls.at(-1)?.[2]).toBe("recent"),
    );
    expect(localStorage.getItem(DISCOVER_ORDER_KEY)).toBe("recent");
    expect(checked("Recently opened")).toBe("true");
  });

  it("opens in the order picked when opened on its own", async () => {
    await openFromHome();
    go("/");
    fireEvent.click(await screen.findByRole("link", { name: "Discovery" }));
    await waitFor(() =>
      expect(filesRandom.mock.calls.at(-1)?.[2]).toBe("random"),
    );
    expect(checked("Random")).toBe("true");
    expect(await queue()).toEqual(["7", "8"]);
  });
});
