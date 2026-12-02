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
import { WorkspaceRail } from "../WorkspaceRail";

const KEY = "meguri-phone-logo";
const A = "data:image/png;base64,AAA";
const B = "data:image/png;base64,BBB";

function mockHost(invoke: (channel: string) => Promise<unknown>) {
  (globalThis as unknown as { api: unknown }).api = {
    invoke,
    on: () => () => {},
    appGlyph: "巡",
  };
}
function renderRail() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider>
        <WorkspaceRail workspaces={[]} current="" onSelect={() => {}} />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("rail logo", () => {
  it("shows the host's logo", async () => {
    mockHost(async () => A);
    renderRail();
    const img = await screen.findByRole("img");
    expect(img.getAttribute("src")).toBe(A);
    expect(img.getAttribute("draggable")).toBe("false");
  });

  it("shows the cached logo before the host answers", () => {
    localStorage.setItem(KEY, A);
    mockHost(() => new Promise(() => {}));
    renderRail();
    expect(screen.getByRole("img").getAttribute("src")).toBe(A);
  });

  it("replaces the cached logo with the fetched one", async () => {
    localStorage.setItem(KEY, A);
    mockHost(async () => B);
    renderRail();
    await waitFor(() =>
      expect(screen.getByRole("img").getAttribute("src")).toBe(B),
    );
    expect(localStorage.getItem(KEY)).toBe(B);
  });

  it("keeps the glyph without a logo", async () => {
    const invoke = vi.fn(async () => {
      throw new Error("unknown channel");
    });
    mockHost(invoke);
    renderRail();
    await waitFor(() => expect(invoke).toHaveBeenCalled());
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText("巡")).toBeTruthy();
  });

  it("ignores a bad cached value", () => {
    localStorage.setItem(KEY, "javascript:x");
    mockHost(() => new Promise(() => {}));
    renderRail();
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText("巡")).toBeTruthy();
  });

  it("falls back to the glyph when the image fails", async () => {
    mockHost(async () => A);
    renderRail();
    fireEvent.error(await screen.findByRole("img"));
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText("巡")).toBeTruthy();
  });

  it("tries the fetched logo after the cached one failed", async () => {
    localStorage.setItem(KEY, A);
    let answer: (v: string) => void = () => {};
    mockHost(() => new Promise((r) => (answer = r)));
    renderRail();
    fireEvent.error(screen.getByRole("img"));
    expect(screen.queryByRole("img")).toBeNull();
    answer(B);
    await waitFor(() =>
      expect(screen.getByRole("img").getAttribute("src")).toBe(B),
    );
  });

  it("ignores a host answer that is not a PNG data URL", async () => {
    const invoke = vi.fn(async () => "data:image/svg+xml,<svg/>");
    mockHost(invoke);
    renderRail();
    await waitFor(() => expect(invoke).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("img")).toBeNull();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("still shows the logo when storage throws", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    mockHost(async () => A);
    renderRail();
    expect((await screen.findByRole("img")).getAttribute("src")).toBe(A);
  });
});
