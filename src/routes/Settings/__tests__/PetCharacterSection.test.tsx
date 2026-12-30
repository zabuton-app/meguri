// Settings: picking the pet's character.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { PetEntry } from "@/ipc/types";
import { defaultAppStatus } from "@/test/fixtures";
import { renderWithProviders } from "@/test/renderWithProviders";

const petsList = vi.fn<() => Promise<PetEntry[]>>();
const petsOpenFolder = vi.fn<() => Promise<void>>();
const toastError = vi.fn<(message: string) => void>();
vi.mock("@/ipc/client", () => ({
  api: {
    appStatus: () => Promise.resolve(defaultAppStatus),
    petsList: () => petsList(),
    petsOpenFolder: () => petsOpenFolder(),
  },
  events: {},
}));
vi.mock("sonner", () => ({
  toast: { error: (m: string) => toastError(m) },
  Toaster: () => null,
}));
vi.mock("@/components/pet/petSheet", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  // The test DOM does not decode images.
  loadPetSheet: (url: string) =>
    url.includes("broken")
      ? Promise.reject(new Error("not a pet sheet"))
      : Promise.resolve(9),
}));

const { PetCharacterSection } =
  await import("@/routes/Settings/PetCharacterSection");

const entry = (id: string, name: string): PetEntry => ({
  id,
  name,
  source: id.startsWith("codex:") ? "codex" : "meguri",
  version: "1",
});

const prefs = (value: object) =>
  localStorage.setItem("meguri.prefs", JSON.stringify(value));
const card = (name: RegExp) => screen.findByRole("button", { name });
const pressed = (el: HTMLElement) => el.getAttribute("aria-pressed");

describe("PetCharacterSection", () => {
  beforeEach(() => {
    localStorage.clear();
    toastError.mockReset();
    petsOpenFolder.mockReset().mockResolvedValue();
    petsList
      .mockReset()
      .mockResolvedValue([
        entry("codex:cat", "Cat"),
        entry("meguri:robot", "Robot"),
      ]);
  });

  it("offers the zabuton and every pet found", async () => {
    renderWithProviders(<PetCharacterSection />);
    expect(pressed(await card(/^Zabuton/))).toBe("true");
    expect(pressed(await card(/^Cat/))).toBe("false");
    expect(pressed(await card(/^Robot/))).toBe("false");
  });

  it("picks a pet at a click, and the zabuton again", async () => {
    renderWithProviders(<PetCharacterSection />);
    const robot = await card(/^Robot/);
    await waitFor(() => expect(robot).toHaveProperty("disabled", false));
    fireEvent.click(robot);
    expect(pressed(robot)).toBe("true");
    expect(pressed(await card(/^Zabuton/))).toBe("false");
    fireEvent.click(await card(/^Zabuton/));
    expect(pressed(robot)).toBe("false");
    expect(pressed(await card(/^Zabuton/))).toBe("true");
  });

  it("marks the pets that come from Codex", async () => {
    renderWithProviders(<PetCharacterSection />);
    expect(within(await card(/^Cat/)).getByText("Codex")).toBeTruthy();
    expect(within(await card(/^Robot/)).queryByText("Codex")).toBeNull();
  });

  it("turns down a pet whose sheet cannot be used, and says why", async () => {
    petsList.mockResolvedValue([entry("meguri:broken", "Broken")]);
    renderWithProviders(<PetCharacterSection />);
    const broken = await card(/^Broken/);
    await waitFor(() =>
      expect(broken.textContent).toContain("Its image cannot be used"),
    );
    expect(broken).toHaveProperty("disabled", true);
  });

  it("shows the zabuton as picked while the pick is missing", async () => {
    prefs({ petCharacter: "meguri:gone" });
    renderWithProviders(<PetCharacterSection />);
    await waitFor(async () =>
      expect(pressed(await card(/^Zabuton/))).toBe("true"),
    );
  });

  it("cannot be changed while the pet is put away", async () => {
    prefs({ petVisible: false });
    renderWithProviders(<PetCharacterSection />);
    expect(await card(/^Zabuton/)).toHaveProperty("disabled", true);
    expect(await card(/^Robot/)).toHaveProperty("disabled", true);
  });

  it("opens the pets folder", async () => {
    renderWithProviders(<PetCharacterSection />);
    fireEvent.click(await card(/^Open folder/));
    expect(petsOpenFolder).toHaveBeenCalledTimes(1);
  });

  it("reports a folder that does not open", async () => {
    petsOpenFolder.mockRejectedValue(new Error("no"));
    renderWithProviders(<PetCharacterSection />);
    fireEvent.click(await card(/^Open folder/));
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "Could not open the pets folder.",
      ),
    );
  });
});
