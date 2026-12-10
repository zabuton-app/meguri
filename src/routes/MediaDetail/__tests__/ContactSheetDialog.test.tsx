// Exporting a contact sheet from the detail view's actions (#699): the options,
// the frames it asks the media server for, and the save through main.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import type { FileDetail } from "@/ipc/types";
import { useI18n } from "@/i18n/I18nProvider";
import { renderWithProviders } from "@/test/renderWithProviders";

const mocks = vi.hoisted(() => ({
  contactSheetSave: vi.fn(),
  draw: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock("@/ipc/client", () => ({
  api: { contactSheetSave: (...a: unknown[]) => mocks.contactSheetSave(...a) },
}));
vi.mock("sonner", () => ({
  toast: { error: mocks.toastError, success: mocks.toastSuccess },
}));
// happy-dom has no 2d canvas; what is drawn is checked through the arguments.
vi.mock("../contactSheet", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../contactSheet")>()),
  drawContactSheet: (...a: unknown[]) => mocks.draw(...a),
}));

const { DetailActions } = await import("../DetailActions");

const WS = "ws-test";
const BASE = "http://127.0.0.1:1234";
const sheet = new Uint8Array([1, 2, 3]);

function Harness({ kind = "video" }: { kind?: "video" | "image" }) {
  const { t } = useI18n();
  return (
    <DetailActions
      detail={
        {
          id: 3,
          kind,
          relPath: "a/b.mp4",
          width: 1920,
          height: 1080,
        } as FileDetail
      }
      basename="b.mp4"
      dir="a"
      fileId={3}
      wsId={WS}
      mediaSrc=""
      collections={[]}
      imageBgInverted={false}
      onToggleImageBg={() => {}}
      onOpenExternal={() => {}}
      onDeleteFromIndex={() => {}}
      onAddToCollection={() => {}}
      onRemoveFromCollection={() => {}}
      contactSheet={
        kind === "video" ? { mediaBase: BASE, duration: 90 } : undefined
      }
      t={t}
    />
  );
}

function openMoreActions() {
  fireEvent.pointerDown(screen.getByRole("button", { name: "More actions" }), {
    button: 0,
    ctrlKey: false,
    pointerType: "mouse",
  });
}

describe("contact sheet export", () => {
  const close = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response("jpeg"))),
    );
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(() => Promise.resolve({ width: 480, height: 270, close })),
    );
    mocks.draw.mockResolvedValue(sheet);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("is not offered for a file that is not a video", async () => {
    renderWithProviders(<Harness kind="image" />);
    openMoreActions();
    await screen.findByRole("menuitem", { name: "Copy File Path" });
    expect(
      screen.queryByRole("menuitem", { name: "Export contact sheet" }),
    ).toBeNull();
  });

  it("draws the frames picked by the options and saves the sheet", async () => {
    mocks.contactSheetSave.mockResolvedValue({ saved: true, path: "/x.jpg" });
    renderWithProviders(<Harness />);
    openMoreActions();
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Export contact sheet" }),
    );

    fireEvent.click(await screen.findByRole("button", { name: "3×3" }));
    fireEvent.click(screen.getByRole("switch"));
    fireEvent.click(screen.getByRole("button", { name: "Export" }));

    await waitFor(() =>
      expect(mocks.contactSheetSave).toHaveBeenCalledWith(3, WS, sheet),
    );
    const urls = vi.mocked(fetch).mock.calls.map((c) => c[0] as string);
    expect(urls).toEqual(
      [5, 15, 25, 35, 45, 55, 65, 75, 85].map(
        (sec) => `${BASE}/ws/${WS}/frame/3?t=${sec}&q=high`,
      ),
    );
    expect(mocks.draw).toHaveBeenCalledWith(
      expect.any(Array),
      3,
      expect.objectContaining({
        title: "b.mp4",
        info: "1:30  ·  1920×1080",
        times: null,
      }),
    );
    expect(close).toHaveBeenCalledTimes(9);
    await waitFor(() => expect(mocks.toastSuccess).toHaveBeenCalledOnce());
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Export" })).toBeNull(),
    );
  });

  it("shows progress while the frames load", async () => {
    let release!: () => void;
    vi.mocked(fetch).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve(new Response("jpeg"));
        }),
    );
    mocks.contactSheetSave.mockResolvedValue({ saved: false, path: null });
    renderWithProviders(<Harness />);
    openMoreActions();
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Export contact sheet" }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Export" }));

    await screen.findByText("Loading frames 0 / 16");
    release();
    await waitFor(() => expect(mocks.contactSheetSave).toHaveBeenCalled());
    // A canceled save dialog keeps the options open.
    await waitFor(() =>
      expect(
        screen.getByRole<HTMLButtonElement>("button", { name: "Export" })
          .disabled,
      ).toBe(false),
    );
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
  });

  it("toasts when no frame loads", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 500 }));
    mocks.draw.mockRejectedValue(new Error("no frame could be loaded"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    renderWithProviders(<Harness />);
    openMoreActions();
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Export contact sheet" }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Export" }));

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(
        "Failed to export the contact sheet",
      ),
    );
    expect(mocks.contactSheetSave).not.toHaveBeenCalled();
  });
});
