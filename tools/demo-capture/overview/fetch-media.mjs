// Downloads and prepares the sample library of the overview video: excerpts of
// Blender's open movies and of CC0 clips, Unsplash photos, two synthesised
// tracks, and the CSS themes the last scene shows. docs/overview-video.md
// credits all of it: keep it in step with the lists below.
//
//   node tools/demo-capture/overview/fetch-media.mjs
//
// What is already there is kept, so run it again after a failed download.
import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { ffmpegPath, sleep } from "../lib.mjs";
import { libraryDir, themesDir, workDir } from "./paths.mjs";

const run = promisify(execFile);
const downloads = path.join(workDir, "downloads");
const COMMONS = "https://upload.wikimedia.org/wikipedia/commons";

// SINGULARITY's original is 694 MB, so take Commons' own 1080p transcode.
const SOURCES = {
  bunny:
    "https://download.blender.org/demo/movies/BBB/bbb_sunflower_1080p_30fps_normal.mp4.zip",
  caminandes: `${COMMONS}/a/ab/Caminandes_3_-_Llamigos_-_Blender_Animated_Short.webm`,
  coffee: `${COMMONS}/3/3f/Coffee_Run_-_Blender_Open_Movie-full_movie.webm`,
  hero: `${COMMONS}/a/a9/HERO_-_Blender_Open_Movie-full_movie.webm`,
  singularity: `${COMMONS}/transcoded/f/f2/SINGULARITY_-_Blender_Open_Movie-full_movie.webm/SINGULARITY_-_Blender_Open_Movie-full_movie.webm.1080p.vp9.webm`,
  river: `${COMMONS}/0/0a/Ozeaneum_Stralsund_2019-04_001.webm`,
  harbor: `${COMMONS}/2/26/Ozeaneum_Stralsund_2019-04_002.webm`,
  eel: `${COMMONS}/5/56/Aquarium_Boka_-_species_01.webm`,
  creek: `${COMMONS}/0/0a/Running_Creek.ogv`,
  snow: `${COMMONS}/5/56/Snow_falling_in_Charlton_MA_2025-12-14.webm`,
};

// [source, file in the library, start (s), length (s)]
const CLIPS = [
  ["bunny", "Meadow/bunny wakes up", 50, 30],
  ["bunny", "Meadow/butterfly meadow", 78, 28],
  ["bunny", "Meadow/apple tree", 86, 34],
  ["bunny", "Meadow/squirrel trouble", 144, 36],
  ["bunny", "Meadow/pink butterfly", 185, 24],
  ["bunny", "Meadow/bird on a branch", 14, 13],
  ["bunny", "Meadow/sunny morning", 6, 26],
  ["bunny", "Meadow/back to the meadow", 465, 25],
  ["bunny", "Forest/building a trap", 248, 42],
  ["bunny", "Forest/forest gang", 306, 34],
  ["bunny", "Forest/hollow log", 355, 32],
  ["bunny", "Forest/flying squirrel", 428, 26],
  ["bunny", "Forest/a walk in the woods", 243, 60],
  ["caminandes", "Snow/frozen pond", 8, 22],
  ["caminandes", "Snow/steam train", 30, 26],
  ["caminandes", "Snow/mine cart ride", 57, 20],
  ["caminandes", "Snow/mountain run", 77, 30],
  ["caminandes", "Snow/penguin friend", 96, 30],
  ["caminandes", "Snow/lighthouse night", 128, 11],
  ["coffee", "City/coffee run", 6, 146],
  ["coffee", "City/rooftop jump", 5, 14],
  ["coffee", "City/ferris wheel", 72, 7],
  ["coffee", "City/cafe date", 44, 13],
  ["coffee", "City/park stroller", 85, 10],
  ["hero", "City/city parade", 10, 28],
  ["hero", "Sky/above the clouds", 66, 21],
  ["hero", "Sky/stormy night", 89, 20],
  ["hero", "Sky/desert return", 111, 18],
  ["hero", "Sky/green valley", 131, 12],
  ["singularity", "Ocean/tiny swimmer", 24, 24],
  ["singularity", "Ocean/golden jellyfish", 47, 16],
  ["singularity", "Ocean/lagoon", 319, 16],
  ["singularity", "Sky/blue planet", 299, 17],
  ["river", "Ocean/river tank", 2, 45],
  ["harbor", "Ocean/harbor aquarium", 2, 45],
  ["eel", "Ocean/moray eel", 0, 18],
  ["creek", "Forest/creek trail", 2, 50],
  ["snow", "Snow/snowy woods", 0, 14],
];

// Lorem Picsum photo IDs. "Travel" is the laptop's own library.
const PHOTOS = {
  "Videos/Photos": {
    "pine coast": 10,
    "calm bay": 16,
    "green gorge": 28,
    "snowy range": 29,
    headland: 37,
    "white village": 49,
    "golden valley": 62,
    "harbor city": 74,
    "green bicycle": 76,
    "cherry blossom": 82,
    harvest: 85,
  },
  Travel: {
    marsh: 11,
    waterfall: 15,
    "empty street": 57,
    "old lighthouse": 58,
    "tree avenue": 70,
    "swing by the lake": 71,
    "bridge at night": 84,
    "misty park": 95,
  },
};

