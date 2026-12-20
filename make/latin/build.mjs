import assert from "node:assert/strict";

import { Ot } from "ot-builder";

import { dropHints } from "../helpers/drop.mjs";
import { readFont, writeFont } from "../helpers/font-io.mjs";

import { prepareLatinSource } from "./variants.mjs";

const { Corner, Quad, Lead, Follow } = Ot.Glyph.PointType;
const point = (p, kind = Corner) => Ot.Glyph.Point.create(p.x, p.y, kind);
const handle = (p, q, kind) =>
  Ot.Glyph.Point.create(
    Math.round(((p.x + 2 * q.x) / 3) * 65536) / 65536,
    Math.round(((p.y + 2 * q.y) / 3) * 65536) / 65536,
    kind,
  );
const midpoint = (p, q) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });

export function cubicContour(contour) {
  if (!contour.length) return [];
  // Reverse TrueType winding. Consecutive controls imply an on-curve midpoint.
  const points = contour.toReversed();
  const first = points[0],
    last = points.at(-1);
  if (first.kind === Corner) points.shift();
  else if (last.kind === Corner) points.pop();
  const start = first.kind === Corner ? first : last.kind === Corner ? last : midpoint(last, first);
  const result = [point(start)];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.kind === Corner) {
      result.push(point(p));
      continue;
    }
    assert.equal(p.kind, Quad);
    const next = points[i + 1] ?? start;
    const end = next.kind === Quad ? midpoint(p, next) : next;
    result.push(handle(result.at(-1), p, Lead), handle(end, p, Follow), point(end));
    if (next.kind === Corner) i++;
  }
  return result;
}

export default async function buildLatin({ main, o }) {
  const font = await readFont(main);
  assert(!font.cff && !font.fvar && font.head.unitsPerEm === 1000);
  prepareLatinSource(font);
  for (const g of font.glyphs.decideOrder()) {
    if (g.geometry) g.geometry = new Ot.Glyph.ContourSet(g.geometry.contours.map(cubicContour));
  }
  dropHints(font);
  font.gasp = null;
  font.maxp = new Ot.Maxp.Table(0x5000);
  font.cff = new Ot.Cff.Table(1);
  font.cff.postScriptFontName = font.name.records.find(
    r => r.nameID === 6 && typeof r.value === "string",
  ).value;
  const dict = font.cff.topDict;
  dict.privateDict = new Ot.Cff.PrivateDict();
  dict.privateDict.defaultWidthX = 500;
  dict.isFixedPitch = font.post.isFixedPitch;
  dict.italicAngle = font.post.italicAngle;
  dict.underlinePosition = font.post.underlinePosition;
  dict.underlineThickness = font.post.underlineThickness;
  await writeFont(o, font);
}
