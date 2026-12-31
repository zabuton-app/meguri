// The graph view around its canvas: data in, toggles, 2D / 3D, the
// settings panel, empty and truncated states, keyboard, and the
// WebGL-unavailable fallback. sigma needs WebGL, which jsdom lacks, so
// GraphCanvas is replaced by a stub that lists the visible nodes as buttons
// and records what it was given. jsdom has no Worker either, so the
// simulation keeps the placed positions and reports idle at once.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
} from "@testing-library/react";
import type { GraphPayload } from "@shared/ipc/graph";
import { renderWithProviders } from "@/test/renderWithProviders";
import { GRAPH_OPTIONS_KEY } from "../graphOptions";
import { GRAPH_SETTINGS_KEY } from "../graphSettings";
import type { MediaGraph } from "../model/types";
import type { Visibility } from "../model/visibility";
import { fk, payloadOf, tk } from "./fixtures";

const api = vi.hoisted(() => ({
  appStatus: vi.fn(),
  graphBuild: vi.fn(),
  graphLayoutGet: vi.fn(),
  graphLayoutSet: vi.fn(),
}));
// The thumb:done listener the view registered, to fire the event by hand.
const thumbDone = vi.hoisted(() => ({
  emit: null as null | ((e: { id: number; workspaceId?: string }) => void),
}));
vi.mock("@/ipc/client", () => ({
  api,
  events: {
    onThumbDone: (cb: (e: { id: number; workspaceId?: string }) => void) => {
      thumbDone.emit = cb;
      return () => {
        thumbDone.emit = null;
      };
    },
  },
}));

// The callbacks of the ResizeObservers in use, to report a resize by hand
// (jsdom lays nothing out).
const resizes = vi.hoisted(() => new Set<() => void>());
type TestImage = {
  src: string;
  onload: ((event: Event) => unknown) | null;
  onerror: ((event: Event) => unknown) | null;
};
const frameImages = vi.hoisted(() => [] as TestImage[]);

class FrameImage {
  onload: TestImage["onload"] = null;
  onerror: TestImage["onerror"] = null;
  private url = "";

  set src(url: string) {
    this.url = url;
    if (url !== "data:,") frameImages.push(this);
  }

  get src() {
    return this.url;
  }
}

const nav = vi.hoisted(() => ({ navigate: vi.fn() }));
vi.mock("react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router")>()),
  useNavigate: () => nav.navigate,
}));

const canvas = vi.hoisted(() => ({
  fail: false,
  renders: 0,
  props: null as null | {
    graph: MediaGraph;
    visibility: Visibility;
    focus: string | null;
    thumbnails: boolean;
  },
  fit: vi.fn(),
  focus: vi.fn(),
}));
vi.mock("../GraphCanvas", async () => {
  const React = await import("react");
  return {
    GraphCanvas: (props: {
      graph: MediaGraph;
      visibility: Visibility;
      focus: string | null;
      thumbnails: boolean;
      onHover: (key: string | null) => void;
      onClickNode: (key: string) => void;
      onClickStage: () => void;
      onDragStart: (key: string) => boolean;
      onDrag: (key: string, x: number, y: number) => void;
      onDragEnd: (key: string) => void;
      ref?: React.Ref<unknown>;
    }) => {
      if (canvas.fail) throw new Error("no WebGL");
      canvas.renders += 1;
      canvas.props = props;
      React.useImperativeHandle(props.ref, () => ({
        fit: canvas.fit,
        zoomIn: vi.fn(),
        zoomOut: vi.fn(),
        focus: canvas.focus,
      }));
      return (
        <div data-testid="canvas">
          {[...props.visibility.nodes].map((key) => (
            <button
              key={key}
              type="button"
              data-testid={`node ${key}`}
              onClick={() => props.onClickNode(key)}
              onMouseEnter={() => props.onHover(key)}
              onMouseLeave={() => props.onHover(null)}
              onMouseDown={() => {
                if (props.onDragStart(key)) props.onDrag(key, 123, 45);
              }}
              onMouseUp={() => props.onDragEnd(key)}
            />
          ))}
          <button
            type="button"
            data-testid="stage"
            onClick={props.onClickStage}
          />
        </div>
      );
    },
  };
});

// The 3D canvas is the same stand-in (it takes the same props and handle).
vi.mock("../GraphCanvas3D", async () => {
  const m = await import("../GraphCanvas");
  return { GraphCanvas3D: m.GraphCanvas };
});

// Imported after the mocks.
const { GraphView } = await import("../GraphView");
const { SimClient } = await import("../sim/simClient");
const { GRAPH_DIMS_KEY } = await import("../GraphView");

