// Every language of the guide has the same pages as English: a page added or
// renamed in one language only fails here, rather than as a dead link in the
// others or a page the other languages never get.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const notLocales = new Set([".vitepress", "public", "scripts", "node_modules"]);

const pagesIn = (dir) =>
  new Set(
    fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
      .map((entry) => entry.name),
  );

const english = pagesIn(root);
const locales = fs
  .readdirSync(root, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && !notLocales.has(entry.name))
  .map((entry) => entry.name)
  .sort();

const problems = [];
for (const locale of locales) {
  const pages = pagesIn(path.join(root, locale));
  for (const page of english) {
    if (!pages.has(page)) problems.push(`${locale}: missing ${page}`);
  }
  for (const page of pages) {
    if (!english.has(page)) problems.push(`${locale}: extra ${page}`);
  }
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(
  `All ${locales.length} locales match English (${english.size} pages).`,
);
