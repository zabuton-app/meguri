// Discovery's order switch (#770): forgotten files first by default, a plain
// random draw, or recently opened files (#889), remembered across visits.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { Route, Routes } from "react-router";
import Discover from "@/routes/Discover";
import { DISCOVER_ORDER_KEY } from "@/routes/Discover/utils";
import { defaultAppStatus, defaultWorkspacesList } from "@/test/fixtures";
import { renderWithProviders } from "@/test/renderWithProviders";

const mocks = vi.hoisted(() => ({
  filesRandom: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
}));

vi.mock("@/ipc/client", () => ({
  api: {
    appStatus: () => Promise.resolve(defaultAppStatus),
    workspacesList: () => Promise.resolve(defaultWorkspacesList),
    peersGet: async () => ({
      enabled: false,
      encrypted: false,
      thisName: "",
      peers: [],
    }),
    filesRandom: (...args: unknown[]) => mocks.filesRandom(...args),
  },
  events: {
    onThumbDone: vi.fn().mockReturnValue(() => {}),
    onPeersChanged: () => () => {},
  },
  ALL_ID: "__all__",
}));

function renderDiscover() {
  return renderWithProviders(
    <Routes>
      <Route path="/discover" element={<Discover />} />
    </Routes>,
    { route: "/discover" },
  );
}

const lastOrder = () => mocks.filesRandom.mock.calls.at(-1)?.[2];

describe("Discovery's order", () => {
  beforeEach(() => {
    mocks.filesRandom.mockReset();
    mocks.filesRandom.mockResolvedValue([]);
  });
  afterEach(() => localStorage.removeItem(DISCOVER_ORDER_KEY));

  it("puts forgotten files first until another order is picked", async () => {
    renderDiscover();
    await waitFor(() => expect(lastOrder()).toBe("forgotten"));
    const forgotten = screen.getByRole("radio", { name: "Forgotten first" });
    expect(forgotten.getAttribute("aria-checked")).toBe("true");
  });

  it("draws again at random when Random is picked, and remembers it", async () => {
    renderDiscover();
    await waitFor(() => expect(lastOrder()).toBe("forgotten"));
    fireEvent.click(screen.getByRole("radio", { name: "Random" }));
    await waitFor(() => expect(lastOrder()).toBe("random"));
    expect(localStorage.getItem(DISCOVER_ORDER_KEY)).toBe("random");
  });

  it("opens in the order picked last time", async () => {
    localStorage.setItem(DISCOVER_ORDER_KEY, "random");
    renderDiscover();
    await waitFor(() => expect(lastOrder()).toBe("random"));
    const random = screen.getByRole("radio", { name: "Random" });
    expect(random.getAttribute("aria-checked")).toBe("true");
  });

  it("draws recently opened files, and says so when there are none", async () => {
    renderDiscover();
    await waitFor(() => expect(lastOrder()).toBe("forgotten"));
    expect(await screen.findByText("No media to recommend.")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Recently opened" }));
    await waitFor(() => expect(lastOrder()).toBe("recent"));
    expect(
      await screen.findByText("Nothing opened in the last 30 days."),
    ).toBeTruthy();
    expect(screen.queryByText("No media to recommend.")).toBeNull();
    expect(localStorage.getItem(DISCOVER_ORDER_KEY)).toBe("recent");
  });
});
