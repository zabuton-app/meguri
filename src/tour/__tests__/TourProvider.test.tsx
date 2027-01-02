import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode, useEffect } from "react";
import { I18nProvider } from "@/i18n/I18nProvider";
import { PreferencesProvider } from "@/settings/PreferencesProvider";
import { TourProvider, useTour } from "@/tour/TourProvider";
import { FIRST_LAUNCH_TOUR_ID, type TourScreen } from "@/tour/tours";

const openUrl = vi.hoisted(() => vi.fn());
vi.mock("@/ipc/client", async (original) => {
  const client = await original<typeof import("@/ipc/client")>();
  return { ...client, api: { ...client.api, openUrl } };
});

const LS_KEY = "meguri.tours";

interface HostProps {
  ready?: boolean;
  screen?: TourScreen;
}

/** Stands in for a screen, the list by default, with one tour target on it. */
function Host({ ready = true, screen = "list" }: HostProps) {
  const { reportScreen, play } = useTour();
  useEffect(() => {
    reportScreen(screen, ready);
    return () => reportScreen(screen, false);
  }, [screen, ready, reportScreen]);
  return (
    <>
      <div data-tour="view-mode" ref={showOnScreen}>
        search
      </div>
      <button type="button" onClick={() => play(FIRST_LAUNCH_TOUR_ID)}>
        replay
      </button>
      <button type="button" onClick={() => play("discovery")}>
        play discovery
      </button>
    </>
  );
}

// jsdom lays nothing out, so every element would read as off screen.
function showOnScreen(el: HTMLElement | null) {
  if (el) el.getClientRects = () => [new DOMRect(0, 0, 10, 10)] as never;
}

// StrictMode, as in main.tsx: effects run twice on mount.
function tree(props: HostProps = {}) {
  return (
    <StrictMode>
      <I18nProvider>
        <PreferencesProvider>
          <TourProvider>
            <Host {...props} />
          </TourProvider>
        </PreferencesProvider>
      </I18nProvider>
    </StrictMode>
  );
}

function renderTour(props: HostProps = {}) {
  return render(tree(props));
}

function advance(ms = 1000) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function progress(): string | null | undefined {
  return screen.queryByRole("dialog")?.querySelector("[aria-live]")
    ?.textContent;
}

beforeEach(() => {
  vi.useFakeTimers();
  // A first launch, with the pet put away so the provider draws the bubble
  // itself (with the pet out, Pet.tsx does).
  localStorage.setItem(LS_KEY, "[]");
  localStorage.setItem("meguri.lang", "en");
  localStorage.setItem("meguri.prefs", JSON.stringify({ petVisible: false }));
});

afterEach(() => {
  vi.useRealTimers();
  document.body.className = "";
});

