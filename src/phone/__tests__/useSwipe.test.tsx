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
  canGo,
}: {
  onSwipe: (dir: StepDir) => Promise<boolean>;
  onTap: () => void;
  canGo?: (dir: StepDir) => boolean;
}) {
  const { ref, style } = useSwipe(onSwipe, canGo);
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
  canGo?: (dir: StepDir) => boolean,
) {
  const onTap = vi.fn();
  render(<Swipeable onSwipe={onSwipe} onTap={onTap} canGo={canGo} />);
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
    fireEvent.click(content, { detail: 1 });
    expect(onTap).not.toHaveBeenCalled();

    // A plain tap still reaches it.
    fireEvent.pointerDown(content, at(300, 300));
    fireEvent.pointerUp(content, at(300, 300));
    fireEvent.click(content, { detail: 1 });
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

  it("with nothing that way, the drag moves a fifth as far and springs back", async () => {
    const { onSwipe, content } = setup(undefined, (dir) => dir === -1);
    const area = screen.getByTestId("area");
    await act(async () => {
      fireEvent.pointerDown(content, at(300, 300));
      fireEvent.pointerMove(content, at(200, 300));
      fireEvent.pointerMove(content, at(100, 300));
    });
    expect(area.style.transform).toBe("translateX(-40px)");
    await act(async () => {
      fireEvent.pointerUp(content, at(100, 300));
    });
    expect(onSwipe).not.toHaveBeenCalled();
    expect(area.style.transform).toBe("");

    // The other way still follows the finger and steps.
    await drag(content, 200);
    expect(onSwipe).toHaveBeenCalledWith(-1);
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

  it("a key's click after a touch swipe is not eaten", async () => {
    const { onTap, content } = setup();
    // A touch swipe sends no click, so none is eaten before the key's.
    await drag(content, -200);
    fireEvent.click(content, { detail: 0 });
    expect(onTap).toHaveBeenCalledTimes(1);
  });

  it("zoomed in, a sideways drag is the browser's pan, not a swipe", async () => {
    const vv = Object.assign(new EventTarget(), { scale: 1 });
    vi.stubGlobal("visualViewport", vv);
    try {
      const { onSwipe, content } = setup();
      const area = screen.getByTestId("area");
      vv.scale = 2;
      act(() => {
        vv.dispatchEvent(new Event("resize"));
      });
      expect(area.style.touchAction).toBe("auto");
      await drag(content, -200);
      expect(onSwipe).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("a mouse moving with no button down does not drag the strip", async () => {
    const { content } = setup();
    const area = screen.getByTestId("area");
    await act(async () => {
      fireEvent.pointerDown(content, {
        ...at(300, 300),
        pointerType: "mouse",
        buttons: 1,
      });
      fireEvent.pointerMove(content, {
        ...at(303, 300),
        pointerType: "mouse",
        buttons: 1,
      });
      // Let go outside: no pointerup. Then hover back over it.
      fireEvent.pointerMove(content, {
        ...at(200, 300),
        pointerType: "mouse",
        buttons: 0,
      });
    });
    expect(area.style.transform).toBe("");
  });

  it("a pinch's pointercancel springs back without asking", async () => {
    const { onSwipe, content } = setup();
    const area = screen.getByTestId("area");
    await act(async () => {
      fireEvent.pointerDown(content, at(300, 300));
      fireEvent.pointerMove(content, at(250, 300));
      fireEvent.pointerMove(content, at(200, 300));
    });
    expect(area.style.transform).toBe("translateX(-100px)");
    await act(async () => {
      fireEvent.pointerCancel(content, at(200, 300));
    });
    expect(area.style.transform).toBe("");
    expect(onSwipe).not.toHaveBeenCalled();
  });

  it("a second finger does not start a swipe", async () => {
    const { onSwipe, content } = setup();
    await act(async () => {
      const two = { pointerId: 2, isPrimary: false };
      fireEvent.pointerDown(content, { ...at(300, 300), ...two });
      fireEvent.pointerMove(content, { ...at(150, 300), ...two });
      fireEvent.pointerUp(content, { ...at(100, 300), ...two });
    });
    expect(onSwipe).not.toHaveBeenCalled();
  });
});
