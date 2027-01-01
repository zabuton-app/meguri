// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, waitFor } from "@testing-library/react";
import { MediaNavProvider, type MediaNav } from "@/components/MediaNavContext";
import Player from "@/routes/Player";
import type { FileDetail, FileRow } from "@/ipc/types";
import {
  defaultAppStatus,
  defaultWorkspacesList,
  sampleFileDetail,
  sampleFileRow,
} from "@/test/fixtures";
import { renderWithProviders } from "@/test/renderWithProviders";

const mocks = vi.hoisted(() => ({ fileGet: vi.fn() }));

vi.mock("@/ipc/client", () => ({
  api: {
    appStatus: () => Promise.resolve(defaultAppStatus),
    fileGet: (id: number) => mocks.fileGet(id),
    fileRecordPlay: vi.fn().mockResolvedValue(undefined),
    openExternal: vi.fn().mockResolvedValue(undefined),
    workspacesList: () => Promise.resolve(defaultWorkspacesList),
  },
  events: {},
  ALL_ID: "__all__",
  COLLECTION_ID_PREFIX: "collection:",
  collectionTarget: (id: string) => `collection:${id}`,
}));

function row(id: number): FileRow {
  return {
    ...sampleFileRow,
    id,
    kind: "video",
    codec: "hevc",
    relPath: `videos/clip-${id}.mp4`,
  };
}

/** Open the playlist with the details held back until `deliverDetails`. */
async function openWithLateDetails() {
  const pending: (() => void)[] = [];
  mocks.fileGet.mockImplementation(
    (id: number) =>
      new Promise<FileDetail>((resolve) =>
        pending.push(() => resolve({ ...sampleFileDetail, ...row(id) })),
      ),
  );
  const nav: MediaNav = {
    items: [row(1), row(3)],
    listOffset: 0,
    fetchNextPage: vi.fn(),
    hasNextPage: false,
    isFetchingNextPage: false,
    fetchPreviousPage: vi.fn(),
    hasPreviousPage: false,
    isFetchingPreviousPage: false,
  };
  renderWithProviders(
    <MediaNavProvider value={nav}>
      <Player />
    </MediaNavProvider>,
    { route: "/play" },
  );
  const video = await waitFor(() => {
    const el = document.querySelector("video");
    if (!el?.getAttribute("src")) throw new Error("no video yet");
    return el;
  });
  const deliverDetails = () => act(async () => pending.forEach((f) => f()));
  return { video, deliverDetails };
}

function expectPreviewOfFirstItem() {
  const src = document.querySelector("video")?.src ?? "";
  expect(src).toContain("/media/1?preview=1");
}

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

// The playlist loads a video before its details arrive, so the codec has to
// come from the list row (#413).
it("switches an unsupported HEVC video instead of skipping it, before its details arrive", async () => {
  const { video, deliverDetails } = await openWithLateDetails();
  Object.defineProperty(video, "error", {
    configurable: true,
    value: { code: 4 },
  });
  fireEvent.error(video);
  expectPreviewOfFirstItem();
  await deliverDetails();
  expectPreviewOfFirstItem();
});

it("switches an HEVC video without a picture before its details arrive", async () => {
  const { video, deliverDetails } = await openWithLateDetails();
  Object.defineProperty(video, "videoWidth", { configurable: true, value: 0 });
  fireEvent.loadedMetadata(video);
  fireEvent.loadedData(video);
  expectPreviewOfFirstItem();
  await deliverDetails();
  expectPreviewOfFirstItem();
});
