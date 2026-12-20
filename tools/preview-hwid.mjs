import assert from "node:assert/strict";
import fs from "node:fs/promises";

import { Ot } from "ot-builder";

import { readFont, writeFont } from "../make/helpers/font-io.mjs";
import { flatCloneGlyph } from "../make/helpers/geometry.mjs";
import pass1 from "../make/pass1/index.mjs";
import pass2 from "../make/pass2/index.mjs";

const dir = "build/hwid";
await fs.mkdir(dir, { recursive: true });
// Use the SC Regular intermediates produced by the fast Mono build.
const [
  latin = "build/latin-rounded/R36.otf",
  prefix = "build/mono/Regular",
  kanji = "build/kanji-rounded/SC-Regular.otf",
  hangul = "build/hangul-rounded/SC-Regular.otf",
] = process.argv.slice(2);
const base = `${dir}/base.otf`;
await pass1({
  family: "Mono",
  subfamily: "SC",
  region: "SC",
  style: "Regular",
  mono: true,
  version: JSON.parse(await fs.readFile("package.json", "utf8")).version,
  main: latin,
  as: `${prefix}-as.otf`,
  ws: `${prefix}-ws.otf`,
  feMisc: `${prefix}-fe-misc.otf`,
  o: base,
});

const [font, source] = await Promise.all([readFont(base), readFont(latin)]);
const glyph = (f, c) => f.cmap.unicode.get(c.codePointAt(0));
const narrow = source.gsub.features.find(f => f.tag === "NWID").lookups;
assert.equal(font.head.unitsPerEm, 1000);
assert(!font.gsub.features.some(f => f.tag === "hwid"));
const order = [...font.glyphs.decideOrder()];
const hwid = new Ot.Gsub.Single();
const replacements = new Map();
const cell = glyph(font, "-").horizontal.end;

// Keep the hyphen's rounded caps at their original radius, shortening only the straight part.
function segmented(n) {
  const g = flatCloneGlyph(glyph(font, "-"));
  const { xMin, xMax } = Ot.GeometryUtil.apply(Ot.GeometryUtil.GetBound, g.geometry);
  const margin = 22,
    gap = n === 2 ? 84 : 78;
  const width = (cell - 2 * margin - (n - 1) * gap) / n;
  g.geometry = new Ot.Glyph.ContourSet(
    Array.from({ length: n }, (_, i) => {
      const left = margin + i * (width + gap);
      return g.geometry.contours[0].map(p =>
        Ot.Glyph.Point.create(
          left + (p.x < cell / 2 ? p.x - xMin : width + p.x - xMax),
          p.y,
          p.kind,
        ),
      );
    }),
  );
  return g;
}
for (const c of "—―․‥…‰‱※⁂⁓⹃⸺⸻") {
  const original = glyph(font, c);
  const parts = c === "⸺" ? 2 : c === "⸻" ? 3 : 0;
  const alt = parts
    ? segmented(parts)
    : narrow.map(l => l.mapping?.get(glyph(source, c))).find(Boolean);
  assert.equal(alt?.horizontal.end, cell, c);
  let target = !parts && alt.name && order.find(g => g.name === alt.name);
  if (!target) {
    target = flatCloneGlyph(alt);
    target.name = `hwid${c.codePointAt(0).toString(16)}`;
    order.push(target);
    font.gdef?.glyphClassDef?.set(target, Ot.Gdef.GlyphClass.Base);
  }
  replacements.set(c.codePointAt(0), target);
  hwid.mapping.set(original, target);
}
assert.equal(hwid.mapping.size, 13);
console.log("Added glyphs", order.length - font.glyphs.decideOrder().length);
font.glyphs = Ot.ListGlyphStoreFactory.createStoreFromList(order);
const feature = { tag: "hwid", lookups: [hwid] };
font.gsub.lookups.unshift(hwid);
font.gsub.features.push(feature);
for (const script of font.gsub.scripts.values()) {
  for (const lang of [script.defaultLanguage, ...script.languages.values()])
    if (lang) lang.features.push(feature);
}
for (const variant of ["Cell", "HWID"]) {
  const family = `Sarasa ${variant} SC V2`,
    ps = `${family.replaceAll(" ", "")}-Regular`;
  for (const r of font.name.records) {
    if ([1, 4, 16].includes(r.nameID)) r.value = family;
    if (r.nameID === 3 || r.nameID === 6) r.value = ps;
  }
  font.cff.postScriptFontName = ps;
  const old = new Map();
  if (variant === "Cell")
    for (const [cp, g] of replacements) {
      old.set(cp, font.cmap.unicode.get(cp));
      font.cmap.unicode.set(cp, g);
    }
  const main = `${dir}/${variant}-pass1.otf`;
  await writeFont(main, font);
  for (const [cp, g] of old) font.cmap.unicode.set(cp, g);
  await pass2({ main, kanji, hangul, italize: false, o: `${dir}/${ps}.otf` });
  console.log(ps);
}
