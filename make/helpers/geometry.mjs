import fs from "node:fs";

import { Ot } from "ot-builder";

import { crossings } from "../rounding/crossings.mjs";

/** Angle applied exactly once to upright East Asian outlines. */
export const { eastAsianSlantDegrees, verticalOriginEm } = JSON.parse(
  fs.readFileSync(new URL("../../config.json", import.meta.url)),
).buildOptions;
export function flatCloneGlyph(g) {
  const g1 = new Ot.Glyph();
  g1.name = g.name;
  copyGeometryData(g1, g);
  return g1;
}

export function copyGeometryData(gDst, gSrc) {
  if (gSrc.horizontal) gDst.horizontal = { ...gSrc.horizontal };
  if (gSrc.vertical) gDst.vertical = { ...gSrc.vertical };
  if (gSrc.geometry) {
    gDst.geometry = new Ot.Glyph.ContourSet(
      Ot.GeometryUtil.apply(Ot.GeometryUtil.Flattener, gSrc.geometry),
    );
  }
}

// Quantize the slope and absolute coordinates before encoding relative CFF deltas.
// Repeated closing points then get exactly the same coordinates.
function shear(contours, slope, em) {
  const offset = Math.round((slope * em) / 3);
  return contours.map(c =>
    c.map(p =>
      Ot.Glyph.Point.create(Math.round(p.x * 65536 + p.y * slope - offset) / 65536, p.y, p.kind),
    ),
  );
}

export function italize(font, degrees) {
  const slope = Math.round(Math.tan((degrees / 180) * Math.PI) * 65536);
  const em = font.head.unitsPerEm;
  for (const glyph of font.glyphs.decideOrder()) {
    if (!glyph.geometry) continue;
    const contours = Ot.GeometryUtil.apply(Ot.GeometryUtil.Flattener, glyph.geometry);
    let result = shear(contours, slope, em);
    // A tangent can move to the wrong side of a line by one fixed-point unit.
    // Try nearby representable slopes only for those glyphs, never changing advance widths.
    if (crossings(result, 16) && crossings(result, 64) && !crossings(contours, 64)) {
      for (const delta of [-1, 1, -2, 2, -3, 3, -4, 4, -5, 5, -6, 6, -7, 7, -8, 8]) {
        const candidate = shear(contours, slope + delta, em);
        if (!crossings(candidate, 64)) {
          result = candidate;
          break;
        }
      }
    }
    glyph.geometry = new Ot.Glyph.ContourSet(result);
  }
}

export function alterContours(glyph, fn) {
  if (!glyph.geometry) return;
  const contours = Ot.GeometryUtil.apply(Ot.GeometryUtil.Flattener, glyph.geometry);
  for (const c of contours) {
    for (let i = 0; i < c.length; i++) {
      const [x, y] = fn(c[i].x, c[i].y);
      c[i] = Ot.Glyph.Point.create(x, y, c[i].kind);
    }
  }
  glyph.geometry = new Ot.Glyph.ContourSet(contours);
}
export function shiftContours(glyph, delta) {
  if (!glyph.geometry) return;
  const contours = Ot.GeometryUtil.apply(Ot.GeometryUtil.Flattener, glyph.geometry);
  for (const c of contours) {
    for (const z of c) z.x += delta;
  }
  glyph.geometry = new Ot.Glyph.ContourSet(contours);
}

export function getAdvanceWidth(glyph) {
  if (glyph.horizontal) return glyph.horizontal.end;
  else return 0;
}
export function getAdvanceHeight(glyph) {
  if (glyph.vertical) return glyph.vertical.start - glyph.vertical.end;
  else return 0;
}

export function setAdvanceWidth(glyph, w) {
  glyph.horizontal = { start: 0, end: w };
}
