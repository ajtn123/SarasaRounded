import assert from "node:assert/strict";
import test from "node:test";

import { Ot } from "ot-builder";

import { collapse } from "./otc-collapse.mjs";
import { extendPairs, Runs } from "./otc-order.mjs";

function sample(widths) {
  const list = widths.map(end => ({
    horizontal: { start: 0, end },
    vertical: { start: 880, end: -120 },
  }));
  const font = {
    glyphs: Ot.ListGlyphStoreFactory.createStoreFromList(list),
    cmap: new Ot.Cmap.Table(),
    cff: { fdArray: [{}], topDict: {} },
    gdef: new Ot.Gdef.Table(),
    gpos: { lookups: [] },
    gsub: { lookups: [] },
  };
  return { font, list };
}

test("keep the most common Unicode adjacency without introducing cycles", () => {
  const { font, list } = sample([0, 1, 2, 3]);
  const runs = new Runs();
  for (const [a, b] of [
    [1, 2],
    [1, 3],
    [1, 3],
    [3, 1],
  ]) {
    font.cmap.unicode.set(0x4e00, list[a]);
    font.cmap.unicode.set(0x4e01, list[b]);
    runs.add(font, ["zero", "a", "b", "c"]);
  }
  assert.deepEqual(runs.arrange(["zero", "a", "b", "c"]), ["zero", "a", "c", "b"]);
});

test("private-use and Latin aliases cannot move digits out of their original order", () => {
  const { font, list } = sample([0, 1, 2, 3]);
  const runs = new Runs();
  for (const cp of [0x37, 0xe000, 0xf0000]) {
    font.cmap.unicode.set(cp, list[3]);
    font.cmap.unicode.set(cp + 1, list[1]);
  }
  const keys = ["zero", "a", "b", "c"];
  runs.add(font, keys);
  assert.deepEqual(runs.arrange(keys), keys);
});

test("padding an unused second glyph preserves original pair values", () => {
  const {
    font,
    list: [x, a, b, c],
  } = sample([0, 1, 2, 3]);
  const pair = new Ot.Gpos.Pair();
  const v = [{ dX: 21 }, {}];
  pair.adjustments.set([x], [a, b, c], v);
  font.gpos.lookups.push(pair);
  const extra = {};
  extendPairs(font, [extra]);
  for (const g of [a, b, c, extra]) assert.deepEqual(pair.adjustments.get(x, g), v);
  assert.equal(pair.adjustments.get(x, x), undefined);
});

test("merge aliases but retain different substitution chains and .notdef", () => {
  const {
    font,
    list: [zero, a, b, c, d, e, f, h, i],
  } = sample([500, 500, 500, 600, 600, 700, 701, 500, 500]);
  const sub = new Ot.Gsub.Single();
  sub.mapping = new Map([
    [a, c],
    [b, d],
    [c, e],
    [d, f],
  ]);
  font.gsub.lookups.push(sub);
  font.cmap.unicode.set(65, h);
  font.cmap.unicode.set(66, i);
  font.cmap.vs.set(66, 0xfe00, i);
  assert.equal(collapse(font), 1);
  assert.equal(font.cmap.unicode.get(66), h);
  assert.equal(font.cmap.vs.get(66, 0xfe00), h);
  assert.equal(font.glyphs.decideOrder().at(0), zero);
  assert.equal(sub.mapping.get(a), c);
  assert.equal(sub.mapping.get(b), d);
});
