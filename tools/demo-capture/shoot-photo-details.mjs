// Capture a photo's details from its EXIF (docs/assets/photo-details.png):
// the detail view with the capture date, the camera and lens chips and tags,
// and the "Photo details" section.
// Builds its own library: the sample photos, copied with EXIF written into
// them (the sample's photos carry none), under /tmp/Photos so the path in the
// capture stays plain. The camera and lens are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  assetsDir,
  launchApp,
  resolveMediaRoot,
  screenshotTo,
  sleep,
  waitReady,
} from "./lib.mjs";

// EXIF for each copied photo, by the sample's file name. Values are as EXIF
// stores them: rationals as [numerator, denominator].
const CAMERA = {
  make: "Zabuton",
  model: "ZX-1",
  lens: "Zabuton 24-70mm F2.8",
  software: "ZX-1 Firmware 1.2",
  artist: "Meguri Samples",
};
const PHOTOS = {
  "photo-7.jpg": {
    date: "2026:10:18 16:42:05",
    offset: "+09:00",
    exposure: [1, 250],
    fNumber: [56, 10],
    iso: 200,
    bias: [-1, 3],
    focal: [35, 1],
    focal35: 35,
  },
  "photo-11.jpg": {
    date: "2026:09:02 18:57:31",
    offset: "-07:00",
    exposure: [1, 60],
    fNumber: [28, 10],
    iso: 800,
    bias: [0, 1],
    focal: [24, 1],
    focal35: 24,
  },
  "photo-3.jpg": {
    date: "2026:08:11 09:15:44",
    offset: "+02:00",
    exposure: [1, 500],
    fNumber: [8, 1],
    iso: 100,
    bias: [0, 1],
    focal: [70, 1],
    focal35: 70,
  },
};
const SHOWN = "photo-7.jpg";

// --- A minimal EXIF (TIFF, big-endian) writer -----------------------------

const ASCII = 2;
const SHORT = 3;
const LONG = 4;
const RATIONAL = 5;
const SRATIONAL = 10;

/** One IFD's entries and the data they point at, laid out from `start`. */
function ifd(entries, start, next = 0) {
  entries.sort((a, b) => a.tag - b.tag);
  const size = 2 + entries.length * 12 + 4;
  const head = Buffer.alloc(size);
  const data = [];
  let dataOffset = start + size;
  head.writeUInt16BE(entries.length, 0);
  entries.forEach(({ tag, type, value }, i) => {
    const at = 2 + i * 12;
    head.writeUInt16BE(tag, at);
    head.writeUInt16BE(type, at + 2);
    let bytes;
    let count;
    if (type === ASCII) {
      bytes = Buffer.from(`${value}\0`, "latin1");
      count = bytes.length;
    } else if (type === SHORT) {
      bytes = Buffer.alloc(2);
      bytes.writeUInt16BE(value);
      count = 1;
    } else if (type === LONG) {
      bytes = Buffer.alloc(4);
      bytes.writeUInt32BE(value);
      count = 1;
    } else {
      bytes = Buffer.alloc(8);
      const write = type === SRATIONAL ? "writeInt32BE" : "writeUInt32BE";
      bytes[write](value[0], 0);
      bytes[write](value[1], 4);
      count = 1;
    }
    head.writeUInt32BE(count, at + 4);
    if (bytes.length <= 4) {
      bytes.copy(head, at + 8);
    } else {
      head.writeUInt32BE(dataOffset, at + 8);
      if (bytes.length % 2) bytes = Buffer.concat([bytes, Buffer.alloc(1)]);
      data.push(bytes);
      dataOffset += bytes.length;
    }
  });
  head.writeUInt32BE(next, size - 4);
  return Buffer.concat([head, ...data]);
}

