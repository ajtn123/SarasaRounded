import { crossings } from "./crossings.mjs";

// Validate the coordinates that CFF will actually encode. In particular,
// rounding a near-tangent by one fixed-point unit can create a crossing.
export function quantizeContour(contour) {
  for (const p of contour) {
    p.x = Math.round(p.x * 65536) / 65536;
    p.y = Math.round(p.y * 65536) / 65536;
  }
  return contour;
}

const count = contours => crossings(contours, 256);

// Both operations preserve contour order. A lost overlap must not pay for
// a new self-intersection, even if the total crossing count goes down.
export function crossingLimit(source) {
  const limit = count(source);
  const self = limit ? source.map(c => count([c])) : [];
  const between = limit - self.reduce((sum, n) => sum + n, 0);
  return (contours, n = count(contours)) => {
    if (n > limit) return false;
    if (!n || contours.length === 1) return true;
    for (const [i, c] of contours.entries()) {
      const own = count([c]);
      if (own > self[i]) return false;
      n -= own;
    }
    return n <= between;
  };
}

/**
 * Keep safe contours intact and reduce the radius only on unsafe contours.
 * Each retry must preserve source contour order and return CFF-quantized points.
 * @param {Array<Array<object>>} source
 * @param {Array<Array<object>>} rounded
 * @param {(contour:object[],factor:number)=>object[]} retry
 */
export function resolveCrossings(source, rounded, retry) {
  const total = count(rounded);
  if (!total) return rounded;
  const safe = crossingLimit(source);
  if (safe(rounded, total)) return rounded;

  // Start with the safe source. A failed probe restores the last accepted
  // contour, keeping both its neighbours and previous improvements intact.
  const result = source.slice();
  for (const [i, c] of source.entries()) {
    if (rounded[i] === c) continue;
    const accept = candidate => {
      const previous = result[i];
      result[i] = candidate;
      if (safe(result)) return true;
      result[i] = previous;
      return false;
    };
    // The full-size retry can disable slanted caps or protect attachments.
    if (accept(rounded[i]) || accept(retry(c, 1))) continue;
    // Probe the old fallback sizes first, since success need not be monotone.
    let low = 0,
      high = 1;
    for (const scale of [0.75, 0.5, 0.25]) {
      if (accept(retry(c, scale))) {
        low = scale;
        break;
      }
      high = scale;
    }
    // Refine the largest safe sample to within 1/128 of the requested radius.
    while (high - low > 1 / 128) {
      const mid = (low + high) / 2;
      if (accept(retry(c, mid))) low = mid;
      else high = mid;
    }
  }
  return result;
}
