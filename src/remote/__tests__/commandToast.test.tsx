import { describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import type { RemotePlaybackCommandEvent } from "@shared/ipc/schema";
import { I18nProvider, useI18n } from "@/i18n/I18nProvider";
import { commandToastText } from "../commandToast";

const { t } = renderHook(() => useI18n(), { wrapper: I18nProvider }).result
  .current;
const text = (command: RemotePlaybackCommandEvent["command"]) =>
  commandToastText({ command, device: "Pixel 8" }, t);

describe("commandToastText", () => {
  it("names the phone and what it did", () => {
    expect(text({ type: "pause" })).toEqual({
      title: "Controlled from Pixel 8",
      description: "Paused",
    });
    expect(text({ type: "seek", position: 3725 }).description).toBe(
      "Moved to 1:02:05",
    );
    expect(text({ type: "seek", position: 0 }).description).toBe(
      "Moved to 0:00",
    );
    expect(text({ type: "volume", volume: 0.654 }).description).toBe(
      "Volume set to 65%",
    );
    expect(text({ type: "muted", muted: false }).description).toBe("Unmuted");
    expect(
      text({
        type: "play_file",
        file: { workspaceId: "a", fileId: 1 },
        kind: "video",
      }).description,
    ).toBe("Started playing");
  });
});
