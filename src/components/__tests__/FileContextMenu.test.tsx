// The right-click menu on a list view's files: which actions it offers for
// which file, what it acts on (the clicked file or the selection), and that
// its actions write through the same channels as the command menu's.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { useEffect } from "react";
import { FavoriteButton } from "@/components/FavoriteButton";
import { FileContextMenu } from "@/components/FileContextMenu";
import { useSelection } from "@/components/SelectionContext";
import { setFocusedFile } from "@/hooks/useFocusedFile";
import { resetFileFxForTest } from "@/lib/fileFxStore";
import { mediaSortId } from "@/lib/mediaSortId";
import { sampleFileRow } from "@/test/fixtures";
import { renderWithProviders } from "@/test/renderWithProviders";
import type { FileRow } from "@/ipc/types";

const mocks = vi.hoisted(() => ({
  filesBulkMeta: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  collectionSetMembership: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  copyFilePath: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  openExternal: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  scanExclusionsAddFolder: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  folderOpenInFileManager: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  folderCopyPath: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  commandRun: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  commandPreview: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  onOpenFolder: vi.fn<(path: string) => void>(),
  peerFileDownload: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
}));

vi.mock("@/ipc/client", () => ({
  api: {
    workspacesList: vi.fn().mockResolvedValue({
      workspaces: [],
      active: null,
      collections: [
        {
          id: "watch-later",
          name: "Watch Later",
          active: false,
          locked: true,
          items: [],
          createdAt: 0,
          updatedAt: 0,
        },
        {
          id: "trips",
          name: "Trips",
          active: false,
          locked: false,
          items: [],
          createdAt: 0,
          updatedAt: 0,
        },
      ],
    }),
    filesBulkMeta: (...args: unknown[]) => mocks.filesBulkMeta(...args),
    collectionSetMembership: (...args: unknown[]) =>
      mocks.collectionSetMembership(...args),
    copyFilePath: (...args: unknown[]) => mocks.copyFilePath(...args),
    openExternal: (...args: unknown[]) => mocks.openExternal(...args),
    scanExclusionsAddFolder: (...args: unknown[]) =>
      mocks.scanExclusionsAddFolder(...args),
    openFolder: vi.fn().mockResolvedValue(undefined),
    folderOpenInFileManager: (...args: unknown[]) =>
      mocks.folderOpenInFileManager(...args),
    folderCopyPath: (...args: unknown[]) => mocks.folderCopyPath(...args),
    commandsList: vi.fn().mockResolvedValue({
      file: "/data/commands.json",
      problems: [],
      commands: [
        {
          id: "builtin.pcm-mov",
          name: "Convert audio to PCM (MOV)",
          kinds: ["video"],
          builtIn: true,
        },
        {
          id: "mine",
          name: "My script",
          kinds: ["video", "image"],
          builtIn: false,
        },
      ],
    }),
    commandRun: (...args: unknown[]) => mocks.commandRun(...args),
    commandPreview: (...args: unknown[]) => mocks.commandPreview(...args),
    peerFileDownload: (...args: unknown[]) => mocks.peerFileDownload(...args),
  },
  ALL_ID: "__all__",
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.filesBulkMeta.mockResolvedValue({ files: 1, skipped: 0 });
  mocks.collectionSetMembership.mockResolvedValue({ changed: 1 });
  mocks.copyFilePath.mockResolvedValue(undefined);
  mocks.openExternal.mockResolvedValue(undefined);
  mocks.scanExclusionsAddFolder.mockResolvedValue({ folders: [] });
  mocks.folderOpenInFileManager.mockResolvedValue(undefined);
  mocks.folderCopyPath.mockResolvedValue(undefined);
  mocks.commandRun.mockResolvedValue({ jobIds: ["j"] });
  mocks.peerFileDownload.mockResolvedValue({ saved: true });
});

afterEach(() => {
  act(() => setFocusedFile(null));
  resetFileFxForTest();
});

const file = (id: number, over: Partial<FileRow> = {}): FileRow => ({
  ...sampleFileRow,
  id,
  relPath: `videos/clip-${id}.mp4`,
  ...over,
});

/** The bulk channels' targets: file ids grouped by workspace. */
const targets = (...files: FileRow[]) => [
  { workspaceId: files[0].workspaceId, fileIds: files.map((f) => f.id) },
];

/** Builds a selection the way a Ctrl+click on each card would. */
function Select({ rows }: { rows: FileRow[] }) {
  const { click } = useSelection();
  useEffect(() => {
    rows.forEach((row, i) =>
      click(row, i, { ctrlKey: true, shiftKey: false, metaKey: false }),
    );
  }, [rows, click]);
  return null;
}

function renderView(
  items: FileRow[],
  {
    selected = [],
    active = true,
    canEnterFolders = true,
  }: {
    selected?: FileRow[];
    active?: boolean;
    canEnterFolders?: boolean;
  } = {},
) {
  return renderWithProviders(
    <>
      <Select rows={selected} />
      <FileContextMenu
        items={items}
        mediaBase="http://media"
        workspaceId="ws-1"
        active={active}
        onOpenFolder={canEnterFolders ? mocks.onOpenFolder : undefined}
      >
        <div data-testid="view">
          {items.map((f) => (
            <div
              key={mediaSortId(f)}
              data-file-key={mediaSortId(f)}
              data-testid={`card-${f.id}`}
            >
              {f.relPath}
            </div>
          ))}
          <div
            data-folder-path="videos/old"
            data-folder-count="12"
            data-testid="folder"
          >
            <span data-testid="folder-name">old</span>
          </div>
          <div data-testid="gap" />
        </div>
      </FileContextMenu>
    </>,
  );
}

const menu = () => screen.getByRole("menu");
const item = (name: string | RegExp) =>
  within(menu()).getByRole("menuitem", { name });

describe("FileContextMenu", () => {
  it("offers the single-file actions for a right-clicked video", () => {
    renderView([file(1)]);
    fireEvent.contextMenu(screen.getByTestId("card-1"));

    const labels = within(menu())
      .getAllByRole("menuitem")
      .map((el) => el.textContent ?? "");
    for (const name of [
      "Open",
      "Open details without playing",
      "Open externally",
      "Add to favorites",
      "Copy File Path",
      "Delete From Index",
    ]) {
      expect(labels.some((l) => l.startsWith(name))).toBe(true);
    }
    expect(
      within(menu()).queryByRole("menuitem", { name: /copy image/i }),
    ).toBeNull();
  });

  it("offers copying the image only for an image", () => {
    renderView([file(2, { kind: "image", relPath: "photos/a.png" })]);
    fireEvent.contextMenu(screen.getByTestId("card-2"));
    expect(item(/copy image/i)).toBeTruthy();
  });

  it("opens no menu away from a file", () => {
    renderView([file(1)]);
    fireEvent.contextMenu(screen.getByTestId("gap"));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("offers excluding a right-clicked folder from scans, after asking", async () => {
    renderView([file(1)]);
    fireEvent.contextMenu(screen.getByTestId("folder-name"));
    expect(
      within(menu())
        .getAllByRole("menuitem")
        .map((el) => el.textContent),
    ).toEqual([
      "Open",
      "Open in file manager",
      "Copy path",
      "Exclude from scans",
    ]);

    fireEvent.click(item("Exclude from scans"));
    const dialog = await screen.findByRole("alertdialog");
    // By its path: no other folder named "old" is excluded.
    expect(dialog.textContent).toContain("videos/old");
    expect(within(dialog).getByText("old", { selector: "mark" })).toBeTruthy();
    // How much it hides, from the card's count.
    expect(dialog.textContent).toContain("The 12 files in it are hidden now.");
    expect(mocks.scanExclusionsAddFolder).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Exclude" }));

    await waitFor(() =>
      expect(mocks.scanExclusionsAddFolder).toHaveBeenCalledWith(
        "ws-1",
        "videos/old",
      ),
    );
  });

  it("enters a right-clicked folder from its Open item", () => {
    renderView([file(1)]);
    fireEvent.contextMenu(screen.getByTestId("folder"));
    fireEvent.click(item("Open"));
    expect(mocks.onOpenFolder).toHaveBeenCalledWith("videos/old");
  });

  it("offers no Open on a folder when the view cannot enter folders", () => {
    renderView([file(1)], { canEnterFolders: false });
    fireEvent.contextMenu(screen.getByTestId("folder"));
    expect(
      within(menu())
        .getAllByRole("menuitem")
        .map((el) => el.textContent),
    ).toEqual(["Open in file manager", "Copy path", "Exclude from scans"]);
  });

  it("opens a right-clicked folder in the file manager", () => {
    renderView([file(1)]);
    fireEvent.contextMenu(screen.getByTestId("folder"));
    fireEvent.click(item("Open in file manager"));
    expect(mocks.folderOpenInFileManager).toHaveBeenCalledWith(
      "ws-1",
      "videos/old",
    );
    expect(mocks.folderCopyPath).not.toHaveBeenCalled();
  });

  it("copies a right-clicked folder's path", () => {
    renderView([file(1)]);
    fireEvent.contextMenu(screen.getByTestId("folder"));
    fireEvent.click(item("Copy path"));
    expect(mocks.folderCopyPath).toHaveBeenCalledWith("ws-1", "videos/old");
    expect(mocks.folderOpenInFileManager).not.toHaveBeenCalled();
  });

  it("excludes nothing when the folder's exclusion is not confirmed", async () => {
    renderView([file(1)]);
    fireEvent.contextMenu(screen.getByTestId("folder"));
    fireEvent.click(item("Exclude from scans"));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(mocks.scanExclusionsAddFolder).not.toHaveBeenCalled();
  });

  it("writes through the same channels as the command menu", async () => {
    const f = file(3);
    renderView([f]);

    fireEvent.contextMenu(screen.getByTestId("card-3"));
    fireEvent.click(item(/^add to favorites/i));
    await waitFor(() =>
      expect(mocks.filesBulkMeta).toHaveBeenCalledWith(targets(f), {
        favorite: true,
      }),
    );

    fireEvent.contextMenu(screen.getByTestId("card-3"));
    fireEvent.click(item(/copy file path/i));
    await waitFor(() =>
      expect(mocks.copyFilePath).toHaveBeenCalledWith(3, f.workspaceId),
    );

    fireEvent.contextMenu(screen.getByTestId("card-3"));
    fireEvent.click(item(/open externally/i));
    await waitFor(() =>
      expect(mocks.openExternal).toHaveBeenCalledWith(3, f.workspaceId),
    );
  });

  it("sets the rating from its submenu", async () => {
    const f = file(4);
    renderView([f]);
    fireEvent.contextMenu(screen.getByTestId("card-4"));
    fireEvent.click(item(/^rating/i));
    const sub = await screen.findAllByRole("menu");
    fireEvent.click(
      within(sub[sub.length - 1]).getByRole("menuitem", { name: /3 stars/i }),
    );
    await waitFor(() =>
      expect(mocks.filesBulkMeta).toHaveBeenCalledWith(targets(f), {
        rating: 3,
      }),
    );
  });

  it("plays the card's own favorite effect for a change made from it", () => {
    const f = file(21);
    renderWithProviders(
      <FileContextMenu items={[f]} mediaBase="http://media" active>
        <div data-file-key={mediaSortId(f)} data-testid="card-21">
          <FavoriteButton
            fileId={f.id}
            workspaceId={f.workspaceId}
            favorite={f.favorite}
          />
        </div>
      </FileContextMenu>,
    );
    const card = screen.getByTestId("card-21");
    expect(card.querySelector(".fx-pop")).toBeNull();

    fireEvent.contextMenu(card);
    fireEvent.click(item(/^add to favorites/i));
    expect(card.querySelector(".fx-pop")).not.toBeNull();
  });

  it("plays no effect for a bulk edit", () => {
    const a = file(22);
    const b = file(23);
    renderWithProviders(
      <>
        <Select rows={[a, b]} />
        <FileContextMenu items={[a, b]} mediaBase="http://media" active>
          {[a, b].map((f) => (
            <div
              key={f.id}
              data-file-key={mediaSortId(f)}
              data-testid={`card-${f.id}`}
            >
              <FavoriteButton
                fileId={f.id}
                workspaceId={f.workspaceId}
                favorite={f.favorite}
              />
            </div>
          ))}
        </FileContextMenu>
      </>,
    );
    fireEvent.contextMenu(screen.getByTestId("card-22"));
    fireEvent.click(item(/^add to favorites/i));
    expect(document.querySelector(".fx-pop")).toBeNull();
  });

  it("acts on the whole selection when the clicked file is in it", async () => {
    const a = file(5);
    const b = file(6);
    renderView([a, b], { selected: [a, b] });

    fireEvent.contextMenu(screen.getByTestId("card-6"));
    expect(screen.getByTestId("file-menu-count").textContent).toContain(
      "2 selected",
    );
    // One-file actions are not offered for a selection.
    expect(
      within(menu()).queryByRole("menuitem", { name: /copy file path/i }),
    ).toBeNull();
    expect(item(/exit selection/i)).toBeTruthy();

    fireEvent.click(item(/^add to favorites/i));
    await waitFor(() =>
      expect(mocks.filesBulkMeta).toHaveBeenCalledWith(targets(a, b), {
        favorite: true,
      }),
    );
  });

  /** Picks the built-in PCM command from a card's menu. */
  async function pickPcm(f: FileRow) {
    renderView([f]);
    fireEvent.contextMenu(screen.getByTestId(`card-${f.id}`));
    fireEvent.click(item(/^run command/i));
    const sub = await screen.findAllByRole("menu");
    fireEvent.click(
      await within(sub[sub.length - 1]).findByRole("menuitem", {
        name: "Convert audio to PCM (MOV)",
      }),
    );
  }

  function preview(state: "exists" | "create" | "missing") {
    return {
      commandId: "builtin.pcm-mov",
      commandName: "Convert audio to PCM (MOV)",
      files: 1,
      outputs: [{ folder: "/media/out", state, names: ["clip.mov"] }],
      program: null,
      revision: 7,
    };
  }

  it("runs a command on the file once the user confirms where it writes", async () => {
    const f = file(30);
    mocks.commandPreview.mockResolvedValue(preview("create"));
    mocks.commandRun.mockResolvedValue({ jobIds: ["j"] });
    await pickPcm(f);
    const dialog = await screen.findByRole("alertdialog");
    // One entry per file, in the order picked (#758).
    expect(mocks.commandPreview).toHaveBeenCalledWith({
      commandId: "builtin.pcm-mov",
      targets: [{ workspaceId: f.workspaceId, fileId: f.id }],
    });
    expect(dialog.textContent).toContain("/media/out");
    expect(dialog.textContent).toContain("clip.mov");
    expect(mocks.commandRun).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Run" }));
    // Naming the reading of commands.json the confirmation was made from.
    await waitFor(() =>
      expect(mocks.commandRun).toHaveBeenCalledWith({
        commandId: "builtin.pcm-mov",
        targets: [{ workspaceId: f.workspaceId, fileId: f.id }],
        revision: 7,
      }),
    );
  });

  it("runs nothing when the confirmation is cancelled", async () => {
    mocks.commandPreview.mockResolvedValue(preview("exists"));
    await pickPcm(file(30));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(mocks.commandRun).not.toHaveBeenCalled();
  });

  it("cannot run when an output folder is missing", async () => {
    mocks.commandPreview.mockResolvedValue(preview("missing"));
    await pickPcm(file(30));
    const dialog = await screen.findByRole("alertdialog");
    const run = within(dialog).getByRole("button", { name: "Run" });
    expect((run as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(mocks.commandRun).not.toHaveBeenCalled();
  });

  it("sends the files in the order they were picked, across workspaces (#758)", async () => {
    const a = file(41, { workspaceId: "wa" });
    const b = file(42, { workspaceId: "wb", relPath: "b.mp4" });
    const c = file(43, { workspaceId: "wa", relPath: "c.mp4" });
    mocks.commandPreview.mockResolvedValue(preview("exists"));
    renderView([a, b, c], { selected: [a, b, c] });
    fireEvent.contextMenu(screen.getByTestId("card-41"));
    fireEvent.click(item(/^run command/i));
    const sub = await screen.findAllByRole("menu");
    fireEvent.click(
      await within(sub[sub.length - 1]).findByRole("menuitem", {
        name: "My script",
      }),
    );
    await waitFor(() =>
      expect(mocks.commandPreview).toHaveBeenCalledWith({
        commandId: "mine",
        targets: [
          { workspaceId: "wa", fileId: 41 },
          { workspaceId: "wb", fileId: 42 },
          { workspaceId: "wa", fileId: 43 },
        ],
      }),
    );
  });

  it("offers only the commands every selected file is a kind of", async () => {
    const video = file(31);
    const image = file(32, { kind: "image", relPath: "photos/a.jpg" });
    renderView([video, image], { selected: [video, image] });
    fireEvent.contextMenu(screen.getByTestId("card-31"));
    fireEvent.click(item(/^run command/i));
    const sub = await screen.findAllByRole("menu");
    const last = sub[sub.length - 1];
    expect(
      await within(last).findByRole("menuitem", { name: "My script" }),
    ).toBeTruthy();
    expect(within(last).queryByRole("menuitem", { name: /PCM/ })).toBeNull();
  });

  it("acts on the clicked file alone when it is outside the selection", () => {
    const a = file(7);
    const b = file(8);
    renderView([a, b], { selected: [a] });

    fireEvent.contextMenu(screen.getByTestId("card-8"));
    expect(screen.queryByTestId("file-menu-count")).toBeNull();
    expect(item(/copy file path/i)).toBeTruthy();
  });

  it("opens on the focused file from the menu key", async () => {
    const f = file(9);
    renderView([file(1), f]);
    act(() => setFocusedFile(f));

    fireEvent.keyDown(window, { key: "F10", shiftKey: true });
    fireEvent.click(item(/copy file path/i));
    await waitFor(() =>
      expect(mocks.copyFilePath).toHaveBeenCalledWith(9, f.workspaceId),
    );
  });

  it("leaves the menu key alone while the view is in the background", () => {
    const f = file(9);
    renderView([f], { active: false });
    act(() => setFocusedFile(f));

    fireEvent.keyDown(window, { key: "ContextMenu" });
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

// A paired PC's file (#845): looked at and downloaded, never changed.
describe("FileContextMenu on a paired PC's file", () => {
  const REMOTE_WS = "remote:0b6c8f9e-1d2a-4c3b-8e7f-9a0b1c2d3e4f:a1b2c3d4";
  const remoteFile = file(7, {
    workspaceId: REMOTE_WS,
    relPath: "videos/trip.mp4",
  });

  it("offers opening and Download, and nothing that edits", () => {
    renderView([remoteFile]);
    fireEvent.contextMenu(screen.getByTestId("card-7"));

    const labels = within(menu())
      .getAllByRole("menuitem")
      .map((el) => el.textContent ?? "");
    expect(labels).toEqual([
      expect.stringMatching(/^Open/),
      expect.stringMatching(/^Open details without playing/),
      "Download",
    ]);
  });

  it("downloads the file from its own workspace, under its name", async () => {
    renderView([remoteFile]);
    fireEvent.contextMenu(screen.getByTestId("card-7"));
    fireEvent.click(item("Download"));

    await waitFor(() =>
      expect(mocks.peerFileDownload).toHaveBeenCalledWith({
        workspaceId: REMOTE_WS,
        fileId: 7,
        name: "trip.mp4",
      }),
    );
  });

  it("edit hotkeys are inert on a remote file", async () => {
    renderView([remoteFile]);
    fireEvent.contextMenu(screen.getByTestId("card-7"));
    // The digits pick a rating inside the Rating submenu: there is none.
    expect(
      within(menu()).queryByRole("menuitem", { name: /^rating/i }),
    ).toBeNull();
    for (const key of ["1", "3", "5"]) fireEvent.keyDown(menu(), { key });
    await act(() => Promise.resolve());
    expect(mocks.filesBulkMeta).not.toHaveBeenCalled();
    expect(mocks.collectionSetMembership).not.toHaveBeenCalled();
  });

  it("offers no folder actions on a paired PC's folder", () => {
    renderWithProviders(
      <FileContextMenu
        items={[]}
        mediaBase="http://media"
        workspaceId={REMOTE_WS}
        active
      >
        <div data-folder-path="videos/old" data-testid="folder" />
      </FileContextMenu>,
    );
    fireEvent.contextMenu(screen.getByTestId("folder"));
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