const TRACKS = [
  {
    title: "Morning Coast",
    source: "sine=220:d=95",
    filter: "aecho=0.8:0.7:60:0.4,volume=0.4",
    cover: "headland",
  },
  {
    title: "Quiet Garden",
    source: "sine=330:d=118",
    filter: "tremolo=f=0.5:d=0.6,volume=0.35",
    cover: "cherry blossom",
  },
];

// Pinned, so the themes look the same when the video is made again.
const THEMES_COMMIT = "fbe83e990378047541365e5bdcc65b506dcc2ce9";
const THEMES = ["sky", "fuji", "candy", "rainbow"];

/** Writes `dest` through a temporary name, so a partial file is never kept. */
async function make(dest, write) {
  if (fs.existsSync(dest)) return;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const partial = path.join(
    path.dirname(dest),
    `.partial-${path.basename(dest)}`,
  );
  await write(partial);
  fs.renameSync(partial, dest);
  console.log(path.relative(workDir, dest));
}

async function download(url, dest) {
  await make(dest, async (partial) => {
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(url, {
        headers: { "User-Agent": "meguri-demo-capture" },
      });
      if (res.ok) {
        await fs.promises.writeFile(partial, res.body);
        return;
      }
      // Wikimedia answers 429 to a few large downloads in a row.
      if (res.status !== 429 || attempt === 8) {
        throw new Error(`${url}: HTTP ${res.status}`);
      }
      await sleep(20_000);
    }
  });
}

/** Path of a downloaded source; the movie Blender ships as a zip is unpacked. */
function sourceFile(id) {
  const file = path.basename(SOURCES[id]);
  return path.join(downloads, file.replace(/\.zip$/, ""));
}

async function fetchSource(id) {
  const url = SOURCES[id];
  if (fs.existsSync(sourceFile(id))) return;
  const file = path.join(downloads, path.basename(url));
  await download(url, file);
  if (file.endsWith(".zip")) {
    const unpacked = path.join(downloads, ".partial-unpacked");
    execFileSync("python3", ["-m", "zipfile", "-e", file, unpacked]);
    fs.renameSync(
      path.join(unpacked, path.basename(sourceFile(id))),
      sourceFile(id),
    );
    fs.rmSync(unpacked, { recursive: true });
    fs.rmSync(file);
  }
}

async function cut([source, name, start, length]) {
  await make(path.join(libraryDir, "Videos", `${name}.mp4`), (partial) =>
    run(ffmpegPath, [
      ...["-v", "error", "-y", "-ss", `${start}`, "-i", sourceFile(source)],
      ...["-t", `${length}`, "-map", "0:v:0", "-map", "0:a:0?"],
      ...["-vf", "scale=1600:-2,format=yuv420p", "-r", "24"],
      ...["-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-g", "24"],
      ...["-c:a", "aac", "-ac", "2", "-b:a", "96k", "-threads", "4"],
      ...["-movflags", "+faststart", partial],
    ]),
  );
}

async function synthesize({ title, source, filter, cover }) {
  const photo = path.join(libraryDir, "Videos/Photos", `${cover}.jpg`);
  await make(path.join(libraryDir, "Videos/Music", `${title}.mp3`), (partial) =>
    run(ffmpegPath, [
      ...["-v", "error", "-y", "-f", "lavfi", "-i", source, "-i", photo],
      ...["-map", "0:a", "-map", "1:v", "-af", filter],
      ...["-c:a", "libmp3lame", "-q:a", "5"],
      ...["-c:v", "mjpeg", "-vf", "scale=600:-2"],
      ...["-disposition:v", "attached_pic", "-id3v2_version", "3"],
      ...["-metadata", `title=${title}`, "-metadata", "artist=Demo Tones"],
      partial,
    ]),
  );
}

// One at a time from Wikimedia, a few encodes at a time on this machine.
for (const id of Object.keys(SOURCES)) await fetchSource(id);
for (const [dir, photos] of Object.entries(PHOTOS)) {
  for (const [name, id] of Object.entries(photos)) {
    await download(
      `https://picsum.photos/id/${id}/1920/1080.jpg`,
      path.join(libraryDir, dir, `${name}.jpg`),
    );
  }
}
const queue = [...CLIPS];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    while (queue.length > 0) await cut(queue.shift());
  }),
);
for (const track of TRACKS) await synthesize(track);
for (const theme of THEMES) {
  await download(
    `https://raw.githubusercontent.com/zabuton-app/meguri-themes/${THEMES_COMMIT}/themes/official/${theme}/${theme}.css`,
    path.join(themesDir, `${theme}.css`),
  );
}
console.log(`done: ${workDir}`);
