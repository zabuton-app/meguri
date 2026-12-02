// docs/guide.html, the old one-page guide, now only sends old links to the
// wiki. Every place it sends one must exist: a page for each old section, and
// the heading anchor for each old anchor inside a section.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const guide = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const html = fs.readFileSync(
  path.join(guide, "..", "docs", "guide.html"),
  "utf8",
);
const json = html.match(
  /<script type="application\/json" id="redirects">([\s\S]*?)<\/script>/,
);
if (!json) {
  console.error("redirects JSON not found in docs/guide.html");
  process.exit(1);
}
const { pages, anchors } = JSON.parse(json[1]);

const problems = [];
const page = (slug) => path.join(guide, `${slug}.md`);
for (const slug of pages) {
  if (!fs.existsSync(page(slug))) problems.push(`${slug}: no guide/${slug}.md`);
}
for (const [old, target] of Object.entries(anchors)) {
  const [slug, id] = target.split("#");
  if (!fs.existsSync(page(slug))) {
    problems.push(`#${old}: no guide/${slug}.md`);
  } else if (!fs.readFileSync(page(slug), "utf8").includes(`{#${id}}`)) {
    problems.push(`#${old}: no {#${id}} in guide/${slug}.md`);
  }
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(
  `All ${pages.length + Object.keys(anchors).length} redirects resolve.`,
);
