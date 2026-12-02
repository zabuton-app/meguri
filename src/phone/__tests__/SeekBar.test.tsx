import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "@/test/renderWithProviders";
import { SeekBar, type SeekBarProps } from "../player/SeekBar";

class AutoImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(_: string) {
    setTimeout(() => this.onload?.(), 0);
  }
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function setup(props: Partial<SeekBarProps> = {}) {
  const onSeek = vi.fn();
  renderWithProviders(
    <SeekBar
      position={30}
      duration={100}
      disabled={false}
      bookmarks={[]}
      onSeek={onSeek}
      {...props}
    />,
  );
  const bar = screen.getByRole("slider");
  // x = 2 * seconds
  bar.getBoundingClientRect = () =>
    ({
      left: 0,
      width: 200,
      top: 0,
      right: 200,
      bottom: 44,
      height: 44,
    }) as DOMRect;
  return { bar, onSeek };
}

const down = (el: Element, clientX: number) =>
  fireEvent.pointerDown(el, { clientX, pointerId: 1, isPrimary: true });
const move = (el: Element, clientX: number) =>
  fireEvent.pointerMove(el, { clientX, pointerId: 1, isPrimary: true });
const up = (el: Element, clientX: number) =>
  fireEvent.pointerUp(el, { clientX, pointerId: 1, isPrimary: true });

describe("SeekBar", () => {
  it("is a slider with values and the position and duration under it", () => {
    const { bar } = setup();
    expect(bar.getAttribute("aria-valuemin")).toBe("0");
    expect(bar.getAttribute("aria-valuemax")).toBe("100");
    expect(bar.getAttribute("aria-valuenow")).toBe("30");
    expect(bar.getAttribute("aria-valuetext")).toBe("0:30 / 1:40");
    expect(bar.getAttribute("aria-label")).toBe("Seek");
    expect(screen.getByText("0:30")).toBeTruthy();
    expect(screen.getByText("1:40")).toBeTruthy();
  });

  it("drag moves the bubble without seeking, release seeks once", () => {
    const { bar, onSeek } = setup();
    down(bar, 20);
    move(bar, 100);
    expect(screen.getByTestId("seek-bubble").textContent).toBe("0:50");
    expect(onSeek).not.toHaveBeenCalled();
    up(bar, 100);
    expect(onSeek).toHaveBeenCalledTimes(1);
    expect(onSeek).toHaveBeenCalledWith(50);
    expect(screen.queryByTestId("seek-bubble")).toBeNull();
  });

  it("a second finger does not jump or end the drag", () => {
    const { bar, onSeek } = setup();
    down(bar, 20);
    fireEvent.pointerDown(bar, {
      clientX: 180,
      pointerId: 2,
      isPrimary: false,
    });
    fireEvent.pointerMove(bar, {
      clientX: 180,
      pointerId: 2,
      isPrimary: false,
    });
    expect(screen.getByTestId("seek-bubble").textContent).toBe("0:10");
    fireEvent.pointerUp(bar, { clientX: 180, pointerId: 2, isPrimary: false });
    expect(onSeek).not.toHaveBeenCalled();
    up(bar, 20);
    expect(onSeek).toHaveBeenCalledExactlyOnceWith(10);
  });

  it("a tap seeks at once", () => {
    const { bar, onSeek } = setup();
    down(bar, 60);
    up(bar, 60);
    expect(onSeek).toHaveBeenCalledExactlyOnceWith(30);
  });

  it("keeps the drag inside the bar", () => {
    const { bar, onSeek } = setup();
    down(bar, 20);
    move(bar, 500);
    up(bar, 500);
    expect(onSeek).toHaveBeenCalledWith(100);
  });

  it("arrow keys step 5 s, Home and End go to the edges", () => {
    const { bar, onSeek } = setup();
    fireEvent.keyDown(bar, { key: "ArrowRight" });
    expect(onSeek).toHaveBeenLastCalledWith(35);
    fireEvent.keyDown(bar, { key: "ArrowLeft" });
    expect(onSeek).toHaveBeenLastCalledWith(25);
    fireEvent.keyDown(bar, { key: "Home" });
    expect(onSeek).toHaveBeenLastCalledWith(0);
    fireEvent.keyDown(bar, { key: "End" });
    expect(onSeek).toHaveBeenLastCalledWith(100);
    expect(screen.queryByTestId("seek-bubble")).toBeNull();
  });

  it("shows bookmark marks", () => {
    setup({ bookmarks: [10, 90] });
    const marks = screen.getAllByTestId("seek-mark");
    expect(marks.map((m) => m.style.left)).toEqual(["10%", "90%"]);
  });

  it("disabled bar does not seek", () => {
    const { bar, onSeek } = setup({ disabled: true });
    expect(bar.getAttribute("aria-disabled")).toBe("true");
    down(bar, 60);
    up(bar, 60);
    fireEvent.keyDown(bar, { key: "ArrowRight" });
    expect(onSeek).not.toHaveBeenCalled();
    expect(screen.queryByTestId("seek-bubble")).toBeNull();
  });

  it("is disabled without a duration", () => {
    const { bar, onSeek } = setup({ duration: null });
    expect(bar.getAttribute("aria-disabled")).toBe("true");
    expect(bar.getAttribute("aria-valuemax")).toBeNull();
    down(bar, 60);
    up(bar, 60);
    expect(onSeek).not.toHaveBeenCalled();
  });

  it("the bubble shows a quantized frame for video and only the time for audio", async () => {
    vi.stubGlobal("Image", AutoImage);
    const frameAt = vi.fn((sec: number) => `/f?t=${sec}`);
    const { bar } = setup({ duration: 4000, position: 0, frameAt });
    down(bar, 100);
    move(bar, 101);
    // 4000 s * 101 / 200 = 2020 s; step 20 s
    expect(frameAt).toHaveBeenLastCalledWith(2020);
    const bubble = screen.getByTestId("seek-bubble");
    await waitFor(() =>
      expect(bubble.querySelector("img")?.getAttribute("src")).toBe(
        "/f?t=2020",
      ),
    );
    cleanup();

    const audio = setup({ duration: 4000, position: 0 });
    down(audio.bar, 100);
    expect(screen.getByTestId("seek-bubble")).toBeTruthy();
    expect(screen.getByTestId("seek-bubble").querySelector("img")).toBeNull();
  });
});
