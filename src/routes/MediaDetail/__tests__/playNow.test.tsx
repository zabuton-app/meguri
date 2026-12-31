// "Play on PC" for the file the detail view already shows (#851): the route
// does not change, so the view has to act on the navigation itself.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, waitFor } from "@testing-library/react";
import { Route, Routes, useNavigate } from "react-router";
import "@/test/mockVirtualizer";
import MediaDetail from "@/routes/MediaDetail";
import { fileHref, PLAY_NOW } from "@/lib/fileHref";
import {
  defaultAppStatus,
  defaultWorkspacesList,
  sampleFileDetail,
  WS_ID,
} from "@/test/fixtures";
import { renderWithProviders } from "@/test/renderWithProviders";

const mocks = vi.hoisted(() => ({
  appStatus: vi.fn(),
  workspacesList: vi.fn(),
  fileGet: vi.fn(),
}));

vi.mock("@/ipc/client", () => ({
  api: {
    appStatus: () => mocks.appStatus(),
    workspacesList: () => mocks.workspacesList(),
    fileGet: () => mocks.fileGet(),
    filesSearch: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    fileRecordPlay: vi.fn().mockResolvedValue(undefined),
    tagsList: vi.fn().mockResolvedValue([]),
  },
  events: { onThumbDone: vi.fn().mockReturnValue(() => {}) },
  ALL_ID: "__all__",
  COLLECTION_ID_PREFIX: "collection:",
  collectionTarget: (id: string) => `collection:${id}`,
}));

let navigate: ReturnType<typeof useNavigate>;
function Capture() {
  // eslint-disable-next-line react-hooks/globals
  navigate = useNavigate();
  return null;
}

describe("a file asked for again while it is shown", () => {
  beforeEach(() => {
    mocks.appStatus.mockResolvedValue(defaultAppStatus);
    mocks.workspacesList.mockResolvedValue(defaultWorkspacesList);
    mocks.fileGet.mockResolvedValue(sampleFileDetail);
  });

  it("moves the video there and plays it, each time", async () => {
    const play = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockResolvedValue(undefined);
    renderWithProviders(
      <>
        <Capture />
        <Routes>
          <Route path="file/:id" element={<MediaDetail />} />
        </Routes>
      </>,
      { route: `/file/1?ws=${WS_ID}&t=10` },
    );
    const video = await waitFor(() => {
      const v = document.querySelector("video");
      expect(v).toBeTruthy();
      return v!;
    });
    // A file the element can seek by itself.
    Object.defineProperty(video, "duration", { value: 600 });
    Object.defineProperty(video, "seekable", {
      value: { length: 1, start: () => 0, end: () => 600 },
    });
    fireEvent.loadedMetadata(video);
    const to = fileHref(1, WS_ID, { t: 50 });
    for (let i = 0; i < 2; i++) {
      video.currentTime = 10;
      play.mockClear();
      await act(async () => navigate(to, { state: PLAY_NOW }));
      expect(document.querySelector("video")).toBe(video);
      expect(video.currentTime).toBe(50);
      expect(play).toHaveBeenCalled();
    }
    // Any other navigation leaves a paused video alone.
    play.mockClear();
    await act(async () => navigate(to));
    expect(play).not.toHaveBeenCalled();
  });
});
