// Scene 3: Discovery, a reshuffle, and a search played as a playlist.
import { sleep, waitReady } from "../lib.mjs";
import {
  VIDEOS,
  addTag,
  launch,
  preparedProfile,
  record,
  scene,
} from "./session.mjs";

// Discovery's picks are random. These read well on camera; others are skipped
// in the recording, and the edit keeps one skip at most.
const SHOWN =
  /tree|squirrel|penguin|train|butterfly|coffee|forest|pond|mountain run|above|parade|cafe|bunny|stroller|walk|gang|log|wheel|return|valley\.mp4/;

const { page, close } = await launch({
  profile: preparedProfile(),
  root: VIDEOS,
});
const discovery = page.getByRole("dialog");
const sceneTiles = discovery.getByRole("button", { name: /^Seek to/ });

/** File name of the pick on screen. */
async function currentPick() {
  const counter = discovery.getByText(/^\d+ \/ \d+$/).first();
  const position = parseInt(await counter.innerText(), 10);
  const text = await discovery
    .locator('[aria-roledescription="slide"]')
    .nth(position - 1)
    .innerText();
  return text.split("\n").find((line) => /\.\w+$/.test(line)) ?? "";
}

try {
  await scene("discovery", page, async () => {
    // As scene 2 left it.
    await addTag(page, "coffee run.mp4", "cozy");
    await page.reload();
    await waitReady(page);
    const r = await record(page, "discovery");
    await r.move(1000, 520, 100);
    await sleep(700);
    r.mark("discovery");
    await r.click(page.getByRole("link", { name: "Discovery" }).last());
    await sleep(2600);
    const next = discovery.getByRole("button", { name: /next/i }).first();
    let shown = 0;
    for (let i = 0; i < 9 && shown < 2; i++) {
      const pick = await currentPick();
      if (SHOWN.test(pick) && (await sceneTiles.count()) > 5) {
        r.mark("pick", pick);
        await sleep(1300);
        for (let k = 1; k <= (shown === 0 ? 5 : 2); k++) {
          await r.moveTo(sceneTiles.nth(k), { ms: 420 });
          await sleep(shown === 0 ? 480 : 350);
        }
        shown++;
      }
      await r.click(next, { ms: 450 });
      await sleep(1300);
    }
    if (shown < 2) {
      throw new Error("Too few picks worth showing; record the scene again.");
    }
    r.mark("reshuffle");
    await r.click(page.getByRole("button", { name: "Reshuffle" }));
    await sleep(2600);
    await r.click(discovery.getByRole("button", { name: /close/i }).last());
    await sleep(900);

    await page.keyboard.press("Control+KeyK");
    await sleep(300);
    await page.keyboard.type("tag:cozy ");
    await page.keyboard.press("Enter");
    await sleep(700);
    if (await page.getByRole("dialog").count()) {
      await page.keyboard.press("Enter");
    }
    await r.move(700, 500, 300);
    await sleep(900);
    r.mark("playlist");
    await sleep(900);
    await r.click(page.getByRole("link", { name: "Play as playlist" }));
    await sleep(3800);
    for (let i = 0; i < 3; i++) {
      r.mark("playlist-next");
      // Moving the pointer brings the player's controls back.
      await r.move(600, 560, 250);
      await r.click(page.getByRole("button", { name: "Next (N)" }));
      await r.move(500, 420, 500);
      await sleep(2900);
    }
    await r.stop();
  });
} finally {
  await close();
}
