// The help list: the tours the running version has.
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { Route, Routes } from "react-router";
import { HelpDialog } from "@/components/HelpDialog";
import { appVersion } from "@/lib/appVersion";
import { homeOrder, openFromHome } from "@/routes/Discover/utils";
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

  it("opens Discovery in the order picked there, not the one left by Home", async () => {
    openFromHome(new QueryClient(), []);
    setup();
    fireEvent.click(document.querySelector('[data-tour-id="discovery"]')!);
    await waitFor(() => expect(rows()).toEqual([]));
    await waitFor(() => expect(homeOrder()).toBeNull());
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
    fireEvent.click(screen.getByRole("button", { name: "Play Discovery" }));
    await waitFor(() => expect(window.location.hash).toBe("#/discover"));
    expect(
      await screen.findByRole("dialog", { name: "Find something to watch" }),
    ).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Help" })).toBeNull();
  });

  // Not on the link before it, which would open the browser on Enter.
  it("starts on the first tutorial's button", async () => {
    setup();
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("data-tour-id")).toBe(
        "first-launch",
      ),
    );
  });

  it("leaves the keyboard shortcuts to their own screen", () => {
    setup();
    expect(
      screen.queryByRole("button", { name: "Keyboard shortcuts" }),
    ).toBeNull();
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

  // Ctrl+K would put the command menu over this dialog, which then stays on
  // top of the screen picked there.
  it("keeps the other app shortcuts from acting behind it", () => {
    const appKeys = vi.fn();
    window.addEventListener("keydown", appKeys);
    try {
      setup();
      const dialog = screen.getByRole("dialog", { name: "Help" });
      fireEvent.keyDown(dialog, { key: "k", code: "KeyK", ctrlKey: true });
      fireEvent.keyDown(dialog, { key: "PageDown", code: "PageDown" });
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

  it("says what each tour covers, and has a button to start it", () => {
    setup();
    expect(
      screen.getByText(/files you have not opened in a while/),
    ).toBeTruthy();
    const start = screen.getByRole("button", {
      name: "Play Discovery",
    });
    expect(start.textContent).toBe("Play");
  });

  it("opens a feature's guide page, and stays open", () => {
    setup();
    fireEvent.click(
      screen.getByRole("button", { name: "Read more in the guide Discovery" }),
    );
    expect(openUrl).toHaveBeenCalledExactlyOnceWith(
      "https://zabuton-app.github.io/meguri/guide/discovery",
    );
    expect(screen.getByRole("dialog", { name: "Help" })).toBeTruthy();
  });

  it("has no guide button for a tour without a page", () => {
    setup();
    expect(
      screen.queryByRole("button", { name: "Read more in the guide Views" }),
    ).toBeNull();
  });
});
