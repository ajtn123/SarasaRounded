import { prepareEastAsianGlyphs } from "../glyph-overrides.mjs";
import { readFont, writeFont } from "../helpers/font-io.mjs";

import { flattenFrameFeet } from "./feet.mjs";
import { resolveCrossings } from "./resolve-crossings.mjs";
import { roundContour } from "./round-contour.mjs";
import { eastAsianGlyphs } from "./select.mjs";
import { roundSeparatedDots } from "./separate-dots.mjs";

export default async function roundSubset({ main, o, part, rounding }) {
  const font = await readFont(main);
  const kanji = part === "kanji";
  prepareEastAsianGlyphs(font, part);
  const { outer, inner, stem } = rounding;
  const selected = part === "non-kanji" ? eastAsianGlyphs(font) : null;
  for (const glyph of font.glyphs.decideOrder()) {
    if (!glyph.geometry || (selected && !selected.has(glyph))) continue;
    const source = glyph.geometry.contours;
    const round = (c, slant, factor = 1) =>
      roundContour(c, outer * factor, inner * factor, slant, kanji, undefined, stem / 82);
    const normal = c => round(c, true);
    const prepared = kanji ? flattenFrameFeet(source, stem) : source;
    const separated = kanji && roundSeparatedDots(prepared, stem, normal);
    glyph.geometry.contours =
      separated ||
      resolveCrossings(source, prepared.map(normal), (c, factor) =>
        round(prepared[source.indexOf(c)], false, factor),
      );
    // Quantize absolute coordinates before CFF encodes relative 16.16 deltas.
    // This keeps coincident points identical even on long contours.
    for (const contour of glyph.geometry.contours) {
      for (const p of contour) {
        p.x = Math.round(p.x * 65536) / 65536;
        p.y = Math.round(p.y * 65536) / 65536;
      }
    }
  }
  await writeFont(o, font);
}
