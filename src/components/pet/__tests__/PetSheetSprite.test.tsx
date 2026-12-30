import { act, type ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { PetSheetSprite } from "../PetSheetSprite";
import { petBox } from "../petCharacter";

const character = {
  id: "meguri:robot",
  name: "Robot",
  url: "http://127.0.0.1:1/pets/meguri%3Arobot/spritesheet?v=1",
  rows: 9,
} as const;

function sprite(props: Partial<ComponentProps<typeof PetSheetSprite>> = {}) {
  const onDone = vi.fn();
  const all = {
    character,
    box: petBox(character, "medium"),
    state: "idle",
    dir: 1,
    paused: false,
    still: false,
    onDone,
    ...props,
  } as const;
  const view = render(<PetSheetSprite {...all} />);
  return {
    onDone,
    update: (next: Partial<ComponentProps<typeof PetSheetSprite>>) =>
      view.rerender(<PetSheetSprite {...all} {...next} />),
  };
}

const el = () => document.querySelector<HTMLElement>("[data-pet-state]")!;
const tick = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

describe("PetSheetSprite", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("steps through the cells of its state's row", () => {
    sprite({ state: "walk", dir: -1 });
    expect(el().dataset.petState).toBe("walk");
    expect(el().style.width).toBe("96px");
    expect(el().style.height).toBe("104px");
    expect(el().style.backgroundImage).toContain(character.url);
    expect(el().style.backgroundSize).toBe("768px 936px");
    expect(el().style.backgroundPosition).toBe("0px -208px");
    tick(120);
    expect(el().style.backgroundPosition).toBe("-96px -208px");
  });

  it("goes round again after a loop's last frame", () => {
    const { onDone } = sprite({ state: "beg" });
    tick(140);
    tick(140);
    tick(140);
    expect(el().dataset.petFrame).toBe("3");
    tick(280);
    expect(el().dataset.petFrame).toBe("0");
    expect(onDone).not.toHaveBeenCalled();
  });

  it("reports a one-shot done once its last frame has had its time", () => {
    const { onDone } = sprite({ state: "cheer" });
    tick(140);
    tick(140);
    tick(140);
    tick(279);
    expect(onDone).not.toHaveBeenCalled();
    tick(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("holds its frame while paused", () => {
    const { update } = sprite();
    tick(280);
    update({ paused: true });
    tick(5000);
    expect(el().dataset.petFrame).toBe("1");
  });

  it("stands still on the first frame, keeping a one-shot's timing", () => {
    const { onDone } = sprite({ state: "cheer", still: true });
    tick(699);
    expect(el().dataset.petFrame).toBe("0");
    expect(onDone).not.toHaveBeenCalled();
    tick(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("rests the feet on the floor", () => {
    sprite();
    // 5 px of padding under the feet in a cell 208 px tall, drawn at 104.
    expect(el().style.transform).toBe("translateY(2.5px)");
  });
});
