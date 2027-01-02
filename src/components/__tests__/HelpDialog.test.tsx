// The help list: the tours the running version has, and the shortcuts.
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { Route, Routes } from "react-router";
import { HelpDialog } from "@/components/HelpDialog";
import { appVersion } from "@/lib/appVersion";
import { renderWithProviders } from "@/test/renderWithProviders";
import { TourButton } from "@/tour/TourButton";
import { TourProvider } from "@/tour/TourProvider";
import { FIRST_LAUNCH_TOUR_ID } from "@/tour/tours";

const openUrl = vi.hoisted(() => vi.fn());
vi.mock("@/ipc/client", async (original) => {
  const client = await original<typeof import("@/ipc/client")>();
  return { ...client, api: { ...client.api, openUrl } };
});
vi.mock("@/lib/appVersion", () => ({ appVersion: vi.fn(() => "1.0.0") }));
vi.mock("@/tour/tours", async (original) => {
  const tours = await original<typeof import("@/tour/tours")>();
  return {
    ...tours,
    HELP_TOURS: tours.HELP_TOURS.map((tour) =>
      tour.id === "discovery"
        ? { ...tour, versions: { until: "2.0.0" } }
        : tour.id === "views"
          ? { ...tour, guide: undefined }
          : tour,
    ),
  };
});

function Host({
  onShortcuts,
  startOpen,
}: {
  onShortcuts: () => void;
  startOpen: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  return (
    <TourProvider>
      <button type="button" onClick={() => setOpen(true)}>
        open
      </button>
      <HelpDialog
        open={open}
        onOpenChange={setOpen}
        onShortcuts={onShortcuts}
      />
      <Routes>
        <Route path="/" element={null} />
        <Route path="/discover" element={<TourButton screen="discover" />} />
      </Routes>
    </TourProvider>
  );
}

function setup(startOpen = true) {
  const onShortcuts = vi.fn();
  renderWithProviders(<Host onShortcuts={onShortcuts} startOpen={startOpen} />);
  return { onShortcuts };
}

const rows = () =>
  [...document.querySelectorAll("[data-tour-id]")].map((el) =>
    el.getAttribute("data-tour-id"),
  );

describe("HelpDialog", () => {
  beforeEach(() => {
    vi.mocked(appVersion).mockReturnValue("1.0.0");
    openUrl.mockReset().mockResolvedValue(undefined);
    localStorage.setItem(
      "meguri.tours",
      JSON.stringify([FIRST_LAUNCH_TOUR_ID]),
    );
    localStorage.setItem("meguri.prefs", JSON.stringify({ petVisible: false }));
  });

  it("lists the tours the running version has", () => {
    setup();
    expect(rows()).toContain("discovery");
  });

  it("leaves out a tour that is not for the running version", () => {
    vi.mocked(appVersion).mockReturnValue("2.0.0");
    setup();
    expect(rows()).toContain(FIRST_LAUNCH_TOUR_ID);
    expect(rows()).not.toContain("discovery");
  });

  it("opens the screen of the tour picked and plays it there", async () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Discovery" }));
    await waitFor(() => expect(window.location.hash).toBe("#/discover"));
    expect(
      await screen.findByRole("dialog", { name: "Find something to watch" }),
    ).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Help" })).toBeNull();
  });

  it("leads to the keyboard shortcuts", async () => {
    const { onShortcuts } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Keyboard shortcuts" }));
    await waitFor(() => expect(onShortcuts).toHaveBeenCalledOnce());
    expect(screen.queryByRole("dialog", { name: "Help" })).toBeNull();
  });

  // The list's own "?" handler, on window, would open them over this dialog.
  it("gives way to the keyboard shortcuts on ?", async () => {
    const appKeys = vi.fn();
    window.addEventListener("keydown", appKeys);
    try {
      const { onShortcuts } = setup();
      fireEvent.keyDown(screen.getByRole("dialog", { name: "Help" }), {
        key: "?",
        shiftKey: true,
      });
      await waitFor(() => expect(onShortcuts).toHaveBeenCalledOnce());
      expect(screen.queryByRole("dialog", { name: "Help" })).toBeNull();
      expect(appKeys).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("keydown", appKeys);
    }
  });

  it("hands focus back to what opened it", async () => {
    setup(false);
    const opener = screen.getByRole("button", { name: "open" });
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole("dialog", { name: "Help" });
    await waitFor(() =>
      expect(dialog.contains(document.activeElement)).toBe(true),
    );
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it("opens a feature's guide page, and stays open", () => {
    setup();
    fireEvent.click(
      screen.getByRole("button", { name: "Open the guide: Discovery" }),
    );
    expect(openUrl).toHaveBeenCalledExactlyOnceWith(
      "https://zabuton-app.github.io/meguri/guide/discovery",
    );
    expect(screen.getByRole("dialog", { name: "Help" })).toBeTruthy();
  });

  it("has no guide button for a tour without a page", () => {
    setup();
    expect(
      screen.queryByRole("button", { name: "Open the guide: Views" }),
    ).toBeNull();
  });
});
