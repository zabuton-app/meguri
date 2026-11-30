import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "@/test/renderWithProviders";
import { PairPage } from "../PairPage";

function mockFetch(status: number) {
  const f = vi.fn(async () =>
    status === 200 ? Response.json({ ok: true }) : new Response("", { status }),
  );
  vi.stubGlobal("fetch", f);
  return f;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("PairPage", () => {
  it("pairs and clears the secret from the address", async () => {
    const f = mockFetch(200);
    const replace = vi.spyOn(history, "replaceState");
    const onPaired = vi.fn();
    renderWithProviders(<PairPage onPaired={onPaired} />, { route: "abc123" });
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "My phone" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Pair" }));
    await waitFor(() => expect(onPaired).toHaveBeenCalled());
    expect(f).toHaveBeenCalledWith(
      "/api/pair",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ secret: "abc123", name: "My phone" }),
      }),
    );
    expect(replace).toHaveBeenCalledWith(null, "", "/");
  });

  it("an expired code explains what to do", async () => {
    mockFetch(403);
    renderWithProviders(<PairPage onPaired={vi.fn()} />, { route: "abc" });
    fireEvent.click(screen.getByRole("button", { name: "Pair" }));
    expect(await screen.findByText(/no longer valid/)).toBeTruthy();
  });

  it("a page without a secret explains what to do", () => {
    renderWithProviders(<PairPage onPaired={vi.fn()} />, { route: "" });
    expect(screen.getByText(/no longer valid/)).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Open your library" })
        .getAttribute("href"),
    ).toBe("/");
  });
});
