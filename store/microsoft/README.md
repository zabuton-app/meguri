# Microsoft Store listing

The text and images of Meguri's Microsoft Store listing, kept here so they can
be reviewed and stay in step with the app. Partner Center holds its own copy:
after a change here, paste it there (see
[Updating the listing](#updating-the-listing)).

The listing is in the six languages the app ships: `en`, `ja`, `ko`, `zh-CN`,
`es` and `fr`.

## Contents

Each file and the Partner Center field it goes into:

- `listing/<lang>/description.txt`: Store listing → Description
- `listing/<lang>/features.txt`: Store listing → Product features, one a line
- `listing/<lang>/whats-new.txt`: Store listing → What's new in this version
- `screenshots/<lang>/*.png`: Store listing → Screenshots → Desktop, in order
- `hero/<lang>.png`: Store listing → 16:9 Super hero art
- `screenshots.json`: the headline and the line under it, per screenshot and
  language (not uploaded; the images are made from it)
- `certification-notes.txt`: Submission options → Notes for certification (in
  English only; testers read it, customers do not see it)

The images are 1920×1080 PNG. The English description is the source; the
other languages translate it.

## Regenerating the images

The images come from `tools/demo-capture/shoot-store.mjs`. It scans the sample
library in a light theme, shoots each scene in every language, and frames each
shot on the brand's beige with its headline from `screenshots.json`.

The remote access scenes (`remote`, `phone`) pair a phone-sized browser with
the app, so the script runs inside `tools/demo-capture/fake-network.sh`: the
app then listens on made-up addresses only, and no real address or tailnet
name ends up in the images.

```bash
npm run build
node tools/demo-capture/fetch-media.mjs   # once: the sample library
MEGURI_FORCE_X11=1 tools/demo-capture/fake-network.sh \
  xvfb-run -a -s "-screen 0 1920x1200x24" \
  node tools/demo-capture/shoot-store.mjs
```

`STORE_LANGS=en,ja` limits a run to some languages, and
`STORE_SCENES=discover` to some scenes (without the hero art). The CJK
headlines use the Noto Sans CJK fonts when they are installed.

## Updating the listing

A change to the listing alone needs no new package: start an update in
Partner Center, keep the package, and change the Store listings only.

1. For a language that is not listed yet, add it under Store listings →
   Manage additional languages.
2. In each language, paste `description.txt`, `features.txt` and
   `whats-new.txt`, and replace the screenshots and the super hero art with the
   files above.
3. Submit the update.
