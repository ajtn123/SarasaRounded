import assert from "node:assert/strict";

import { CliProc } from "ot-builder";

import { prepareLatinGlyphs } from "../glyph-overrides.mjs";
import { dropHints } from "../helpers/drop.mjs";
import { saveFeatureParams } from "../helpers/feature-params.mjs";
import { readFont, writeFont } from "../helpers/font-io.mjs";
import { quantizeContour, resolveCrossings } from "../rounding/resolve-crossings.mjs";
import { roundContour } from "../rounding/round-contour.mjs";
import { latinInner, settings } from "../rounding/settings.mjs";

export const radii = settings.proofRadii.Iosevka;

function nameProof(font, radius) {
  const family = `Sarasa Rounded Latin R${radius}`;
  const ps = `SarasaRoundedLatinR${radius}-Regular`;
  const names = new Map([
    [1, family],
    [3, ps],
    [4, `${family} Regular`],
    [6, ps],
    [16, family],
  ]);
  for (const record of font.name.records) {
    const value = names.get(record.nameID);
    if (value) record.value = Buffer.isBuffer(record.value) ? Buffer.from(value) : value;
  }
  font.cff.postScriptFontName = ps;
  font.cff.topDict.familyName = family;
  font.cff.topDict.fullName = `${family} Regular`;
}

/**
 * Round Western outlines while preserving connecting strokes across cells.
 * @param {{main:string, o:string, radius:number, inter?:boolean}} options
 * @returns {Promise<void>}
 */
export default async function roundLatin({ main, o, radius, inter = false }) {
  assert(radius > 0 && radius <= 64);
  const font = await readFont(main);
  if (inter) {
    assert(font.cff && !font.fvar);
    dropHints(font);
    const restore = saveFeatureParams(font);
    CliProc.rebaseFont(font, 1000);
    restore();
  } else prepareLatinGlyphs(font);
  const inner = latinInner(radius);
  const keep = new Set([font.glyphs.decideOrder().at(0)]);
  const letters = new Set();
  for (const [cp, g] of font.cmap.unicode.entries()) {
    if (/[\p{L}\p{M}]/u.test(String.fromCodePoint(cp))) letters.add(g);
    // Box drawing, block elements and powerline separators must tile exactly.
    if ((cp >= 0x2500 && cp <= 0x259f) || (cp >= 0xe0b0 && cp <= 0xe0d7)) keep.add(g);
  }
  // Locate cell seams in upright coordinates even on sloped contextual forms.
  const slope = Math.tan((-font.post.italicAngle * Math.PI) / 180);
  const cellX = p => p.x - (p.y - 340) * slope;
  let retained = 0;
  for (const g of font.glyphs.decideOrder()) {
    if (!g.geometry || keep.has(g)) continue;
    const width = g.horizontal.end;
    const contours = g.geometry.contours;
    // Iosevka uses overlapping notches to join contextual glyphs across cells.
    // Encoded letters and accents can overhang without joining adjacent cells.
    const overhang =
      !inter &&
      !letters.has(g) &&
      width > 0 &&
      contours.some(c => c.some(p => cellX(p) < 0 || cellX(p) > width));
    const protect = overhang
      ? p => Math.abs(cellX(p)) <= 40 || Math.abs(cellX(p) - width) <= 40
      : undefined;
    // Test the exact coordinates that will be written to CFF. Shared
    // endpoints can otherwise drift apart by one fixed-point unit.
    const round = (c, factor, guard = protect) =>
      quantizeContour(roundContour(c, radius * factor, inner * factor, false, false, guard));
    const rounded = contours.map(c => round(c, 1));
    g.geometry.contours = resolveCrossings(contours, rounded, (c, factor) => {
      // Preserve the attachment of overlapping components without reducing
      // the radius on distant tips of the letter or the accent.
      if (factor === 1 && contours.length > 1) {
        const others = contours.filter(other => other !== c).flat();
        return round(
          c,
          1,
          p =>
            protect?.(p) ||
            others.some(q => !q.kind && Math.hypot(p.x - q.x, p.y - q.y) <= radius * 1.25),
        );
      }
      return round(c, factor);
    });
    if (g.geometry.contours !== rounded) retained++;
  }
  console.log(`R${radius}: adjusted ${retained} glyphs locally to avoid new crossings`);
  nameProof(font, radius);
  await writeFont(o, font);
}
