import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import type { RemotePeerCode } from "@shared/ipc/schema";
import { renderWithProviders } from "@/test/renderWithProviders";

const toastSuccess = vi.fn<(message: string) => void>();
vi.mock("sonner", () => ({
  toast: { success: (m: string) => toastSuccess(m) },
}));

const remotePeerCodeStart = vi.fn<() => Promise<RemotePeerCode>>();
vi.mock("@/ipc/client", () => ({
  api: { remotePeerCodeStart: () => remotePeerCodeStart() },
}));

const { PairAnotherMeguri } =
  await import("@/routes/Settings/PairAnotherMeguri");

const codeOf = (code: string, ms = 540_000): RemotePeerCode => ({
  code,
  expiresAt: Date.now() + ms,
  name: "study-pc",
});
const onError = vi.fn<() => void>();
const flush = () => act(async () => {});
const start = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Show pairing code" }));
  await flush();
};

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: false });
  remotePeerCodeStart.mockReset();
  onError.mockReset();
  toastSuccess.mockReset();
});
afterEach(() => vi.useRealTimers());

describe("PairAnotherMeguri", () => {
  it("shows the code, this PC's name and the time left after start", async () => {
    remotePeerCodeStart.mockResolvedValue(codeOf("meguri-pair:1:abc"));
    renderWithProviders(
      <PairAnotherMeguri listenerKey="a" onError={onError} />,
    );
    expect(screen.queryByLabelText("Pairing code")).toBeNull();
    await start();
    expect(screen.getByLabelText("Pairing code")).toHaveProperty(
      "value",
      "meguri-pair:1:abc",
    );
    expect(screen.getByText(/Expires in 9:00/)).toBeTruthy();
    expect(screen.getByText(/It works once/)).toBeTruthy();
    expect(screen.getByText(/see this PC as study-pc/)).toBeTruthy();
  });

  it("Copy writes the code to the clipboard", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>();
    writeText.mockResolvedValue();
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    remotePeerCodeStart.mockResolvedValue(codeOf("the-code"));
    renderWithProviders(
      <PairAnotherMeguri listenerKey="a" onError={onError} />,
    );
    await start();
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    expect(writeText).toHaveBeenCalledWith("the-code");
    await flush();
    expect(toastSuccess).toHaveBeenCalledWith("Pairing code copied");
  });

  it("shows the whole code wrapped, so a new one visibly differs", async () => {
    remotePeerCodeStart.mockResolvedValue(codeOf("meguri-pair:1:abc"));
    renderWithProviders(
      <PairAnotherMeguri listenerKey="a" onError={onError} />,
    );
    await start();
    const field = screen.getByLabelText("Pairing code");
    expect(field.tagName).toBe("TEXTAREA");
    expect(field.className).toContain("break-all");
  });

  it("reports a failed copy", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>();
    writeText.mockRejectedValue(new Error("denied"));
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    remotePeerCodeStart.mockResolvedValue(codeOf("the-code"));
    renderWithProviders(
      <PairAnotherMeguri listenerKey="a" onError={onError} />,
    );
    await start();
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await flush();
    expect(onError).toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it("New code asks for another code", async () => {
    remotePeerCodeStart
      .mockResolvedValueOnce(codeOf("first"))
      .mockResolvedValueOnce(codeOf("second"));
    renderWithProviders(
      <PairAnotherMeguri listenerKey="a" onError={onError} />,
    );
    await start();
    fireEvent.click(screen.getByRole("button", { name: "New code" }));
    await flush();
    expect(remotePeerCodeStart).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText("Pairing code")).toHaveProperty(
      "value",
      "second",
    );
  });

  it("replaces the code with an expired line when the time runs out", async () => {
    remotePeerCodeStart.mockResolvedValue(codeOf("gone", 3_000));
    renderWithProviders(
      <PairAnotherMeguri listenerKey="a" onError={onError} />,
    );
    await start();
    expect(screen.getByLabelText("Pairing code")).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(4_000);
    });
    expect(screen.queryByLabelText("Pairing code")).toBeNull();
    expect(screen.getByText("This code has expired.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "New code" })).toBeTruthy();
  });

  it("drops the code when the listener changes", async () => {
    remotePeerCodeStart.mockResolvedValue(codeOf("old"));
    const view = renderWithProviders(
      <PairAnotherMeguri listenerKey="a" onError={onError} />,
    );
    await start();
    view.rerender(<PairAnotherMeguri listenerKey="b" onError={onError} />);
    expect(screen.queryByLabelText("Pairing code")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Show pairing code" }),
    ).toBeTruthy();
  });

  it("reports a failed start", async () => {
    remotePeerCodeStart.mockRejectedValue(new Error("off"));
    renderWithProviders(
      <PairAnotherMeguri listenerKey="a" onError={onError} />,
    );
    await start();
    expect(onError).toHaveBeenCalled();
  });
});