const FILES = [
  { path: "a.mp4", tags: ["sea", "summer"], thumb: true },
  { path: "b.jpg", kind: "image", tags: ["sea", "summer"] },
  { path: "c.mp4", tags: ["sea", "res:4k"] },
  { path: "lone.mp4" },
];

function render(onFilterToken = vi.fn(), route = "/", scope = "w") {
  return renderWithProviders(
    <GraphView
      scope={scope}
      query={{}}
      ready
      keysActive
      onFilterToken={onFilterToken}
    />,
    { route },
  );
}

beforeEach(() => {
  resizes.clear();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      private notify: () => void;
      constructor(cb: () => void) {
        this.notify = cb;
      }
      observe() {
        resizes.add(this.notify);
      }
      unobserve() {}
      disconnect() {
        resizes.delete(this.notify);
      }
    },
  );
  frameImages.length = 0;
  vi.stubGlobal("Image", FrameImage);
  canvas.fail = false;
  canvas.props = null;
  api.appStatus.mockResolvedValue({ mediaBase: "http://media" });
  api.graphBuild.mockResolvedValue(payloadOf(FILES));
  api.graphLayoutGet.mockResolvedValue(null);
  api.graphLayoutSet.mockResolvedValue(undefined);
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function ready() {
  await screen.findByTestId(`node ${fk("a.mp4")}`);
}

/**
 * ready(), and the simulation loaded too: a node is drawn before the effect
 * that hands the graph to the simulation runs, and a drag before it finds no
 * node to hold. That effect frames the graph as it ends (fit(false)).
 */
async function readyToDrag() {
  await ready();
  await waitFor(() => expect(canvas.fit).toHaveBeenCalledWith(false));
}

