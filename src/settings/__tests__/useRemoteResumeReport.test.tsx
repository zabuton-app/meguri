import { afterEach, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import {
  PreferencesProvider,
  usePreferences,
} from "@/settings/PreferencesProvider";
import { useRemoteResumeReport } from "@/settings/useRemoteResumeReport";

const wrapper = ({ children }: { children: ReactNode }) => (
  <PreferencesProvider>{children}</PreferencesProvider>
);

afterEach(() => localStorage.clear());

it("tells the host whether playback resumes, at first and on a change", () => {
  const send = vi.fn(async () => {});
  const { result } = renderHook(
    () => {
      useRemoteResumeReport(send);
      return usePreferences();
    },
    { wrapper },
  );
  expect(send.mock.calls).toEqual([[true]]);
  act(() => result.current.setResumePlayback(false));
  expect(send.mock.calls).toEqual([[true], [false]]);
});
