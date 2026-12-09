import fsCallbacks, { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import zlib from "node:zlib";
import ExifReader from "exifreader";
import { exifDateToUnix, readExif, readPhotoDetails } from "../exif.js";

const fx = (name: string) =>
  fileURLToPath(new URL(`./fixtures/exif/${name}`, import.meta.url));

let tmp: string;
beforeAll(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), "meguri-exif-"));
});
afterAll(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

describe("readExif", () => {
  it("reads the capture time with its offset, and the camera details", async () => {
    const r = await readExif(fx("dated-offset.jpg"));
    expect(r.capturedAt).toBe(Date.UTC(2019, 6, 21, 5, 35, 0) / 1000);
    expect(r.exif).toEqual({
      make: "Canon",
      model: "Canon EOS R5",
      lens: "RF24-105mm F4 L IS USM",
      fNumber: 4,
      exposureTime: 0.008,
      iso: 200,
      focalLength: 50,
      focalLength35mm: 50,
    });
  });

  it("reads a time without an offset as local time", async () => {
    const r = await readExif(fx("dated-local.jpg"));
    expect(r.capturedAt).toBe(
      new Date(2019, 6, 21, 14, 35, 0).getTime() / 1000,
    );
  });

  it("keeps the camera when the date is zeroed", async () => {
    const r = await readExif(fx("zero-date.jpg"));
    expect(r.capturedAt).toBeNull();
    expect(r.exif).toEqual({ make: "Apple", model: "iPhone 15 Pro" });
  });

  it("returns an empty object for an image without EXIF", async () => {
    expect(await readExif(fx("no-exif.png"))).toEqual({
      exif: {},
      capturedAt: null,
    });
  });

  it("falls back to XMP for the date", async () => {
    const r = await readExif(fx("xmp-only.png"));
    expect(r.capturedAt).toBe(Date.UTC(2020, 0, 2, 2, 4, 5) / 1000);
  });

  it.each([
    ["dated.webp", "Pixel 8", new Date(2021, 4, 6, 7, 8, 9)],
    ["dated.heic", "iPhone 15 Pro", new Date(2022, 2, 4, 5, 6, 7)],
  ])("reads %s", async (name, model, date) => {
    const r = await readExif(fx(name));
    expect(r.capturedAt).toBe(date.getTime() / 1000);
    expect(r.exif?.model).toBe(model);
  });

  it.each([
    ["dated.tiff", "NIKON Z 8", new Date(2023, 7, 9, 10, 11, 12)],
    ["dated.png", "iPhone 15 Pro", new Date(2024, 0, 2, 3, 4, 5)],
  ])("reads %s", async (name, model, date) => {
    const r = await readExif(fx(name));
    expect(r.capturedAt).toBe(date.getTime() / 1000);
    expect(r.exif?.model).toBe(model);
  });

  it("reads the metadata of a large PNG without reading it whole", async () => {
    // 8 MB of picture-like data after the metadata, as a camera PNG has.
    const png = await fs.readFile(fx("dated.png"));
    const iend = png.length - 12;
    const big = path.join(tmp, "big.png");
    await fs.writeFile(
      big,
      Buffer.concat([
        png.subarray(0, iend),
        chunk("prVt", Buffer.alloc(8 << 20)),
        png.subarray(iend),
      ]),
    );
    // ExifReader warns when length "auto" gives up and reads the whole file.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const r = await readExif(big);
      expect(r.exif?.model).toBe("iPhone 15 Pro");
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it("reads a phone JPEG without reading its MPF preview", async () => {
    // A phone JPEG's Multi-Picture Format preview sits megabytes into the
    // file, after the picture itself; the metadata is all near the start.
    const jpeg = await fs.readFile(fx("dated-offset.jpg"));
    const previewAt = 8 << 20;
    const preview = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
    const app2 = mpfSegment(previewAt, preview.length);
    const phone = path.join(tmp, "phone.jpg");
    const head = Buffer.concat([
      jpeg.subarray(0, 2),
      app2.segment,
      jpeg.subarray(2),
    ]);
    await fs.writeFile(
      phone,
      Buffer.concat([
        head,
        // The MPF offset counts from the segment's TIFF header.
        Buffer.alloc(previewAt + 2 + app2.tiffAt - head.length),
        preview,
      ]),
    );
    const read = vi.spyOn(fsCallbacks, "read");
    try {
      const r = await readExif(phone);
      expect(r.exif?.model).toBe("Canon EOS R5");
      const bytes = read.mock.calls.reduce(
        (sum, call) => sum + ((call[1] as { length?: number }).length ?? 0),
        0,
      );
      expect(bytes).toBeLessThanOrEqual(1 << 20);
    } finally {
      read.mockRestore();
    }
  });

  it("keeps only the first 1024 characters of a text value (#918)", async () => {
    const long = "x".repeat(200_000);
    const load = vi
      .spyOn(ExifReader, "load")
      .mockResolvedValue({ exif: { Make: { value: long } } } as never);
    try {
      const r = await readExif(fx("dated-offset.jpg"));
      expect(r.exif?.make).toBe("x".repeat(1024));
    } finally {
      load.mockRestore();
    }
  });

  it.each([
    ["jpg", Buffer.from([0xff, 0xd8])],
    // An ftyp box with no meta box after it.
    [
      "heic",
      Buffer.concat([
        Buffer.from([0, 0, 0, 0x18]),
        Buffer.from("ftypheic\0\0\0\0mif1heic", "latin1"),
      ]),
    ],
  ])(
    "reads at most 1 MB of a large .%s with no metadata near the start",
    async (ext, head) => {
      const big = path.join(tmp, `no-metadata.${ext}`);
      await fs.writeFile(big, head);
      await fs.truncate(big, 32 << 20);
      const read = vi.spyOn(fsCallbacks, "read");
      try {
        expect(await readExif(big)).toEqual({ exif: {}, capturedAt: null });
        const bytes = read.mock.calls.reduce(
          (sum, call) => sum + ((call[1] as { length?: number }).length ?? 0),
          0,
        );
        expect(bytes).toBeLessThanOrEqual(1 << 20);
      } finally {
        read.mockRestore();
      }
    },
  );

  it("gives up on a read that does not finish, to try again next scan", async () => {
    vi.useFakeTimers();
    const load = vi
      .spyOn(ExifReader, "load")
      .mockReturnValue(new Promise<never>(() => {}));
    try {
      const pending = readExif(fx("dated-offset.jpg"));
      await vi.advanceTimersByTimeAsync(60_000);
      expect(await pending).toEqual({ exif: null, capturedAt: null });
    } finally {
      load.mockRestore();
      vi.useRealTimers();
    }
  });

  it("reads an ISO written twice as one value, not a ratio", async () => {
    expect((await readExif(fx("iso-pair.jpg"))).exif?.iso).toBe(100);
  });

  it("returns exif: null when the file cannot be read", async () => {
    expect(await readExif(path.join(tmp, "missing.jpg"))).toEqual({
      exif: null,
      capturedAt: null,
    });
  });

  it("returns {} for a file that is not an image", async () => {
    const garbage = path.join(tmp, "garbage.jpg");
    await fs.writeFile(garbage, "not an image at all");
    expect(await readExif(garbage)).toEqual({ exif: {}, capturedAt: null });
  });
});

/**
 * A JPEG APP2 MPF segment listing the primary image and one preview of
 * `size` bytes at `offset` from the segment's TIFF header, and where that
 * header starts within the segment.
 */
function mpfSegment(
  offset: number,
  size: number,
): { segment: Buffer; tiffAt: number } {
  // TIFF header (8), an IFD of three entries (2 + 3 * 12 + 4), then the
  // MP entries (2 * 16).
  const tiff = Buffer.alloc(8 + 2 + 3 * 12 + 4 + 2 * 16);
  tiff.write("MM", 0, "ascii");
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(8, 4);
  tiff.writeUInt16BE(3, 8);
  const entry = (i: number, tag: number, type: number, count: number) => {
    const at = 10 + i * 12;
    tiff.writeUInt16BE(tag, at);
    tiff.writeUInt16BE(type, at + 2);
    tiff.writeUInt32BE(count, at + 4);
    return at + 8;
  };
  tiff.write("0100", entry(0, 0xb000, 7, 4), "ascii"); // MPFVersion
  tiff.writeUInt32BE(2, entry(1, 0xb001, 4, 1)); // NumberOfImages
  const entries = 8 + 2 + 3 * 12 + 4;
  tiff.writeUInt32BE(entries, entry(2, 0xb002, 7, 2 * 16)); // MPEntry
  tiff.writeUInt32BE(0x20030000, entries); // primary image, baseline JPEG
  tiff.writeUInt32BE(0x00010002, entries + 16); // large thumbnail
  tiff.writeUInt32BE(size, entries + 20);
  tiff.writeUInt32BE(offset, entries + 24);
  const id = Buffer.from("MPF\0", "ascii");
  const head = Buffer.alloc(4);
  head.writeUInt16BE(0xffe2, 0);
  head.writeUInt16BE(2 + id.length + tiff.length, 2);
  return {
    segment: Buffer.concat([head, id, tiff]),
    tiffAt: head.length + id.length,
  };
}

/** A PNG chunk: length, type, data, CRC over type and data. */
function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

describe("readPhotoDetails (#725)", () => {
  it("reads a photo's details without its GPS", async () => {
    expect(await readPhotoDetails(fx("full.jpg"))).toEqual({
      status: "ok",
      details: {
        takenAt: new Date(2019, 6, 21, 14, 35, 0).getTime() / 1000,
        takenOffset: "+09:00",
        make: "Canon",
        model: "Canon EOS R5",
        lens: "RF24-105mm F4 L IS USM",
        fNumber: 4,
        exposureTime: 0.008,
        iso: 200,
        exposureBias: -0.7,
        focalLength: 50,
        focalLength35mm: 50,
        meteringMode: 5,
        flashFired: false,
        whiteBalance: 0,
        exposureProgram: 3,
        width: 8192,
        height: 5464,
        software: "Adobe Lightroom 7.0",
        artist: "Jane Doe",
        copyright: "(c) Jane Doe",
      },
    });
  });

  it("takes the date from XMP when EXIF has none", async () => {
    const r = await readPhotoDetails(fx("xmp-only.png"));
    expect(r).toEqual({
      status: "ok",
      details: {
        takenAt: new Date(2020, 0, 2, 3, 4, 5).getTime() / 1000,
        takenOffset: "+01:00",
      },
    });
  });

  it("names a UTC date's offset +00:00", async () => {
    const r = await readPhotoDetails(fx("xmp-utc.png"));
    expect(r).toEqual({
      status: "ok",
      details: {
        takenAt: new Date(2020, 0, 2, 3, 4, 5).getTime() / 1000,
        takenOffset: "+00:00",
      },
    });
  });

  it("leaves out an offset tag that is not an offset", async () => {
    const r = await readPhotoDetails(fx("bad-offset.jpg"));
    expect(r).toEqual({
      status: "ok",
      details: { takenAt: new Date(2019, 6, 21, 14, 35, 0).getTime() / 1000 },
    });
  });

  it("reads an image without EXIF as ok with no details", async () => {
    expect(await readPhotoDetails(fx("no-exif.png"))).toEqual({
      status: "ok",
      details: {},
    });
  });

  it("reports a file it cannot read", async () => {
    expect(await readPhotoDetails(path.join(tmp, "missing.jpg"))).toEqual({
      status: "unreadable",
    });
  });
});

describe("exifDateToUnix", () => {
  it.each([
    ["2019:07:21 14:35:00", "+09:00", Date.UTC(2019, 6, 21, 5, 35, 0) / 1000],
    ["2019:07:21 14:35:00", "-05:30", Date.UTC(2019, 6, 21, 20, 5, 0) / 1000],
    [
      "2020-01-02T03:04:05+01:00",
      undefined,
      Date.UTC(2020, 0, 2, 2, 4, 5) / 1000,
    ],
    ["0000:00:00 00:00:00", undefined, null],
    ["    :  :     :  :  ", undefined, null],
    ["2019:13:01 00:00:00", undefined, null],
    ["2019:02:30 00:00:00", undefined, null],
  ])("%s %s", (d, o, expected) => {
    expect(exifDateToUnix(d, o)).toBe(expected);
  });

  it("reads a date without an offset as local time", () => {
    expect(exifDateToUnix("2019:07:21 14:35:00")).toBe(
      new Date(2019, 6, 21, 14, 35, 0).getTime() / 1000,
    );
  });
});