describe("GraphView", () => {
  it("draws the files and tags, hiding generated tags and orphans by default", async () => {
    render();
    await ready();
    expect(screen.getByTestId(`node ${tk("sea")}`)).toBeTruthy();
    expect(screen.queryByTestId(`node ${tk("res:4k")}`)).toBeNull();
    expect(screen.queryByTestId(`node ${fk("lone.mp4")}`)).toBeNull();
    // Every shown node has a real position, framed once (both done in an
    // effect, which may land after the first paint).
    await waitFor(() => expect(canvas.fit).toHaveBeenCalledWith(false));
    const g = canvas.props?.graph;
    for (const key of canvas.props?.visibility.nodes ?? []) {
      const { x, y } = g?.getNodeAttributes(key) ?? { x: NaN, y: NaN };
      expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
    }
  });

  it("draws without a cache when the cache cannot be read, and settles", async () => {
    api.graphLayoutGet.mockRejectedValue(new Error("boom"));
    render();
    await screen.findByTestId(`node ${fk("a.mp4")}`, {}, { timeout: 3000 });
    await new Promise((r) => setTimeout(r, 50));
    // A cache stand-in that changed identity every render would rebuild the
    // graph, and so re-render, without end.
    const renders = canvas.renders;
    await new Promise((r) => setTimeout(r, 100));
    expect(canvas.renders).toBe(renders);
    expect(canvas.props?.visibility.nodes.size).toBeGreaterThan(0);
  });

  it("says when the graph could not be loaded", async () => {
    api.graphBuild.mockRejectedValue(new Error("boom"));
    render();
    expect(
      await screen.findByText(
        "Could not load the graph",
        {},
        { timeout: 3000 },
      ),
    ).toBeTruthy();
  });

  it("shows the empty state when nothing connects", async () => {
    api.graphBuild.mockResolvedValue(payloadOf([{ path: "lone.mp4" }]));
    render();
    expect(await screen.findByText("No connections to show")).toBeTruthy();
  });

  it("says when the cap cut the list", async () => {
    const p: GraphPayload = {
      ...payloadOf(FILES),
      totalFiles: 9000,
      truncated: true,
    };
    api.graphBuild.mockResolvedValue(p);
    render();
    expect(await screen.findByText(/Showing 4 of 9,000 files/)).toBeTruthy();
  });

  it("falls back to a notice when the canvas cannot start", async () => {
    canvas.fail = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    render();
    expect(await screen.findByText(/not available here/)).toBeTruthy();
    expect(screen.getByRole("toolbar")).toBeTruthy();
  });

  it("opens a file on click and filters by a tag on click", async () => {
    const onFilter = vi.fn();
    render(onFilter);
    await ready();
    fireEvent.click(screen.getByTestId(`node ${fk("b.jpg")}`));
    expect(nav.navigate).toHaveBeenCalledWith("/file/2?ws=w");
    fireEvent.click(screen.getByTestId(`node ${tk("sea")}`));
    expect(onFilter).toHaveBeenCalledWith("tag:sea");
  });

  it("opens from the search with Shift+Enter, or the picked node with Enter", async () => {
    const onFilter = vi.fn();
    render(onFilter);
    await ready();
    nav.navigate.mockClear();
    const box = screen.getByRole("combobox", { name: "Search the graph" });
    fireEvent.change(box, { target: { value: "B.J" } });
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
    expect(nav.navigate).toHaveBeenCalledWith("/file/2?ws=w");
    fireEvent.change(box, { target: { value: "sea" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onFilter).not.toHaveBeenCalled();
    await waitFor(() => expect(canvas.props?.focus).toBe(tk("sea")));
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onFilter).toHaveBeenCalledWith("tag:sea");
  });

  it("highlights a node found by name until Escape or the stage, and fits with F", async () => {
    render();
    await ready();
    const box = screen.getByRole("combobox", { name: "Search the graph" });
    fireEvent.change(box, { target: { value: "B.J" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(canvas.props?.focus).toBe(fk("b.jpg")));
    expect(canvas.focus).toHaveBeenCalledWith(fk("b.jpg"));
    (document.activeElement as HTMLElement | null)?.blur();
    const esc = new KeyboardEvent("keydown", {
      key: "Escape",
      cancelable: true,
    });
    act(() => void window.dispatchEvent(esc));
    expect(esc.defaultPrevented).toBe(true);
    await waitFor(() => expect(canvas.props?.focus).toBeNull());
    fireEvent.change(box, { target: { value: "B.J" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(canvas.props?.focus).toBe(fk("b.jpg")));
    fireEvent.click(screen.getByTestId("stage"));
    await waitFor(() => expect(canvas.props?.focus).toBeNull());
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(window, { key: "f" });
    expect(canvas.fit).toHaveBeenCalledWith();
  });

  it("drops a highlight the new data no longer has", async () => {
    const { queryClient } = render();
    await ready();
    const box = screen.getByRole("combobox", { name: "Search the graph" });
    fireEvent.change(box, { target: { value: "c.mp4" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(canvas.props?.focus).toBe(fk("c.mp4")));
    api.graphBuild.mockResolvedValue(payloadOf(FILES.slice(0, 2)));
    await act(() =>
      queryClient.invalidateQueries({ queryKey: ["graph_build"] }),
    );
    await waitFor(() => expect(canvas.props?.focus).toBeNull());
  });

  it("remembers the toggles", async () => {
    render();
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Auto tags" }));
    fireEvent.click(screen.getByRole("button", { name: "Orphans" }));
    await screen.findByTestId(`node ${tk("res:4k")}`);
    expect(screen.getByTestId(`node ${fk("lone.mp4")}`)).toBeTruthy();
    expect(
      JSON.parse(localStorage.getItem(GRAPH_OPTIONS_KEY) ?? "{}"),
    ).toMatchObject({
      showAutoTags: true,
      showOrphans: true,
    });
    cleanup();
    render();
    await screen.findByTestId(`node ${tk("res:4k")}`);
  });

  it("shows a file's thumbnail while the pointer is on its node", async () => {
    const { container } = render();
    await readyToDrag();
    const preview = () =>
      container.querySelector('[data-slot="graph-hover-thumbnail"] img');
    const a = screen.getByTestId(`node ${fk("a.mp4")}`);
    fireEvent.mouseEnter(a);
    await waitFor(() =>
      expect(preview()?.getAttribute("src")).toMatch(
        /^http:\/\/media\/ws\/w\/thumb\/1\?v=\d+$/,
      ),
    );
    // Not during a drag, where it would be in the way.
    fireEvent.mouseDown(a);
    expect(preview()).toBeNull();
    fireEvent.mouseUp(a);
    expect(preview()).not.toBeNull();
    fireEvent.mouseLeave(a);
    expect(preview()).toBeNull();

    // A file without a thumbnail, and a tag, have nothing to show.
    const b = screen.getByTestId(`node ${fk("b.jpg")}`);
    fireEvent.mouseEnter(b);
    expect(canvas.props?.focus).toBe(fk("b.jpg"));
    expect(preview()).toBeNull();
    fireEvent.mouseLeave(b);
    fireEvent.mouseEnter(screen.getByTestId(`node ${tk("sea")}`));
    expect(canvas.props?.focus).toBe(tk("sea"));
    expect(preview()).toBeNull();
  });

  it("cycles through video frames one at a time and stops when the node is left", async () => {
    const { container } = render();
    await readyToDrag();
    vi.useFakeTimers();
    try {
      const a = screen.getByTestId(`node ${fk("a.mp4")}`);
      const hover = () => fireEvent.mouseEnter(a);
      const poster = () =>
        container.querySelector<HTMLImageElement>(
          '[data-slot="graph-hover-thumbnail"] img',
        );
      const loadPoster = () => {
        const image = poster();
        if (!image) throw new Error("no hover thumbnail");
        Object.defineProperty(image, "naturalWidth", { value: 1920 });
        Object.defineProperty(image, "naturalHeight", { value: 1080 });
        fireEvent.load(image);
      };

      hover();
      loadPoster();
      fireEvent.mouseLeave(a);
      act(() => {
        vi.advanceTimersByTime(500);
      });
      expect(frameImages).toHaveLength(0);

      hover();
      loadPoster();
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(frameImages).toHaveLength(1);
      expect(frameImages[0].src).toBe("http://media/ws/w/frame/1?t=6&q=low");
      act(() => {
        vi.advanceTimersByTime(1500);
      });
      expect(frameImages).toHaveLength(1);

      act(() => {
        frameImages[0].onload?.(new Event("load"));
      });
      const frame = () =>
        container.querySelector<HTMLImageElement>(
          '[data-slot="graph-hover-scene-frame"]',
        );
      expect(frame()?.src).toBe("http://media/ws/w/frame/1?t=6&q=low");
      expect(frame()?.parentElement?.style.width).toBe("192px");
      expect(frame()?.parentElement?.style.height).toBe("108px");
      act(() => {
        vi.advanceTimersByTime(699);
      });
      expect(frameImages).toHaveLength(1);
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(frameImages).toHaveLength(2);
      expect(frameImages[1].src).toBe("http://media/ws/w/frame/1?t=18&q=low");

      const lastFrame = frame()?.src;
      act(() => {
        frameImages[1].onerror?.(new Event("error"));
      });
      expect(frame()?.src).toBe(lastFrame);

      for (const time of [31, 43, 56, 68, 81, 93]) {
        act(() => {
          vi.advanceTimersByTime(700);
        });
        const next = frameImages[frameImages.length - 1];
        expect(next.src).toBe(`http://media/ws/w/frame/1?t=${time}&q=low`);
        act(() => {
          next.onload?.(new Event("load"));
        });
      }
      act(() => {
        vi.advanceTimersByTime(700);
      });
      expect(frameImages).toHaveLength(9);
      expect(frameImages[8].src).toBe("http://media/ws/w/frame/1?t=6&q=low");

      fireEvent.mouseLeave(a);
      act(() => {
        vi.advanceTimersByTime(1400);
      });
      expect(frameImages).toHaveLength(9);
      // The frame still loading was cancelled.
      expect(frameImages[8].src).toBe("data:,");

      vi.useRealTimers();
      fireEvent.click(screen.getByRole("radio", { name: "3D" }));
      const node3d = await screen.findByTestId(`node ${fk("a.mp4")}`);
      vi.useFakeTimers();
      fireEvent.mouseEnter(node3d);
      loadPoster();
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(frameImages).toHaveLength(10);
      expect(frameImages[9].src).toBe("http://media/ws/w/frame/1?t=6&q=low");
      fireEvent.mouseLeave(node3d);
    } finally {
      vi.useRealTimers();
    }
  });

  /** Hover the only video, `duration` seconds long, until its first frame is due. */
  async function hoverVideo(duration: number) {
    api.graphBuild.mockResolvedValue(
      payloadOf([
        { path: "a.mp4", thumb: true, duration, tags: ["sea"] },
        { path: "b.jpg", kind: "image", tags: ["sea"] },
      ]),
    );
    const { container } = render();
    await readyToDrag();
    vi.useFakeTimers();
    fireEvent.mouseEnter(screen.getByTestId(`node ${fk("a.mp4")}`));
    const poster = container.querySelector<HTMLImageElement>(
      '[data-slot="graph-hover-thumbnail"] img',
    )!;
    Object.defineProperty(poster, "naturalWidth", { value: 1920 });
    Object.defineProperty(poster, "naturalHeight", { value: 1080 });
    fireEvent.load(poster);
    act(() => {
      vi.advanceTimersByTime(300);
    });
  }
  /** Settle the frame being loaded, and wait for the next one to be due. */
  const settleFrame = (how: "onload" | "onerror") =>
    act(() => {
      frameImages[frameImages.length - 1][how]?.(new Event(how.slice(2)));
      vi.advanceTimersByTime(700);
    });

  it("stops asking for frames after five failures in a row", async () => {
    try {
      await hoverVideo(100);
      for (let i = 0; i < 4; i++) settleFrame("onerror");
      settleFrame("onload"); // starts the count again
      for (let i = 0; i < 4; i++) settleFrame("onerror");
      expect(frameImages).toHaveLength(10);
      settleFrame("onerror");
      act(() => {
        vi.advanceTimersByTime(5000);
      });
      expect(frameImages).toHaveLength(10);
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks for each second of a short video once", async () => {
    try {
      await hoverVideo(3);
      for (let i = 0; i < 3; i++) settleFrame("onload");
      expect(frameImages.map((f) => /t=(\d+)/.exec(f.src)?.[1])).toEqual([
        "0",
        "1",
        "2",
        "0",
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the poster of a video with only one second to show", async () => {
    try {
      await hoverVideo(1);
      expect(frameImages).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the poster still when hover preview is off", async () => {
    localStorage.setItem(
      "meguri.prefs",
      JSON.stringify({ hoverPreview: false }),
    );
    const { container } = render();
    await readyToDrag();
    vi.useFakeTimers();
    try {
      const a = screen.getByTestId(`node ${fk("a.mp4")}`);
      fireEvent.mouseEnter(a);
      const poster = container.querySelector<HTMLImageElement>(
        '[data-slot="graph-hover-thumbnail"] img',
      );
      if (!poster) throw new Error("no hover thumbnail");
      Object.defineProperty(poster, "naturalWidth", { value: 1920 });
      Object.defineProperty(poster, "naturalHeight", { value: 1080 });
      fireEvent.load(poster);
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(frameImages).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the poster still when reduced motion is requested", async () => {
    vi.spyOn(window, "matchMedia").mockReturnValue({
      matches: true,
      media: "(prefers-reduced-motion: reduce)",
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => true,
    } as MediaQueryList);
    const { container } = render();
    await readyToDrag();
    vi.useFakeTimers();
    try {
      fireEvent.mouseEnter(screen.getByTestId(`node ${fk("a.mp4")}`));
      const poster = container.querySelector<HTMLImageElement>(
        '[data-slot="graph-hover-thumbnail"] img',
      );
      if (!poster) throw new Error("no hover thumbnail");
      Object.defineProperty(poster, "naturalWidth", { value: 1920 });
      Object.defineProperty(poster, "naturalHeight", { value: 1080 });
      fireEvent.load(poster);
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(frameImages).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the poster still when a video's duration is unknown", async () => {
    api.graphBuild.mockResolvedValue(
      payloadOf([
        { path: "a.mp4", thumb: true, duration: null, tags: ["sea"] },
        { path: "b.jpg", kind: "image", tags: ["sea"] },
      ]),
    );
    const { container } = render();
    await readyToDrag();
    vi.useFakeTimers();
    try {
      fireEvent.mouseEnter(screen.getByTestId(`node ${fk("a.mp4")}`));
      const poster = container.querySelector<HTMLImageElement>(
        '[data-slot="graph-hover-thumbnail"] img',
      );
      if (!poster) throw new Error("no hover thumbnail");
      Object.defineProperty(poster, "naturalWidth", { value: 1920 });
      Object.defineProperty(poster, "naturalHeight", { value: 1080 });
      fireEvent.load(poster);
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(frameImages).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not animate image or audio thumbnails", async () => {
    api.graphBuild.mockResolvedValue(
      payloadOf([
        { path: "a.mp4", tags: ["shared"] },
        { path: "still.jpg", kind: "image", thumb: true, tags: ["shared"] },
        { path: "track.mp3", kind: "audio", thumb: true, tags: ["shared"] },
      ]),
    );
    const { container } = render();
    await readyToDrag();
    vi.useFakeTimers();
    try {
      for (const path of ["still.jpg", "track.mp3"]) {
        fireEvent.mouseEnter(screen.getByTestId(`node ${fk(path)}`));
        const poster = container.querySelector<HTMLImageElement>(
          '[data-slot="graph-hover-thumbnail"] img',
        );
        if (!poster) throw new Error("no hover thumbnail");
        Object.defineProperty(poster, "naturalWidth", { value: 1920 });
        Object.defineProperty(poster, "naturalHeight", { value: 1080 });
        fireEvent.load(poster);
        act(() => {
          vi.advanceTimersByTime(1000);
        });
        expect(frameImages).toHaveLength(0);
        fireEvent.mouseLeave(screen.getByTestId(`node ${fk(path)}`));
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the thumbnail by the pointer once it takes the picture's shape", async () => {
    const { container } = render();
    await ready();
    fireEvent.mouseEnter(screen.getByTestId(`node ${fk("a.mp4")}`));
    const img = await waitFor(() => {
      const el = container.querySelector<HTMLImageElement>(
        '[data-slot="graph-hover-thumbnail"] img',
      );
      if (!el) throw new Error("no thumbnail yet");
      return el;
    });
    const card = img.parentElement as HTMLElement;
    const stage = card.parentElement as HTMLElement;
    // jsdom lays nothing out: give the view and the card their sizes.
    Object.defineProperty(stage, "clientWidth", {
      value: 1000,
      configurable: true,
    });
    Object.defineProperty(stage, "clientHeight", { value: 800 });
    // Near the right edge, so the card sits to the left of the pointer,
    // where its place depends on its width.
    fireEvent.pointerMove(stage, { clientX: 950, clientY: 300 });
    expect(card.style.transform).toBe("translate(744px, 142px)");

    Object.defineProperty(img, "naturalWidth", { value: 1080 });
    Object.defineProperty(img, "naturalHeight", { value: 1920 });
    Object.defineProperty(card, "offsetWidth", { value: 83 });
    Object.defineProperty(card, "offsetHeight", { value: 146 });
    fireEvent.load(img);
    expect(card.style.width).toBe("81px");
    expect(card.style.transform).toBe("translate(853px, 140px)");

    // The view narrows under a pointer at rest: the card moves back inside.
    Object.defineProperty(stage, "clientWidth", { value: 900 });
    act(() => resizes.forEach((notify) => notify()));
    expect(card.style.transform).toBe("translate(813px, 140px)");
  });

  it("shows a thumbnail made after the graph was drawn", async () => {
    const { container } = render();
    await ready();
    const src = () =>
      container
        .querySelector('[data-slot="graph-hover-thumbnail"] img')
        ?.getAttribute("src");
    // b.jpg had no thumbnail when the payload was built.
    fireEvent.mouseEnter(screen.getByTestId(`node ${fk("b.jpg")}`));
    expect(src()).toBeUndefined();
    act(() => thumbDone.emit?.({ id: 2, workspaceId: "w" }));
    await waitFor(() =>
      expect(src()).toMatch(/^http:\/\/media\/ws\/w\/thumb\/2\?v=\d+$/),
    );
  });

  it("shows a thumbnail made since, for an event that names no workspace", async () => {
    const { container } = render();
    await ready();
    act(() => thumbDone.emit?.({ id: 2 }));
    fireEvent.mouseEnter(screen.getByTestId(`node ${fk("b.jpg")}`));
    await waitFor(() =>
      expect(
        container
          .querySelector('[data-slot="graph-hover-thumbnail"] img')
          ?.getAttribute("src"),
      ).toMatch(/^http:\/\/media\/ws\/w\/thumb\/2\?v=\d+$/),
    );
  });

  it("asks for a regenerated thumbnail under a new URL", async () => {
    const { container } = render();
    await ready();
    const src = () =>
      container
        .querySelector('[data-slot="graph-hover-thumbnail"] img')
        ?.getAttribute("src") ?? null;
    const versionOf = (url: string | null) => {
      const m = /^http:\/\/media\/ws\/w\/thumb\/1\?v=(\d+)$/.exec(url ?? "");
      if (!m) throw new Error(`not file 1's thumbnail: ${url}`);
      return Number(m[1]);
    };
    const hover = () =>
      fireEvent.mouseEnter(screen.getByTestId(`node ${fk("a.mp4")}`));
    hover();
    await waitFor(() => expect(src()).not.toBeNull());
    const first = versionOf(src());

    // Another file's does not count.
    act(() => thumbDone.emit?.({ id: 2, workspaceId: "w" }));
    await new Promise((r) => setTimeout(r, 150));
    expect(versionOf(src())).toBe(first);
    // Its own does, while it shows.
    act(() => thumbDone.emit?.({ id: 1, workspaceId: "w" }));
    await waitFor(() => expect(versionOf(src())).toBeGreaterThan(first));
    // So does an event that names no workspace.
    const named = versionOf(src());
    act(() => thumbDone.emit?.({ id: 1 }));
    await waitFor(() => expect(versionOf(src())).toBeGreaterThan(named));
    const second = versionOf(src());

    // The other view is a fresh mount: it must not fall back to a URL the
    // old picture may be cached under.
    fireEvent.click(screen.getByRole("radio", { name: "3D" }));
    await waitFor(() => expect(src()).toBeNull());
    await ready();
    hover();
    await waitFor(() => expect(src()).not.toBeNull());
    expect(versionOf(src())).toBeGreaterThan(second);
  });

  it("drops a thumbnail that fails to load, and tries again on the next hover", async () => {
    const { container } = render();
    await ready();
    const preview = () =>
      container.querySelector('[data-slot="graph-hover-thumbnail"] img');
    const a = screen.getByTestId(`node ${fk("a.mp4")}`);
    fireEvent.mouseEnter(a);
    const img = await waitFor(() => {
      const el = preview();
      if (!el) throw new Error("no thumbnail yet");
      return el;
    });
    // Out of sight until it has loaded.
    expect(img.parentElement?.style.opacity).toBe("0");
    fireEvent.error(img);
    expect(preview()).toBeNull();
    fireEvent.mouseLeave(a);
    fireEvent.mouseEnter(a);
    const again = preview();
    expect(again).not.toBeNull();
    if (!again) return;
    // The card takes the picture's shape: no margin around it.
    Object.defineProperty(again, "naturalWidth", { value: 1920 });
    Object.defineProperty(again, "naturalHeight", { value: 1080 });
    fireEvent.load(again);
    const card = again.parentElement;
    expect(card?.style.opacity).toBe("1");
    expect(card?.style.width).toBe("192px");
    expect(card?.style.height).toBe("108px");
  });

  it("drags a node: held where the pointer is, let go on release", async () => {
    const drag = vi.spyOn(SimClient.prototype, "drag");
    const release = vi.spyOn(SimClient.prototype, "release");
    render();
    await readyToDrag();
    fireEvent.mouseDown(screen.getByTestId(`node ${fk("a.mp4")}`));
    // Pinned where it was, then moved with the pointer.
    expect(drag).toHaveBeenCalledTimes(2);
    const [index] = drag.mock.calls[0];
    expect(drag.mock.calls[1]).toEqual([index, [123, 45]]);
    await waitFor(() => expect(canvas.props?.focus).toBe(fk("a.mp4")));
    fireEvent.mouseUp(screen.getByTestId(`node ${fk("a.mp4")}`));
    expect(release).toHaveBeenCalledWith(index);
    await waitFor(() => expect(canvas.props?.focus).toBeNull());
  });

  it("cools the graph down when the dragged node left with the data", async () => {
    const release = vi.spyOn(SimClient.prototype, "release");
    const load = vi.spyOn(SimClient.prototype, "load");
    const { queryClient } = render();
    await readyToDrag();
    fireEvent.mouseDown(screen.getByTestId(`node ${fk("c.mp4")}`));
    const loads = load.mock.calls.length;
    api.graphBuild.mockResolvedValue(payloadOf(FILES.slice(0, 2)));
    await act(() =>
      queryClient.invalidateQueries({ queryKey: ["graph_build"] }),
    );
    await waitFor(() =>
      expect(canvas.props?.visibility.nodes.has(fk("c.mp4"))).toBe(false),
    );
    // The new graph is drawn before the effect that hands it to the
    // simulation runs; until then the old index still holds the node.
    await waitFor(() => expect(load.mock.calls.length).toBeGreaterThan(loads));
    // The canvas ends the drag of a node that is gone.
    const props = canvas.props as unknown as { onDragEnd: (k: string) => void };
    act(() => props.onDragEnd(fk("c.mp4")));
    expect(release).toHaveBeenCalledWith(null);
  });

  it("switches to 3D: its own layout cache, a 3D simulation, remembered", async () => {
    const load = vi.spyOn(SimClient.prototype, "load");
    render();
    // The simulation is loaded by an effect that runs after the nodes are
    // drawn, so ready() alone can come before it.
    await ready();
    await waitFor(() => expect(load.mock.calls.at(-1)?.[0].dims).toBe(2));
    fireEvent.click(screen.getByRole("radio", { name: "3D" }));
    await waitFor(() =>
      expect(api.graphLayoutGet).toHaveBeenCalledWith("w", 3),
    );
    await ready();
    await waitFor(() => expect(load.mock.calls.at(-1)?.[0].dims).toBe(3));
    const last = load.mock.calls.at(-1)?.[0];
    expect(last?.pos.length).toBe(
      (canvas.props?.visibility.nodes.size ?? 0) * 3,
    );
    expect(localStorage.getItem(GRAPH_DIMS_KEY)).toBe("3");
    // Links are hairlines in 3D: no thickness to set.
    fireEvent.click(screen.getByRole("button", { name: "Graph settings" }));
    expect(screen.queryByRole("slider", { name: "Link thickness" })).toBeNull();
    expect(screen.getByRole("slider", { name: "Node size" })).toBeTruthy();
  });

  it("draws thumbnails while the visible files are within the limit", async () => {
    render();
    await ready();
    // a, b and c are shown (the orphan is not), under the default 150.
    expect(canvas.props?.thumbnails).toBe(true);
    cleanup();
    localStorage.setItem(
      GRAPH_SETTINGS_KEY,
      JSON.stringify({ display: { thumbnailLimit: 2 } }),
    );
    render();
    await ready();
    expect(canvas.props?.thumbnails).toBe(false);
  });

  it("switches thumbnails and their limit from the settings panel", async () => {
    render();
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Graph settings" }));
    const toggle = screen.getByRole("switch", { name: "Thumbnails" });
    const limit = screen.getByRole("slider", { name: "Thumbnail limit" });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect((limit as HTMLInputElement).value).toBe("150");
    expect(screen.getByRole("status").textContent).toBe("");

    // Under the three files on show: dots, and the panel says why.
    fireEvent.change(limit, { target: { value: "2" } });
    await waitFor(() => expect(canvas.props?.thumbnails).toBe(false));
    expect(screen.getByRole("status").textContent).toBe(
      "3 files shown (over the limit, so no thumbnails)",
    );
    fireEvent.change(limit, { target: { value: "10" } });
    await waitFor(() => expect(canvas.props?.thumbnails).toBe(true));
    expect(screen.getByRole("status").textContent).toBe("");

    fireEvent.click(toggle);
    await waitFor(() => expect(canvas.props?.thumbnails).toBe(false));
    expect((limit as HTMLInputElement).disabled).toBe(true);
    expect(
      JSON.parse(localStorage.getItem(GRAPH_SETTINGS_KEY) ?? "{}"),
    ).toMatchObject({ display: { thumbnails: false, thumbnailLimit: 10 } });

    fireEvent.click(screen.getByRole("button", { name: "Restore defaults" }));
    await waitFor(() => expect(canvas.props?.thumbnails).toBe(true));
    expect(
      screen
        .getByRole("switch", { name: "Thumbnails" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    expect(
      screen.getByRole<HTMLInputElement>("slider", { name: "Thumbnail limit" })
        .value,
    ).toBe("150");
  });

  it("leaves thumbnails to the flat graph", async () => {
    localStorage.setItem(GRAPH_DIMS_KEY, "3");
    localStorage.setItem(
      GRAPH_SETTINGS_KEY,
      JSON.stringify({ display: { thumbnailLimit: 2 } }),
    );
    render();
    await ready();
    expect(canvas.props?.thumbnails).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Graph settings" }));
    const toggle = screen.getByRole("switch", { name: "Thumbnails" });
    expect((toggle as HTMLButtonElement).disabled).toBe(true);
    expect(
      screen.getByRole<HTMLInputElement>("slider", { name: "Thumbnail limit" })
        .disabled,
    ).toBe(true);
    expect(screen.getByText("2D only")).toBeTruthy();
    // Over the limit, but in 3D the limit does not apply: no hint.
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("applies and remembers the forces from the settings panel", async () => {
    const setPhysics = vi.spyOn(SimClient.prototype, "setPhysics");
    render();
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Graph settings" }));
    const repel = screen.getByRole("slider", { name: "Repel force" });
    fireEvent.change(repel, { target: { value: "2" } });
    await waitFor(() =>
      expect(setPhysics).toHaveBeenLastCalledWith(
        expect.objectContaining({ repelStrength: 8 }),
      ),
    );
    expect(
      JSON.parse(localStorage.getItem(GRAPH_SETTINGS_KEY) ?? "{}"),
    ).toMatchObject({ forces: { repel: 2 } });
    fireEvent.click(screen.getByRole("radio", { name: "Plays" }));
    expect(
      JSON.parse(localStorage.getItem(GRAPH_SETTINGS_KEY) ?? "{}"),
    ).toMatchObject({ display: { sizeBy: "plays" } });
    fireEvent.click(screen.getByRole("button", { name: "Restore defaults" }));
    await waitFor(() =>
      expect(setPhysics).toHaveBeenLastCalledWith(
        expect.objectContaining({ repelStrength: 1000 }),
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("slider", { name: "Repel force" })).toBeNull();
  });

  it("saves positions once the simulation cools down", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      render();
      await ready();
      await act(() => vi.advanceTimersByTimeAsync(3_000));
      expect(api.graphLayoutSet).toHaveBeenCalled();
      const [scope, keys, xy] = api.graphLayoutSet.mock.calls[0] as [
        string,
        string[],
        number[],
      ];
      expect(scope).toBe("w");
      expect(xy).toHaveLength(keys.length * 2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not save the layout of a paired PC's graph", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { unmount } = render(
        vi.fn(),
        "/",
        "remote:0b6c8f9e-1d2a-4c3b-8e7f-9a0b1c2d3e4f:a1b2c3d4",
      );
      await ready();
      await act(() => vi.advanceTimersByTimeAsync(3_000));
      unmount();
      expect(api.graphLayoutSet).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
