// Culling in the detail view (#696): C turns the mode on and off; while it is
// on, P toggles the favorite, X adds the tag "rejected", 1–5 rate and 0 clears
// the rating, each moving on to the next file, and the session ends with a
// summary of what it kept, rejected and rated.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { Route, Routes } from "react-router";
import "@/test/mockVirtualizer";
import MediaDetail from "@/routes/MediaDetail";
import { MediaNavProvider } from "@/components/MediaNavContext";
import {
  defaultAppStatus,
  defaultWorkspacesList,
  sampleFileDetail,
  sampleFileRow,
  WS_ID,
} from "@/test/fixtures";
import { renderWithProviders } from "@/test/renderWithProviders";

const mocks = vi.hoisted(() => ({
  fileGet: vi.fn(),
  fileSetFavorite: vi.fn(),
  fileSetRating: vi.fn(),
  fileAddTag: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock("@/ipc/client", () => ({
  api: {
    appStatus: () => Promise.resolve(defaultAppStatus),
    workspacesList: () => Promise.resolve(defaultWorkspacesList),
    fileGet: (id: number, ws: string) => mocks.fileGet(id, ws),
    filesSearch: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    filePhotoDetails: vi.fn().mockResolvedValue({ status: "ok", details: {} }),
    fileDownloadOrigin: vi.fn().mockResolvedValue([]),
    fileSetFavorite: (...a: unknown[]) => mocks.fileSetFavorite(...a),
    fileSetRating: (...a: unknown[]) => mocks.fileSetRating(...a),
    fileAddTag: (...a: unknown[]) => mocks.fileAddTag(...a),
    fileRemoveTag: vi.fn().mockResolvedValue(undefined),
    fileRecordPlay: vi.fn().mockResolvedValue(undefined),
    tagsList: vi.fn().mockResolvedValue([]),
  },
  events: {
    onThumbDone: vi.fn().mockReturnValue(() => {}),
  },
  ALL_ID: "__all__",
  COLLECTION_ID_PREFIX: "collection:",
  collectionTarget: (id: string) => `collection:${id}`,
}));
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    success: mocks.toastSuccess,
    error: vi.fn(),
    info: vi.fn(),
  }),
}));

const file = (
  id: number,
  relPath: string,
  kind: "image" | "video" | "audio" = "image",
) => ({
  ...sampleFileRow,
  id,
  relPath,
  kind,
  ext: { image: "jpg", video: "mp4", audio: "mp3" }[kind],
  favorite: 0,
  rating: 0,
});

function DetailWithNav({ items }: { items: ReturnType<typeof file>[] }) {
  return (
    <MediaNavProvider
      value={{
        items,
        listOffset: 0,
        fetchNextPage: () => {},
        hasNextPage: false,
        isFetchingNextPage: false,
        fetchPreviousPage: () => {},
        hasPreviousPage: false,
        isFetchingPreviousPage: false,
      }}
    >
      <Routes>
        <Route path="file/:id" element={<MediaDetail />} />
      </Routes>
    </MediaNavProvider>
  );
}

function renderDetail(items: ReturnType<typeof file>[]) {
  mocks.fileGet.mockImplementation((id: number) => {
    const row = items.find((it) => it.id === id);
    return Promise.resolve(
      row ? { ...sampleFileDetail, ...row, meta: null, exif: null } : null,
    );
  });
  renderWithProviders(<DetailWithNav items={items} />, {
    route: `/file/${items[0].id}?ws=${WS_ID}`,
  });
}

const press = (code: string) => fireEvent.keyDown(window, { code });

/** Waits until the detail view shows `name` (the title in the top bar). */
const showing = (name: string) =>
  screen.findByRole("heading", { name }, { timeout: 2000 });

/** The shown video, loaded and played up to `t` seconds, so a seek can land. */
function loadedVideoAt(t: number) {
  const video = document.querySelector("video")!;
  Object.defineProperty(video, "duration", { configurable: true, value: 120 });
  Object.defineProperty(video, "seekable", {
    configurable: true,
    value: { length: 1, start: () => 0, end: () => 120 },
  });
  fireEvent.loadedMetadata(video);
  video.currentTime = t;
  return video;
}

