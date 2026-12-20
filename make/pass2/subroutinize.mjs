import assert from "node:assert/strict";
import fs from "node:fs/promises";

import { FontIo, Ot } from "ot-builder";

// Global subroutinization is memory-intensive. Run it in a separate Node process
// so normal builds can reuse the compact, unsubroutinized font.
const [, , input, output] = process.argv;
const sfnt = FontIo.readSfntOtf(await fs.readFile(input));
const font = FontIo.readFont(sfnt, Ot.ListGlyphStoreFactory);
assert.equal(font.cff.version, 1);
const optimized = FontIo.writeFont(font, {
  glyphStore: { statOs2XAvgCharWidth: false },
  cff: { doGlobalOptimization: true },
});
// Keep layout and metrics byte-identical. Only the CFF programs need replacing.
const cff = optimized.tables.get("CFF ");
if (cff.length < sfnt.tables.get("CFF ").length) sfnt.tables.set("CFF ", cff);
await fs.writeFile(output, FontIo.writeSfntOtf(sfnt));
