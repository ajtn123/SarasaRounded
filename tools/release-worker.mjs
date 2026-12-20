import fs from "node:fs";
import path from "node:path";

import { FontIo, Ot } from "ot-builder";

import { parse, tag } from "./collection/cff.mjs";
import { hint, prepare, verify } from "./font-hint.mjs";
import { checkSubr } from "./verify-subr.mjs";

/** Group, hint and check one face inside the cache's temporary directory. */
async function buildHinted(params) {
  const options = {
    ...params,
    grouped: path.join(params.dir, "grouped.otf"),
    exclude: path.join(params.dir, "exclude.txt"),
    raw: path.join(params.dir, "raw.otf"),
  };
  if (options.variant === "C") await prepare(options);
  global.gc?.();
  hint(options);
  await verify(options);
}

/**
 * Re-encode AFDKO output using ot-builder's fixed-width CFF offsets for OTC
 * pooling. Preserve the original SFNT outside CFF and check the pool reader
 * can parse the new table before the expensive glyph-by-glyph comparison.
 * @param {string} input Verified hinted OTF
 * @param {string} target Temporary OTF in the canonical cache stage
 */
function canonicalize(input, target) {
  const bytes = fs.readFileSync(input);
  const font = FontIo.readFont(FontIo.readSfntOtf(bytes), Ot.ListGlyphStoreFactory);
  const cff = FontIo.writeFont(font, {
    glyphStore: { statOs2XAvgCharWidth: false },
  }).tables.get(tag);
  parse(cff);
  const sfnt = FontIo.readSfntOtf(bytes);
  sfnt.tables.set(tag, cff);
  fs.writeFileSync(target, FontIo.writeSfntOtf(sfnt));
}

// Each process owns one memory-intensive operation and exits after validation.
const [action, json] = process.argv.slice(2);
const params = JSON.parse(json);
if (action === "hint") {
  await buildHinted(params);
} else if (action === "verify" || action === "canonical") {
  if (action === "canonical") {
    canonicalize(params.input, params.target);
    global.gc?.();
  }
  await checkSubr(params.input, params.target);
} else throw new Error(`Unknown release action ${action}`);
