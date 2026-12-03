// The On this day view (#694): a section per earlier year, newest first, whose
// files open in the detail view and come back here when it closes.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { Route, Routes } from "react-router";
import OnThisDay from "@/routes/OnThisDay";
import type { OnThisDay as OnThisDayData } from "@shared/ipc/onThisDay";
import {
  defaultAppStatus,
  defaultWorkspacesList,
  sampleFileRow,
  WS_ID,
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
    filesOnThisDay: (today: string) => mocks.filesOnThisDay(today),
  },
  events: {
    onThumbDone: vi.fn().mockReturnValue(() => {}),
    onPeersChanged: () => () => {},
  },
  ALL_ID: "__all__",
}));

function renderView() {
  renderWithProviders(
    <Routes>
      <Route path="/on-this-day" element={<OnThisDay />} />
    </Routes>,
    { route: "/on-this-day" },
  );
}

const thisYear = new Date().getFullYear();

describe("On this day", () => {
  beforeEach(() => {
    mocks.filesOnThisDay.mockReset();
  });

  it("lists each year's files under how long ago it was", async () => {
    const data: OnThisDayData = {
      spread: 0,
      years: [
        {
          year: thisYear - 1,
          total: 1,
          files: [{ ...sampleFileRow, id: 1, relPath: "a/last-year.jpg" }],
        },
        {
          year: thisYear - 3,
          total: 5,
          files: [{ ...sampleFileRow, id: 2, relPath: "b/long-ago.jpg" }],
        },
      ],
    };
    mocks.filesOnThisDay.mockResolvedValue(data);
    renderView();

    const headings = await screen.findAllByRole("heading", { level: 2 });
    expect(headings.map((h) => h.textContent)).toEqual([
      `1 year ago${thisYear - 1}`,
      `3 years ago${thisYear - 3}`,
    ]);
    const link = screen.getByText("last-year.jpg").closest("a");
    expect(link?.getAttribute("href")).toBe(
      `#/file/1?ws=${WS_ID}&from=on-this-day`,
    );
    // The year holds more than the view lists.
    expect(screen.getByText("and 4 more")).toBeTruthy();
    expect(screen.queryByText(/days either side/)).toBeNull();
  });

  it("says when it shows the days around today instead", async () => {
    mocks.filesOnThisDay.mockResolvedValue({
      spread: 3,
      years: [{ year: thisYear - 2, total: 1, files: [sampleFileRow] }],
    });
    renderView();

    expect(
      await screen.findByText(
        "Nothing was captured on today's date in earlier years, so this shows 3 days either side of it.",
      ),
    ).toBeTruthy();
  });

  it("says so when there is nothing", async () => {
    mocks.filesOnThisDay.mockResolvedValue({ spread: 0, years: [] });
    renderView();

    expect(
      await screen.findByText(
        "Nothing was captured around today's date in earlier years.",
      ),
    ).toBeTruthy();
  });
});