/** The APP1 segment carrying `photo`'s EXIF, for a picture of width × height. */
function exifSegment(photo, width, height) {
  const ifd0Entries = [
    { tag: 0x010f, type: ASCII, value: CAMERA.make },
    { tag: 0x0110, type: ASCII, value: CAMERA.model },
    { tag: 0x0131, type: ASCII, value: CAMERA.software },
    { tag: 0x013b, type: ASCII, value: CAMERA.artist },
    { tag: 0x8769, type: LONG, value: 0 }, // the Exif IFD, set below
  ];
  // The IFD0 is laid out once to learn where the Exif IFD starts after it.
  const ifd0Size = ifd(structuredClone(ifd0Entries), 8).length;
  ifd0Entries[4].value = 8 + ifd0Size;
  const ifd0 = ifd(ifd0Entries, 8);
  const exif = ifd(
    [
      { tag: 0x829a, type: RATIONAL, value: photo.exposure },
      { tag: 0x829d, type: RATIONAL, value: photo.fNumber },
      { tag: 0x8822, type: SHORT, value: 3 }, // aperture priority
      { tag: 0x8827, type: SHORT, value: photo.iso },
      { tag: 0x9003, type: ASCII, value: photo.date },
      { tag: 0x9011, type: ASCII, value: photo.offset },
      { tag: 0x9204, type: SRATIONAL, value: photo.bias },
      { tag: 0x9207, type: SHORT, value: 5 }, // pattern
      { tag: 0x9209, type: SHORT, value: 16 }, // did not fire
      { tag: 0x920a, type: RATIONAL, value: photo.focal },
      { tag: 0xa002, type: LONG, value: width },
      { tag: 0xa003, type: LONG, value: height },
      { tag: 0xa403, type: SHORT, value: 0 }, // auto
      { tag: 0xa405, type: SHORT, value: photo.focal35 },
      { tag: 0xa433, type: ASCII, value: CAMERA.make },
      { tag: 0xa434, type: ASCII, value: CAMERA.lens },
    ],
    8 + ifd0.length,
  );
  const tiff = Buffer.concat([
    Buffer.from([0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08]),
    ifd0,
    exif,
  ]);
  const body = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, body]);
}

/** Width and height from a JPEG's first SOF marker. */
function jpegSize(jpeg) {
  let at = 2;
  while (at < jpeg.length) {
    const marker = jpeg[at + 1];
    const length = jpeg.readUInt16BE(at + 2);
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      ![0xc4, 0xc8, 0xcc].includes(marker)
    ) {
      return {
        height: jpeg.readUInt16BE(at + 5),
        width: jpeg.readUInt16BE(at + 7),
      };
    }
    at += 2 + length;
  }
  throw new Error("No SOF marker found.");
}

/**
 * The JPEG without its own EXIF segments, so the one written in is the only
 * one (Lorem Picsum's photos carry a small one of their own).
 */
function withoutExif(jpeg) {
  const parts = [jpeg.subarray(0, 2)];
  let at = 2;
  // Segments up to the start of scan; the rest is copied as it is.
  while (at < jpeg.length && jpeg[at + 1] !== 0xda) {
    const end = at + 2 + jpeg.readUInt16BE(at + 2);
    const isExif =
      jpeg[at + 1] === 0xe1 &&
      jpeg.subarray(at + 4, at + 10).toString("latin1") === "Exif\0\0";
    if (!isExif) parts.push(jpeg.subarray(at, end));
    at = end;
  }
  parts.push(jpeg.subarray(at));
  return Buffer.concat(parts);
}

// --- The library ----------------------------------------------------------

const sample = path.join(resolveMediaRoot(), "Nature");
// The path shows in the capture: a plain one, unless it is taken.
const plain = path.join(os.tmpdir(), "Photos");
const root = fs.existsSync(plain)
  ? fs.mkdtempSync(path.join(os.tmpdir(), "meguri-exif-"))
  : null;
const mediaRoot = root ? path.join(root, "Photos") : plain;
fs.mkdirSync(mediaRoot, { recursive: true });
for (const [name, photo] of Object.entries(PHOTOS)) {
  const jpeg = withoutExif(fs.readFileSync(path.join(sample, name)));
  const { width, height } = jpegSize(jpeg);
  // EXIF goes right after SOI.
  fs.writeFileSync(
    path.join(mediaRoot, name),
    Buffer.concat([
      jpeg.subarray(0, 2),
      exifSegment(photo, width, height),
      jpeg.subarray(2),
    ]),
  );
}

const { page, close } = await launchApp({ mediaRoot });

try {
  await waitReady(page);
  await page.evaluate(() => {
    // The pet would sit on the detail view's side panel.
    const key = "meguri.prefs";
    const prefs = JSON.parse(localStorage.getItem(key) || "{}");
    localStorage.setItem(key, JSON.stringify({ ...prefs, petVisible: false }));
  });
  await page.reload();
  await waitReady(page);

  await page
    .getByRole("link", { name: new RegExp(SHOWN) })
    .first()
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor({ timeout: 30_000 });
  const details = dialog.getByText("Photo details", { exact: true });
  await details.waitFor({ timeout: 30_000 });
  await sleep(1500);
  await dialog
    .getByText("Tags", { exact: true })
    .first()
    .scrollIntoViewIfNeeded();
  await page.mouse.move(1000, 600);
  await page.mouse.wheel(0, 300);
  await sleep(1200);

  await screenshotTo(page, path.join(assetsDir, "photo-details.png"));
} finally {
  await close();
  fs.rmSync(root ?? mediaRoot, { recursive: true, force: true });
}
