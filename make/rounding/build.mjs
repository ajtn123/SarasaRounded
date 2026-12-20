import { prepareEastAsianGlyphs } from "../glyph-overrides.mjs";
import { readFont, writeFont } from "../helpers/font-io.mjs";

import { flattenFrameFeet } from "./feet.mjs";
import { quantizeContour, resolveCrossings } from "./resolve-crossings.mjs";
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
      quantizeContour(
        roundContour(c, outer * factor, inner * factor, slant, kanji, undefined, stem / 82),
      );
    const normal = c => round(c, true);
    const prepared = kanji ? flattenFrameFeet(source, stem) : source;
    const separated = kanji && roundSeparatedDots(prepared, stem, normal);
    glyph.geometry.contours =
      separated ||
      resolveCrossings(source, prepared.map(normal), (c, factor) =>
        round(prepared[source.indexOf(c)], false, factor),
      );
  }
  await writeFont(o, font);
}
