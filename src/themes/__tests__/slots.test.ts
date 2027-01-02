// The data-slot values in the tables of docs/theming.md are public: stylesheets
// are written against them, so one must not vanish with a rename.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sources = readdirSync("src", { recursive: true, encoding: "utf8" })
  .map((file) => join("src", file))
  .filter((file) => file.endsWith(".tsx") && !file.includes("__tests__"));
const isPhone = (file: string) => file.startsWith(join("src", "phone"));

/** Every name given to `data-slot`, or to the `slot` prop of a primitive. */
function slotsIn(files: string[]): Set<string> {
  const names = new Set<string>();
  for (const file of files)
    for (const [attribute] of readFileSync(file, "utf8").matchAll(
      /\b(?:data-)?slot=(?:"[^"]*"|\{[^}]*\})/g,
    ))
      for (const [, name] of attribute.matchAll(/"([^"]+)"/g)) names.add(name);
  return names;
}

/** The names in the first column of a section's `data-slot` tables. */
function documented(heading: string): string[] {
  const docs = readFileSync("docs/theming.md", "utf8").replace(/\r\n/g, "\n");
  const section = docs.split(/^## /m).find((s) => s.startsWith(`${heading}\n`));
  return [...(section ?? "").matchAll(/^\| `([^`]+)`/gm)]
    .map(([, name]) => name)
    .filter((name) => name !== "data-slot");
}

describe("the data-slot values in docs/theming.md", () => {
  it.each([
    ["Parts of the UI", sources.filter((file) => !isPhone(file))],
    ["Home", sources.filter((file) => !isPhone(file))],
    ["On a phone", sources.filter(isPhone)],
  ])("are all in the app: %s", (heading, files) => {
    const names = documented(heading);
    expect(names).not.toEqual([]);
    const slots = slotsIn(files);
    expect(names.filter((name) => !slots.has(name))).toEqual([]);
  });
});
