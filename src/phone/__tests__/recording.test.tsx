// What the phone tells the host about a file it opens and plays (#1156).
import { useEffect } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { POSITION_REPORT_INTERVAL_MS } from "@/lib/positionReporter";
import { WATCH_LATER_ID, remoteWorkspaceId } from "@shared/workspaceIds";
import { usePlayer } from "../player/usePlayer";
import type { Player } from "../player/usePlayer";
import {
  holdLists,
  recordsSettled,
  refreshAfterRecords,
  usePlayRecording,
  useRecordView,
} from "../recording";

// The client keeps the bridge it finds as it loads.
const bridge = vi.hoisted(() => {
  const api: {
    invoke: (channel: string, args?: unknown) => Promise<unknown>;
    on: () => () => void;
  } = { invoke: () => Promise.resolve(null), on: () => () => {} };
  (globalThis as unknown as { api: unknown }).api = api;
  return api;
});

const PEER = remoteWorkspaceId("3f2b8c1e-9a4d-4e6f-8b1a-2c3d4e5f6a7b", "ab12");
const calls: [string, Record<string, unknown>][] = [];
let fail = false;
const named = (channel: string) =>
  calls.filter(([c]) => c === channel).map(([, args]) => args);
const positions = () => named("file_save_position");

let player: Player;
function Playing({
  id = 7,
  workspaceId = "a",
  remuxed = false,
}: {
  id?: number;
  workspaceId?: string;
  remuxed?: boolean;
}) {
  const report = usePlayRecording({ workspaceId, id });
  const p = usePlayer({
    src: `http://127.0.0.1:1/m/${id}`,
    remuxed,
    duration: 1000,
    report,
  });
  const { ref, src } = p;
  useEffect(() => {
    player = p;
  });
  return <video data-testid="v" ref={ref} src={src} />;
}
function Viewing(props: { id: number; kind?: string; workspaceId?: string }) {
  useRecordView(
    props.kind
      ? {
          workspaceId: props.workspaceId ?? "a",
          id: props.id,
          kind: props.kind,
        }
      : undefined,
  );
  return null;
}

let qc: QueryClient;
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={qc}>{children}</QueryClientProvider>
);
const setup = (props: Parameters<typeof Playing>[0] = {}) => {
  const view = render(<Playing {...props} />, { wrapper });
  const el = view.getByTestId("v") as HTMLVideoElement;
  const at = (sec: number) => {
    Object.defineProperty(el, "currentTime", {
      value: sec,
      configurable: true,
      writable: true,
    });
    fireEvent.timeUpdate(el);
  };
  return { ...view, el, at };
};
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  qc = new QueryClient();
  calls.length = 0;
  fail = false;
  bridge.invoke = (channel, args) => {
    calls.push([channel, args as Record<string, unknown>]);
    return fail ? Promise.reject(new Error("away")) : Promise.resolve(null);
  };
  HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve());
  HTMLMediaElement.prototype.pause = vi.fn() as never;
});
afterEach(() => {
  cleanup();
  holdLists(false);
  vi.useRealTimers();
});

it("records one play for a file, however often it is paused", () => {
  const { el } = setup();
  expect(calls).toEqual([]);
  fireEvent.playing(el);
  fireEvent.pause(el);
  fireEvent.playing(el);
  expect(named("file_record_play")).toEqual([
    { id: 7, workspaceId: "a", via: "browser", position: undefined },
  ]);
});

it("records the play on the next start when the host was away", async () => {
  const { el } = setup();
  fail = true;
  fireEvent.playing(el);
  await wait(0);
  fail = false;
  fireEvent.playing(el);
  expect(named("file_record_play")).toHaveLength(2);
});

it("reports the position now and then, and at once on a pause", async () => {
  const { el, at } = setup();
  fireEvent.playing(el);
  at(10);
  expect(positions()).toEqual([]);
  await wait(POSITION_REPORT_INTERVAL_MS);
  at(15);
  at(16);
  expect(positions()).toMatchObject([{ position: 15, urgent: false }]);
  fireEvent.pause(el);
  expect(positions()[1]).toMatchObject({
    id: 7,
    workspaceId: "a",
    position: 16,
    duration: 1000,
    urgent: true,
  });
});

it("reports nothing for a file that was not played", async () => {
  const { at, unmount } = setup();
  await wait(POSITION_REPORT_INTERVAL_MS);
  at(0);
  unmount();
  expect(calls).toEqual([]);
});

it("reports the end as the end", () => {
  const { el, at } = setup();
  fireEvent.playing(el);
  at(999.8);
  fireEvent.ended(el);
  expect(positions()).toMatchObject([
    { position: 1000, ended: true, urgent: true },
  ]);
});

it("reports where the page was left when it is hidden or closed", () => {
  const { el, at, unmount } = setup();
  fireEvent.playing(el);
  at(40);
  const hidden = vi
    .spyOn(document, "visibilityState", "get")
    .mockReturnValue("hidden");
  fireEvent(document, new Event("visibilitychange"));
  hidden.mockRestore();
  expect(positions()).toMatchObject([{ position: 40, urgent: true }]);
  at(50);
  unmount();
  expect(positions()[1]).toMatchObject({ position: 50, urgent: true });
});

