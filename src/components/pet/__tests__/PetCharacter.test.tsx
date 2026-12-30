// Another character in the zabuton's place: it does what the zabuton does,
// under its own name and at its own size.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { FILE_DRAG_MIME } from "@/lib/fileDrag";
import { defaultAppStatus, defaultWorkspacesList } from "@/test/fixtures";
import { renderWithProviders } from "@/test/renderWithProviders";

const collectionSetMembership = vi.fn();
let sheetLoaded: Promise<9 | 11>;

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  }),
  Toaster: () => null,
}));
vi.mock("@/ipc/client", () => ({
  api: {
    appStatus: () => Promise.resolve(defaultAppStatus),
    workspacesList: () => Promise.resolve(defaultWorkspacesList),
    petsList: () =>
      Promise.resolve([
        { id: "meguri:robot", source: "meguri", name: "Robot", version: "1" },
      ]),
    collectionSetMembership: (...args: unknown[]) =>
      collectionSetMembership(...args) as Promise<unknown>,
  },
  events: {
    onScanProgress: () => () => {},
    onScanDone: () => () => {},
    onWorkspaceChanged: () => () => {},
  },
  ALL_ID: "__all__",
  collectionTarget: (id: string) => `collection:${id}`,
}));
vi.mock("../petSheet", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  // The test DOM does not decode images.
  loadPetSheet: () => sheetLoaded,
}));

const { Pet } = await import("../Pet");

const robot = () => screen.findByRole("button", { name: "Robot" });
const shown = () =>
  document.querySelector("[data-pet-state]")?.getAttribute("data-pet-state");

describe("Pet with another character", () => {
  beforeEach(() => {
    sheetLoaded = Promise.resolve(9);
    collectionSetMembership.mockReset().mockResolvedValue({ changed: 1 });
    localStorage.setItem(
      "meguri.prefs",
      JSON.stringify({ petCharacter: "meguri:robot" }),
    );
  });
  afterEach(() => vi.restoreAllMocks());

  const setup = () =>
    renderWithProviders(<Pet active hasPool onDiscover={vi.fn()} />);

  it("goes by its own name, at its own size", async () => {
    setup();
    await robot();
    const root = document.querySelector<HTMLElement>("[data-pet]")!;
    expect(root.style.width).toBe("96px");
    expect(root.style.height).toBe("104px");
    expect(screen.queryByRole("button", { name: "Zabuton pet" })).toBeNull();
  });

  it("draws nothing until it is ready", async () => {
    let ready: (rows: 9) => void = () => {};
    sheetLoaded = new Promise((resolve) => (ready = resolve));
    setup();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(document.querySelector("[data-pet]")).toBeNull();
    ready(9);
    await robot();
  });

  it("hops with a jump as long as its row", async () => {
    const animate = vi.fn<(frames: unknown, options: unknown) => unknown>(
      () => ({
        cancel: () => {},
        playState: "finished",
      }),
    );
    const before = Object.getOwnPropertyDescriptor(
      Element.prototype,
      "animate",
    );
    Object.defineProperty(Element.prototype, "animate", {
      value: animate,
      configurable: true,
    });
    try {
      setup();
      fireEvent.click(await robot());
      expect(shown()).toBe("hop");
      const [frames, options] = animate.mock.calls[0];
      expect(options).toEqual({ duration: 840 });
      expect(JSON.stringify(frames)).toContain("translateY(-20px)");
    } finally {
      if (before) Object.defineProperty(Element.prototype, "animate", before);
      else delete (Element.prototype as { animate?: unknown }).animate;
    }
  });

  it("eats what is dropped on it", async () => {
    setup();
    const pet = await robot();
    const files = JSON.stringify([{ workspaceId: "ws-a", fileId: 1 }]);
    fireEvent.drop(pet, {
      dataTransfer: { types: [FILE_DRAG_MIME], getData: () => files },
    });
    expect(shown()).toBe("munch");
    await waitFor(() => expect(shown()).toBe("yum"), { timeout: 3000 });
  });

  it("waves goodbye when it is put away", async () => {
    setup();
    fireEvent.contextMenu(await robot());
    fireEvent.click(await screen.findByRole("menuitem", { name: "Put away" }));
    expect(shown()).toBe("fold");
    await waitFor(
      () => expect(document.querySelector("[data-pet]")).toBeNull(),
      { timeout: 3000 },
    );
  });
});
