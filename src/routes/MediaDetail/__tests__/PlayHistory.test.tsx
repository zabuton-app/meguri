// The detail view's "Play history": when each play happened, and where.
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { PlayHistory } from "@/routes/MediaDetail/PlayHistory";

const t = (key: string) => key;

describe("PlayHistory", () => {
  it("names where each play happened as the history screen does", () => {
    render(
      <PlayHistory
        history={[
          { playedAt: 2000, position: null, via: "external" },
          { playedAt: 1000, position: null, via: "browser" },
        ]}
        t={t}
        lang="en"
      />,
    );
    const [external, browser] = screen.getAllByRole("listitem");
    expect(external.textContent).toContain("history.viaExternal");
    expect(browser.textContent).toContain("history.viaBrowser");
  });
});
