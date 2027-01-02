import { beforeEach, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { HomeLayout } from "@/ipc/types";
import { createTestQueryClient } from "@/test/renderWithProviders";
import { DEFAULT_LAYOUT } from "../modules";

const mocks = vi.hoisted(() => ({
  homeLayoutGet: vi.fn<() => Promise<HomeLayout | null>>(),
  homeLayoutSet: vi.fn<(layout: HomeLayout | null) => Promise<void>>(),
}));
vi.mock("@/ipc/client", () => ({ api: mocks }));

const { useHomeLayout } = await import("../useHomeLayout");

const [first, second] = DEFAULT_LAYOUT;

function setup() {
  const qc = createTestQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return renderHook(() => useHomeLayout(), { wrapper }).result;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.homeLayoutGet.mockResolvedValue([first]);
  mocks.homeLayoutSet.mockResolvedValue(undefined);
});

it("is the default until it is changed, and nothing until it is read", async () => {
  mocks.homeLayoutGet.mockResolvedValue(null);
  const result = setup();
  expect(result.current.modules).toBeUndefined();
  await waitFor(() => expect(result.current.modules).toBe(DEFAULT_LAYOUT));
});

it("is the default when it cannot be read", async () => {
  mocks.homeLayoutGet.mockRejectedValue(new Error("no"));
  const result = setup();
  await waitFor(() => expect(result.current.modules).toBe(DEFAULT_LAYOUT));
});

it("stays empty when every module was removed", async () => {
  mocks.homeLayoutGet.mockResolvedValue([]);
  const result = setup();
  await waitFor(() => expect(result.current.modules).toEqual([]));
});

it("shows each change at once and saves them in order", async () => {
  const result = setup();
  await waitFor(() => expect(result.current.modules).toEqual([first]));
  act(() => {
    result.current.save([first, second]);
    result.current.save([second]);
  });
  await waitFor(() => expect(result.current.modules).toEqual([second]));
  await waitFor(() =>
    expect(mocks.homeLayoutSet.mock.calls.map(([layout]) => layout)).toEqual([
      [first, second],
      [second],
    ]),
  );
  expect(result.current.modules).toEqual([second]);
});

it("shows what is stored when a change could not be saved", async () => {
  mocks.homeLayoutSet.mockRejectedValue(new Error("disk full"));
  const result = setup();
  await waitFor(() => expect(result.current.modules).toEqual([first]));
  act(() => result.current.save([]));
  await waitFor(() => expect(mocks.homeLayoutGet).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(result.current.modules).toEqual([first]));
});
