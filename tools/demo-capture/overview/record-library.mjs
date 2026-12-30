// Scene 1 and 2: scrolling, hover previews, tagging, search, playback, the
// scene list, the seek bar's previews and the filmstrip view.
import { sleep, waitReady } from "../lib.mjs";
import { VIDEOS, launch, preparedProfile, record, scene } from "./session.mjs";

const { page, close } = await launch({
  profile: preparedProfile(),
  root: VIDEOS,
});
const thumbnail = (name) =>
  page
    .getByTestId("media-card")
    .filter({ hasText: name })
    .locator("img")
    .first();
const closeDetail = page.getByRole("button", { name: "Close (Esc)" });

try {
  await scene("library", page, async () => {
    await page.evaluate(() =>
      localStorage.setItem("meguri.media.detail.presentation", "peek"),
    );
    await page.reload();
    await waitReady(page);
    const r = await record(page, "library");
    await sleep(1800);
    await r.move(660, 420, 700);
    await r.wheel(1450, 3600);
    await sleep(700);
    await r.wheel(-1500, 2000);
    await sleep(500);

    const card = await r.moveTo(thumbnail("butterfly meadow"), { fx: 0.15 });
    r.mark("hover");
    await sleep(300);
    await r.move(card.x + card.width * 0.9, card.y + card.height * 0.5, 2200);
    await sleep(500);

    r.mark("tag");
    await r.click(thumbnail("coffee run"));
    await sleep(2200);
    await r.move(1010, 480, 500);
    r.mark("tag-zoom");
    await r.wheel(330, 700);
    await sleep(500);
    await r.click(page.getByPlaceholder("Add a tag and press Enter"));
    await sleep(300);
    await r.type("cozy");
    await sleep(700);
    await page.keyboard.press("Enter");
    await sleep(2300);
    await r.click(closeDetail);
    await sleep(700);

    r.mark("search");
    await r.click(page.getByText("Search file name or tags").first());
    await sleep(500);
    await r.type("cozy");
    await sleep(900);
    await r.click(page.getByText(/^tag:cozy$/).first());
    await sleep(500);
    // Picking the directive leaves the dialog open; Enter shows the results.
    if (await page.getByRole("dialog").count()) {
      await page.keyboard.press("Enter");
    }
    r.mark("results");
    await r.move(700, 560, 500);
    await sleep(2300);

    r.mark("play");
    await r.click(thumbnail("coffee run"));
    await sleep(3200);
    r.mark("scenes");
    for (const time of ["0:18", "0:30"]) {
      await r.click(page.getByTitle(`Seek to ${time}`).first());
      await sleep(2100);
    }

    r.mark("modal");
    await r.click(page.getByRole("button", { name: /modal/i }).first());
    await sleep(1200);
    const video = await page.locator("video").first().boundingBox();
    const seekBar = video.y + video.height - 54;
    await r.move(video.x + video.width * 0.3, seekBar, 700);
    await r.move(video.x + video.width * 0.72, seekBar, 3200);
    await sleep(700);
    await r.press();
    await sleep(2500);

    r.mark("filmstrip");
    await r.click(closeDetail);
    await sleep(600);
    await r.click(
      page
        .getByRole("button", { name: "Filmstrip" })
        .or(page.getByRole("radio", { name: "Filmstrip" }))
        .first(),
    );
    await sleep(800);
    await page.keyboard.press("Escape");
    r.mark("filmstrip-shown");
    await r.move(640, 480, 600);
    await sleep(3500);
    await r.stop();
  });
} finally {
  await close();
}
