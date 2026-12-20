import assert from "node:assert/strict";
import fs from "node:fs";

import { FontIo } from "ot-builder";

export const dir = "build/otc-trial/six";
export const layout = [0, 0, 0, 1, 1, 1, 0, 0, 0, 1, 1, 1, 2, 3, 3, 4, 4, 5];
export const leaders = [0, 3, 12, 13, 15, 17];

import { tag } from "./collection/cff.mjs";

export { encode, index, parse, tag } from "./collection/cff.mjs";
export function baseline() {
  fs.mkdirSync(dir, { recursive: true });
  const bytes = fs.readFileSync("build/otc-trial/SarasaRounded-Regular-optimized.otc");
  const fonts = FontIo.readSfntTtc(bytes);
  assert.equal(fonts.length, layout.length);
  for (const [i, n] of layout.entries())
    assert(fonts[i].tables.get(tag).equals(fonts[leaders[n]].tables.get(tag)));
  return { fonts, bytes };
}
