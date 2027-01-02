import { expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { I18nProvider } from "@/i18n/I18nProvider";
import { createTestQueryClient } from "@/test/renderWithProviders";
import type { HomeQueryId } from "../modules";

vi.mock("@/ipc/client", () => ({ api: {} }));

const { smartCollectionsQuery } = await import("@/hooks/useSmartCollections");
const { useHomeQuery } = await import("../useHomeQuery");

const saved = (id: string, query: object) => ({
  id,
  name: `Saved ${id}`,
  query,
  createdAt: 0,
  updatedAt: 0,
});

function read(query: HomeQueryId) {
  const qc = createTestQueryClient();
  // As renderApp leaves it before the first render.
  qc.setQueryData(smartCollectionsQuery.queryKey, {
    collections: [
      saved("plain", { ratingMin: 4, sort: "name", sortDir: "asc" }),
      saved("manual", { q: "cat", sort: "manual", sortDir: "asc" }),
      saved("folder", {
        folder: { path: "trips", recursive: true },
        favorite: true,
      }),
    ],
    defaultId: null,
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>
      <I18nProvider>{children}</I18nProvider>
    </QueryClientProvider>
  );
  return renderHook(() => useHomeQuery(query), { wrapper }).result.current;
}

it("gives a built-in query its title and conditions", () => {
  expect(read("added")).toEqual({
    title: "Recently added",
    filter: { sort: "addedAt", sortDir: "desc" },
    missing: false,
  });
  expect(read("suggestions")).toEqual({
    title: "Suggestions",
    filter: null,
    missing: false,
  });
});

it("gives a smart collection its name and conditions", () => {
  expect(read("saved:plain")).toEqual({
    title: "Saved plain",
    filter: { ratingMin: 4, sort: "name", sortDir: "asc" },
    missing: false,
  });
});

it("leaves the manual order out, which only a collection has", () => {
  expect(read("saved:manual").filter).toEqual({ q: "cat" });
});

it.each(["saved:gone", "saved:folder"] as const)(
  "misses what Home cannot list: %s",
  (query) => {
    expect(read(query)).toMatchObject({ filter: null, missing: true });
  },
);
