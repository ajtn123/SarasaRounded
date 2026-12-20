import assert from "node:assert/strict";

import { Ot } from "ot-builder";

import { readFont } from "../helpers/font-io.mjs";

import { fromSegments, toSegments } from "./contours.mjs";
import { crossings } from "./crossings.mjs";
import { flattenFrameFeet } from "./feet.mjs";
import { segmentPoint, segmentTangent } from "./geometry.mjs";
import { roundContour } from "./round-contour.mjs";
import { eastAsianGlyphs } from "./select.mjs";
import { roundSeparatedDots } from "./separate-dots.mjs";
import { settings } from "./settings.mjs";

export async function checkContours(input) {
  const start = { x: 0, y: 0 };
  const end = { x: 4, y: 0 };
  const line = { start, end };
  const curve = { start, c1: { x: 0, y: 4 }, c2: { x: 4, y: 4 }, end };
  assert.deepEqual(segmentPoint(curve, 0.5), { x: 2, y: 3 });
  assert.deepEqual(segmentTangent(curve, 0.5), { x: 6, y: 0 });
  assert.deepEqual(segmentPoint(line, 0.5), { x: 2, y: 0 });
  assert.deepEqual(segmentTangent({ ...curve, c1: start }, 0), end);
  assert.throws(() => fromSegments([line]), /Open contour/);
  assert.throws(
    () =>
      toSegments([
        { ...start, kind: 0 },
        { ...end, kind: 1 },
      ]),
    /Invalid cubic/,
  );
  const font = await readFont(input);
  const glyphs = font.glyphs.decideOrder();
  let count = 0;
  let points = 0;
  for (const [gid, glyph] of glyphs.entries()) {
    if (!glyph.geometry) continue;
    const contours = glyph.geometry.contours;
    const rebuilt = new Ot.Glyph.ContourSet(contours.map(c => fromSegments(toSegments(c))));
    for (const [index, contour] of contours.entries()) {
      const actual = rebuilt.contours[index];
      assert.equal(actual.length, contour.length);
      for (const [i, p] of contour.entries()) {
        const q = actual[i];
        if (p.kind !== q.kind || p.x !== q.x || p.y !== q.y) {
          assert.fail(`Glyph ${gid}, contour ${index}, point ${i} changed`);
        }
      }
      count++;
      points += contour.length;
    }
  }
  assert(count > 0);
  console.log(input, glyphs.length, "glyphs,", count, "contours,", points, "points OK");
}

export async function checkRounded(input, output, part) {
  const { stem, inner } = settings.weights.Regular;
  const original = await readFont(input);
  const rounded = await readFont(output);
  assert.equal(rounded.cmap.unicode.size, original.cmap.unicode.size);
  const before = original.glyphs.decideOrder();
  const after = rounded.glyphs.decideOrder();
  assert.equal(after.length, before.length);
  for (const [cp, g] of original.cmap.unicode.entries()) {
    assert.equal(rounded.cmap.unicode.get(cp).horizontal.end, g.horizontal.end);
  }
  let contours = 0;
  for (const [id, glyph] of after.entries()) {
    const actual = glyph.geometry?.contours ?? [];
    const source = before.at(id).geometry?.contours ?? [];
    if (actual.length !== source.length) {
      assert.equal(part, "kanji");
      assert(settings.separateDots);
      const expected = roundSeparatedDots(
        settings.removeFeet ? flattenFrameFeet(source, stem) : source,
        stem,
        c => roundContour(c),
      );
      assert.equal(actual.length, expected?.length, `Glyph ${id}`);
    }
    if (crossings(actual)) assert.equal(crossings(actual, 32), 0, `Crossing in glyph ${id}`);
    for (const c of actual) {
      assert(c.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)));
      contours++;
    }
  }
  // Source Han Sans SC Regular fixtures, in design units.
  const contoursOf = ch => rounded.cmap.unicode.get(ch.codePointAt(0)).geometry.contours;
  console.log(part, after.length, "glyphs,", contours, "contours, widths OK");
  if (part !== "kanji") {
    for (const table of ["gsub", "gpos"]) {
      assert.deepEqual(
        rounded[table]?.features.map(f => f.tag),
        original[table]?.features.map(f => f.tag),
      );
    }
    const originalContours = ch => original.cmap.unicode.get(ch.codePointAt(0)).geometry.contours;
    if (part === "hangul") {
      assert.equal(crossings(contoursOf("뉹"), 128), 0);
      assert.notDeepEqual(contoursOf("한"), originalContours("한"));
    } else {
      const selected = eastAsianGlyphs(original);
      for (const [id, g] of before.entries()) {
        if (!selected.has(g))
          assert.deepEqual(after.at(id).geometry, g.geometry, `Unselected glyph ${id}`);
      }
      const verticalQuote = font => {
        const quote = font.cmap.unicode.get(0x300c);
        return font.gsub.features
          .find(f => f.tag === "vert")
          .lookups.map(l => l.mapping?.get(quote))
          .find(Boolean);
      };
      assert.notDeepEqual(verticalQuote(rounded).geometry, verticalQuote(original).geometry);
      for (const ch of "あカ「ㄅ〈〉") assert.notDeepEqual(contoursOf(ch), originalContours(ch));
    }
    return;
  }
  // The free ends inside 四 used to survive the counter-winding filter.
  for (const [x, y] of [
    [176, 235],
    [822, 262],
  ]) {
    const hasTip = contours => contours.some(c => c.some(p => !p.kind && p.x === x && p.y === y));
    assert(hasTip(original.cmap.unicode.get(0x56db).geometry.contours));
    assert(!hasTip(contoursOf("四")));
  }
  for (const ch of "海每敏") {
    const src = original.cmap.unicode.get(ch.codePointAt(0)).geometry.contours;
    if (settings.separateDots) assert(contoursOf(ch).length > src.length, ch);
    assert.equal(crossings(contoursOf(ch), 128), 0, ch);
  }
  for (const ch of "䢯廛闐㩷腛") {
    assert.equal(crossings(contoursOf(ch), 128), 0, ch);
  }
  for (const [ch, baseline] of [
    ["口", 30],
    ["日", -4],
    ["春", -39],
  ]) {
    const bottom = Math.min(
      ...contoursOf(ch)
        .flat()
        .map(p => p.y),
    );
    if (settings.removeFeet) assert(Math.abs(bottom - baseline) < 0.001, ch);
  }
  const joints = toSegments(contoursOf("十")[0]).filter(
    s =>
      s.c1 &&
      Math.abs(Math.abs(s.end.x - s.start.x) - inner) < 0.001 &&
      Math.abs(Math.abs(s.end.y - s.start.y) - inner) < 0.001,
  );
  if (inner >= 1) assert.equal(joints.length, 4);
  for (const [x, y] of [
    [73.5, -46.5],
    [938, -40],
  ]) {
    if (settings.roundSlantedCaps)
      assert(contoursOf("人")[0].some(p => !p.kind && Math.hypot(p.x - x, p.y - y) < 0.001));
  }
  // The horizontal stroke must retain its original extents and acquire curved ends.
  const bar = font => font.cmap.unicode.get(0x4e00).geometry.contours[0];
  for (const key of ["x", "y"]) {
    for (const extent of [Math.min, Math.max]) {
      const a = extent(...bar(original).map(p => p[key]));
      const b = extent(...bar(rounded).map(p => p[key]));
      // Allow for CFF 16.16 fixed-point deltas.
      assert(Math.abs(a - b) < 0.001);
    }
  }
  assert(toSegments(bar(rounded)).some(s => s.c1));
}
