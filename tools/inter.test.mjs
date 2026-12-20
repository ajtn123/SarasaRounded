import assert from "node:assert/strict";
import test from "node:test";

import { Ot } from "ot-builder";

import { addInterAlternates, fillMissing, interAlternates } from "../make/pass1/inter.mjs";

function fixture(pairs) {
  const unicode = new Map(pairs);
  return {
    cmap: { unicode },
    head: { unitsPerEm: 1000 },
    glyphs: Ot.ListGlyphStoreFactory.createStoreFromList([...new Set(unicode.values())]),
    name: { records: [{ nameID: 277 }] },
    gsub: {
      features: [],
      lookups: [],
      scripts: new Map([["DFLT", { defaultLanguage: { features: [] }, languages: new Map() }]]),
    },
  };
}

test("Inter private mappings survive regional punctuation selection", () => {
  const pua = new Ot.Glyph(),
    enclosed = new Ot.Glyph(),
    dot = new Ot.Glyph();
  const inter = fixture([
    [0xe0a0, pua],
    [0x2460, enclosed],
    [0xb7, dot],
  ]);
  const as = fixture([[0xb7, new Ot.Glyph()]]);
  const ws = fixture([[0x2460, new Ot.Glyph()]]);
  const saved = interAlternates(inter, as, ws);
  assert.equal(saved.get(0x2460), enclosed);
  assert.equal(saved.get(0xb7), dot);
  assert(!inter.cmap.unicode.has(0x2460));
  assert.equal(inter.cmap.unicode.get(0xe0a0), pua);
});

test("ss09 can distinguish aliased dots without changing unrelated codepoints", () => {
  const common = new Ot.Glyph(),
    dot = new Ot.Glyph(),
    bullet = new Ot.Glyph();
  common.horizontal = { start: 0, end: 1000 };
  const font = fixture([
    [0xb7, common],
    [0x2022, common],
    [0x2027, common],
  ]);
  const vert = new Ot.Gsub.Single();
  vert.mapping.set(common, new Ot.Glyph());
  font.gsub.lookups.push(vert);
  const alts = new Map([
    [0xb7, dot],
    [0x2022, bullet],
  ]);
  addInterAlternates(font, alts);
  const lookup = font.gsub.lookups[0];
  for (const [cp, target] of alts) {
    const base = font.cmap.unicode.get(cp);
    assert.equal(base.horizontal.end, 1000);
    assert.equal(lookup.mapping.get(base), target);
    assert.equal(vert.mapping.get(base), vert.mapping.get(common));
  }
  assert(!lookup.mapping.has(common));
  assert.equal(font.gsub.scripts.get("DFLT").defaultLanguage.features[0].tag, "ss09");
  assert.equal(font.gsub.features[0].params.value.uiNameID, 278);
  assert.throws(() => addInterAlternates(font, alts), /ss09/);
});

test("Iosevka fills gaps once per outline and leaves Inter, PUA and pending CJK intact", () => {
  const a = new Ot.Glyph(),
    pua = new Ot.Glyph(),
    g = new Ot.Glyph();
  const font = fixture([
    [65, a],
    [0xe0a0, pua],
  ]);
  const donor = fixture([
    [65, g],
    [0xe0a0, g],
    [0x4e00, g],
    [0xac00, g],
    [0x2801, g],
    [0x2802, g],
  ]);
  assert.equal(fillMissing(font, donor), 1);
  assert.equal(font.cmap.unicode.get(65), a);
  assert.equal(font.cmap.unicode.get(0xe0a0), pua);
  assert(!font.cmap.unicode.has(0x4e00));
  assert(!font.cmap.unicode.has(0xac00));
  assert.equal(font.cmap.unicode.get(0x2801), g);
  assert.equal(font.cmap.unicode.get(0x2802), g);
  assert.equal(font.glyphs.decideOrder().length, 3);
});
