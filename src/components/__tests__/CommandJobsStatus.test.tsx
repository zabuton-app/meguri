// The command jobs in the status bar (#744): absent until a command has run,
// then how many are left and a list where a job can be stopped, its new file
// shown, or its program's output read.
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { CommandJobsStatus } from "@/components/CommandJobsStatus";
import type { QueryClient } from "@tanstack/react-query";
import {
  createTestQueryClient,
  renderWithProviders,
} from "@/test/renderWithProviders";
import type { CommandJob } from "@shared/commands";

const mocks = vi.hoisted(() => ({
  jobs: [] as unknown[],
  onJob: null as ((jobs: unknown[]) => void) | null,
  commandCancel: vi.fn<(id: string) => Promise<void>>(),
  commandJobReveal: vi.fn<(id: string) => Promise<void>>(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  toastLoading:
    vi.fn<
      (title: string, options: { description?: React.ReactNode }) => void
    >(),
  toastDismiss: vi.fn(),
}));

vi.mock("@/ipc/client", () => ({
  api: {
    commandJobs: () => Promise.resolve(mocks.jobs),
    commandCancel: (id: string) => mocks.commandCancel(id),
    commandJobReveal: (id: string) => mocks.commandJobReveal(id),
  },
  events: {
    onCommandJobs: (cb: (jobs: unknown[]) => void) => {
      mocks.onJob = cb;
      return () => {
        mocks.onJob = null;
      };
    },
    onCommandsChanged: () => () => {},
  },
}));

vi.mock("sonner", () => ({
  toast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
    loading: mocks.toastLoading,
    dismiss: mocks.toastDismiss,
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.jobs = [];
  mocks.commandCancel.mockResolvedValue(undefined);
  mocks.commandJobReveal.mockResolvedValue(undefined);
});

function job(id: string, over: Partial<CommandJob> = {}): CommandJob {
  return {
    id,
    commandId: "builtin.pcm-mov",
    commandName: "Convert audio to PCM (MOV)",
    files: [{ workspaceId: "w", fileId: 1, name: `${id}.mp4` }],
    state: "queued",
    error: null,
    output: null,
    outputName: null,
    progress: null,
    ...over,
  };
}

let qc: QueryClient;

function render() {
  qc = createTestQueryClient();
  return renderWithProviders(<CommandJobsStatus />, { queryClient: qc });
}

/** Sends an event once the first read of the jobs is in: main's answer is
 *  newer than any event that lands before it, so it replaces them. */
async function send(...changed: CommandJob[]) {
  await waitFor(() => {
    expect(mocks.onJob).not.toBeNull();
    expect(qc.getQueryState(["command_jobs"])?.status).toBe("success");
  });
  act(() => mocks.onJob!(changed));
}

const trigger = () => screen.getByTestId("command-jobs-status");

describe("CommandJobsStatus", () => {
  it("shows nothing until a command has run", async () => {
    render();
    await waitFor(() => expect(mocks.onJob).not.toBeNull());
    expect(screen.queryByTestId("command-jobs-status")).toBeNull();
  });

  it("counts what is left and stops a running job", async () => {
    render();
    await send(job("a", { state: "running" }));
    await send(job("b"));
    await waitFor(() =>
      expect(trigger().textContent).toContain("Commands: 2 left"),
    );
    fireEvent.click(trigger());
    expect(await screen.findByText("a.mp4")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Stop" })[0]);
    expect(mocks.commandCancel).toHaveBeenCalledWith("a");
  });

  it("shows how far the running job has got, when that is known (#746)", async () => {
    render();
    await send(job("a", { state: "running", progress: 0.456 }));
    await send(job("b"));
    await waitFor(() =>
      expect(trigger().textContent).toContain("Commands: 2 left · 45%"),
    );
    fireEvent.click(trigger());
    const bar = await screen.findByRole("progressbar");
    expect(bar.getAttribute("aria-valuenow")).toBe("45");
    expect(screen.getAllByRole("progressbar")).toHaveLength(1);
    await send(job("a", { state: "done", outputName: "a.mov" }));
    await waitFor(() => expect(screen.queryByRole("progressbar")).toBeNull());
    expect(trigger().textContent).toContain("Commands: 1 left");
    expect(trigger().textContent).not.toContain("%");
  });

  it("shows a done job's file and a failed job's output", async () => {
    mocks.jobs = [
      job("ok", { state: "done", outputName: "ok.mov" }),
      job("bad", {
        state: "failed",
        error: "the program exited with code 1",
        output: "Invalid data found",
      }),
    ];
    render();
    fireEvent.click(await screen.findByTestId("command-jobs-status"));
    fireEvent.click(
      await screen.findByRole("button", { name: "Show in folder" }),
    );
    expect(mocks.commandJobReveal).toHaveBeenCalledWith("ok");
    expect(screen.getByText("the program exited with code 1")).toBeTruthy();
    expect(screen.getByText("Invalid data found")).toBeTruthy();
  });

  it("says once how it went when the queue runs dry", async () => {
    render();
    await send(job("a", { state: "running" }));
    await send(job("b"));
    await send(job("a", { state: "done", outputName: "a.mov" }));
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
    await send(job("b", { state: "running" }));
    await send(job("b", { state: "failed", error: "x" }));
    expect(mocks.toastError).toHaveBeenCalledTimes(1);
    expect(mocks.toastError).toHaveBeenCalledWith(
      "1 command run failed",
      expect.objectContaining({ id: "command-jobs", dismissible: true }),
    );
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
  });

  it("follows the queue in one toast that cannot be closed meanwhile", async () => {
    render();
    await send(job("a", { state: "running", progress: 0.5 }));
    await send(job("b"));
    const [title, options] = mocks.toastLoading.mock.calls.at(-1)!;
    expect(title).toBe("Commands: 2 left · 50%");
    expect(options).toMatchObject({
      id: "command-jobs",
      dismissible: false,
      closeButton: false,
    });
    const shown = within(
      renderWithProviders(<>{options.description}</>).container,
    );
    expect(shown.getByText("a.mp4")).toBeTruthy();
    expect(shown.getByRole("progressbar").getAttribute("aria-valuenow")).toBe(
      "50",
    );

    await send(job("a", { state: "done", outputName: "a.mov" }));
    await send(job("b", { state: "running" }));
    expect(mocks.toastLoading.mock.calls.at(-1)![0]).toBe("Commands: 1 left");
    await send(job("b", { state: "done", outputName: "b.mov" }));
    // The same toast, now one that can be closed and goes by itself.
    expect(mocks.toastSuccess).toHaveBeenCalledWith(
      "2 command runs finished",
      expect.objectContaining({
        id: "command-jobs",
        dismissible: true,
        duration: undefined,
      }),
    );
  });

  it("counts every job one event carries", async () => {
    render();
    await send(job("a", { state: "running" }), job("b"), job("c"));
    await waitFor(() =>
      expect(trigger().textContent).toContain("Commands: 3 left"),
    );
    await send(
      job("a", { state: "done", outputName: "a.mov" }),
      job("b", { state: "done", outputName: "b.mov" }),
      job("c", { state: "failed", error: "x" }),
    );
    expect(mocks.toastError).toHaveBeenCalledWith(
      "1 command run failed",
      expect.objectContaining({ id: "command-jobs" }),
    );
  });

  it("takes the toast away when every job was cancelled", async () => {
    render();
    await send(job("a", { state: "running" }));
    await send(job("a", { state: "cancelled" }));
    expect(mocks.toastDismiss).toHaveBeenCalledWith("command-jobs");
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
    expect(mocks.toastError).not.toHaveBeenCalled();
  });
});
