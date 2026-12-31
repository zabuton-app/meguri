// The scene strip follows the player: VideoPlayer reports positions, the route
// turns them into a scene, and Scenes marks it.
import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, waitFor } from "@testing-library/react";
import { Route, Routes, useNavigate } from "react-router";
import "@/test/mockVirtualizer";
import MediaDetail from "@/routes/MediaDetail";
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
    fileGet: (id: number) => mocks.fileGet(id),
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

/** The frame URL of the scene marked as current. */
const currentScene = () =>
  document
    .querySelector('button[aria-current="true"] img[src*="/frame/"]')
    ?.getAttribute("src");

/** The frames are only asked for after a delay; leave room on a slow CI. */
const SLOW = { timeout: 4000 };

beforeEach(() => {
  mocks.appStatus.mockResolvedValue(defaultAppStatus);
  mocks.workspacesList.mockResolvedValue(defaultWorkspacesList);
  mocks.fileGet.mockImplementation(async (id: number) => ({
    ...sampleFileDetail,
    id,
    duration: 1200,
    width: 2400,
    height: 1000,
  }));
});

it("marks the scene being played, and the first one of the next file", async () => {
  renderWithProviders(
    <>
      <Capture />
      <Routes>
        <Route path="file/:id" element={<MediaDetail />} />
      </Routes>
    </>,
    { route: `/file/1?ws=${WS_ID}` },
  );
  // Twelve scenes, 100 seconds apart from 0:50.
  await waitFor(
    () => expect(currentScene()).toMatch(/\/frame\/1\?t=50\b/),
    SLOW,
  );

  // Each box has the video's shape from the start.
  expect(
    document.querySelector<HTMLElement>('img[src*="/frame/"]')!.style.width,
  ).toBe("14.4rem");

  const video = document.querySelector("video")!;
  video.currentTime = 460;
  fireEvent.timeUpdate(video);
  expect(currentScene()).toMatch(/\/frame\/1\?t=450\b/);

  await act(async () => navigate(`/file/2?ws=${WS_ID}`));
  await waitFor(
    () => expect(currentScene()).toMatch(/\/frame\/2\?t=50\b/),
    SLOW,
  );
});
