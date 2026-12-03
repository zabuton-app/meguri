// On this day leads the Discovery queue while it has anything (#694), and is
// left out when it has nothing.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { Route, Routes } from "react-router";
import Discover from "@/routes/Discover";
import type { OnThisDay } from "@shared/ipc/onThisDay";
import {
  defaultAppStatus,
  defaultWorkspacesList,
  sampleFileRow,
} from "@/test/fixtures";
import { renderWithProviders } from "@/test/renderWithProviders";

const mocks = vi.hoisted(() => ({
  filesOnThisDay: vi.fn<(today: string) => Promise<unknown>>(),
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
    filesRandom: () => Promise.resolve([sampleFileRow]),
    filesOnThisDay: (today: string) => mocks.filesOnThisDay(today),
  },
  events: {
    onThumbDone: vi.fn().mockReturnValue(() => {}),
    onPeersChanged: () => () => {},
  },
  ALL_ID: "__all__",
}));

function renderDiscover() {
  renderWithProviders(
    <Routes>
      <Route path="/discover" element={<Discover />} />
    </Routes>,
    { route: "/discover" },
  );
}

const lastYear = new Date().getFullYear() - 1;

describe("Discovery's On this day card", () => {
  beforeEach(() => {
    mocks.filesOnThisDay.mockReset();
  });

  it("leads the queue with the years and a way into the view", async () => {
    const data: OnThisDay = {
      spread: 0,
      years: [
        { year: lastYear, total: 2, files: [sampleFileRow] },
        { year: lastYear - 2, total: 1, files: [{ ...sampleFileRow, id: 9 }] },
      ],
    };
    mocks.filesOnThisDay.mockResolvedValue(data);
    renderDiscover();

    expect(await screen.findByText("3 files from earlier years")).toBeTruthy();
    expect(screen.getByText("1 year ago")).toBeTruthy();
    expect(screen.getByText("3 years ago")).toBeTruthy();
    // The queue's own slide has an "Open" of its own, into its detail.
    expect(
      screen
        .getAllByRole("link", { name: "Open" })
        .map((a) => a.getAttribute("href")),
    ).toContain("#/on-this-day");
    // Asked for today, in local time.
    expect(mocks.filesOnThisDay).toHaveBeenCalledWith(
      expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    );
    // The card is not one of the queue's files: no "1 / 1" on it.
    expect(screen.queryByText("1 / 1")).toBeNull();
  });

  it("is left out when there is nothing on this day", async () => {
    mocks.filesOnThisDay.mockResolvedValue({ spread: 0, years: [] });
    renderDiscover();

    expect(await screen.findByText("1 / 1")).toBeTruthy();
    expect(screen.queryByText("On this day")).toBeNull();
  });
});
