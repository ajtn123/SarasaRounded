import assert from "node:assert/strict";
import test from "node:test";

import { compactCoordinates } from "../make/pass2/compact.mjs";
import { fromSegments } from "../make/rounding/contours.mjs";
import { crossings } from "../make/rounding/crossings.mjs";

function arc(y) {
  const start = { x: 0, y: 0 };
  const end = { x: 300, y: 30 };
  return fromSegments([
    { start, c1: { x: 21, y }, c2: { x: 100, y: 20 }, end },
    { start: end, end: start, implicit: true },
  ]);
}

function compact(contour) {
  const glyph = { geometry: { contours: [contour] } };
  compactCoordinates({ glyphs: { decideOrder: () => [glyph] } });
  return glyph.geometry.contours[0];
}

test("Compaction preserves a curve when rounding creates a tiny loop near its start", () => {
  // Rounding the first control point below y = x/10 creates a crossing at t = 1/101.
  assert.equal(crossings([arc(2.25)], 256), 0);
  assert.equal(crossings([arc(2)], 16), 0);
  assert.equal(crossings([arc(2)], 64), 0);
  assert.equal(crossings([arc(2)], 256), 1);
  assert.deepEqual(compact(arc(2.25)), arc(2.25));
});

test("Compaction still rounds a safe curve", () => {
  assert.deepEqual(compact(arc(3.25)), arc(3));
});

test("A single cubic can cross itself between two subdivisions", () => {
  const start = { x: 0, y: 0 };
  const end = { x: 100, y: 0 };
  const loop = fromSegments([
    { start, c1: { x: 200, y: 200 }, c2: { x: -100, y: 200 }, end },
    { start: end, end: start, implicit: true },
  ]);
  assert.equal(crossings([loop], 256), 1);
});

test("Crossings between contours exclude touching edges and shared endpoints", () => {
  function square(x, y) {
    return [
      [x, y],
      [x + 10, y],
      [x + 10, y + 10],
      [x, y + 10],
    ].map(([x, y]) => ({ x, y, kind: 0 }));
  }
  const base = square(0, 0);
  assert.equal(crossings([base, square(5, 5)], 256), 2);
  assert.equal(crossings([base, square(10, 0)], 256), 0);
  assert.equal(crossings([base, square(10, 10)], 256), 0);
});
