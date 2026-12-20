import assert from "node:assert/strict";
import test from "node:test";

import { fromSegments } from "../make/rounding/contours.mjs";
import { crossings } from "../make/rounding/crossings.mjs";
import { quantizeContour, resolveCrossings } from "../make/rounding/resolve-crossings.mjs";

function box(left, bottom, right, top) {
  return [
    [left, bottom],
    [right, bottom],
    [right, top],
    [left, top],
  ].map(([x, y]) => ({ x, y, kind: 0 }));
}

test("Fallback refines the safe scale, restoring the best contour after a failed probe", () => {
  const expand = t => box(0, 0, 1 + t, 1);
  const source = expand(0);
  const neighbour = box(1.676, 0.2, 3, 0.8);
  const result = resolveCrossings([source, neighbour], [expand(1), neighbour], (c, t) => {
    assert.equal(c, source);
    return expand(t);
  });
  assert.equal(crossings(result, 256), 0);
  assert.equal(result[1], neighbour);
  assert.ok(1.676 - result[0][1].x < 1 / 128);
});

test("Full-size attachment protection takes precedence over reducing the radius", () => {
  const original = box(0, 0, 1, 1);
  const neighbour = box(1.1, 0.2, 3, 0.8);
  const protectedShape = box(0, 0, 1.05, 1);
  const result = resolveCrossings([original, neighbour], [box(0, 0, 2, 1), neighbour], (_, t) => {
    assert.equal(t, 1);
    return protectedShape;
  });
  assert.equal(result[0], protectedShape);
});

test("A self crossing cannot replace an existing inter-contour crossing", () => {
  const source = [box(0, 0, 2, 2), box(1, 1, 3, 3)];
  const loop = [
    [0, 0],
    [0.5, 0.5],
    [0, 0.5],
    [0.5, 0],
  ].map(([x, y]) => ({ x, y, kind: 0 }));
  const result = resolveCrossings(source, [loop, source[1]], () => loop);
  assert.deepEqual(result, source);
});

test("A tiny loop missed by coarse sampling falls back to the source", () => {
  const start = { x: 0, y: 0 };
  const end = { x: 300, y: 30 };
  const arc = y =>
    fromSegments([
      { start, c1: { x: 21, y }, c2: { x: 100, y: 20 }, end },
      { start: end, end: start, implicit: true },
    ]);
  const original = arc(2.25);
  const tiny = quantizeContour(arc(2.000001));
  assert.equal(tiny[1].y, 2);
  assert.equal(crossings([tiny], 64), 0);
  assert.equal(crossings([tiny], 256), 1);
  assert.equal(resolveCrossings([original], [tiny], () => tiny)[0], original);
});
