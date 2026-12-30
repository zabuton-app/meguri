import fs from "node:fs";
import path from "node:path";
import { crc32, deflateSync } from "node:zlib";

const WIDTH = 1536;
const HEIGHT = 1872;

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

/** A sheet in the Codex pet format with a plain block in every cell. */
function sheetPng(): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(WIDTH, 0);
  header.writeUInt32BE(HEIGHT, 4);
  header.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
  // One line of cells: a block with a margin on each side, the rest clear.
  const line = Buffer.alloc(1 + WIDTH * 4);
  for (let x = 0; x < WIDTH; x += 1) {
    const inCell = x % 192;
    if (inCell >= 40 && inCell < 152) line.set([224, 64, 160, 255], 1 + x * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.concat(Array(HEIGHT).fill(line)))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Put a pet in the Codex format in `petsDir`, as a user would. */
export function writePet(
  petsDir: string,
  folder: string,
  displayName: string,
): void {
  const dir = path.join(petsDir, folder);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "spritesheet.png"), sheetPng());
  fs.writeFileSync(
    path.join(dir, "pet.json"),
    JSON.stringify({ displayName, spritesheetPath: "spritesheet.png" }),
  );
}
