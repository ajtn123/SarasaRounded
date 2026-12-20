import fs from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { FontIo, Ot } from "ot-builder";

import { parse, tag } from "./collection/cff.mjs";
import { hint, prepare, verify } from "./font-hint.mjs";
import { checkSubr } from "./verify-subr.mjs";

/** Only reserve a slot while Node holds decoded outlines, never while AFDKO runs. */
async function withMemorySlot(fn) {
  const dir = process.env.FONT_SLOT_DIR;
  if (!dir) return fn();
  const start = performance.now();
  while (performance.now() - start < 600_000) {
    for (let i = 0; i < Number(process.env.FONT_SLOT_COUNT); i++) {
      const slot = path.join(dir, String(i));
      try {
        fs.mkdirSync(slot);
      } catch (error) {
        if (error.code === "EEXIST") continue;
        throw error;
      }
      try {
        return await fn();
      } finally {
        fs.rmdirSync(slot);
      }
    }
    await delay(100);
  }
  throw new Error("Timed out waiting for a font memory slot");
}

/** Group, hint and check one face inside the cache's temporary directory. */
async function buildHinted(params) {
  const options = {
    ...params,
    grouped: path.join(params.dir, "grouped.otf"),
    exclude: path.join(params.dir, "exclude.txt"),
    raw: path.join(params.dir, "raw.otf"),
  };
  await withMemorySlot(async () => {
    if (options.variant === "C") await prepare(options);
    global.gc?.();
  });
  hint(options);
  await withMemorySlot(() => verify(options));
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
  await withMemorySlot(async () => {
    if (action === "canonical") {
      canonicalize(params.input, params.target);
      global.gc?.();
    }
    await checkSubr(params.input, params.target);
  });
} else throw new Error(`Unknown release action ${action}`);
