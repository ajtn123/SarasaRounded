import assert from "node:assert/strict";
import fs from "node:fs/promises";

import { FontIo, Ot } from "ot-builder";

import { readFont } from "../helpers/font-io.mjs";

import { cubicContour } from "./build.mjs";
import { prepareLatinSource } from "./variants.mjs";

export async function checkLatin(input, output) {
  const [source, data] = await Promise.all([readFont(input), fs.readFile(output)]);
  assert.equal(data.toString("ascii", 0, 4), "OTTO");
  const sfnt = FontIo.readSfntOtf(data);
  assert(sfnt.tables.has("CFF "));
  for (const tag of ["glyf", "loca", "fpgm", "prep", "cvt "]) assert(!sfnt.tables.has(tag), tag);
  const result = FontIo.readFont(sfnt, Ot.ListGlyphStoreFactory);
  assert.equal(result.maxp.version, 0x5000);
  assert.equal(result.head.unitsPerEm, source.head.unitsPerEm);
  prepareLatinSource(source);
  const before = source.glyphs.decideOrder(),
    after = result.glyphs.decideOrder();
  assert.equal(before.length, after.length);
  assert.equal(source.cmap.unicode.size, result.cmap.unicode.size);
  for (const [cp, g] of source.cmap.unicode.entries()) {
    assert.equal(result.cmap.unicode.get(cp), after.at(before.reverse(g)), cp.toString(16));
  }
  for (const table of ["gsub", "gpos"]) {
    assert.deepEqual(
      result[table].features.map(f => f.tag).sort(),
      source[table].features.map(f => f.tag).sort(),
    );
    assert.equal(result[table].lookups.length, source[table].lookups.length);
  }
  for (const f of source.gsub.features) {
    if (f.params)
      assert.deepEqual(
        result.gsub.features.find(g => g.tag === f.tag)?.params?.value,
        f.params.value,
        f.tag,
      );
  }
  let contours = 0;
  for (const [id, g] of before.entries()) {
    const target = after.at(id);
    assert.equal(target.horizontal.end, g.horizontal.end, `advance ${id}`);
    const src = g.geometry ? Ot.GeometryUtil.apply(Ot.GeometryUtil.Flattener, g.geometry) : [];
    const dst = target.geometry?.contours ?? [];
    assert.equal(dst.length, src.length, `contours ${id}`);
    for (const [i, c] of src.entries()) {
      const expected = cubicContour(c);
      assert.equal(dst[i].length, expected.length, `points ${id}`);
      for (const [j, p] of dst[i].entries()) {
        const q = expected[j];
        assert(
          p.kind === q.kind && Math.abs(p.x - q.x) < 0.001 && Math.abs(p.y - q.y) < 0.001,
          `coordinates ${id}`,
        );
      }
      contours++;
    }
  }
  console.log(
    after.length,
    "glyphs,",
    contours,
    "contours,",
    result.cmap.unicode.size,
    "codepoints, CFF OK",
  );
}