it("books the position on the file that was playing when another opens", () => {
  const { el, at, rerender } = setup();
  fireEvent.playing(el);
  at(40);
  rerender(<Playing id={8} />);
  at(0);
  expect(positions()).toMatchObject([{ id: 7, position: 40 }]);
  fireEvent.playing(el);
  expect(named("file_record_play")).toMatchObject([{ id: 7 }, { id: 8 }]);
});

it("reports a converted stream's place in the file, not in the stream", async () => {
  const { el, at } = setup({ remuxed: true });
  fireEvent.playing(el);
  act(() => player.seek(120));
  await wait(1000);
  at(5);
  fireEvent.pause(el);
  expect(positions()).toMatchObject([{ position: 125, urgent: true }]);
});

it("patches the cached row with the resume point", () => {
  const row = { id: 7, workspaceId: "a", resumePosition: null, progress: null };
  const key = ["files_search", "a", {}];
  qc.setQueryData(key, {
    pages: [{ items: [row], nextCursor: null }],
    pageParams: [null],
  });
  const { el, at } = setup();
  fireEvent.playing(el);
  at(100);
  fireEvent.pause(el);
  expect(qc.getQueryData(key)).toMatchObject({
    pages: [{ items: [{ resumePosition: 100, progress: 0.1 }] }],
  });
});

it("writes nothing about another PC's file", () => {
  const { el, at } = setup({ workspaceId: PEER });
  fireEvent.playing(el);
  at(40);
  fireEvent.pause(el);
  render(<Viewing id={1} kind="image" workspaceId={PEER} />, { wrapper });
  expect(calls).toEqual([]);
});

it("records an opened file once it has loaded, and an image as played", () => {
  const view = render(<Viewing id={1} />, { wrapper });
  expect(calls).toEqual([]);
  view.rerender(<Viewing id={1} kind="video" />);
  view.rerender(<Viewing id={1} kind="video" />);
  expect(calls).toEqual([["file_record_open", { id: 1, workspaceId: "a" }]]);
  view.rerender(<Viewing id={2} kind="image" />);
  expect(named("file_record_play")).toMatchObject([{ id: 2 }]);
  expect(named("file_record_open")).toHaveLength(1);
});

it("recordsSettled waits for what is on its way", async () => {
  let answer = () => {};
  bridge.invoke = () =>
    new Promise<null>((resolve) => (answer = () => resolve(null)));
  render(<Viewing id={1} kind="audio" />, { wrapper });
  let settled = false;
  void recordsSettled().then(() => (settled = true));
  await wait(0);
  expect(settled).toBe(false);
  answer();
  await wait(0);
  expect(settled).toBe(true);
});

it("leaves the lists under the file alone until they are refreshed", async () => {
  const later = `collection:${WATCH_LATER_ID}`;
  const keys = {
    plain: ["files_search", "a", {}],
    opened: ["files_search", "a", { sort: "accessed" }],
    continue: ["files_search", "a", { inProgress: true }],
    later: ["files_search", later, {}],
  };
  for (const key of Object.values(keys))
    qc.setQueryData(key, { pages: [], pageParams: [] });
  qc.setQueryData(["workspaces_list"], {
    workspaces: [],
    collections: [
      { id: WATCH_LATER_ID, items: [{ workspaceId: "a", fileId: 7 }] },
    ],
  });
  const stale = () =>
    Object.entries(keys)
      .filter(([, key]) => qc.getQueryState(key)?.isInvalidated)
      .map(([name]) => name);

  holdLists(true);
  const { el, at, unmount } = setup();
  fireEvent.playing(el);
  at(40);
  fireEvent.ended(el);
  unmount();
  await wait(0);
  // Its menu no longer offers to take it off.
  expect(qc.getQueryData(["workspaces_list"])).toMatchObject({
    collections: [{ items: [] }],
  });
  expect(stale()).toEqual([]);

  holdLists(false);
  await refreshAfterRecords(qc);
  expect(stale()).toEqual(["opened", "continue", "later"]);
});

it("waits for the next close when another file is open by then", async () => {
  const key = ["files_search", "a", { sort: "accessed" }];
  qc.setQueryData(key, { pages: [], pageParams: [] });
  const refreshed = refreshAfterRecords(qc);
  holdLists(true);
  expect(await refreshed).toBe(false);
  expect(qc.getQueryState(key)?.isInvalidated).toBe(false);
  holdLists(false);
  expect(await refreshAfterRecords(qc)).toBe(true);
  expect(qc.getQueryState(key)?.isInvalidated).toBe(true);
});

it("reads the lists again for audio that stops with no file open", async () => {
  const key = ["files_search", "a", { inProgress: true }];
  qc.setQueryData(key, { pages: [], pageParams: [] });
  const { el, at } = setup();
  holdLists(true);
  fireEvent.playing(el);
  at(40);
  fireEvent.pause(el);
  await wait(0);
  expect(qc.getQueryState(key)?.isInvalidated).toBe(false);
  holdLists(false);
  at(50);
  fireEvent.pause(el);
  await wait(0);
  expect(qc.getQueryState(key)?.isInvalidated).toBe(true);
});
