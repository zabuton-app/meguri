import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider } from "@/i18n/I18nProvider";
import type { FileRow } from "@/ipc/types";
import { WATCH_LATER_ID } from "@shared/workspaceIds";

const calls = vi.hoisted((): { channel: string; args: unknown }[] => []);
vi.hoisted(() => {
  (globalThis as unknown as { api: unknown }).api = {
    invoke: (channel: string, args: unknown) => {
      calls.push({ channel, args });
      return Promise.resolve(null);
    },
    on: () => () => {},
  };
});
const { FileMenu } = await import("../FileMenu");
const { RemoteProvider } = await import("../remote/RemoteProvider");
const { AudioProvider } = await import("../player/AudioProvider");

const onClose = vi.fn();
function open(over: Partial<FileRow> = {}, queued = false) {
  const file = {
    id: 5,
    workspaceId: "b",
    relPath: "trips/clip.mp4",
    kind: "video",
    favorite: 0,
    rating: 0,
    ...over,
  } as FileRow;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider>
        <AudioProvider>
          <RemoteProvider>
            <FileMenu
              file={file}
              watchLater={{ id: WATCH_LATER_ID, has: () => queued }}
              onClose={onClose}
            />
          </RemoteProvider>
        </AudioProvider>
      </I18nProvider>
    </QueryClientProvider>,
  );
}
const tap = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));
const sent = (channel: string, args: unknown) =>
  waitFor(() => expect(calls).toContainEqual({ channel, args }));

beforeEach(() => {
  calls.length = 0;
  onClose.mockReset();
});
afterEach(cleanup);

describe("FileMenu", () => {
  it("names the file", () => {
    open();
    expect(screen.getByRole("dialog", { name: "clip.mp4" })).toBeTruthy();
  });

  it("adds to Watch Later and favorites, in the file's own workspace", async () => {
    open();
    tap("Add to Watch Later");
    await sent("collection_add_file", {
      collectionId: WATCH_LATER_ID,
      id: 5,
      workspaceId: "b",
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    tap("Add to favorites");
    await sent("file_set_favorite", {
      id: 5,
      workspaceId: "b",
      favorite: true,
    });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("fills the heart of a favorite, and never the clock", () => {
    open({ favorite: 1 }, true);
    const icon = (name: string) =>
      screen
        .getByRole("button", { name })
        .querySelector("svg")!
        .getAttribute("class");
    expect(icon("Remove from favorites")).toContain("fill-current");
    expect(icon("Remove from Watch Later")).not.toContain("fill-current");
  });

  it("removes what is already set", async () => {
    open({ favorite: 1 }, true);
    tap("Remove from Watch Later");
    await sent("collection_remove_file", {
      collectionId: WATCH_LATER_ID,
      id: 5,
      workspaceId: "b",
    });
    tap("Remove from favorites");
    await sent("file_set_favorite", {
      id: 5,
      workspaceId: "b",
      favorite: false,
    });
  });

  it("sets the rating, and clears it on the current star", async () => {
    open({ rating: 4 });
    tap("3 stars");
    await sent("file_set_rating", { id: 5, workspaceId: "b", rating: 3 });
    expect(onClose).toHaveBeenCalledTimes(1);
    tap("4 stars");
    await sent("file_set_rating", { id: 5, workspaceId: "b", rating: 0 });
  });
});
