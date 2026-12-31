import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { I18nProvider } from "@/i18n/I18nProvider";
import { appGlyph } from "@/lib/appName";
import { buildShareUrl, SHARE_SITE_URL } from "../shareLinks";

const mocks = vi.hoisted(() => ({
  aboutInfo: vi.fn(),
  openUrl: vi.fn(),
  clipboardWriteText: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@/ipc/client", () => ({
  api: {
    aboutInfo: () => mocks.aboutInfo(),
    openUrl: (url: string) => mocks.openUrl(url),
  },
}));
vi.mock("sonner", () => ({
  toast: {
    success: (message: string) => mocks.toastSuccess(message),
    error: (message: string) => mocks.toastError(message),
  },
}));
vi.mock("../CrashReportsSection", () => ({ CrashReportsSection: () => null }));

const { AboutSection } = await import("@/routes/Settings/AboutSection");

const TEXT = `${appGlyph()} is a local-first library for videos, photos, and audio.`;

function renderSection() {
  render(
    <I18nProvider>
      <AboutSection />
    </I18nProvider>,
  );
}

async function selectShareItem(label: string) {
  fireEvent.pointerDown(screen.getByRole("button", { name: "Share" }), {
    button: 0,
    ctrlKey: false,
  });
  fireEvent.click(await screen.findByRole("menuitem", { name: label }));
}

beforeEach(() => {
  mocks.aboutInfo.mockResolvedValue({
    version: "1.0.0",
    electron: "1.0.0",
    chrome: "1.0.0",
    node: "1.0.0",
  });
  mocks.openUrl.mockReset();
  mocks.openUrl.mockResolvedValue(undefined);
  mocks.clipboardWriteText.mockReset();
  mocks.clipboardWriteText.mockResolvedValue(undefined);
  mocks.toastSuccess.mockReset();
  mocks.toastError.mockReset();
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: mocks.clipboardWriteText },
  });
});

describe("AboutSection sharing", () => {
  it.each([
    ["Share on X", "x"],
    ["Share on Bluesky", "bluesky"],
    ["Share on Reddit", "reddit"],
  ] as const)("opens the %s compose page", async (label, service) => {
    renderSection();
    await selectShareItem(label);

    await waitFor(() =>
      expect(mocks.openUrl).toHaveBeenCalledWith(buildShareUrl(service, TEXT)),
    );
  });

  it("copies the official site link and confirms success", async () => {
    renderSection();
    await selectShareItem("Copy link");

    await waitFor(() => {
      expect(mocks.clipboardWriteText).toHaveBeenCalledWith(SHARE_SITE_URL);
      expect(mocks.toastSuccess).toHaveBeenCalledWith("Link copied");
    });
  });

  it("reports when copying the link fails", async () => {
    mocks.clipboardWriteText.mockRejectedValue(new Error("denied"));
    renderSection();
    await selectShareItem("Copy link");

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith("Could not copy the link"),
    );
  });
});
