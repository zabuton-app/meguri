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

vi.mock("@/lib/appVersion", () => ({ appVersion: vi.fn(() => "1.0.0") }));
vi.mock("@/tour/tours", async (original) => {
  const tours = await original<typeof import("@/tour/tours")>();
  return {
    ...tours,
    HELP_TOURS: tours.HELP_TOURS.map((tour) =>
      tour.id === "discovery"
        ? { ...tour, versions: { until: "2.0.0" } }
        : tour,
    ),
  };
});

function Host({ onShortcuts }: { onShortcuts: () => void }) {
  const [open, setOpen] = useState(true);
  return (
    <TourProvider>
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

function setup() {
  const onShortcuts = vi.fn();
  renderWithProviders(<Host onShortcuts={onShortcuts} />);
  return { onShortcuts };
}

const rows = () =>
  [...document.querySelectorAll("[data-tour-id]")].map((el) =>
    el.getAttribute("data-tour-id"),
  );

describe("HelpDialog", () => {
  beforeEach(() => {
    vi.mocked(appVersion).mockReturnValue("1.0.0");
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
});
