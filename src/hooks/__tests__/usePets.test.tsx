// Which character the pet is: the pick when it can be used, else the zabuton.
import { act, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import type { PetEntry } from "@/ipc/types";
import { PreferencesProvider } from "@/settings/PreferencesProvider";
import { defaultAppStatus } from "@/test/fixtures";
import { createTestQueryClient } from "@/test/renderWithProviders";

const petsList = vi.fn<() => Promise<PetEntry[]>>();
const loadPetSheet = vi.fn<(url: string) => Promise<9 | 11>>();
vi.mock("@/ipc/client", () => ({
  api: {
    petsList: () => petsList(),
    appStatus: () => Promise.resolve(defaultAppStatus),
  },
}));
vi.mock("@/components/pet/petSheet", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  // The test DOM does not decode images.
  loadPetSheet: (url: string) => loadPetSheet(url),
}));

const { usePetCharacter } = await import("@/hooks/usePets");

const robot: PetEntry = {
  id: "meguri:robot",
  source: "meguri",
  name: "Robot",
  version: "1",
};

const pick = (id: string) =>
  localStorage.setItem("meguri.prefs", JSON.stringify({ petCharacter: id }));

function renderCharacter(client = createTestQueryClient()) {
  return renderHook(() => usePetCharacter(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>
        <PreferencesProvider>{children}</PreferencesProvider>
      </QueryClientProvider>
    ),
  }).result;
}

const refocus = () => {
  act(() => {
    window.dispatchEvent(new Event("focus"));
  });
};

describe("usePetCharacter", () => {
  beforeEach(() => {
    localStorage.clear();
    petsList.mockReset().mockResolvedValue([robot]);
    loadPetSheet.mockReset().mockResolvedValue(9);
  });

  it("is the zabuton without asking main when nothing was picked", () => {
    expect(renderCharacter().current).toBe("zabuton");
    expect(petsList).not.toHaveBeenCalled();
  });

  it("is null until the picked pet is ready, then that pet", async () => {
    pick(robot.id);
    const result = renderCharacter();
    expect(result.current).toBeNull();
    await waitFor(() =>
      expect(result.current).toEqual({
        id: robot.id,
        name: "Robot",
        url: `${defaultAppStatus.mediaBase}/pets/meguri%3Arobot/spritesheet?v=1`,
        rows: 9,
      }),
    );
  });

  it("falls back to the zabuton when the pick is gone, and keeps the pick", async () => {
    pick("meguri:gone");
    const result = renderCharacter();
    await waitFor(() => expect(result.current).toBe("zabuton"));
    expect(localStorage.getItem("meguri.prefs")).toContain("meguri:gone");
  });

  it("falls back when the sheet cannot be used", async () => {
    pick(robot.id);
    loadPetSheet.mockRejectedValue(new Error("not a pet sheet"));
    const result = renderCharacter();
    await waitFor(() => expect(result.current).toBe("zabuton"));
  });

  it("falls back when the pets cannot be listed at all", async () => {
    pick(robot.id);
    petsList.mockRejectedValue(new Error("no"));
    const result = renderCharacter();
    await waitFor(() => expect(result.current).toBe("zabuton"));
  });

  // A refetch that dropped the failure would take the zabuton away meanwhile.
  it("keeps the zabuton while a listing that failed is tried again", async () => {
    pick(robot.id);
    petsList.mockRejectedValue(new Error("no"));
    const result = renderCharacter();
    await waitFor(() => expect(result.current).toBe("zabuton"));
    petsList.mockReturnValue(new Promise(() => {}));
    refocus();
    await waitFor(() => expect(petsList).toHaveBeenCalledTimes(2));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(result.current).toBe("zabuton");
  });

  it("keeps the zabuton while a sheet that failed is tried again", async () => {
    pick(robot.id);
    loadPetSheet.mockRejectedValue(new Error("not a pet sheet"));
    const client = createTestQueryClient();
    const result = renderCharacter(client);
    await waitFor(() => expect(result.current).toBe("zabuton"));
    loadPetSheet.mockReturnValue(new Promise(() => {}));
    // As a card in Settings does when it asks for the same sheet.
    renderCharacter(client);
    await waitFor(() => expect(loadPetSheet).toHaveBeenCalledTimes(2));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(result.current).toBe("zabuton");
  });

  it("looks again when the window gets the focus", async () => {
    pick(robot.id);
    petsList.mockResolvedValueOnce([]);
    const result = renderCharacter();
    await waitFor(() => expect(result.current).toBe("zabuton"));
    refocus();
    await waitFor(() => expect(result.current).toMatchObject({ id: robot.id }));
    expect(petsList).toHaveBeenCalledTimes(2);
  });

  it("keeps the pet when a later listing fails", async () => {
    pick(robot.id);
    const result = renderCharacter();
    await waitFor(() => expect(result.current).toMatchObject({ id: robot.id }));
    petsList.mockRejectedValue(new Error("no"));
    refocus();
    await waitFor(() => expect(petsList).toHaveBeenCalledTimes(2));
    await act(() => Promise.resolve());
    expect(result.current).toMatchObject({ id: robot.id });
  });

  it("falls back when the sheet is replaced by a broken one", async () => {
    pick(robot.id);
    const result = renderCharacter();
    await waitFor(() => expect(result.current).toMatchObject({ id: robot.id }));
    petsList.mockResolvedValue([{ ...robot, version: "2" }]);
    loadPetSheet.mockRejectedValue(new Error("not a pet sheet"));
    refocus();
    await waitFor(() => expect(result.current).toBe("zabuton"));
  });
});
