import { crossings } from "../rounding/crossings.mjs";
import { crossingLimit } from "../rounding/resolve-crossings.mjs";

// Type 2 fractional operands cost five bytes. Round absolute coordinates once,
// leaving the original design-space outlines intact in intermediate fonts.
export function compactCoordinates(font) {
  let retained = 0;
  for (const glyph of font.glyphs.decideOrder()) {
    const contours = glyph.geometry?.contours;
    if (!contours) continue;
    const rounded = contours.map(roundPoints);
    // A tiny loop can fall entirely inside one of the first 64 chords.
    const count = crossings(rounded, 256);
    if (count && !crossingLimit(contours)(rounded, count)) {
      retained++;
      continue;
    }
    for (const [i, c] of contours.entries()) {
      for (const [j, p] of c.entries()) {
        p.x = rounded[i][j].x;
        p.y = rounded[i][j].y;
      }
    }
  }
  console.log(`Preserved full precision for ${retained} glyphs`);
}

function roundPoints(c) {
  const rounded = c.map(p => ({ x: Math.round(p.x), y: Math.round(p.y), kind: p.kind }));
  // Preserve both endpoints of sub-unit lines, including explicit closing points.
  const keep = new Set();
  for (const [i, p] of c.entries()) {
    const prev = c.at(i - 1);
    if (p.kind || prev.kind || (p.x === prev.x && p.y === prev.y)) continue;
    if (rounded[i].x === rounded.at(i - 1).x && rounded[i].y === rounded.at(i - 1).y) {
      keep.add(`${p.x},${p.y}`);
      keep.add(`${prev.x},${prev.y}`);
    }
  }
  if (keep.size)
    for (const [i, p] of c.entries()) {
      if (keep.has(`${p.x},${p.y}`)) rounded[i] = p;
    }
  const first = c[0];
  const last = c.at(-1);
  if (first && first.x === last.x && first.y === last.y) {
    rounded.at(-1).x = rounded[0].x;
    rounded.at(-1).y = rounded[0].y;
  }
  return rounded;
}