describe("TourProvider", () => {
  it("starts the first-launch tour once the list is in front", () => {
    const { rerender } = renderTour({ ready: false });
    advance();
    expect(screen.queryByRole("dialog")).toBeNull();
    rerender(tree({ ready: true }));
    advance();
    expect(progress()).toBe("1 / 4");
  });

  it("stops without counting as seen when the list leaves the front", () => {
    const { rerender } = renderTour();
    advance();
    expect(progress()).toBe("1 / 4");
    rerender(tree({ ready: false }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(localStorage.getItem(LS_KEY)).toBe("[]");
    rerender(tree({ ready: true }));
    advance();
    expect(progress()).toBe("1 / 4");
  });

  it("leaves out steps whose target is not on screen", () => {
    renderTour();
    advance();
    expect(
      screen.getByRole("dialog", { name: "Choose your language" }),
    ).toBeTruthy();
    // Language, welcome, views (the only target present) and the closing step.
    expect(progress()).toBe("1 / 4");
  });

  it("moves through the steps with the buttons and the arrow keys", () => {
    renderTour();
    advance();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(progress()).toBe("2 / 4");
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(progress()).toBe("1 / 4");
    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(progress()).toBe("4 / 4");
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(JSON.parse(localStorage.getItem(LS_KEY)!)).toContain(
      FIRST_LAUNCH_TOUR_ID,
    );
  });

  it("is skipped with Esc and does not come back", () => {
    renderTour();
    advance();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(JSON.parse(localStorage.getItem(LS_KEY)!)).toContain(
      FIRST_LAUNCH_TOUR_ID,
    );
    advance();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps other keys from reaching the app while it runs", () => {
    const appKeys = vi.fn();
    window.addEventListener("keydown", appKeys);
    try {
      renderTour();
      advance();
      fireEvent.keyDown(window, { key: "k", ctrlKey: true });
      fireEvent.keyDown(window, { key: "/" });
      expect(appKeys).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("keydown", appKeys);
    }
  });

  it("can be replayed after it was seen", () => {
    localStorage.setItem(LS_KEY, JSON.stringify([FIRST_LAUNCH_TOUR_ID]));
    renderTour();
    advance();
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "replay" }));
    advance();
    expect(progress()).toBe("1 / 4");
  });

  it("asks for the language first, keeps it and goes on in it", () => {
    renderTour();
    advance();
    const english = screen.getByRole("button", { name: "English" });
    expect(english.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "日本語" }));
    expect(localStorage.getItem("meguri.lang")).toBe("ja");
    expect(screen.getByRole("dialog", { name: "言語を選んでね" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "次へ" }));
    expect(
      screen.getByRole("dialog", { name: "Meguriへようこそ" }),
    ).toBeTruthy();
  });

  it("waits for a dialog or menu over the list to close", () => {
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.dataset.state = "open";
    document.body.append(dialog);
    try {
      renderTour();
      advance(2000);
      expect(screen.queryByRole("dialog", { name: /language/ })).toBeNull();
      dialog.remove();
      advance();
      expect(progress()).toBe("1 / 4");
    } finally {
      dialog.remove();
    }
  });

  it("picks a replay back up when the list leaves and comes back", () => {
    localStorage.setItem(LS_KEY, JSON.stringify([FIRST_LAUNCH_TOUR_ID]));
    const { rerender } = renderTour();
    fireEvent.click(screen.getByRole("button", { name: "replay" }));
    advance();
    expect(progress()).toBe("1 / 4");
    rerender(tree({ ready: false }));
    expect(screen.queryByRole("dialog")).toBeNull();
    rerender(tree({ ready: true }));
    advance();
    expect(progress()).toBe("1 / 4");
  });

  it("keeps Tab on the bubble's buttons, from outside it too", () => {
    renderTour();
    advance();
    const buttons = [
      ...screen.getByRole("dialog").querySelectorAll("button"),
    ] as HTMLElement[];
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(buttons[buttons.length - 1]);
    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(buttons[0]);
  });

  describe("a tour of another screen", () => {
    beforeEach(() => {
      localStorage.setItem(LS_KEY, JSON.stringify([FIRST_LAUNCH_TOUR_ID]));
    });
    const play = () =>
      fireEvent.click(screen.getByRole("button", { name: "play discovery" }));

    it("starts once that screen is in front", () => {
      const { rerender } = renderTour();
      play();
      advance();
      expect(screen.queryByRole("dialog")).toBeNull();
      rerender(tree({ screen: "discover" }));
      advance();
      expect(
        screen.getByRole("dialog", { name: "Find something to watch" }),
      ).toBeTruthy();
    });

    it("keeps the steps whose target is not on screen", () => {
      renderTour({ screen: "discover" });
      play();
      advance();
      expect(progress()).toBe("1 / 3");
      fireEvent.keyDown(window, { key: "ArrowRight" });
      expect(progress()).toBe("2 / 3");
    });

    it("does not come back after its screen was left", () => {
      const { rerender } = renderTour({ screen: "discover" });
      play();
      advance();
      expect(progress()).toBe("1 / 3");
      rerender(tree());
      expect(screen.queryByRole("dialog")).toBeNull();
      rerender(tree({ screen: "discover" }));
      advance();
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("is given up on when its screen does not open", () => {
      const { rerender } = renderTour();
      play();
      advance(6000);
      rerender(tree({ screen: "discover" }));
      advance();
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  it("offers the guide page on the last step only", () => {
    openUrl.mockResolvedValue(undefined);
    renderTour();
    advance();
    const link = () => screen.queryByRole("button", { name: /in the guide/ });
    expect(progress()).toBe("1 / 4");
    expect(link()).toBeNull();
    for (let i = 0; i < 3; i++) {
      fireEvent.keyDown(window, { key: "ArrowRight" });
    }
    expect(progress()).toBe("4 / 4");
    fireEvent.click(link()!);
    expect(openUrl).toHaveBeenCalledExactlyOnceWith(
      "https://zabuton-app.github.io/meguri/guide/getting-started",
    );
    // Reading on does not end the tour.
    expect(progress()).toBe("4 / 4");
  });
});
