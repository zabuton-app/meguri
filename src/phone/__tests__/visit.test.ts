import { afterEach, beforeEach, expect, it, vi } from "vitest";

// A page loaded from scratch: what the module keeps is gone.
const load = async () => {
  vi.resetModules();
  return (await import("../home/visit")).visit;
};

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.unstubAllGlobals());

it("is new until it has begun, also when the page is loaded again", async () => {
  const first = await load();
  expect(first.isNew()).toBe(true);
  first.begin();
  expect(first.isNew()).toBe(false);
  expect((await load()).isNew()).toBe(false);
});

it("lasts as long as the page where storage is blocked", async () => {
  const blocked = () => {
    throw new Error("blocked");
  };
  vi.stubGlobal("sessionStorage", { getItem: blocked, setItem: blocked });
  const first = await load();
  expect(first.isNew()).toBe(true);
  first.begin();
  expect(first.isNew()).toBe(false);
  expect((await load()).isNew()).toBe(true);
});
