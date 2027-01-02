import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import type { HomeSettings } from "@/ipc/types";
import { renderWithProviders } from "@/test/renderWithProviders";

const get = vi.fn<() => Promise<HomeSettings>>();
const set = vi.fn<(patch: Partial<HomeSettings>) => Promise<HomeSettings>>();
vi.mock("@/ipc/client", () => ({
  api: {
    homeSettingsGet: () => get(),
    homeSettingsSet: (patch: Partial<HomeSettings>) => set(patch),
  },
}));

const { HomeSection } = await import("@/routes/Settings/HomeSection");

const showSwitch = () => screen.getByRole("switch", { name: "Show Home" });
const startSwitch = () => screen.getByRole("switch", { name: "Start on Home" });
const settled = (on: boolean) =>
  waitFor(() =>
    expect(showSwitch().getAttribute("aria-checked")).toBe(String(on)),
  );

beforeEach(() => {
  localStorage.setItem("meguri.lang", "en");
  get.mockReset();
  set.mockReset();
});

describe("HomeSection", () => {
  it("keeps Start on Home's value but disables it while Home is hidden", async () => {
    get.mockResolvedValue({ show: false, startOnHome: true });
    renderWithProviders(<HomeSection />);
    await waitFor(() =>
      expect(startSwitch().getAttribute("aria-checked")).toBe("true"),
    );
    expect((startSwitch() as HTMLButtonElement).disabled).toBe(true);
    expect(showSwitch().getAttribute("aria-checked")).toBe("false");
  });

  it("hides Home, changing nothing else, and shows what was stored", async () => {
    get.mockResolvedValue({ show: true, startOnHome: false });
    set.mockResolvedValue({ show: false, startOnHome: false });
    renderWithProviders(<HomeSection />);
    await settled(true);
    fireEvent.click(showSwitch());
    await settled(false);
    expect(set.mock.calls).toEqual([[{ show: false }]]);
  });
});
