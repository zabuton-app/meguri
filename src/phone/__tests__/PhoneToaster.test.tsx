import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClientProvider, useMutation } from "@tanstack/react-query";
import { I18nProvider } from "@/i18n/I18nProvider";
import { createPhoneQueryClient } from "../queryClient";
import { PhoneToaster } from "../PhoneToaster";

afterEach(cleanup);

function Edit() {
  const edit = useMutation({
    mutationFn: () => Promise.reject(new Error("HTTP 500")),
  });
  return <button onClick={() => edit.mutate()}>edit</button>;
}

it("a failed edit shows a toast, without the bridge's English message", async () => {
  render(
    <QueryClientProvider client={createPhoneQueryClient(vi.fn())}>
      <I18nProvider>
        <Edit />
        <PhoneToaster />
      </I18nProvider>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText("edit"));
  await waitFor(() =>
    expect(screen.getByText("Could not complete the action")).toBeTruthy(),
  );
  expect(screen.getByText("HTTP 500").className).toContain("hidden");
});
