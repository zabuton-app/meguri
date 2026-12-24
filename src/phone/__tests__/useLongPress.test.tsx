import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useLongPress } from "../useLongPress";

const onLongPress = vi.fn();
const onClick = vi.fn();

function Target({ enabled = true }: { enabled?: boolean }) {
  const press = useLongPress(enabled ? onLongPress : undefined);
  return (
    <button {...press} onClick={onClick}>
      file
    </button>
  );
}
const target = () => screen.getByText("file");
const down = (over: object = {}) =>
  fireEvent.pointerDown(target(), {
    button: 0,
    clientX: 100,
    clientY: 100,
    ...over,
  });
const release = () => {
  fireEvent.pointerUp(target());
  fireEvent.click(target());
};

beforeEach(() => {
  vi.useFakeTimers();
  onLongPress.mockReset();
  onClick.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("useLongPress", () => {
  it("calls back once a press is held for 500 ms", () => {
    render(<Target />);
    down();
    vi.advanceTimersByTime(499);
    expect(onLongPress).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onLongPress).toHaveBeenCalledTimes(1);
  });

  it("leaves a tap a tap", () => {
    render(<Target />);
    down();
    vi.advanceTimersByTime(499);
    release();
    vi.advanceTimersByTime(1000);
    expect(onLongPress).not.toHaveBeenCalled();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("is canceled by scrolling, however slow", () => {
    render(<Target />);
    down();
    fireEvent.pointerMove(target(), { clientX: 100, clientY: 111 });
    vi.advanceTimersByTime(1000);
    down();
    fireEvent.pointerCancel(target());
    vi.advanceTimersByTime(1000);
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it("holds through a finger's small tremble", () => {
    render(<Target />);
    down();
    fireEvent.pointerMove(target(), { clientX: 104, clientY: 97 });
    vi.advanceTimersByTime(500);
    expect(onLongPress).toHaveBeenCalledTimes(1);
  });

  it("swallows the click of the long press, not the next tap", () => {
    render(<Target />);
    down();
    vi.advanceTimersByTime(500);
    release();
    expect(onClick).not.toHaveBeenCalled();
    down();
    release();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("takes the browser's context menu's place, once per press", () => {
    render(<Target />);
    down();
    const menu = createEvent.contextMenu(target());
    fireEvent(target(), menu);
    expect(menu.defaultPrevented).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(onLongPress).toHaveBeenCalledTimes(1);

    down();
    vi.advanceTimersByTime(500);
    fireEvent.contextMenu(target());
    expect(onLongPress).toHaveBeenCalledTimes(2);
  });

  it("opens on a right click, and the next click still works", () => {
    render(<Target />);
    down({ button: 2 });
    fireEvent.contextMenu(target());
    expect(onLongPress).toHaveBeenCalledTimes(1);
    fireEvent.click(target());
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("leaves the keyboard alone when no click followed the long press", () => {
    render(<Target />);
    down();
    vi.advanceTimersByTime(500);
    fireEvent.pointerUp(target());
    fireEvent.keyDown(target(), { key: "Enter" });
    fireEvent.click(target());
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("does nothing without a callback", () => {
    render(<Target enabled={false} />);
    down();
    vi.advanceTimersByTime(1000);
    const menu = createEvent.contextMenu(target());
    fireEvent(target(), menu);
    expect(menu.defaultPrevented).toBe(false);
    release();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("is dropped when the element goes away", () => {
    const { unmount } = render(<Target />);
    down();
    unmount();
    vi.advanceTimersByTime(1000);
    expect(onLongPress).not.toHaveBeenCalled();
  });
});
