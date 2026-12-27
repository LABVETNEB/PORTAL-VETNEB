#!/usr/bin/env node
// Writes the small copy of every specimen photo that the round sample shows.
// Run it after replacing a photo in public/images/muestras:
//   node frontend/scripts/build-specimen-lenses.mjs
import { mkdirSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Next already ships the converter; the project does not depend on it directly.
const require = createRequire(import.meta.url);
const sharp = createRequire(require.resolve("next/package.json"))("sharp");

const FRONTEND = dirname(dirname(fileURLToPath(import.meta.url)));
const PHOTOS = join(FRONTEND, "public/images/muestras");
const LENSES = join(FRONTEND, "public/images/muestras-lente");

/** The widest sample measures 396 px; this covers it on a dense screen. */
const LENS_WIDTH = 900;

const thumbnail = (path) => sharp(path).resize(12, 8, { fit: "fill" }).removeAlpha().raw().toBuffer();

/** Mean colour difference, 0 to 255, between a photo and its small copy. */
export async function lensDifference(file) {
  const [photo, lens] = await Promise.all([thumbnail(join(PHOTOS, file)), thumbnail(join(LENSES, file))]);

  return photo.reduce((sum, value, index) => sum + Math.abs(value - lens[index]), 0) / photo.length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  mkdirSync(LENSES, { recursive: true });

  for (const file of readdirSync(PHOTOS)) {
    const { size } = await sharp(join(PHOTOS, file)).resize(LENS_WIDTH).webp({ quality: 82 }).toFile(join(LENSES, file));
    console.log(`${file} ${Math.round(size / 1024)} KB`);
  }
}
