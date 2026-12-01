import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useSwipe } from "../useSwipe";
import type { StepDir } from "../neighbors";

afterEach(cleanup);

function Swipeable({
  onSwipe,
  onTap,
}: {
  onSwipe: (dir: StepDir) => Promise<boolean>;
  onTap: () => void;
}) {
  const { ref, style } = useSwipe(onSwipe);
  return (
    <div ref={ref} style={style} data-testid="area">
      <button type="button" data-no-swipe>
        control
      </button>
      <div data-testid="content" onClick={onTap}>
        content
      </div>
    </div>
  );
}

function setup(
  onSwipe = vi.fn<(dir: StepDir) => Promise<boolean>>(async () => true),
) {
  const onTap = vi.fn();
  render(<Swipeable onSwipe={onSwipe} onTap={onTap} />);
  return {
    onSwipe,
    onTap,
    content: screen.getByTestId("content"),
    control: screen.getByRole("button"),
  };
}

const at = (clientX: number, clientY: number) => ({
  clientX,
  clientY,
  pointerId: 1,
  isPrimary: true,
});

async function drag(el: Element, dx: number, dy = 0) {
  await act(async () => {
    fireEvent.pointerDown(el, at(300, 300));
    fireEvent.pointerMove(el, at(300 + dx / 2, 300 + dy / 2));
    fireEvent.pointerMove(el, at(300 + dx, 300 + dy));
    fireEvent.pointerUp(el, at(300 + dx, 300 + dy));
  });
}

describe("useSwipe", () => {
  it("a left swipe asks for the next file and a right swipe for the previous", async () => {
    const { onSwipe, content } = setup();
    await drag(content, -200);
    expect(onSwipe).toHaveBeenLastCalledWith(1);
    await drag(content, 200);
    expect(onSwipe).toHaveBeenLastCalledWith(-1);
    expect(onSwipe).toHaveBeenCalledTimes(2);
  });

  it("a short drag springs back without asking", async () => {
    const { onSwipe, content } = setup();
    await drag(content, -20);
    expect(onSwipe).not.toHaveBeenCalled();
  });

  it("a mostly vertical drag is not a swipe", async () => {
    const { onSwipe, content } = setup();
    await drag(content, -80, 200);
    expect(onSwipe).not.toHaveBeenCalled();
  });

  it("a drag that starts on data-no-swipe is not a swipe", async () => {
    const { onSwipe, control } = setup();
    await drag(control, -200);
    expect(onSwipe).not.toHaveBeenCalled();
  });

  it("the click after a swipe does not reach the content", async () => {
    const { onTap, content } = setup();
    await drag(content, -200);
    fireEvent.click(content);
    expect(onTap).not.toHaveBeenCalled();

    // A plain tap still reaches it.
    fireEvent.pointerDown(content, at(300, 300));
    fireEvent.pointerUp(content, at(300, 300));
    fireEvent.click(content);
    expect(onTap).toHaveBeenCalledTimes(1);
  });

  it("asks once while the previous swipe is pending", async () => {
    const onSwipe = vi.fn<(dir: StepDir) => Promise<boolean>>(
      () => new Promise(() => {}),
    );
    const { content } = setup(onSwipe);
    await drag(content, -200);
    await drag(content, -200);
    expect(onSwipe).toHaveBeenCalledTimes(1);
  });

  it("leaves pinch zoom to the browser", () => {
    setup();
    expect(screen.getByTestId("area").style.touchAction).toBe(
      "pan-y pinch-zoom",
    );
  });

  it("a gesture never released does not block the next one", async () => {
    const { onSwipe, content } = setup();
    // A mouse let go outside before the gesture was decided: no pointerup.
    await act(async () => {
      fireEvent.pointerDown(content, { ...at(300, 300), pointerId: 2 });
      fireEvent.pointerMove(content, { ...at(303, 300), pointerId: 2 });
    });
    await drag(content, -200);
    expect(onSwipe).toHaveBeenCalledWith(1);
  });
});
