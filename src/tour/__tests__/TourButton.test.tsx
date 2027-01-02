import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { I18nProvider } from "@/i18n/I18nProvider";
import { PreferencesProvider } from "@/settings/PreferencesProvider";
import { TourButton } from "@/tour/TourButton";
import { TourProvider } from "@/tour/TourProvider";
import { FIRST_LAUNCH_TOUR_ID } from "@/tour/tours";
import { appVersion } from "@/lib/appVersion";

vi.mock("@/lib/appVersion", () => ({ appVersion: vi.fn(() => "") }));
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

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.setItem("meguri.tours", JSON.stringify([FIRST_LAUNCH_TOUR_ID]));
  localStorage.setItem("meguri.lang", "en");
  localStorage.setItem("meguri.prefs", JSON.stringify({ petVisible: false }));
});
afterEach(() => vi.useRealTimers());

function renderButton() {
  render(
    <I18nProvider>
      <PreferencesProvider>
        <TourProvider>
          <TourButton screen="discover" />
        </TourProvider>
      </PreferencesProvider>
    </I18nProvider>,
  );
}

it("starts the tour of its screen", () => {
  renderButton();
  fireEvent.click(
    screen.getByRole("button", { name: "How to use this screen" }),
  );
  act(() => {
    vi.advanceTimersByTime(1000);
  });
  expect(
    screen.getByRole("dialog", { name: "Find something to watch" }),
  ).toBeTruthy();
});

it("is not there when the version has no tour of the screen", () => {
  vi.mocked(appVersion).mockReturnValue("2.0.0");
  renderButton();
  expect(screen.queryByRole("button")).toBeNull();
});
