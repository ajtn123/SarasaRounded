import { Ot } from "ot-builder";

// Missing members of the union have no cmap, UVS or substitution in this face.
// Include them in the dominant second class to avoid encoding a fragmented
// complement for every kerning subtable. No original class is modified.
export function extendPairs(font, unused) {
  if (!unused.length) return;
  for (const lookup of font.gpos?.lookups ?? []) {
    if (!(lookup instanceof Ot.Gpos.Pair)) continue;
    const store = lookup.adjustments;
    const rep = store.toRep();
    let largest = [];
    for (const col of rep.yClasses) if (col.length > largest.length) largest = col;
    if (largest.length <= font.glyphs.decideOrder().length / 2) continue;
    for (const g of unused) largest.push(g);
    lookup.adjustments = store.constructor.FromRep(rep);
  }
}

// Each consecutive codepoint pair costs one less format 12 record when its
// GIDs are consecutive. Join the most widely shared runs first, without cycles.
export class Runs {
  edges = new Map();
  add(font, list) {
    const glyphs = font.glyphs.decideOrder();
    const cmap = font.cmap.unicode;
    for (const [cp, g] of cmap.entries()) {
      // Leave the Latin, symbol and private-use glyph order alone. Those
      // slots participate in GPOS pair sets and Iosevka substitutions.
      if (!((cp >= 0x3400 && cp < 0x9fff) || (cp >= 0x20000 && cp < 0x3347f))) continue;
      const next = cmap.get(cp + 1);
      if (!next || next === g) continue;
      const a = list[glyphs.reverse(g)],
        b = list[glyphs.reverse(next)];
      if (!a || !b || a === list[0] || b === list[0]) continue;
      let row = this.edges.get(a);
      if (!row) {
        row = new Map();
        this.edges.set(a, row);
      }
      row.set(b, (row.get(b) ?? 0) + 1);
    }
  }
  arrange(keys) {
    const links = [];
    for (const [a, row] of this.edges) for (const [b, n] of row) links.push({ a, b, n });
    links.sort((a, b) => b.n - a.n);
    const next = new Map(),
      prev = new Set(),
      head = new Map(),
      tail = new Map();
    for (const { a, b } of links) {
      if (next.has(a) || prev.has(b)) continue;
      const start = head.get(a) ?? a,
        end = tail.get(b) ?? b;
      if (start === b) continue;
      next.set(a, b);
      prev.add(b);
      head.set(end, start);
      tail.set(start, end);
    }
    const result = [];
    for (const k of keys) if (!prev.has(k)) for (let x = k; x; x = next.get(x)) result.push(x);
    return result;
  }
}
