import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { UpdateSettings } from "@shared/ipc/channels";
import type { UpdateInfo } from "@/ipc/client";
import { I18nProvider } from "@/i18n/I18nProvider";

const updateGetSettings = vi.fn<() => Promise<UpdateSettings>>();
const updateCheck = vi.fn<(force?: boolean) => Promise<UpdateInfo | null>>();
const openUrl = vi.fn<(url: string) => Promise<void>>();
vi.mock("@/ipc/client", () => ({
  api: {
    updateGetSettings: () => updateGetSettings(),
    updateCheck: (force?: boolean) => updateCheck(force),
    openUrl: (url: string) => openUrl(url),
  },
}));

const { UpdateSection } = await import("@/routes/Settings/UpdateSection");

const LATEST_URL = "https://github.com/someone/other-app/releases/latest";

/** The link, once main has said where it goes. */
async function releaseNotesButton() {
  const button = await screen.findByRole<HTMLButtonElement>("button", {
    name: /latest release notes/i,
  });
  await waitFor(() => expect(button.disabled).toBe(false));
  return button;
}

beforeEach(() => {
  updateGetSettings.mockReset().mockResolvedValue({
    autoCheck: true,
    ignoredVersion: null,
    latestReleaseUrl: LATEST_URL,
  });
  updateCheck.mockReset();
  openUrl.mockReset().mockResolvedValue();
});

describe("UpdateSection", () => {
  it("opens the latest release's page without a check", async () => {
    render(
      <I18nProvider>
        <UpdateSection />
      </I18nProvider>,
    );
    fireEvent.click(await releaseNotesButton());
    expect(openUrl).toHaveBeenCalledWith(LATEST_URL);
    expect(updateCheck).not.toHaveBeenCalled();
  });

  it("keeps the link on GitHub when an update leads to the Store", async () => {
    const storeUrl = "ms-windows-store://pdp/?ProductId=9ABCDEFGHIJK";
    updateCheck.mockResolvedValue({
      current: "0.1.0",
      latest: "0.2.0",
      available: true,
      url: storeUrl,
    });
    render(
      <I18nProvider>
        <UpdateSection />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /check now/i }));
    fireEvent.click(
      await screen.findByRole("button", { name: /open release/i }),
    );
    expect(openUrl).toHaveBeenLastCalledWith(storeUrl);
    fireEvent.click(await releaseNotesButton());
    expect(openUrl).toHaveBeenLastCalledWith(LATEST_URL);
  });
});
