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

function compact(...contours) {
  const glyph = { geometry: { contours } };
  compactCoordinates({ glyphs: { decideOrder: () => [glyph] } });
  return glyph.geometry.contours;
}

test("Compaction preserves a curve when rounding creates a tiny loop near its start", () => {
  // Rounding the first control point below y = x/10 creates a crossing at t = 1/101.
  assert.equal(crossings([arc(2.25)], 256), 0);
  assert.equal(crossings([arc(2)], 16), 0);
  assert.equal(crossings([arc(2)], 64), 0);
  assert.equal(crossings([arc(2)], 256), 1);
  assert.deepEqual(compact(arc(2.25)), [arc(2.25)]);
});

test("Compaction still rounds a safe curve", () => {
  assert.deepEqual(compact(arc(3.25)), [arc(3)]);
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

function polygon(...points) {
  return points.map(([x, y]) => ({ x, y, kind: 0 }));
}

function square(x, y) {
  return polygon([x, y], [x + 10, y], [x + 10, y + 10], [x, y + 10]);
}

test("Crossings between contours exclude touching edges and shared endpoints", () => {
  const base = square(0, 0);
  assert.equal(crossings([base, square(5, 5)], 256), 2);
  assert.equal(crossings([base, square(10, 0)], 256), 0);
  assert.equal(crossings([base, square(10, 10)], 256), 0);
});

function counts(contours) {
  const self = contours.reduce((n, c) => n + crossings([c], 256), 0);
  return { self, between: crossings(contours, 256) - self };
}

test("Removing two intersections between contours cannot hide a new self-intersection", () => {
  const original = [arc(2.25), square(400, 0), square(409.75, 5)];
  const rounded = [arc(2), square(400, 0), square(410, 5)];
  assert.deepEqual(counts(original), { self: 0, between: 2 });
  assert.deepEqual(counts(rounded), { self: 1, between: 0 });
  assert.deepEqual(compact(...original), [arc(2.25), square(400, 0), square(409.75, 5)]);
});

test("Removing self-intersections cannot hide new intersections between contours", () => {
  // The small triangle's tip crosses y = x/10 while both loops collapse.
  const loop = (x, y) => polygon([x, 0], [x + 10, 10], [x, 10], [x + 5, y]);
  const shapes = (tip, y) => [
    polygon([0, 0], [100, 10], [0, 10]),
    polygon([21, tip], [22, 5], [20, 5]),
    loop(150, y),
    loop(180, y),
  ];
  assert.deepEqual(counts(shapes(2.25, 4.75)), { self: 2, between: 0 });
  assert.deepEqual(counts(shapes(2, 5)), { self: 0, between: 2 });
  assert.deepEqual(compact(...shapes(2.25, 4.75)), shapes(2.25, 4.75));
});

test("Compaction rounds overlapping contours when both crossing counts stay unchanged", () => {
  assert.deepEqual(compact(square(0, 0), square(5.25, 5)), [square(0, 0), square(5, 5)]);
});

test("A self-intersection cannot move from one contour to another", () => {
  const loop = y => polygon([400, 0], [410, 10], [400, 10], [405, y]);
  const shapes = () => [arc(2.25), loop(4.75)];
  const rounded = [arc(2), loop(5)];
  assert.deepEqual(counts(shapes()), counts(rounded));
  assert.deepEqual(
    shapes().map(c => crossings([c], 256)),
    [0, 1],
  );
  assert.deepEqual(
    rounded.map(c => crossings([c], 256)),
    [1, 0],
  );
  assert.deepEqual(compact(...shapes()), shapes());
});