const images = [
  file(1, "a.jpg"),
  file(2, "b.jpg"),
  file(3, "c.jpg"),
  file(4, "d.jpg"),
];

describe("culling in the detail view", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.fileSetFavorite.mockResolvedValue(undefined);
    mocks.fileSetRating.mockResolvedValue(undefined);
    mocks.fileAddTag.mockResolvedValue(1);
  });

  it("leaves the marking keys alone until culling is turned on", async () => {
    renderDetail(images);
    await showing("a.jpg");

    press("KeyP");
    press("KeyX");
    press("Digit3");

    expect(screen.queryByRole("heading", { name: "b.jpg" })).toBeNull();
    expect(mocks.fileSetFavorite).not.toHaveBeenCalled();
    expect(mocks.fileAddTag).not.toHaveBeenCalled();
    expect(mocks.fileSetRating).not.toHaveBeenCalled();
  });

  it("marks each image, moves on, and sums up the session at the last one", async () => {
    renderDetail(images);
    await showing("a.jpg");

    press("KeyC");
    expect(await screen.findByText("Culling")).toBeTruthy();

    press("Digit4");
    await showing("b.jpg");
    expect(mocks.fileSetRating).toHaveBeenCalledWith(1, WS_ID, 4);

    press("KeyP");
    await showing("c.jpg");
    expect(mocks.fileSetFavorite).toHaveBeenCalledWith(2, WS_ID, true);

    press("Digit0");
    await showing("d.jpg");
    expect(mocks.fileSetRating).toHaveBeenCalledWith(3, WS_ID, 0);
    expect(screen.getByText("Kept 1 · Rejected 0 · Rated 1")).toBeTruthy();

    // The last image: marking it ends the session.
    press("KeyX");
    await waitFor(() =>
      expect(mocks.fileAddTag).toHaveBeenCalledWith(4, WS_ID, "rejected"),
    );
    await waitFor(() => expect(screen.queryByText("Culling")).toBeNull());
    expect(mocks.toastSuccess).toHaveBeenCalledWith("Culling finished", {
      description: "Kept 1 · Rejected 1 · Rated 1",
    });
  });

  it("sums up the session when culling is turned off", async () => {
    renderDetail(images);
    await showing("a.jpg");

    press("KeyC");
    press("KeyX");
    await showing("b.jpg");
    press("KeyC");

    await waitFor(() => expect(screen.queryByText("Culling")).toBeNull());
    expect(mocks.toastSuccess).toHaveBeenCalledWith("Culling finished", {
      description: "Kept 0 · Rejected 1 · Rated 0",
    });
  });

  it("marks videos and audio files too", async () => {
    renderDetail([
      file(1, "clip.mp4", "video"),
      file(2, "song.mp3", "audio"),
      file(3, "b.jpg"),
    ]);
    await showing("clip.mp4");

    press("KeyC");
    expect(await screen.findByText("Culling")).toBeTruthy();

    press("KeyX");
    await showing("song.mp3");
    expect(mocks.fileAddTag).toHaveBeenCalledWith(1, WS_ID, "rejected");

    press("Digit3");
    await showing("b.jpg");
    expect(mocks.fileSetRating).toHaveBeenCalledWith(2, WS_ID, 3);
  });

  it("takes a video's 0 to clear the rating while culling is on", async () => {
    renderDetail([file(1, "clip.mp4", "video"), file(2, "b.jpg")]);
    await showing("clip.mp4");
    const video = loadedVideoAt(30);

    press("KeyC");
    expect(await screen.findByText("Culling")).toBeTruthy();
    press("Digit0");

    expect(video.currentTime).toBe(30);
    await showing("b.jpg");
    expect(mocks.fileSetRating).toHaveBeenCalledWith(1, WS_ID, 0);
  });

  it("leaves a video's 0 to the player while culling is off", async () => {
    renderDetail([file(1, "clip.mp4", "video"), file(2, "b.jpg")]);
    await showing("clip.mp4");
    const video = loadedVideoAt(30);

    press("Digit0");

    expect(video.currentTime).toBe(0);
    expect(screen.queryByRole("heading", { name: "b.jpg" })).toBeNull();
    expect(mocks.fileSetRating).not.toHaveBeenCalled();
  });
});
