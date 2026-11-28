// Settings > Commands (#745): what was read from commands.json and what was
// skipped, and copying a built-in command into it.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import type { CommandsState } from "@shared/commands";
import { renderWithProviders } from "@/test/renderWithProviders";

const mocks = vi.hoisted(() => ({
  commandsList: vi.fn<() => Promise<CommandsState>>(),
  commandCopyBuiltin:
    vi.fn<(id: string, name: string) => Promise<{ id: string }>>(),
  commandsFileOpen: vi.fn<() => Promise<void>>(),
}));
vi.mock("@/ipc/client", () => ({
  api: {
    commandsList: () => mocks.commandsList(),
    commandCopyBuiltin: (id: string, name: string) =>
      mocks.commandCopyBuiltin(id, name),
    commandsFileOpen: () => mocks.commandsFileOpen(),
    commandsFileReveal: () => Promise.resolve(),
  },
}));

const { CommandsSection } = await import("@/routes/Settings/CommandsSection");

const STATE: CommandsState = {
  file: "/home/u/.config/meguri/commands.json",
  commands: [
    {
      id: "builtin.pcm-mov",
      name: "Convert audio to PCM (MOV)",
      kinds: ["video"],
      builtIn: true,
    },
    { id: "my.gif", name: "Make a GIF", kinds: ["video"], builtIn: false },
  ],
  problems: [
    {
      index: 1,
      id: "bad",
      message: 'outputDir: outputDir cannot start with "~"',
    },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.commandsList.mockResolvedValue(STATE);
  mocks.commandCopyBuiltin.mockResolvedValue({ id: "pcm-mov" });
  mocks.commandsFileOpen.mockResolvedValue(undefined);
});

describe("CommandsSection", () => {
  it("lists the file, the user's commands and what was skipped", async () => {
    renderWithProviders(<CommandsSection />);
    expect(await screen.findByText(STATE.file)).toBeTruthy();
    expect(screen.getByTestId("commands-own").textContent).toContain(
      "Make a GIF",
    );
    expect(screen.getByTestId("commands-problems").textContent).toContain(
      "command 2 (bad)",
    );
  });

  it("copies a built-in command by its id under a name of its own", async () => {
    renderWithProviders(<CommandsSection />);
    fireEvent.click(
      await screen.findByRole("button", { name: /copy to my commands/i }),
    );
    await waitFor(() =>
      expect(mocks.commandCopyBuiltin).toHaveBeenCalledWith(
        "builtin.pcm-mov",
        "Convert audio to PCM (MOV) (copy)",
      ),
    );
  });

  it("opens the file", async () => {
    renderWithProviders(<CommandsSection />);
    fireEvent.click(await screen.findByRole("button", { name: /open file/i }));
    await waitFor(() => expect(mocks.commandsFileOpen).toHaveBeenCalled());
  });
});
